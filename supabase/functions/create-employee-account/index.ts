import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED_ACCOUNT_ROLES = new Set(['employee', 'manager']);
const MAX_LEAVE_QUOTA = 60;

// Fallback origin produksi/preview proyek ini saat ALLOWED_ORIGINS belum diset.
const FALLBACK_ALLOWED_ORIGIN_PATTERNS = [
  /^https:\/\/absensi-psi-nine\.vercel\.app$/,
  /^https:\/\/absensi-[a-z0-9-]+-romeroyoga005-5874s-projects\.vercel\.app$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
];

function normalizeOrigin(origin: string | null): string {
  return (origin || '').trim().replace(/\/+$/, '');
}

function readAllowedOrigins(): string[] {
  return (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((origin) => normalizeOrigin(origin))
    .filter(Boolean);
}

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
  origin: string | null = null
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildCorsHeaders(origin),
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

function computeInitials(name: unknown): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'KR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function clampInteger(value: unknown, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return min;
  return Math.min(max, Math.max(min, Math.trunc(num)));
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

Deno.serve(async (req: Request) => {
  const origin = normalizeOrigin(req.headers.get('Origin'));
  const allowedOrigins = readAllowedOrigins();
  const isAllowedOrigin =
    Boolean(origin) &&
    (allowedOrigins.length > 0
      ? allowedOrigins.includes(origin)
      : FALLBACK_ALLOWED_ORIGIN_PATTERNS.some((pattern) => pattern.test(origin)));

  if (!isAllowedOrigin) {
    return jsonResponse({ error: 'Origin permintaan tidak diizinkan.' }, 403, null);
  }

  const respond = (body: Record<string, unknown>, status = 200) =>
    jsonResponse(body, status, origin);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(origin) });
  }

  if (req.method !== 'POST') {
    return respond({ error: 'Metode request harus POST.' }, 405);
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return respond({ error: 'Sesi login tidak ditemukan.' }, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      console.error('[create-employee-account] Konfigurasi Supabase server belum lengkap.');
      return respond({ error: 'Konfigurasi server belum lengkap.' }, 500);
    }

    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        headers: { Authorization: authHeader },
      },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const {
      data: { user },
      error: userError,
    } = await supabaseUser.auth.getUser();

    if (userError || !user) {
      console.error('[create-employee-account] Sesi login tidak valid:', userError);
      return respond({ error: 'Sesi login tidak valid atau kedaluwarsa.' }, 401);
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data: callerProfile, error: callerError } = await supabaseAdmin
      .from('user_profiles')
      .select('role')
      .eq('user_id', user.id)
      .maybeSingle();

    if (callerError) {
      console.error('[create-employee-account] Gagal memeriksa profil pemanggil:', callerError);
      return respond({ error: 'Gagal memeriksa hak akses akun.' }, 500);
    }

    if (callerProfile?.role !== 'manager') {
      return respond(
        { error: 'Hanya Manajer/HR yang dapat membuat akun karyawan.' },
        403
      );
    }

    const rawBody = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return respond({ error: 'Data permintaan tidak valid.' }, 400);
    }

    const body = rawBody;
    const nip = String(body.nip || '').trim();
    const joinDateInput = body.joinDate ? String(body.joinDate).trim() : '';
    const name = String(body.name || '').trim();
    const role = String(body.role || '').trim() || 'Karyawan';
    const division = String(body.division || '').trim() || 'Umum';
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.phone || '').trim();
    const workSchedule = String(body.workSchedule || '').trim() || '-';
    const offWeekdays = Array.isArray(body.offWeekdays)
      ? Array.from(
          new Set(
            body.offWeekdays
              .map(Number)
              .filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6)
          )
        )
      : [];
    const leaveQuota = clampInteger(body.leaveQuota, 0, MAX_LEAVE_QUOTA);
    const usedLeave = clampInteger(body.usedLeave, 0, leaveQuota);
    const officeIdInput = body.officeId ? String(body.officeId).trim() : '';
    const password = String(body.password || '');
    const accountRoleInput =
      body.accountRole === undefined || body.accountRole === null || body.accountRole === ''
        ? 'employee'
        : String(body.accountRole).trim();
    const accountRole = ALLOWED_ACCOUNT_ROLES.has(accountRoleInput)
      ? accountRoleInput
      : null;

    if (!name) {
      return respond({ error: 'Nama lengkap karyawan wajib diisi.' }, 400);
    }
    if (nip.length > 50) {
      return respond({ error: 'NIP maksimal 50 karakter.' }, 400);
    }
    if (joinDateInput && !isValidIsoDate(joinDateInput)) {
      return respond({ error: 'Format tanggal mulai kerja tidak valid.' }, 400);
    }
    const joinDate = joinDateInput || null;
    if (name.length > 150) {
      return respond({ error: 'Nama lengkap karyawan terlalu panjang.' }, 400);
    }
    if (role.length > 100) {
      return respond({ error: 'Jabatan karyawan terlalu panjang.' }, 400);
    }
    if (division.length > 100) {
      return respond({ error: 'Divisi karyawan terlalu panjang.' }, 400);
    }
    if (accountRole === null) {
      return respond({ error: 'Role akun tidak valid.' }, 400);
    }
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return respond({ error: 'Format email tidak valid.' }, 400);
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      return respond(
        { error: 'Password awal minimal 8 karakter dan harus mengandung huruf serta angka.' },
        400
      );
    }

    let officeId: string | null = null;
    if (officeIdInput) {
      const { data: officeRow, error: officeError } = await supabaseAdmin
        .from('offices')
        .select('id')
        .eq('id', officeIdInput)
        .maybeSingle();

      if (officeError) {
        console.error('[create-employee-account] Gagal memvalidasi kantor:', officeError);
        return respond({ error: 'Gagal memvalidasi kantor karyawan.' }, 500);
      }
      if (!officeRow) {
        return respond({ error: 'Kantor yang dipilih tidak ditemukan.' }, 400);
      }
      officeId = officeIdInput;
    }

    const { data: authData, error: createAuthError } =
      await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });

    if (createAuthError || !authData?.user) {
      console.error('[create-employee-account] Gagal membuat akun Auth:', createAuthError);
      return respond(
        { error: 'Gagal membuat akun login karyawan. Periksa kembali email lalu coba lagi.' },
        400
      );
    }

    const createdUserId = authData.user.id;

    const { data: createdEmployee, error: empError } = await supabaseAdmin
      .from('employees')
      .insert({
        nip,
        join_date: joinDate,
        name,
        initials: String(body.initials || '').trim().slice(0, 10) || computeInitials(name),
        role,
        division,
        email,
        phone,
        work_schedule: workSchedule,
        off_weekdays: offWeekdays,
        leave_quota: leaveQuota,
        used_leave: usedLeave,
        office_id: officeId,
      })
      .select()
      .single();

    if (empError || !createdEmployee) {
      console.error('[create-employee-account] Gagal menyimpan karyawan:', empError);
      try {
        await supabaseAdmin.auth.admin.deleteUser(createdUserId);
      } catch (rollbackErr) {
        console.error('[create-employee-account] Gagal rollback user Auth:', rollbackErr);
      }
      return respond(
        { error: 'Gagal menyimpan data karyawan. Periksa kembali data lalu coba lagi.' },
        400
      );
    }

    const { error: profileError } = await supabaseAdmin.from('user_profiles').insert({
      user_id: createdUserId,
      role: accountRole,
      employee_id: createdEmployee.id,
      display_name: createdEmployee.name,
    });

    if (profileError) {
      console.error('[create-employee-account] Gagal menyimpan profil akun:', profileError);
      try {
        await supabaseAdmin.from('employees').delete().eq('id', createdEmployee.id);
      } catch (rollbackErr) {
        console.error('[create-employee-account] Gagal rollback karyawan:', rollbackErr);
      }
      try {
        await supabaseAdmin.auth.admin.deleteUser(createdUserId);
      } catch (rollbackErr) {
        console.error('[create-employee-account] Gagal rollback user Auth:', rollbackErr);
      }
      return respond({ error: 'Gagal menyelesaikan pembuatan akun karyawan.' }, 500);
    }

    return respond(
      {
        employee: createdEmployee,
        account: {
          userId: createdUserId,
          email,
          role: accountRole,
        },
      },
      200
    );
  } catch (err) {
    console.error('[create-employee-account] Kesalahan tidak terduga:', err);
    return respond({ error: 'Terjadi kesalahan pada server.' }, 500);
  }
});
