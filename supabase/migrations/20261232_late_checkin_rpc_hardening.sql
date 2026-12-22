-- Migrasi A (Backward-Compatible Hardening): hardening RPC Izin Terlambat + guard cuti disetujui
-- pada check-in QR. JALANKAN SETELAH 20261231_tanjung_benoa_weekend_end_time.sql terkonfirmasi
-- terpasang di Supabase Production, dan SEBELUM frontend PR #9 di-merge: policy insert/update/delete
-- langsung pada late_checkin_requests masih dibuka sampai migrasi 20261233 dijalankan.
-- - decide_late_checkin_request:
--   * kunci baris public.employees FOR UPDATE lebih dulu (urutan lock sama dengan
--     submit_qr_attendance: employees -> late_checkin_requests -> attendance_records ->
--     leave_requests) agar approval tidak balapan dengan check-in/check-out QR.
--   * cek tanggal masa depan hanya saat p_decision = 'Disetujui'; HR tetap dapat menolak
--     baris Menunggu yang malformed/bertanggal masa depan untuk membersihkan antrean.
--   * tolak approval bila sudah ada check-in, catatan manual non-kehadiran (Izin, Sakit, Cuti,
--     Tidak Hadir, OFF), catatan manual non-'Terlambat', atau pengajuan leave_requests aktif
--     (Menunggu/Disetujui) yang tumpang tindih.
-- - submit_late_checkin_request(p_office_id, p_shift_code, p_reason):
--   * RPC baru server-authoritative; seluruh field (employee_id, user_id, employee_name,
--     division, office_name, shift_label, attendance_date, requested_time) diturunkan dari DB
--     + waktu WITA (Asia/Makassar), bukan dari client.
--   * mengunci baris employees FOR UPDATE di awal; idempoten mengembalikan pengajuan Menunggu
--     yang sudah ada untuk (employee_id, attendance_date).
--   * jendela check-in persis sama dengan submit_qr_attendance & shiftConfig.js:
--     buka -10 menit, tutup +30 menit setelah jam mulai (CHECKIN_NOT_OPEN / LATE_REQUEST_NOT_ALLOWED).
--   * menolak bila sudah check-in, catatan manual non-kehadiran / manual non-Terlambat, atau
--     ada leave_requests aktif yang tumpang tindih (LEAVE_OVERLAP).
-- - submit_qr_attendance: definisi 20261231_tanjung_benoa_weekend_end_time (seluruh logika
--   weekend_end_time dipertahankan utuh) + guard cuti/izin Disetujui pada check-in
--   + toleransi office_id NULL pada baris manual lama saat check-out (memakai kantor QR).
-- - Constraint data late_checkin_requests ditambahkan NOT VALID agar rollout produksi aman
--   (baris lama tidak divalidasi ulang; baris baru wajib sesuai).
-- Idempoten: create or replace function, drop/add constraint via cek pg_constraint.

