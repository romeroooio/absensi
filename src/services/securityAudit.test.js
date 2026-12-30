import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { transform } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8');
}

function stripSqlComments(sql) {
  return sql.replace(/--[^\n]*/g, '');
}

function listMigrations() {
  return fs
    .readdirSync(path.join(ROOT, 'supabase/migrations'))
    .filter((name) => name.endsWith('.sql'))
    .sort();
}

const MIGRATIONS = listMigrations();
const SCHEMA = read('supabase/schema.sql');
const SCHEMA_SQL = stripSqlComments(SCHEMA);

function extractFunctionBlocks(sql) {
  const blocks = [];
  const pattern = /create or replace function\s+([a-z_]+)\.([a-z0-9_]+)\s*\(([\s\S]*?)\)\s*returns[\s\S]*?\$\$;/gi;
  let match;
  while ((match = pattern.exec(sql)) !== null) {
    blocks.push({
      schema: match[1],
      name: match[2],
      args: match[3].replace(/\s+/g, ' ').trim(),
      body: match[0],
    });
  }
  return blocks;
}

const SCHEMA_FUNCTIONS = extractFunctionBlocks(SCHEMA_SQL);

describe('migrasi SQL: penamaan, urutan, dan collision', () => {
  it('semua file migrasi mengikuti format YYYYMMDD_nama.sql', () => {
    for (const file of MIGRATIONS) {
      expect(file, file).toMatch(/^\d{8}_[a-z0-9_]+\.sql$/);
    }
  });

  it('hanya collision tanggal 20261216 yang diizinkan (dua file independen)', () => {
    const byDate = new Map();
    for (const file of MIGRATIONS) {
      const date = file.slice(0, 8);
      byDate.set(date, [...(byDate.get(date) || []), file]);
    }
    const collisions = [...byDate.entries()].filter(([, files]) => files.length > 1);
    expect(collisions.map(([date]) => date)).toEqual(['20261216']);
    expect(collisions[0][1]).toEqual([
      '20261216_cleanup_indexes.sql',
      '20261216_tanahlot1_pagisore_shift.sql',
    ]);
  });

  it('README memuat seluruh migrasi dengan urutan resmi 28–27 dan 20261216 yang eksplisit', () => {
    const readme = read('README.md');
    const listed = [...readme.matchAll(/`(\d{8}_[a-z0-9_]+\.sql)`/g)].map((m) => m[1]);
    const uniqueListed = [...new Set(listed)];
    expect(uniqueListed.sort()).toEqual(MIGRATIONS);
    expect(listed.indexOf('20261216_tanahlot1_pagisore_shift.sql')).toBeGreaterThan(-1);
    expect(listed.indexOf('20261216_tanahlot1_pagisore_shift.sql')).toBeLessThan(
      listed.indexOf('20261216_cleanup_indexes.sql')
    );
    expect(listed.indexOf('20261231_tanjung_benoa_weekend_end_time.sql')).toBeLessThan(
      listed.indexOf('20261232_late_checkin_rpc_hardening.sql')
    );
    expect(listed.indexOf('20261232_late_checkin_rpc_hardening.sql')).toBeLessThan(
      listed.indexOf('20261233_lockdown_late_checkin_direct_writes.sql')
    );
    expect(listed.indexOf('20261233_lockdown_late_checkin_direct_writes.sql')).toBeLessThan(
      listed.indexOf('20261234_harden_late_request_validation.sql')
    );
    expect(listed.indexOf('20261234_harden_late_request_validation.sql')).toBeLessThan(
      listed.indexOf('20261235_custom_shift_windows.sql')
    );
    expect(listed.indexOf('20261235_custom_shift_windows.sql')).toBeLessThan(
      listed.indexOf('20261236_update_gsu_shift_schedules_and_30m_checkin.sql')
    );
    expect(listed.indexOf('20261236_update_gsu_shift_schedules_and_30m_checkin.sql')).toBeLessThan(
      listed.indexOf('20261237_employee_self_off.sql')
    );
  });

  it('docs/SUPABASE_SETUP.md memuat urutan lengkap yang sama', () => {
    const setup = read('docs/SUPABASE_SETUP.md');
    const listed = [...setup.matchAll(/`(\d{8}_[a-z0-9_]+\.sql)`/g)].map((m) => m[1]);
    const uniqueListed = [...new Set(listed)];
    expect(uniqueListed.sort()).toEqual(MIGRATIONS);
    expect(listed.indexOf('20261231_tanjung_benoa_weekend_end_time.sql')).toBeLessThan(
      listed.indexOf('20261232_late_checkin_rpc_hardening.sql')
    );
    expect(listed.indexOf('20261232_late_checkin_rpc_hardening.sql')).toBeLessThan(
      listed.indexOf('20261233_lockdown_late_checkin_direct_writes.sql')
    );
    expect(listed.indexOf('20261233_lockdown_late_checkin_direct_writes.sql')).toBeLessThan(
      listed.indexOf('20261234_harden_late_request_validation.sql')
    );
    expect(listed.indexOf('20261234_harden_late_request_validation.sql')).toBeLessThan(
      listed.indexOf('20261235_custom_shift_windows.sql')
    );
    expect(listed.indexOf('20261235_custom_shift_windows.sql')).toBeLessThan(
      listed.indexOf('20261236_update_gsu_shift_schedules_and_30m_checkin.sql')
    );
    expect(listed.indexOf('20261236_update_gsu_shift_schedules_and_30m_checkin.sql')).toBeLessThan(
      listed.indexOf('20261237_employee_self_off.sql')
    );
  });

  it('AGENTS.md mendokumentasikan migrasi 20261232 sampai 20261237', () => {
    const agents = read('AGENTS.md');
    expect(agents).toContain('20261232_late_checkin_rpc_hardening.sql');
    expect(agents).toContain('20261233_lockdown_late_checkin_direct_writes.sql');
    expect(agents).toContain('20261234_harden_late_request_validation.sql');
    expect(agents).toContain('20261235_custom_shift_windows.sql');
    expect(agents).toContain('20261236_update_gsu_shift_schedules_and_30m_checkin.sql');
    expect(agents).toContain('20261237_employee_self_off.sql');
  });

  it('schema.sql memuat definisi terbaru (bukan tertinggal di 20261231/20261232)', () => {
    expect(SCHEMA).toContain('create or replace function public.submit_late_checkin_request');
    expect(SCHEMA).toContain('submit_late_checkin_request(text, text, text)');
    expect(SCHEMA).toContain('weekend_end_time');
    expect(SCHEMA).toContain('LATE_REQUEST_EXPIRED');
    expect(SCHEMA).toContain('ATTENDANCE_CONFLICT');
    expect(SCHEMA).toContain('LEAVE_OVERLAP');
    expect(SCHEMA).toContain('SHIFT_INACTIVE');
    expect(SCHEMA).toContain('CHECKOUT_CLOSED');
  });

  it('schema.sql sinkron dengan definisi RPC terbaru di migrasi 20261234, 20261235, dan 20261236', () => {
    const latest20261234 = stripSqlComments(
      read('supabase/migrations/20261234_harden_late_request_validation.sql')
    );
    const fns20261234 = extractFunctionBlocks(latest20261234);
    const leaveFromSchema = SCHEMA_FUNCTIONS.find((fn) => fn.name === 'decide_leave_request');
    const leaveFromMigration = fns20261234.find((fn) => fn.name === 'decide_leave_request');
    expect(leaveFromSchema).toBeTruthy();
    expect(leaveFromMigration).toBeTruthy();
    expect(leaveFromSchema.body.replace(/\s+/g, ' ').trim()).toBe(
      leaveFromMigration.body.replace(/\s+/g, ' ').trim()
    );

    const latest20261235 = stripSqlComments(
      read('supabase/migrations/20261235_custom_shift_windows.sql')
    );
    const fns20261235 = extractFunctionBlocks(latest20261235);
    const decideLateFromSchema = SCHEMA_FUNCTIONS.find(
      (fn) => fn.name === 'decide_late_checkin_request'
    );
    const decideLateFromMigration = fns20261235.find(
      (fn) => fn.name === 'decide_late_checkin_request'
    );
    expect(decideLateFromSchema).toBeTruthy();
    expect(decideLateFromMigration).toBeTruthy();
    expect(decideLateFromSchema.body.replace(/\s+/g, ' ').trim()).toBe(
      decideLateFromMigration.body.replace(/\s+/g, ' ').trim()
    );

    const latest20261236 = stripSqlComments(
      read('supabase/migrations/20261236_update_gsu_shift_schedules_and_30m_checkin.sql')
    );
    const fns20261236 = extractFunctionBlocks(latest20261236);
    for (const name of ['submit_qr_attendance', 'submit_late_checkin_request']) {
      const fromSchema = SCHEMA_FUNCTIONS.find((fn) => fn.name === name);
      const fromMigration = fns20261236.find((fn) => fn.name === name);
      expect(fromSchema, name).toBeTruthy();
      expect(fromMigration, name).toBeTruthy();
      expect(fromSchema.body.replace(/\s+/g, ' ').trim(), name).toBe(
        fromMigration.body.replace(/\s+/g, ' ').trim()
      );
    }
  });
});

