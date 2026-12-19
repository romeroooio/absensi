-- Migrasi: Anti-Fraud Fase 1 — silent telemetry, anomaly flags & HR audit trail
-- - Kolom telemetri check-in/check-out pada attendance_records (flag-only: TIDAK
--   PERNAH memblokir check-in/check-out; hanya menandai untuk tinjauan HR).
-- - submit_qr_attendance diperluas dari versi 20261227 tanpa mengubah guard manual
--   HR (NON_ATTENDANCE_RECORD_EXISTS / MANUAL_RECORD_EXISTS), PERTAHANKAN kebijakan
--   20261222-20261227: geofence fail-open bila kantor belum diatur, jendela shift
--   -10/+60 menit, grace terlambat 30 menit, check-out -20 menit, WITA server,
--   Haversine 6371000, placeholder %, dan Device Binding tetap NONAKTIF.
-- - attendance_audit_logs append-only: hanya trigger SECURITY DEFINER yang menulis;
--   RLS SELECT hanya untuk Manajer/HR (private.is_manager()).
-- Aman dijalankan di DB produksi berisi data: idempoten (ADD COLUMN IF NOT EXISTS,
-- CREATE INDEX/TABLE IF NOT EXISTS), record historis tidak diubah kecuali flag
-- SHARED_DEVICE_SAME_DAY yang ditambahkan pada baris hari yang sama bila perangkat
-- yang sama dipakai karyawan lain (retroaktif, tanpa duplikat).

-- 1. Kolom telemetri pada attendance_records.
alter table public.attendance_records
  add column if not exists check_in_device_id text,
  add column if not exists check_in_lat double precision,
  add column if not exists check_in_lng double precision,
  add column if not exists check_in_accuracy double precision,
  add column if not exists check_in_distance_meters integer,
  add column if not exists check_out_lat double precision,
  add column if not exists check_out_lng double precision,
  add column if not exists check_out_accuracy double precision,
  add column if not exists check_out_distance_meters integer,
  add column if not exists fraud_flags text[] not null default '{}';

-- Partial index: deteksi cepat perangkat sama di hari yang sama (query Fase 1
-- selalu memfilter attendance_date = hari ini dan check_in_device_id = perangkat).
create index if not exists idx_attendance_records_same_day_device
  on public.attendance_records (attendance_date, check_in_device_id)
  where check_in_device_id is not null;