-- ============================================================================
-- 1. decide_late_checkin_request: urutan lock employees -> requests -> attendance -> leave,
--    cek tanggal masa depan hanya saat approval, guard record HR & cuti aktif.
-- ============================================================================
create or replace function public.decide_late_checkin_request(
  p_request_id uuid,
  p_decision text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request public.late_checkin_requests%rowtype;
  v_updated public.late_checkin_requests%rowtype;
  v_existing public.attendance_records%rowtype;
  v_record public.attendance_records%rowtype;
  v_employee public.employees%rowtype;
  v_emp_id uuid;
  v_emp_name text;
  v_today date;
  v_leave_type text;
begin
  if not private.is_manager() then
    raise exception 'FORBIDDEN: Hanya Manajer/HR yang dapat memutuskan pengajuan izin terlambat.';
  end if;

  if p_decision is null or p_decision not in ('Disetujui', 'Ditolak') then
    raise exception 'DECISION_INVALID: Keputusan harus Disetujui atau Ditolak.';
  end if;

  -- Kunci baris karyawan lebih dulu (urutan lock sama dengan submit_qr_attendance:
  -- employees -> late_checkin_requests -> attendance_records -> leave_requests) agar
  -- approval tidak balapan dengan check-in/check-out QR pada tanggal yang sama.
  select employee_id into v_emp_id
  from public.late_checkin_requests
  where id = p_request_id;

  if v_emp_id is null then
    raise exception 'REQUEST_NOT_FOUND: Pengajuan izin terlambat tidak ditemukan.';
  end if;

  select * into v_employee
  from public.employees
  where id = v_emp_id
  for update;

  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND: Data karyawan pengaju tidak ditemukan.';
  end if;

  select * into v_request
  from public.late_checkin_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'REQUEST_NOT_FOUND: Pengajuan izin terlambat tidak ditemukan.';
  end if;

  if v_request.status <> 'Menunggu' then
    raise exception 'REQUEST_ALREADY_DECIDED: Pengajuan izin terlambat ini sudah diputuskan sebelumnya.';
  end if;

  if p_decision = 'Disetujui' then
    -- Cek tanggal masa depan hanya untuk approval; HR tetap dapat menolak baris Menunggu
    -- yang malformed/bertanggal masa depan agar antrean bisa dibersihkan.
    v_today := (now() at time zone 'Asia/Makassar')::date;
    if v_request.attendance_date > v_today then
      raise exception 'ATTENDANCE_DATE_FUTURE: Pengajuan izin terlambat untuk tanggal yang akan datang tidak dapat disetujui.';
    end if;

    v_emp_name := coalesce(nullif(btrim(coalesce(v_employee.name, '')), ''), v_request.employee_name);

    select * into v_existing
    from public.attendance_records
    where employee_id = v_request.employee_id
      and attendance_date = v_request.attendance_date
    for update;

    if found and v_existing.check_in_time is not null then
      raise exception 'ALREADY_CHECKED_IN: Karyawan sudah memiliki catatan check-in pada tanggal tersebut.';
    end if;

    if found
       and v_existing.source = 'manual'
       and v_existing.status in ('Izin', 'Sakit', 'Cuti', 'Tidak Hadir', 'OFF') then
      raise exception 'NON_ATTENDANCE_RECORD_EXISTS: Absensi tanggal tersebut sudah dicatat HR sebagai %. Izin terlambat tidak dapat disetujui.',
        v_existing.status;
    end if;

    if found and v_existing.source = 'manual' and v_existing.status <> 'Terlambat' then
      raise exception 'MANUAL_RECORD_EXISTS: Absensi tanggal tersebut sudah dicatat manual oleh HR (%). Izin terlambat tidak dapat disetujui.',
        v_existing.status;
    end if;

    select type into v_leave_type
    from public.leave_requests
    where employee_id = v_request.employee_id
      and status in ('Menunggu', 'Disetujui')
      and v_request.attendance_date between start_date and end_date
    order by created_at desc
    limit 1;

    if found then
      raise exception 'LEAVE_OVERLAP: Karyawan memiliki pengajuan % yang masih aktif pada tanggal tersebut. Izin terlambat tidak dapat disetujui.',
        v_leave_type;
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
      note
    ) values (
      v_request.employee_id,
      v_emp_name,
      v_request.attendance_date,
      'Terlambat',
      v_request.requested_time,
      null,
      v_request.office_id,
      v_request.office_name,
      v_request.shift_code,
      v_request.shift_label,
      'manual',
      'Izin terlambat disetujui HR: ' || left(btrim(coalesce(v_request.reason, '')), 180)
    )
    on conflict (employee_id, attendance_date) do update
    set
      employee_name = excluded.employee_name,
      status = 'Terlambat',
      check_in_time = excluded.check_in_time,
      check_out_time = null,
      office_id = excluded.office_id,
      office_name = excluded.office_name,
      shift_code = excluded.shift_code,
      shift_label = excluded.shift_label,
      source = 'manual',
      note = excluded.note,
      updated_at = now()
    returning * into v_record;
  end if;

  update public.late_checkin_requests
  set
    status = p_decision,
    decision_note = coalesce(p_note, ''),
    decided_by = auth.uid(),
    decided_at = now()
  where id = p_request_id
  returning * into v_updated;

  return jsonb_build_object(
    'request', to_jsonb(v_updated),
    'attendance_record', case when v_record.id is not null then to_jsonb(v_record) else null end
  );
end;
$$;

revoke all on function public.decide_late_checkin_request(uuid, text, text) from public, anon;
grant execute on function public.decide_late_checkin_request(uuid, text, text) to authenticated;