describe('RLS & hak akses tabel public', () => {
  const publicTables = [
    ...SCHEMA_SQL.matchAll(/create table if not exists public\.([a-z0-9_]+)/gi),
  ].map((m) => m[1]);

  it('semua tabel public yang dibuat di schema.sql mengaktifkan RLS', () => {
    expect(publicTables.length).toBeGreaterThanOrEqual(10);
    for (const table of publicTables) {
      const pattern = new RegExp(
        `alter table public\\.${table}\\s+enable row level security`,
        'i'
      );
      expect(pattern.test(SCHEMA_SQL), `${table} belum enable RLS`).toBe(true);
    }
  });

  it('anon tidak memiliki hak tulis atau grant tabel penuh', () => {
    const anonGrants = [...SCHEMA_SQL.matchAll(/grant\s+([^;]+?)\s+to\s+anon\b/gi)].map((m) =>
      m[0].replace(/\s+/g, ' ')
    );
    expect(anonGrants.length).toBeGreaterThanOrEqual(2);
    for (const grant of anonGrants) {
      expect(grant, grant).toMatch(/^grant select\s*\(/i);
      expect(grant, grant).not.toMatch(/\b(insert|update|delete|all)\b/i);
    }
    expect(SCHEMA_SQL).not.toMatch(/grant all\b[^;]*\bto\s+anon\b/i);
  });

  it('attendance_records hanya boleh ditulis Manajer/HR lewat policy (tanpa policy own-qr)', () => {
    expect(SCHEMA_SQL).not.toMatch(/create policy\s+"attendance_[^"]*(own_qr|employee)[^"]*"/i);
    for (const action of ['insert', 'update', 'delete']) {
      const regex = new RegExp(
        `create policy\\s+"attendance_${action}_manager"[\\s\\S]*?;`,
        'i'
      );
      const block = SCHEMA_SQL.match(regex)?.[0] || '';
      expect(block, action).toContain('for ' + action);
      expect(block, action).toContain('private.is_manager()');
    }
  });

  it('attendance_audit_logs append-only: hanya SELECT manager, tanpa policy/grants tulis', () => {
    expect(SCHEMA_SQL).not.toMatch(
      /create policy\s+"attendance_audit_logs_[^"]*"\s+on public\.attendance_audit_logs\s+for\s+(insert|update|delete)/i
    );
    expect(SCHEMA_SQL).toMatch(
      /create policy "attendance_audit_logs_manager_select"[\s\S]*?for select[\s\S]*?private\.is_manager\(\)/
    );
    expect(SCHEMA_SQL).toMatch(
      /revoke insert, update, delete on public\.attendance_audit_logs from authenticated/i
    );
    expect(SCHEMA_SQL).not.toMatch(
      /grant[^;]*(insert|update|delete)[^;]*on public\.attendance_audit_logs/i
    );
  });

  it('late_checkin_requests terkunci: tidak ada policy tulis langsung, authenticated hanya SELECT', () => {
    expect(SCHEMA_SQL).not.toMatch(
      /create policy\s+"late_checkin_(insert|update|delete)[^"]*"/i
    );
    expect(SCHEMA_SQL).toMatch(
      /revoke insert, update, delete on public\.late_checkin_requests from authenticated/i
    );
    expect(SCHEMA_SQL).toMatch(
      /grant select on public\.late_checkin_requests to authenticated/i
    );
    const policyCount = [
      ...SCHEMA_SQL.matchAll(/create policy\s+"late_checkin_[^"]*"\s+on public\.late_checkin_requests/gi),
    ].length;
    expect(policyCount).toBe(1);

    const lockMigration = stripSqlComments(
      read('supabase/migrations/20261233_lockdown_late_checkin_direct_writes.sql')
    );
    expect(lockMigration).toMatch(/revoke insert, update, delete on public\.late_checkin_requests from authenticated/i);
    expect(lockMigration).not.toMatch(/create policy/i);
  });

  it('tabel pengajuan lain hanya insert own-pending atau manager, update/delete manager', () => {
    for (const table of ['leave_requests', 'device_change_requests', 'password_change_requests']) {
      const policyBlock = SCHEMA_SQL.split(new RegExp(`on public\\.${table} for update`, 'i'))[1];
      expect(policyBlock, table).toBeTruthy();
      const updatePolicy = policyBlock.split(';')[0];
      expect(updatePolicy, table).toContain('private.is_manager()');
    }
  });
});