-- 2. submit_qr_attendance: sama persis dengan 20261227, ditambah telemetri & flag.
create or replace function public.submit_qr_attendance(
  p_office_id text,
  p_shift_code text,
  p_action text,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_meters double precision,
  p_device_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_emp_id uuid;
  v_employee public.employees%rowtype;
  v_office public.offices%rowtype;
  v_shift public.office_shifts%rowtype;
  v_existing public.attendance_records%rowtype;
  v_record public.attendance_records%rowtype;
  v_action text;
  v_office_id text;
  v_shift_code text;
  v_now timestamp;
  v_today date;
  v_hhmm text;
  v_minutes integer;
  v_start_min integer;
  v_open_min integer;
  v_close_min integer;
  v_end_min integer;
  v_unlock_min integer;
  v_open_time text;
  v_close_time text;
  v_status text;
  v_dlat double precision;
  v_dlon double precision;
  v_a double precision;
  v_distance double precision;
  v_device_id text;
  v_flags text[];
  v_gps_configured boolean := false;
  v_distance_m integer;
begin
  v_emp_id := private.current_employee_id();
  if v_emp_id is null then
    raise exception 'NO_EMPLOYEE: Akun ini belum terhubung ke profil karyawan.';
  end if;

  v_action := lower(btrim(coalesce(p_action, '')));
  if v_action not in ('check_in', 'check_out') then
    raise exception 'ACTION_INVALID: Aksi absensi tidak valid.';
  end if;

  -- Tandai transaksi ini sebagai mutasi QR agar trigger audit Fase 1 melewatkannya
  -- (hanya mutasi manual HR yang dicatat). Transaction-local: hilang di akhir transaksi.
  perform set_config('app.attendance_mutation_source', 'qr-absen', true);

  v_office_id := nullif(btrim(coalesce(p_office_id, '')), '');
  if v_office_id is null then
    raise exception 'OFFICE_INVALID: Kantor tidak valid.';
  end if;

  v_shift_code := nullif(btrim(coalesce(p_shift_code, '')), '');

  -- Telemetri silent (Fase 1): device_id dicatat apa adanya (trim), tidak dipakai
  -- untuk memblokir — Device Binding tetap nonaktif seperti 20261226/20261227.
  v_device_id := nullif(btrim(coalesce(p_device_id, '')), '');
  v_flags := '{}'::text[];

  -- Kunci baris karyawan agar check-in/check-out berurutan atomik.
  select * into v_employee
  from public.employees
  where id = v_emp_id
  for update;

  if not found then
    raise exception 'NO_EMPLOYEE: Profil karyawan tidak ditemukan.';
  end if;

  -- Keamanan Lapis 2 (Device Binding) dinonaktifkan sementara untuk operasional.

  select * into v_office
  from public.offices
  where id = v_office_id;
  if not found then
    raise exception 'OFFICE_INVALID: Kantor tidak ditemukan.';
  end if;

  -- Geofence opsional: bila koordinat & radius kantor sudah diisi HR, validasi GPS dan radius wajib lulus.
  -- Bila koordinat kantor belum diatur, check-in & check-out QR tetap diperbolehkan.
  if v_office.latitude is not null
     and v_office.longitude is not null
     and v_office.radius_meters is not null
     and v_office.radius_meters > 0 then
    v_gps_configured := true;

    if p_accuracy_meters is null
       or p_accuracy_meters <= 0
       or p_accuracy_meters > 150 then
      raise exception 'GPS_ACCURACY_TOO_LOW: Akurasi GPS terlalu rendah atau tidak tersedia. Aktifkan lokasi GPS yang akurat lalu coba lagi.';
    end if;

    if p_latitude is null
       or p_longitude is null
       or p_latitude < -90
       or p_latitude > 90
       or p_longitude < -180
       or p_longitude > 180 then
      raise exception 'GPS_INVALID: Koordinat lokasi GPS tidak valid.';
    end if;

    v_dlat := radians(p_latitude - v_office.latitude);
    v_dlon := radians(p_longitude - v_office.longitude);
    v_a := power(sin(v_dlat / 2), 2)
      + cos(radians(v_office.latitude)) * cos(radians(p_latitude))
      * power(sin(v_dlon / 2), 2);
    v_a := greatest(0, least(1, v_a));
    v_distance := 6371000 * 2 * atan2(sqrt(v_a), sqrt(1 - v_a));
    v_distance_m := round(v_distance::numeric)::integer;

    if v_distance > v_office.radius_meters then
      raise exception 'OUTSIDE_GEOFENCE: Lokasi Anda berada di luar radius % (jarak terdeteksi % m, batas maksimal % m).',
        v_office.name, round(v_distance::numeric), v_office.radius_meters;
    end if;
  end if;

  -- Waktu resmi server dalam WITA (Asia/Makassar).
  v_now := now() at time zone 'Asia/Makassar';
  v_today := v_now::date;
  v_hhmm := to_char(v_now, 'HH24:MI');
  v_minutes := extract(hour from v_now)::integer * 60 + extract(minute from v_now)::integer;

  if v_action = 'check_in' then
    if v_shift_code is null then
      raise exception 'SHIFT_INVALID: Pilih shift terlebih dahulu.';
    end if;

    select * into v_shift
    from public.office_shifts
    where office_id = v_office_id
      and shift_code = v_shift_code;
    if not found then
      raise exception 'SHIFT_INVALID: Shift tidak tersedia untuk kantor ini.';
    end if;

    v_start_min := extract(hour from v_shift.start_time)::integer * 60
      + extract(minute from v_shift.start_time)::integer;
    v_open_min := greatest(0, v_start_min - 10);
    v_close_min := least(1439, v_start_min + 60);
    v_open_time := to_char(make_time(v_open_min / 60, v_open_min % 60, 0), 'HH24:MI');
    v_close_time := to_char(make_time(v_close_min / 60, v_close_min % 60, 0), 'HH24:MI');

    if v_minutes < v_open_min then
      raise exception 'CHECKIN_NOT_OPEN: Waktu check-in shift ini belum dibuka (dibuka pukul %).',
        v_open_time;
    end if;
    if v_minutes > v_close_min then
      raise exception 'CHECKIN_CLOSED: Batas waktu check-in shift ini sudah tutup pukul %.',
        v_close_time;
    end if;

    select * into v_existing
    from public.attendance_records
    where employee_id = v_emp_id
      and attendance_date = v_today
    for update;

    -- F10: jangan timpa record manual HR. Status non-kehadiran ditolak lebih dulu agar
    -- record Izin/Sakit/Cuti/Tidak Hadir (termasuk data lama yang terlanjur punya
    -- check_in_time) tidak tertimpa INSERT ... ON CONFLICT di bawah.
    if found
       and v_existing.source = 'manual'
       and v_existing.status in ('Izin', 'Sakit', 'Cuti', 'Tidak Hadir') then
      raise exception 'NON_ATTENDANCE_RECORD_EXISTS: Absensi hari ini sudah dicatat HR sebagai %. Check-in QR tidak dapat dilakukan; hubungi Manajer/HR bila perlu perubahan.',
        v_existing.status;
    end if;

    if found and v_existing.check_in_time is not null then
      raise exception 'ALREADY_CHECKED_IN: Anda sudah melakukan check-in hari ini di %.',
        coalesce(nullif(v_existing.office_name, ''), nullif(v_existing.office_id, ''), 'kantor');
    end if;

    if found and v_existing.source = 'manual' then
      raise exception 'MANUAL_RECORD_EXISTS: Absensi hari ini sudah dicatat manual oleh HR (%). Check-in QR tidak dapat menimpanya; hubungi Manajer/HR bila perlu perubahan.',
        v_existing.status;
    end if;

    v_status := case when v_minutes > (v_start_min + 30) then 'Terlambat' else 'Hadir' end;

    -- Flag Fase 1 (flag-only, tidak pernah memblokir check-in):
    -- kantor tanpa GPS terkonfigurasi, atau perangkat yang sama sudah dipakai
    -- karyawan lain untuk check-in hari yang sama.
    if not v_gps_configured then
      v_flags := array_append(v_flags, 'NO_GPS_VERIFICATION');
    end if;

    if v_device_id is not null and exists (
      select 1
      from public.attendance_records as other
      where other.check_in_device_id = v_device_id
        and other.attendance_date = v_today
        and other.employee_id <> v_emp_id
    ) then
      v_flags := array_append(v_flags, 'SHARED_DEVICE_SAME_DAY');
    end if;

    insert into public.attendance_records (
      employee_id,
      employee_name,
      attendance_date,
      status,
      check_in_time,
      check_out_time,
      office_id,
      office_name,
      shift_code,
      shift_label,
      source,
      note,
      check_in_device_id,
      check_in_lat,
      check_in_lng,
      check_in_accuracy,
      check_in_distance_meters,
      fraud_flags
    ) values (
      v_emp_id,
      v_employee.name,
      v_today,
      v_status,
      v_hhmm,
      null,
      v_office_id,
      v_office.name,
      v_shift.shift_code,
      v_shift.label,
      'qr-absen',
      '',
      v_device_id,
      p_latitude,
      p_longitude,
      p_accuracy_meters,
      v_distance_m,
      v_flags
    )
    on conflict (employee_id, attendance_date) do update
    set
      employee_name = excluded.employee_name,
      status = excluded.status,
      check_in_time = excluded.check_in_time,
      check_out_time = null,
      office_id = excluded.office_id,
      office_name = excluded.office_name,
      shift_code = excluded.shift_code,
      shift_label = excluded.shift_label,
      source = 'qr-absen',
      note = '',
      check_in_device_id = excluded.check_in_device_id,
      check_in_lat = excluded.check_in_lat,
      check_in_lng = excluded.check_in_lng,
      check_in_accuracy = excluded.check_in_accuracy,
      check_in_distance_meters = excluded.check_in_distance_meters,
      check_out_lat = null,
      check_out_lng = null,
      check_out_accuracy = null,
      check_out_distance_meters = null,
      fraud_flags = excluded.fraud_flags,
      updated_at = now()
    returning * into v_record;

    -- Retroaktif: tandai juga akun pertama yang memakai perangkat yang sama
    -- hari ini (tanpa duplikat) agar HR melihat kedua akun yang terlibat.
    if 'SHARED_DEVICE_SAME_DAY' = any (v_flags) then
      update public.attendance_records as other
      set fraud_flags = array_append(other.fraud_flags, 'SHARED_DEVICE_SAME_DAY'),
          updated_at = now()
      where other.attendance_date = v_today
        and other.check_in_device_id = v_device_id
        and other.employee_id <> v_emp_id
        and not ('SHARED_DEVICE_SAME_DAY' = any (other.fraud_flags));
    end if;

  else
    select * into v_existing
    from public.attendance_records
    where employee_id = v_emp_id
      and attendance_date = v_today
    for update;

    -- F10: record manual non-kehadiran (termasuk data lama yang terlanjur punya
    -- check_in_time fiktif) tidak boleh di-check-out lewat QR.
    if found
       and v_existing.source = 'manual'
       and v_existing.status in ('Izin', 'Sakit', 'Cuti', 'Tidak Hadir') then
      raise exception 'NON_ATTENDANCE_RECORD_EXISTS: Absensi hari ini sudah dicatat HR sebagai %. Check-out QR tidak dapat dilakukan; hubungi Manajer/HR bila perlu perubahan.',
        v_existing.status;
    end if;

    if not found or v_existing.check_in_time is null then
      raise exception 'CHECKIN_NOT_FOUND: Data check-in hari ini tidak ditemukan.';
    end if;

    if v_existing.check_out_time is not null then
      raise exception 'ALREADY_CHECKED_OUT: Check-out hari ini sudah tercatat sebelumnya.';
    end if;

    if v_existing.office_id is distinct from v_office_id then
      raise exception 'OFFICE_MISMATCH: Anda sudah check-in hari ini di %. Check-out tidak dapat dilakukan dari kantor %.',
        coalesce(nullif(v_existing.office_name, ''), nullif(v_existing.office_id, ''), 'kantor lain'),
        v_office.name;
    end if;

    v_shift_code := nullif(btrim(coalesce(v_existing.shift_code, '')), '');
    if v_shift_code is null then
      raise exception 'SHIFT_INVALID: Jadwal shift untuk data check-in ini tidak ditemukan.';
    end if;

    select * into v_shift
    from public.office_shifts
    where office_id = v_existing.office_id
      and shift_code = v_shift_code;
    if not found then
      raise exception 'SHIFT_INVALID: Jadwal shift untuk data check-in ini tidak ditemukan.';
    end if;

    v_end_min := extract(hour from v_shift.end_time)::integer * 60
      + extract(minute from v_shift.end_time)::integer;
    v_unlock_min := greatest(0, v_end_min - 20);

    if v_minutes < v_unlock_min then
      raise exception 'CHECKOUT_LOCKED: Check-out baru tersedia pukul %.',
        to_char(make_time(v_unlock_min / 60, v_unlock_min % 60, 0), 'HH24:MI');
    end if;

    -- Flag Fase 1 (flag-only): koordinat check-out persis sama dengan check-in
    -- adalah signature klasik Fake GPS statis.
    v_flags := coalesce(v_existing.fraud_flags, '{}');
    if v_existing.check_in_lat is not null
       and v_existing.check_in_lng is not null
       and p_latitude is not null
       and p_longitude is not null
       and v_existing.check_in_lat = p_latitude
       and v_existing.check_in_lng = p_longitude
       and not ('IDENTICAL_COORDS' = any (v_flags)) then
      v_flags := array_append(v_flags, 'IDENTICAL_COORDS');
    end if;

    update public.attendance_records
    set check_out_time = v_hhmm,
        check_out_lat = p_latitude,
        check_out_lng = p_longitude,
        check_out_accuracy = p_accuracy_meters,
        check_out_distance_meters = v_distance_m,
        fraud_flags = v_flags,
        updated_at = now()
    where id = v_existing.id
    returning * into v_record;
  end if;

  return to_jsonb(v_record);
end;
$$;

revoke all on function public.submit_qr_attendance(text, text, text, double precision, double precision, double precision, text) from public, anon;
grant execute on function public.submit_qr_attendance(text, text, text, double precision, double precision, double precision, text) to authenticated;

-- 3. Append-only HR audit log untuk attendance_records.
-- Sengaja tanpa FK: jejak audit harus tetap utuh meski record/karyawan terhapus.
create table if not exists public.attendance_audit_logs (
  id uuid primary key default gen_random_uuid(),
  attendance_record_id uuid,
  employee_id uuid,
  attendance_date date,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  actor_user_id uuid,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_attendance_audit_logs_created_at
  on public.attendance_audit_logs (created_at desc);
create index if not exists idx_attendance_audit_logs_employee_date
  on public.attendance_audit_logs (employee_id, attendance_date);

alter table public.attendance_audit_logs enable row level security;

drop policy if exists "attendance_audit_logs_manager_select" on public.attendance_audit_logs;
create policy "attendance_audit_logs_manager_select"
  on public.attendance_audit_logs for select
  to authenticated
  using (private.is_manager());

-- Tidak ada policy INSERT/UPDATE/DELETE untuk authenticated/anon: tabel ini hanya
-- ditulis oleh trigger SECURITY DEFINER di bawah (berjalan sebagai owner).
revoke all on public.attendance_audit_logs from anon;
revoke insert, update, delete on public.attendance_audit_logs from authenticated;
grant select on public.attendance_audit_logs to authenticated;

create or replace function public.log_attendance_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
begin
  -- Mutasi QR di dalam submit_qr_attendance membawa penanda transaksi ini dan
  -- dilewati; setiap INSERT/UPDATE/DELETE langsung di luar RPC itu (termasuk
  -- edit manual HR atas baris qr-absen) selalu dicatat di tabel audit.
  if coalesce(current_setting('app.attendance_mutation_source', true), '') = 'qr-absen' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  v_actor := auth.uid();

  if tg_op = 'DELETE' then
    insert into public.attendance_audit_logs (
      attendance_record_id, employee_id, attendance_date, action, actor_user_id, old_data, new_data
    ) values (
      old.id, old.employee_id, old.attendance_date, 'DELETE', v_actor, to_jsonb(old), null
    );
    return old;
  end if;

  if tg_op = 'INSERT' then
    insert into public.attendance_audit_logs (
      attendance_record_id, employee_id, attendance_date, action, actor_user_id, old_data, new_data
    ) values (
      new.id, new.employee_id, new.attendance_date, 'INSERT', v_actor, null, to_jsonb(new)
    );
  elsif tg_op = 'UPDATE' then
    insert into public.attendance_audit_logs (
      attendance_record_id, employee_id, attendance_date, action, actor_user_id, old_data, new_data
    ) values (
      new.id, new.employee_id, new.attendance_date, 'UPDATE', v_actor, to_jsonb(old), to_jsonb(new)
    );
  end if;

  return new;
end;
$$;

revoke all on function public.log_attendance_audit() from public, anon, authenticated;

drop trigger if exists trg_attendance_records_audit_log on public.attendance_records;
create trigger trg_attendance_records_audit_log
  after insert or update or delete on public.attendance_records
  for each row
  execute function public.log_attendance_audit();
