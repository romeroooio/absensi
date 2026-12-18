import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
      console.error('[change-own-password] Konfigurasi Supabase server belum lengkap.');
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

    if (userError || !user || !user.email) {
      console.error('[change-own-password] Sesi login tidak valid:', userError?.message || '');
      return respond({ error: 'Sesi login tidak valid atau kedaluwarsa.' }, 401);
    }

    const rawBody = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
      return respond({ error: 'Data permintaan tidak valid.' }, 400);
    }

    const requestId = String(rawBody.requestId || '').trim();
    const currentPassword = String(rawBody.currentPassword || '');
    const newPassword = String(rawBody.newPassword || '');

    if (!UUID_REGEX.test(requestId)) {
      return respond({ error: 'ID pengajuan ganti password tidak valid.' }, 400);
    }
    if (!currentPassword) {
      return respond({ error: 'Password saat ini wajib diisi.' }, 400);
    }
    if (
      newPassword.length < 8 ||
      newPassword.length > 128 ||
      !/[A-Za-z]/.test(newPassword) ||
      !/[0-9]/.test(newPassword)
    ) {
      return respond(
        {
          error:
            'Password baru harus 8–128 karakter dan mengandung kombinasi huruf serta angka.',
        },
        400
      );
    }
    if (newPassword === currentPassword) {
      return respond(
        { error: 'Password baru tidak boleh sama dengan password saat ini.' },
        400
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data: reqRow, error: reqFetchError } = await supabaseAdmin
      .from('password_change_requests')
      .select('*')
      .eq('id', requestId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (reqFetchError) {
      console.error('[change-own-password] Gagal membaca izin ganti password:', reqFetchError.message);
      return respond({ error: 'Gagal memeriksa status izin ganti password.' }, 500);
    }

    if (!reqRow) {
      return respond({ error: 'Pengajuan izin ganti password tidak ditemukan.' }, 403);
    }

    if (reqRow.status !== 'Disetujui') {
      return respond(
        { error: 'Permintaan ganti password belum disetujui oleh Manajer/HR.' },
        403
      );
    }

    if (reqRow.used_at) {
      return respond(
        { error: 'Izin ganti password ini sudah digunakan. Ajukan izin baru bila perlu.' },
        403
      );
    }

    const expiresMs = reqRow.expires_at ? Date.parse(String(reqRow.expires_at)) : 0;
    if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
      return respond(
        { error: 'Izin ganti password sudah kedaluwarsa (batas 24 jam). Silakan ajukan ulang.' },
        403
      );
    }

    // Verifikasi password saat ini tanpa memengaruhi sesi browser pemanggil.
    const supabaseVerify = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { error: verifyError } = await supabaseVerify.auth.signInWithPassword({
      email: user.email,
      password: currentPassword,
    });

    if (verifyError) {
      return respond({ error: 'Password saat ini tidak sesuai.' }, 400);
    }

    const nowIso = new Date().toISOString();
    const { data: consumedRow, error: consumeError } = await supabaseAdmin
      .from('password_change_requests')
      .update({ used_at: nowIso })
      .eq('id', requestId)
      .eq('user_id', user.id)
      .eq('status', 'Disetujui')
      .is('used_at', null)
      .gt('expires_at', nowIso)
      .select()
      .maybeSingle();

    if (consumeError) {
      console.error('[change-own-password] Gagal mengunci token izin:', consumeError.message);
      return respond({ error: 'Gagal memproses izin ganti password.' }, 500);
    }

    if (!consumedRow) {
      return respond(
        { error: 'Izin ganti password sudah digunakan atau kedaluwarsa.' },
        409
      );
    }

    const { error: updateAuthError } = await supabaseAdmin.auth.admin.updateUserById(user.id, {
      password: newPassword,
    });

    if (updateAuthError) {
      console.error(
        '[change-own-password] Gagal memperbarui password di Supabase Auth:',
        updateAuthError.message
      );
      try {
        await supabaseAdmin
          .from('password_change_requests')
          .update({ used_at: null })
          .eq('id', requestId);
      } catch {
        // abaikan error rollback
      }
      return respond(
        { error: 'Gagal memperbarui password akun. Silakan coba lagi.' },
        500
      );
    }

    return respond({ request: consumedRow }, 200);
  } catch (err) {
    console.error(
      '[change-own-password] Kesalahan tidak terduga:',
      err instanceof Error ? err.message : 'unknown'
    );
    return respond({ error: 'Terjadi kesalahan pada server.' }, 500);
  }
});