describe('fungsi SECURITY DEFINER: search_path, revoke, dan grant', () => {
  it('semua fungsi di schema.sql memiliki search_path kosong', () => {
    expect(SCHEMA_FUNCTIONS.length).toBeGreaterThanOrEqual(10);
    const definer = SCHEMA_FUNCTIONS.filter((fn) => /security definer/i.test(fn.body));
    expect(definer.length).toBeGreaterThanOrEqual(10);
    for (const fn of definer) {
      expect(fn.body, `${fn.schema}.${fn.name}`).toMatch(/set search_path\s*=\s*''/i);
    }
  });

  it('semua fungsi SECURITY DEFINER mencabut EXECUTE dari public/anon', () => {
    for (const fn of SCHEMA_FUNCTIONS.filter((item) => /security definer/i.test(item.body))) {
      const qualified = `${fn.schema}.${fn.name}`;
      const revokePattern = new RegExp(
        `revoke all on function\\s+${fn.schema}\\.${fn.name}\\s*\\(`,
        'i'
      );
      expect(revokePattern.test(SCHEMA_SQL), `${qualified} belum di-revoke`).toBe(true);
    }
  });

  it('tidak ada eksekusi SQL dinamis berbahaya di fungsi database', () => {
    expect(SCHEMA_SQL).not.toMatch(/\bexecute\s+format\s*\(/i);
    expect(SCHEMA_SQL).not.toMatch(/\bexecute\s+'/i);
  });

  it('RPC persetujuan memeriksa role manager di server', () => {
    for (const name of [
      'decide_leave_request',
      'decide_device_change_request',
      'decide_password_change_request',
      'decide_late_checkin_request',
    ]) {
      const fn = SCHEMA_FUNCTIONS.find((item) => item.name === name);
      expect(fn, name).toBeTruthy();
      expect(fn.body, name).toMatch(/if not private\.is_manager\(\) then/i);
      expect(fn.body, name).toMatch(/REQUEST_ALREADY_DECIDED/i);
    }
  });
});

describe('invarian RPC absensi & izin terlambat (20261232)', () => {
  const migration = stripSqlComments(
    read('supabase/migrations/20261232_late_checkin_rpc_hardening.sql')
  );

  it('submit_late_checkin_request menurunkan seluruh field dari DB/WITA, bukan client', () => {
    const fn = extractFunctionBlocks(migration).find(
      (item) => item.name === 'submit_late_checkin_request'
    );
    expect(fn).toBeTruthy();
    expect(fn.args).toBe('p_office_id text, p_shift_code text, p_reason text');
    expect(fn.body).toContain("now() at time zone 'Asia/Makassar'");
    expect(fn.body).toContain('v_today');
    expect(fn.body).toContain('v_office.name');
    expect(fn.body).toContain('v_shift.label');
    expect(fn.body).toContain('v_hhmm');
    expect(fn.body).toContain('LATE_REQUEST_NOT_ALLOWED');
    expect(fn.body).toContain('CHECKIN_NOT_OPEN');
    expect(fn.body).toContain('LEAVE_OVERLAP');
    expect(fn.body).toContain('NON_ATTENDANCE_RECORD_EXISTS');
    expect(fn.body).toContain('MANUAL_RECORD_EXISTS');
    expect(fn.body).toContain('REASON_INVALID');
    expect(fn.body).toMatch(/from public\.employees[\s\S]*?for update/i);
    expect(fn.body).toMatch(/v_open_min := greatest\(0, v_start_min - 10\)/);
    expect(fn.body).toMatch(/v_close_min := least\(1439, v_start_min \+ 30\)/);
  });

  it('decide_late_checkin_request memakai urutan lock employees → request → attendance → leave', () => {
    const fn = extractFunctionBlocks(migration).find(
      (item) => item.name === 'decide_late_checkin_request'
    );
    expect(fn).toBeTruthy();
    const body = fn.body;
    const lines = body.split('\n');
    const lockTables = [];
    let attendanceLockLine = -1;
    lines.forEach((line, index) => {
      const match = line.match(/from public\.(employees|late_checkin_requests|attendance_records)/);
      if (!match) return;
      const hasForUpdate = lines
        .slice(index, index + 6)
        .some((nextLine) => /for update/i.test(nextLine));
      if (!hasForUpdate) return;
      lockTables.push(match[1]);
      if (match[1] === 'attendance_records') attendanceLockLine = index;
    });
    expect(lockTables.slice(0, 3)).toEqual([
      'employees',
      'late_checkin_requests',
      'attendance_records',
    ]);
    const leaveQueryLine = lines.findIndex((line) => /from public\.leave_requests/i.test(line));
    expect(leaveQueryLine).toBeGreaterThan(attendanceLockLine);
    expect(body).toContain('ATTENDANCE_DATE_FUTURE');
    expect(body).toContain('LEAVE_OVERLAP');
    expect(body).toContain("v_request.attendance_date > v_today");
  });

  it('submit_qr_attendance mempertahankan weekend, jendela, geofence, fraud flag, audit, dan guard baru', () => {
    const fn = extractFunctionBlocks(migration).find(
      (item) => item.name === 'submit_qr_attendance'
    );
    expect(fn).toBeTruthy();
    const body = fn.body;
    expect(body).toContain('weekend_end_time');
    expect(body).toMatch(/v_open_min := greatest\(0, v_start_min - 10\)/);
    expect(body).toMatch(/v_close_min := least\(1439, v_start_min \+ 30\)/);
    expect(body).toMatch(/v_unlock_min := greatest\(0, v_end_min - 20\)/);
    expect(body).toContain('NO_GPS_VERIFICATION');
    expect(body).toContain('SHARED_DEVICE_SAME_DAY');
    expect(body).toContain('IDENTICAL_COORDS');
    expect(body).toContain("set_config('app.attendance_mutation_source', 'qr-absen', true)");
    expect(body).toContain("'OFF'");
    expect(body).toContain('LEAVE_OVERLAP');
    expect(body).toMatch(/v_existing\.office_id is not null and v_existing\.office_id is distinct from v_office_id/);
    expect(body).toContain('coalesce(v_existing.office_id, v_office_id)');
    expect(body).toMatch(/v_office\.latitude is not null[\s\S]*?v_office\.radius_meters > 0/);
    expect(body).toContain("v_status := 'Hadir'");
  });

  it('constraint status OFF, constraint NOT VALID, dan unique pending per hari ada di schema', () => {
    expect(SCHEMA).toMatch(
      /status text not null check \(status in \('Hadir', 'Terlambat', 'Izin', 'Sakit', 'Cuti', 'Tidak Hadir', 'OFF'\)\)/
    );
    const approvalMigration = read('supabase/migrations/20261230_late_checkin_approval_and_off_status.sql');
    expect(approvalMigration).toContain('attendance_records_status_check');
    expect(SCHEMA).toContain('late_checkin_requests_requested_time_format');
    expect(SCHEMA).toContain('late_checkin_requests_reason_length');
    expect(SCHEMA).toMatch(/uq_late_checkin_requests_one_pending_per_day[\s\S]*?status = 'Menunggu'/);
  });
});

describe('penguatan validasi Izin Terlambat & konflik cuti (20261234)', () => {
  const migration = stripSqlComments(
    read('supabase/migrations/20261234_harden_late_request_validation.sql')
  );
  const functions = extractFunctionBlocks(migration);

  it('memuat precondition gagal-cepat weekend_end_time dan late_checkin_requests', () => {
    expect(migration).toContain('PRECONDITION_FAILED');
    expect(migration).toMatch(/information_schema\.columns[\s\S]*?weekend_end_time/);
    expect(migration).toMatch(/table_name = 'late_checkin_requests'/);
  });

  it('submit_late_checkin_request membatasi pengajuan s.d. jam selesai shift efektif', () => {
    const fn = functions.find((item) => item.name === 'submit_late_checkin_request');
    expect(fn).toBeTruthy();
    expect(fn.body).toContain('LATE_REQUEST_EXPIRED');
    expect(fn.body).toContain('v_effective_end');
    expect(fn.body).toContain('weekend_end_time');
    expect(fn.body).toContain('extract(isodow from v_today) in (6, 7)');
    expect(fn.body).toMatch(/v_minutes > v_end_min/);
    expect(fn.body).toMatch(/now\(\) at time zone 'Asia\/Makassar'/);
  });

  it('decide_late_checkin_request memvalidasi ulang kantor, pasangan shift, dan jam', () => {
    const fn = functions.find((item) => item.name === 'decide_late_checkin_request');
    expect(fn).toBeTruthy();
    expect(fn.body).toContain('LATE_REQUEST_INVALID');
    expect(fn.body).toMatch(/from public\.offices[\s\S]*?from public\.office_shifts/);
    expect(fn.body).toContain('requested_time !~');
    expect(fn.body).toContain('v_requested_min <= v_close_min or v_requested_min > v_end_min');
    expect(fn.body).toContain('v_office.name');
    expect(fn.body).toContain('v_shift.label');
    expect(fn.body).toMatch(/select \* into v_employee[\s\S]*?for update[\s\S]*?select \* into v_request[\s\S]*?for update/);
  });

  it('decide_leave_request memblokir approval bila ada check-in atau Izin Terlambat aktif', () => {
    const fn = functions.find((item) => item.name === 'decide_leave_request');
    expect(fn).toBeTruthy();
    expect(fn.body).toContain('ATTENDANCE_CONFLICT');
    expect(fn.body).toMatch(/from public\.attendance_records[\s\S]*?check_in_time is not null/);
    expect(fn.body).toMatch(/from public\.late_checkin_requests[\s\S]*?status = 'Menunggu'/);
    const approvalBranch = fn.body.slice(fn.body.indexOf("if v_decision = 'Disetujui'"));
    expect(approvalBranch).toContain('ATTENDANCE_CONFLICT');
    const rejectBranch = fn.body.slice(fn.body.indexOf('if v_decision = Disetujui and v_request.type'));
    expect(rejectBranch).not.toContain('ATTENDANCE_CONFLICT');
  });
});

describe('pengaturan jadwal shift & jendela kustom (20261235)', () => {
  const migration = stripSqlComments(
    read('supabase/migrations/20261235_custom_shift_windows.sql')
  );
  const functions = extractFunctionBlocks(migration);

  it('menambah kolom opsional, constraint, grant kolom anon, dan realtime', () => {
    for (const col of [
      'is_active',
      'checkin_open_time',
      'checkin_close_time',
      'checkout_open_time',
      'weekend_checkout_open_time',
      'checkout_close_time',
    ]) {
      expect(migration, col).toContain(col);
      expect(SCHEMA, col).toContain(col);
    }
    expect(migration).toContain('office_shifts_time_order_check');
    expect(migration).toContain('office_shifts_checkin_window_check');
    expect(migration).toContain('office_shifts_checkout_window_check');
    expect(migration).toMatch(/grant select\s*\([\s\S]*?checkout_close_time[\s\S]*?\)\s*on public\.office_shifts to anon/i);
    expect(migration).toMatch(/alter publication supabase_realtime add table public\.office_shifts/i);
    expect(SCHEMA).toMatch(/alter publication supabase_realtime add table public\.office_shifts/i);
  });

  it('submit_qr_attendance menghapus toleransi -20 menit, dukung SHIFT_INACTIVE & CHECKOUT_CLOSED', () => {
    const fn = functions.find((item) => item.name === 'submit_qr_attendance');
    expect(fn).toBeTruthy();
    expect(fn.body).not.toContain('v_end_min - 20');
    expect(fn.body).toContain('SHIFT_INACTIVE');
    expect(fn.body).toContain('CHECKOUT_CLOSED');
    expect(fn.body).toContain('weekend_checkout_open_time');
    expect(fn.body).toContain('checkout_open_time');
    expect(fn.body).toContain('checkout_close_time');
    expect(fn.body).toContain('checkin_open_time');
    expect(fn.body).toContain('checkin_close_time');
  });

  it('submit_late_checkin_request menolak shift nonaktif dan memakai jendela kustom', () => {
    const fn = functions.find((item) => item.name === 'submit_late_checkin_request');
    expect(fn).toBeTruthy();
    expect(fn.body).toContain('SHIFT_INACTIVE');
    expect(fn.body).toContain('checkin_open_time');
    expect(fn.body).toContain('checkin_close_time');
  });

  it('decide_late_checkin_request memakai checkin_close_time saat validasi ulang', () => {
    const fn = functions.find((item) => item.name === 'decide_late_checkin_request');
    expect(fn).toBeTruthy();
    expect(fn.body).toContain('checkin_close_time');
    expect(fn.body).not.toContain('SHIFT_INACTIVE');
  });
});

describe('jadwal resmi GSU & check-in buka -30 menit (20261236)', () => {
  const migration = stripSqlComments(
    read('supabase/migrations/20261236_update_gsu_shift_schedules_and_30m_checkin.sql')
  );
  const functions = extractFunctionBlocks(migration);

  it('submit_qr_attendance & submit_late_checkin_request membuka check-in -30 menit', () => {
    for (const name of ['submit_qr_attendance', 'submit_late_checkin_request']) {
      const fn = functions.find((item) => item.name === name);
      expect(fn, name).toBeTruthy();
      expect(fn.body, name).toContain('greatest(0, v_start_min - 30)');
      expect(fn.body, name).not.toContain('v_start_min - 10');
    }
  });

  it('seed seluruh kantor & Tanah Lot 2 checkout_open_time 18:40 sinkron di migrasi & schema', () => {
    const expectedSnippets = [
      "('tanah-lot-1', 'pagi', 'Pagi (08.00–15.30)', '08:00', '15:30'",
      "('tanah-lot-1', 'sore', 'Sore (11.30–19.00)', '11:30', '19:00'",
      "('tanah-lot-2', 'sore', 'Sore (11.00–19.00)', '11:00', '19:00'",
      "'18:40'",
      "('ks-square', 'sore', 'Sore (14.30–22.00)', '14:30', '22:00'",
      "('semat', 'sore', 'Sore (15.30–23.00)', '15:30', '23:00'",
      "('tanjung-benoa', 'sore', 'Sore (15.30–23.00)', '15:30', '23:00', '22:00'",
      "('tanjung-benoa', 'pagi-sore', 'Pagi dan Sore (08.00–23.00)', '08:00', '23:00', '22:00'",
    ];
    for (const snippet of expectedSnippets) {
      expect(migration, snippet).toContain(snippet);
      expect(SCHEMA, snippet).toContain(snippet);
    }
  });
});

describe('fitur OFF (Libur) mandiri karyawan (20261237)', () => {
  const migration = stripSqlComments(
    read('supabase/migrations/20261237_employee_self_off.sql')
  );
  const functions = extractFunctionBlocks(migration);

  it('menambah source self-off pada constraint dan melewati audit self-off', () => {
    expect(migration).toMatch(/check\s*\(source in \('manual', 'qr-absen', 'self-off'\)\)/i);
    expect(SCHEMA_SQL).toMatch(/check\s*\(source in \('manual', 'qr-absen', 'self-off'\)\)/i);
    const auditFromMigration = functions.find((fn) => fn.name === 'log_attendance_audit');
    const auditFromSchema = SCHEMA_FUNCTIONS.find((fn) => fn.name === 'log_attendance_audit');
    expect(auditFromMigration).toBeTruthy();
    expect(auditFromSchema).toBeTruthy();
    expect(auditFromMigration.body).toContain("in ('qr-absen', 'self-off')");
    expect(auditFromSchema.body).toContain("in ('qr-absen', 'self-off')");
  });

  it('set_self_off_day & cancel_self_off_day sinkron di migrasi & schema dengan invarian keamanan', () => {
    for (const name of ['set_self_off_day', 'cancel_self_off_day']) {
      const fromMigration = functions.find((fn) => fn.name === name);
      const fromSchema = SCHEMA_FUNCTIONS.find((fn) => fn.name === name);
      expect(fromMigration, name).toBeTruthy();
      expect(fromSchema, name).toBeTruthy();
      expect(fromSchema.body.replace(/\s+/g, ' ').trim(), name).toBe(
        fromMigration.body.replace(/\s+/g, ' ').trim()
      );
      expect(fromMigration.body, name).toMatch(/security definer/i);
      expect(fromMigration.body, name).toMatch(/set search_path\s*=\s*''/i);
      expect(fromMigration.body, name).toContain('private.current_employee_id()');
      expect(fromMigration.body, name).toContain(
        "set_config('app.attendance_mutation_source', 'self-off', true)"
      );
      expect(migration, name).toMatch(
        new RegExp(`revoke all on function public\\.${name}\\(date\\) from public, anon`, 'i')
      );
      expect(migration, name).toMatch(
        new RegExp(`grant execute on function public\\.${name}\\(date\\) to authenticated`, 'i')
      );
    }

    const setFn = functions.find((fn) => fn.name === 'set_self_off_day');
    expect(setFn.body).toContain('OFF_CONFLICT');
    expect(setFn.body).toContain('LEAVE_OVERLAP');
    expect(setFn.body).toContain('OFF_DATE_INVALID');

    const cancelFn = functions.find((fn) => fn.name === 'cancel_self_off_day');
    expect(cancelFn.body).toContain('OFF_NOT_FOUND');
    expect(cancelFn.body).toContain('OFF_CANCEL_FORBIDDEN');
    expect(cancelFn.body).toContain("v_existing.status <> 'OFF' or v_existing.source <> 'self-off'");
  });
});

describe('Edge Functions, header HTTP, dan hygiene repo', () => {
  it('config.toml mewajibkan verify_jwt untuk kedua Edge Function', () => {
    const config = read('supabase/config.toml');
    expect(config).toMatch(/\[functions\.create-employee-account\][\s\S]*?verify_jwt\s*=\s*true/);
    expect(config).toMatch(/\[functions\.change-own-password\][\s\S]*?verify_jwt\s*=\s*true/);
  });

  it('Edge Functions memakai allowlist CORS (bukan wildcard) dan Vary: Origin', () => {
    for (const file of [
      'supabase/functions/create-employee-account/index.ts',
      'supabase/functions/change-own-password/index.ts',
    ]) {
      const source = read(file);
      expect(source, file).not.toMatch(/Access-Control-Allow-Origin['"]?\s*[:=]\s*['"]\*/);
      expect(source, file).toContain('Vary:');
      expect(source, file).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}/);
      expect(source, file).toContain('SUPABASE_SERVICE_ROLE_KEY');
    }
  });

  it('create-employee-account menolak non-manager; change-own-password mengunci token sekali pakai', () => {
    const createFn = read('supabase/functions/create-employee-account/index.ts');
    expect(createFn).toContain("callerProfile?.role !== 'manager'");
    expect(createFn).toContain('403');

    const changeFn = read('supabase/functions/change-own-password/index.ts');
    expect(changeFn).toMatch(/\.eq\('status', 'Disetujui'\)/);
    expect(changeFn).toMatch(/\.is\('used_at', null\)/);
    expect(changeFn).toMatch(/\.gt\('expires_at', nowIso\)/);
    expect(changeFn).toContain('409');
  });

  it('kedua Edge Function TypeScript dapat di-parse esbuild tanpa error sintaks', async () => {
    for (const file of [
      'supabase/functions/create-employee-account/index.ts',
      'supabase/functions/change-own-password/index.ts',
    ]) {
      const output = await transform(read(file), {
        loader: 'ts',
        format: 'esm',
        target: 'es2022',
      });
      expect(output.code.length, file).toBeGreaterThan(1000);
      expect(output.warnings, file).toEqual([]);
    }
  });

  it('vercel.json memuat header keamanan wajib, CSP enforcing, cache invalidation, dan SPA rewrite', () => {
    const vercel = JSON.parse(read('vercel.json'));
    const headers = Object.fromEntries(
      vercel.headers.flatMap((entry) => entry.headers.map((h) => [h.key, h.value]))
    );
    const cacheFor = (source) =>
      vercel.headers
        .find((entry) => entry.source === source)
        ?.headers.find((header) => header.key === 'Cache-Control')?.value || '';
    expect(vercel.rewrites).toEqual([{ source: '/(.*)', destination: '/index.html' }]);
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Strict-Transport-Security']).toMatch(/max-age=63072000/);
    expect(headers['Permissions-Policy']).toContain('geolocation=(self)');
    expect(headers['Permissions-Policy']).toContain('camera=()');
    expect(headers['Permissions-Policy']).toContain('microphone=()');
    const csp = headers['Content-Security-Policy'];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('https://*.supabase.co');
    expect(csp).toContain('wss://*.supabase.co');
    expect(csp).not.toContain('unsafe-eval');
    expect(cacheFor('/assets/(.*)')).toContain('immutable');
    for (const source of ['/', '/index.html', '/absen']) {
      expect(cacheFor(source), source).toContain('no-cache');
      expect(cacheFor(source), source).toContain('no-store');
      expect(cacheFor(source), source).toContain('must-revalidate');
    }
    expect(cacheFor('/manifest.webmanifest')).toContain('no-cache');
  });

  it('.gitignore mengabaikan artefak lokal, env, dist, dan kunci', () => {
    const gitignore = read('.gitignore').replace(/^\uFEFF/, '');
    for (const expected of ['node_modules/', 'dist/', '.env', '.env.*', '!.env.example', '_marathon/', '*.pem', '*.key', '.vercel/']) {
      expect(gitignore.split(/\r?\n/), expected).toContain(expected);
    }
  });

  it('keputusan arsitektur konsisten: tanpa kamera/QR scanner, tanpa Service Worker, Device Binding nonaktif', () => {
    const collectSource = (dir) => {
      let text = '';
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) text += collectSource(full);
        else if (
          /\.(js|jsx|html)$/.test(entry.name) &&
          !entry.name.endsWith('.test.js') &&
          !entry.name.endsWith('.test.jsx')
        ) {
          text += fs.readFileSync(full, 'utf8');
        }
      }
      return text;
    };
    const appSource = collectSource(path.join(ROOT, 'src')) + read('index.html');
    expect(appSource).not.toMatch(/getUserMedia|BarcodeDetector|new\s+MediaStream/);
    expect(appSource).not.toMatch(/serviceWorker\.register|navigator\.serviceWorker/);
    const deviceUtils = read('src/features/absen/deviceUtils.js');
    expect(deviceUtils).toMatch(/DEVICE_BINDING_ENABLED\s*=\s*false/);
    expect(MIGRATIONS).toContain('20261226_temporarily_disable_device_binding.sql');
  });

  it('tidak ada file env/rahasia yang terlacak git dan tidak ada ID proyek internal di file terlacak', () => {
    // Sengaja tanpa try/catch: kegagalan git harus menggagalkan test, bukan lolos diam-diam.
    const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' })
      .split(/\r?\n/)
      .filter(Boolean);
    expect(tracked.length).toBeGreaterThan(20);
    for (const file of tracked) {
      expect(file).not.toMatch(/(^|\/)\.env$/);
      expect(file).not.toMatch(/(^|\/)\.env\.(local|production|preview|development)$/);
      expect(file).not.toMatch(/\.(pem|key)$/i);
    }

    const publicDocs = [
      'README.md',
      'AGENTS.md',
      ...fs
        .readdirSync(path.join(ROOT, 'docs'))
        .filter((name) => name.endsWith('.md'))
        .map((name) => `docs/${name}`),
    ];
    const checklist = read('docs/CHECKLIST_MAINTENANCE.md');
    expect(checklist).toContain('<SUPABASE_PROJECT_REF>');
    expect(checklist).toContain('<ORG_SLUG>');
    for (const file of publicDocs) {
      const content = fs.existsSync(path.join(ROOT, file)) ? read(file) : '';
      // ID proyek/org Supabase berupa 20 huruf kecil; jangan pernah ditulis literal di repo.
      expect(content, file).not.toMatch(/[a-z]{20}/);
      expect(content, file).not.toMatch(/https:\/\/[a-z]{20}\.supabase\.co/);
      expect(content, file).not.toMatch(/supabase\.com\/dashboard\/org\/[a-z]{20}/);
    }

    const scanFiles = tracked.filter(
      (file) =>
        /\.(md|js|jsx|ts|tsx|json|html|sql|toml)$/.test(file) &&
        file !== 'package-lock.json' &&
        file !== 'src/services/securityAudit.test.js'
    );
    for (const file of scanFiles) {
      const full = path.join(ROOT, file);
      if (!fs.existsSync(full)) continue;
      const content = fs.readFileSync(full, 'utf8');
      expect(content, file).not.toMatch(/https:\/\/[a-z]{20}\.supabase\.co/);
      expect(content, file).not.toMatch(/supabase\.com\/dashboard\/org\/[a-z]{20}/);
      expect(content, file).not.toMatch(/eyJ[A-Za-z0-9_-]{16,}\.eyJ[A-Za-z0-9_-]{16,}/);
    }
    expect(fs.existsSync(path.join(ROOT, 'docs/PRELAUNCH_AUDIT.md'))).toBe(false);
  });
});