-- ============================================================================
-- 2. submit_late_checkin_request: RPC server-authoritative pengajuan Izin Terlambat.
--    Jendela check-in QR: buka -10 menit, tutup +30 menit setelah jam mulai (WITA).
-- ============================================================================
create or replace function public.submit_late_checkin_request(
  p_office_id text,
  p_shift_code text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_emp_id uuid;
  v_user_id uuid;
  v_employee public.employees%rowtype;
  v_office public.offices%rowtype;
  v_shift public.office_shifts%rowtype;
  v_existing public.late_checkin_requests%rowtype;
  v_existing_att public.attendance_records%rowtype;
  v_created public.late_checkin_requests%rowtype;
  v_office_id text;
  v_shift_code text;
  v_reason text;
  v_now timestamp;
  v_today date;
  v_hhmm text;
  v_minutes integer;
  v_start_min integer;
  v_open_min integer;
  v_close_min integer;
  v_open_time text;
  v_close_time text;
  v_leave_type text;
begin
  v_emp_id := private.current_employee_id();
  if v_emp_id is null then
    raise exception 'NO_EMPLOYEE: Akun ini belum terhubung ke profil karyawan.';
  end if;

  v_user_id := (select auth.uid());
  if v_user_id is null then
    raise exception 'FORBIDDEN: Sesi login tidak valid. Silakan masuk kembali.';
  end if;

  -- Kunci baris karyawan lebih dulu agar pengajuan izin terlambat berurutan atomik dengan
  -- submit_qr_attendance (urutan lock: employees -> late_checkin_requests ->
  -- attendance_records -> leave_requests), bahkan saat belum ada baris attendance_records.
  select * into v_employee
  from public.employees
  where id = v_emp_id
  for update;

  if not found then
    raise exception 'NO_EMPLOYEE: Profil karyawan tidak ditemukan.';
  end if;

  -- Waktu resmi server dalam WITA (Asia/Makassar); semua field diturunkan dari DB.
  v_now := now() at time zone 'Asia/Makassar';
  v_today := v_now::date;
  v_hhmm := to_char(v_now, 'HH24:MI');
  v_minutes := extract(hour from v_now)::integer * 60 + extract(minute from v_now)::integer;

  -- Idempoten: bila sudah ada pengajuan Menunggu hari ini, kembalikan baris yang sama.
  select * into v_existing
  from public.late_checkin_requests
  where employee_id = v_emp_id
    and attendance_date = v_today
    and status = 'Menunggu'
  order by created_at desc
  limit 1
  for update;

  if found then
    return to_jsonb(v_existing);
  end if;

  v_office_id := nullif(btrim(coalesce(p_office_id, '')), '');
  if v_office_id is null then
    raise exception 'OFFICE_INVALID: Kantor tidak valid.';
  end if;

  select * into v_office
  from public.offices
  where id = v_office_id;
  if not found then
    raise exception 'OFFICE_INVALID: Kantor tidak ditemukan.';
  end if;

  v_shift_code := nullif(btrim(coalesce(p_shift_code, '')), '');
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

  v_reason := btrim(coalesce(p_reason, ''));
  if char_length(v_reason) < 5 or char_length(v_reason) > 500 then
    raise exception 'REASON_INVALID: Alasan keterlambatan harus diisi 5 sampai 500 karakter.';
  end if;

  -- Jendela check-in QR persis sama dengan submit_qr_attendance & shiftConfig.js:
  -- buka -10 menit sebelum jam mulai, tutup +30 menit setelah jam mulai (WITA).
  v_start_min := extract(hour from v_shift.start_time)::integer * 60
    + extract(minute from v_shift.start_time)::integer;
  v_open_min := greatest(0, v_start_min - 10);
  v_close_min := least(1439, v_start_min + 30);
  v_open_time := to_char(make_time(v_open_min / 60, v_open_min % 60, 0), 'HH24:MI');
  v_close_time := to_char(make_time(v_close_min / 60, v_close_min % 60, 0), 'HH24:MI');

  if v_minutes < v_open_min then
    raise exception 'CHECKIN_NOT_OPEN: Waktu check-in shift ini belum dibuka (dibuka pukul %). Izin terlambat dapat diajukan setelah jendela check-in berakhir.',
      v_open_time;
  end if;

  if v_minutes <= v_close_min then
    raise exception 'LATE_REQUEST_NOT_ALLOWED: Jendela check-in QR masih terbuka hingga pukul %. Silakan lakukan check-in QR terlebih dahulu.',
      v_close_time;
  end if;

  select * into v_existing_att
  from public.attendance_records
  where employee_id = v_emp_id
    and attendance_date = v_today
  for update;

  if found and v_existing_att.check_in_time is not null then
    raise exception 'ALREADY_CHECKED_IN: Anda sudah melakukan check-in hari ini di %.',
      coalesce(nullif(v_existing_att.office_name, ''), nullif(v_existing_att.office_id, ''), 'kantor');
  end if;

  if found
     and v_existing_att.source = 'manual'
     and v_existing_att.status in ('Izin', 'Sakit', 'Cuti', 'Tidak Hadir', 'OFF') then
    raise exception 'NON_ATTENDANCE_RECORD_EXISTS: Absensi hari ini sudah dicatat HR sebagai %. Izin terlambat tidak dapat diajukan; hubungi Manajer/HR bila perlu perubahan.',
      v_existing_att.status;
  end if;

  if found and v_existing_att.source = 'manual' and v_existing_att.status <> 'Terlambat' then
    raise exception 'MANUAL_RECORD_EXISTS: Absensi hari ini sudah dicatat manual oleh HR (%). Izin terlambat tidak dapat diajukan; hubungi Manajer/HR bila perlu perubahan.',
      v_existing_att.status;
  end if;

  select type into v_leave_type
  from public.leave_requests
  where employee_id = v_emp_id
    and status in ('Menunggu', 'Disetujui')
    and v_today between start_date and end_date
  order by created_at desc
  limit 1;

  if found then
    raise exception 'LEAVE_OVERLAP: Anda memiliki pengajuan % yang masih aktif untuk hari ini. Izin terlambat tidak dapat diajukan.',
      v_leave_type;
  end if;

  insert into public.late_checkin_requests (
    user_id,
    employee_id,
    employee_name,
    division,
    attendance_date,
    office_id,
    office_name,
    shift_code,
    shift_label,
    requested_time,
    reason,
    status
  ) values (
    v_user_id,
    v_emp_id,
    v_employee.name,
    coalesce(nullif(btrim(coalesce(v_employee.division, '')), ''), 'Umum'),
    v_today,
    v_office.id,
    v_office.name,
    v_shift.shift_code,
    v_shift.label,
    v_hhmm,
    v_reason,
    'Menunggu'
  )
  returning * into v_created;

  return to_jsonb(v_created);
end;
$$;

revoke all on function public.submit_late_checkin_request(text, text, text) from public, anon;
grant execute on function public.submit_late_checkin_request(text, text, text) to authenticated;

-- ============================================================================
-- 3. Constraint data late_checkin_requests (NOT VALID agar rollout produksi aman;
--    baris lama tidak divalidasi ulang, baris baru wajib sesuai).
-- ============================================================================
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'late_checkin_requests_requested_time_format'
      and conrelid = 'public.late_checkin_requests'::regclass
  ) then
    alter table public.late_checkin_requests
      add constraint late_checkin_requests_requested_time_format
      check (requested_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') not valid;
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'late_checkin_requests_reason_length'
      and conrelid = 'public.late_checkin_requests'::regclass
  ) then
    alter table public.late_checkin_requests
      add constraint late_checkin_requests_reason_length
      check (char_length(btrim(reason)) between 5 and 500) not valid;
  end if;
end $$;

-- ============================================================================
-- 4. submit_qr_attendance: definisi verbatim 20261231_tanjung_benoa_weekend_end_time
--    (weekend_end_time Sabtu-Minggu WITA; check-out buka pukul 21:40. Seluruh invarian
--    20261222-20261231 dipertahankan: geofence fail-open bila kantor belum diatur,
--    Device Binding nonaktif, Haversine 6371000, placeholder %, waktu server WITA,
--    fraud_flags (NO_GPS_VERIFICATION, SHARED_DEVICE_SAME_DAY, IDENTICAL_COORDS),
--    set_config('app.attendance_mutation_source', 'qr-absen', true), jendela -10..+30 menit,
--    guard NON_ATTENDANCE_RECORD_EXISTS/OFF, dan check-out -20 menit)
--    + guard cuti/izin Disetujui pada check-in (LEAVE_OVERLAP).
-- ============================================================================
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
  v_is_weekend boolean := false;
  v_effective_end_time time;
  v_effective_shift_label text;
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
  v_leave_type text;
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
  v_is_weekend := extract(dow from v_now)::integer in (0, 6);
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

    v_effective_end_time := case
      when v_is_weekend and v_shift.weekend_end_time is not null then v_shift.weekend_end_time
      else v_shift.end_time
    end;
    v_effective_shift_label := case
      when v_is_weekend and v_shift.weekend_end_time is not null
        then regexp_replace(v_shift.label, '–\d{2}\.\d{2}\)', '–' || to_char(v_effective_end_time, 'HH24.MI') || ')')
      else v_shift.label
    end;

    v_start_min := extract(hour from v_shift.start_time)::integer * 60
      + extract(minute from v_shift.start_time)::integer;
    v_open_min := greatest(0, v_start_min - 10);
    v_close_min := least(1439, v_start_min + 30);
    v_open_time := to_char(make_time(v_open_min / 60, v_open_min % 60, 0), 'HH24:MI');
    v_close_time := to_char(make_time(v_close_min / 60, v_close_min % 60, 0), 'HH24:MI');

    if v_minutes < v_open_min then
      raise exception 'CHECKIN_NOT_OPEN: Waktu check-in shift ini belum dibuka (dibuka pukul %).',
        v_open_time;
    end if;
    if v_minutes > v_close_min then
      raise exception 'CHECKIN_CLOSED: Batas waktu check-in shift ini sudah tutup pukul % (maksimal 30 menit setelah jam mulai). Silakan ajukan Izin Terlambat untuk persetujuan Manajer/HR.',
        v_close_time;
    end if;

    select * into v_existing
    from public.attendance_records
    where employee_id = v_emp_id
      and attendance_date = v_today
    for update;

    -- F10: jangan timpa record manual HR. Status non-kehadiran ditolak lebih dulu agar
    -- record Izin/Sakit/Cuti/Tidak Hadir/OFF (termasuk data lama yang terlanjur punya
    -- check_in_time) tidak tertimpa INSERT ... ON CONFLICT di bawah.
    if found
       and v_existing.source = 'manual'
       and v_existing.status in ('Izin', 'Sakit', 'Cuti', 'Tidak Hadir', 'OFF') then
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

    -- Guard cuti/izin disetujui (20261232): check-in QR tidak boleh menutupi
    -- pengajuan yang sudah disetujui HR pada tanggal hari ini (WITA).
    select type into v_leave_type
    from public.leave_requests
    where employee_id = v_emp_id
      and status = 'Disetujui'
      and v_today between start_date and end_date
    order by created_at desc
    limit 1;

    if found then
      raise exception 'LEAVE_OVERLAP: Anda memiliki pengajuan % yang sudah disetujui untuk hari ini. Check-in QR tidak dapat dilakukan.',
        v_leave_type;
    end if;

    v_status := 'Hadir';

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
      v_effective_shift_label,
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
       and v_existing.status in ('Izin', 'Sakit', 'Cuti', 'Tidak Hadir', 'OFF') then
      raise exception 'NON_ATTENDANCE_RECORD_EXISTS: Absensi hari ini sudah dicatat HR sebagai %. Check-out QR tidak dapat dilakukan; hubungi Manajer/HR bila perlu perubahan.',
        v_existing.status;
    end if;

    if not found or v_existing.check_in_time is null then
      raise exception 'CHECKIN_NOT_FOUND: Data check-in hari ini tidak ditemukan.';
    end if;

    if v_existing.check_out_time is not null then
      raise exception 'ALREADY_CHECKED_OUT: Check-out hari ini sudah tercatat sebelumnya.';
    end if;

    -- Toleransi baris manual lama: office_id NULL pada record manual HR lama
    -- diterima dengan memakai kantor QR (geofence v_office_id sudah terverifikasi di atas).
    if v_existing.office_id is not null and v_existing.office_id is distinct from v_office_id then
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
    where office_id = coalesce(v_existing.office_id, v_office_id)
      and shift_code = v_shift_code;
    if not found then
      raise exception 'SHIFT_INVALID: Jadwal shift untuk data check-in ini tidak ditemukan.';
    end if;

    v_effective_end_time := case
      when v_is_weekend and v_shift.weekend_end_time is not null then v_shift.weekend_end_time
      else v_shift.end_time
    end;
    v_end_min := extract(hour from v_effective_end_time)::integer * 60
      + extract(minute from v_effective_end_time)::integer;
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
