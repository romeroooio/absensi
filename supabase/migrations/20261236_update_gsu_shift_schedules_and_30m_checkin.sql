-- 20261236_update_gsu_shift_schedules_and_30m_checkin.sql
-- Pembaruan jadwal kerja resmi GSU untuk seluruh 6 kantor & jendela default check-in
-- menjadi -30 menit sebelum jam mulai s.d. +30 menit setelah jam mulai (WITA).
--
-- Ringkasan perubahan:
-- 1. Precondition: gagal cepat bila kolom office_shifts.checkout_open_time atau
--    office_shifts.is_active (migrasi 20261235) belum tersedia.
-- 2. Upsert seluruh 15 baris public.office_shifts sesuai jadwal baru:
--    - tanah-lot-1: pagi 08:00-15:30, sore 11:30-19:00, pagi-sore 08:00-19:00
--    - tanah-lot-2: sore 11:00-19:00 (checkout_open_time = 18:40, check-in 10:30-11:30)
--    - sanur: pagi 07:00-15:00 (tetap)
--    - tanjung-benoa: pagi 08:00-15:30, sore 15:30-23:00 (Sab-Min 22:00),
--      pagi-sore 08:00-23:00 (Sab-Min 22:00)
--    - ks-square: pagi 08:00-15:30, sore 14:30-22:00, pagi-sore 08:00-22:00
--    - semat: pagi 08:00-15:30, mid 10:00-18:00 (tetap), sore 15:30-23:00,
--      pagi-sore 08:00-23:00
--    Seluruh field jendela opsional di-reset ke null (kecuali tanah-lot-2 sore
--    checkout_open_time = '18:40') dan is_active = true.
-- 3. Perbarui submit_qr_attendance & submit_late_checkin_request:
--    default buka check-in menjadi greatest(0, v_start_min - 30) (sebelumnya -10).
--    Seluruh invarian keamanan 20261222-20261235 dipertahankan utuh.
--
-- Urutan deploy: jalankan setelah 20261235_custom_shift_windows.sql.
-- Idempoten; aman dijalankan ulang.

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'office_shifts'
      and column_name = 'checkout_open_time'
  ) or not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'office_shifts'
      and column_name = 'is_active'
  ) then
    raise exception 'PRECONDITION_FAILED: kolom office_shifts.checkout_open_time / is_active belum ada. Jalankan migrasi 20261235 terlebih dahulu.';
  end if;
end $$;

insert into public.office_shifts (
  office_id,
  shift_code,
  label,
  start_time,
  end_time,
  weekend_end_time,
  is_active,
  checkin_open_time,
  checkin_close_time,
  checkout_open_time,
  weekend_checkout_open_time,
  checkout_close_time,
  sort_order
) values
  ('tanah-lot-1', 'pagi', 'Pagi (08.00–15.30)', '08:00', '15:30', null, true, null, null, null, null, null, 1),
  ('tanah-lot-1', 'sore', 'Sore (11.30–19.00)', '11:30', '19:00', null, true, null, null, null, null, null, 3),
  ('tanah-lot-1', 'pagi-sore', 'Pagi dan Sore (08.00–19.00)', '08:00', '19:00', null, true, null, null, null, null, null, 4),
  ('tanah-lot-2', 'sore', 'Sore (11.00–19.00)', '11:00', '19:00', null, true, null, null, '18:40', null, null, 3),
  ('sanur', 'pagi', 'Pagi (07.00–15.00)', '07:00', '15:00', null, true, null, null, null, null, null, 1),
  ('tanjung-benoa', 'pagi', 'Pagi (08.00–15.30)', '08:00', '15:30', null, true, null, null, null, null, null, 1),
  ('tanjung-benoa', 'sore', 'Sore (15.30–23.00)', '15:30', '23:00', '22:00', true, null, null, null, null, null, 3),
  ('tanjung-benoa', 'pagi-sore', 'Pagi dan Sore (08.00–23.00)', '08:00', '23:00', '22:00', true, null, null, null, null, null, 4),
  ('ks-square', 'pagi', 'Pagi (08.00–15.30)', '08:00', '15:30', null, true, null, null, null, null, null, 1),
  ('ks-square', 'sore', 'Sore (14.30–22.00)', '14:30', '22:00', null, true, null, null, null, null, null, 3),
  ('ks-square', 'pagi-sore', 'Pagi dan Sore (08.00–22.00)', '08:00', '22:00', null, true, null, null, null, null, null, 4),
  ('semat', 'pagi', 'Pagi (08.00–15.30)', '08:00', '15:30', null, true, null, null, null, null, null, 1),
  ('semat', 'mid', 'Mid (10.00–18.00)', '10:00', '18:00', null, true, null, null, null, null, null, 2),
  ('semat', 'sore', 'Sore (15.30–23.00)', '15:30', '23:00', null, true, null, null, null, null, null, 3),
  ('semat', 'pagi-sore', 'Pagi dan Sore (08.00–23.00)', '08:00', '23:00', null, true, null, null, null, null, null, 4)
on conflict (office_id, shift_code) do update
set
  label = excluded.label,
  start_time = excluded.start_time,
  end_time = excluded.end_time,
  weekend_end_time = excluded.weekend_end_time,
  is_active = excluded.is_active,
  checkin_open_time = excluded.checkin_open_time,
  checkin_close_time = excluded.checkin_close_time,
  checkout_open_time = excluded.checkout_open_time,
  weekend_checkout_open_time = excluded.weekend_checkout_open_time,
  checkout_close_time = excluded.checkout_close_time,
  sort_order = excluded.sort_order;

-- ============================================================================
-- 1. submit_qr_attendance: default buka check-in -30 menit sebelum start_time.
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
  v_unlock_time time;
  v_hhmm text;
  v_minutes integer;
  v_start_min integer;
  v_open_min integer;
  v_close_min integer;
  v_unlock_min integer;
  v_checkout_close_min integer;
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

    if not coalesce(v_shift.is_active, true) then
      raise exception 'SHIFT_INACTIVE: Shift % sedang ditutup oleh Manajer/HR.',
        v_shift.label;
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
    v_open_min := case
      when v_shift.checkin_open_time is not null
        then extract(hour from v_shift.checkin_open_time)::integer * 60
          + extract(minute from v_shift.checkin_open_time)::integer
      else greatest(0, v_start_min - 30)
    end;
    v_close_min := case
      when v_shift.checkin_close_time is not null
        then extract(hour from v_shift.checkin_close_time)::integer * 60
          + extract(minute from v_shift.checkin_close_time)::integer
      else least(1439, v_start_min + 30)
    end;
    v_open_time := to_char(make_time(v_open_min / 60, v_open_min % 60, 0), 'HH24:MI');
    v_close_time := to_char(make_time(v_close_min / 60, v_close_min % 60, 0), 'HH24:MI');

    if v_minutes < v_open_min then
      raise exception 'CHECKIN_NOT_OPEN: Waktu check-in shift ini belum dibuka (dibuka pukul %).',
        v_open_time;
    end if;
    if v_minutes > v_close_min then
      raise exception 'CHECKIN_CLOSED: Batas waktu check-in shift ini sudah tutup pukul %. Silakan ajukan Izin Terlambat untuk persetujuan Manajer/HR.',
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

    -- Karyawan yang sudah check-in tetap dapat check-out walau shift ditutup (is_active = false).
    v_effective_end_time := case
      when v_is_weekend and v_shift.weekend_end_time is not null then v_shift.weekend_end_time
      else v_shift.end_time
    end;
    v_unlock_time := case
      when v_is_weekend and v_shift.weekend_checkout_open_time is not null then v_shift.weekend_checkout_open_time
      when v_is_weekend and v_shift.weekend_end_time is not null then v_shift.weekend_end_time
      when v_shift.checkout_open_time is not null then v_shift.checkout_open_time
      else v_effective_end_time
    end;
    v_unlock_min := extract(hour from v_unlock_time)::integer * 60
      + extract(minute from v_unlock_time)::integer;
    v_checkout_close_min := case
      when v_shift.checkout_close_time is not null
        then extract(hour from v_shift.checkout_close_time)::integer * 60
          + extract(minute from v_shift.checkout_close_time)::integer
      else 1439
    end;

    if v_minutes < v_unlock_min then
      raise exception 'CHECKOUT_LOCKED: Check-out baru tersedia pukul %.',
        to_char(make_time(v_unlock_min / 60, v_unlock_min % 60, 0), 'HH24:MI');
    end if;

    if v_minutes > v_checkout_close_min then
      raise exception 'CHECKOUT_CLOSED: Batas waktu check-out shift ini sudah tutup pukul %. Hubungi Manajer/HR.',
        to_char(make_time(v_checkout_close_min / 60, v_checkout_close_min % 60, 0), 'HH24:MI');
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

-- ============================================================================
-- 2. submit_late_checkin_request: default buka check-in -30 menit sebelum start_time.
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
  v_end_time text;
  v_end_min integer;
  v_effective_end time;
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

  if not coalesce(v_shift.is_active, true) then
    raise exception 'SHIFT_INACTIVE: Shift % sedang ditutup oleh Manajer/HR.',
      v_shift.label;
  end if;

  v_reason := btrim(coalesce(p_reason, ''));
  if char_length(v_reason) < 5 or char_length(v_reason) > 500 then
    raise exception 'REASON_INVALID: Alasan keterlambatan harus diisi 5 sampai 500 karakter.';
  end if;

  -- Jendela check-in QR persis sama dengan submit_qr_attendance & shiftConfig.js:
  -- gunakan checkin_open_time / checkin_close_time bila diatur, default -30 / +30 menit (WITA).
  v_start_min := extract(hour from v_shift.start_time)::integer * 60
    + extract(minute from v_shift.start_time)::integer;
  v_open_min := case
    when v_shift.checkin_open_time is not null
      then extract(hour from v_shift.checkin_open_time)::integer * 60
        + extract(minute from v_shift.checkin_open_time)::integer
    else greatest(0, v_start_min - 30)
  end;
  v_close_min := case
    when v_shift.checkin_close_time is not null
      then extract(hour from v_shift.checkin_close_time)::integer * 60
        + extract(minute from v_shift.checkin_close_time)::integer
    else least(1439, v_start_min + 30)
  end;
  v_open_time := to_char(make_time(v_open_min / 60, v_open_min % 60, 0), 'HH24:MI');
  v_close_time := to_char(make_time(v_close_min / 60, v_close_min % 60, 0), 'HH24:MI');
  v_effective_end := case
    when extract(isodow from v_today) in (6, 7) and v_shift.weekend_end_time is not null
      then v_shift.weekend_end_time
    else v_shift.end_time
  end;
  v_end_min := extract(hour from v_effective_end)::integer * 60
    + extract(minute from v_effective_end)::integer;
  v_end_time := to_char(v_effective_end, 'HH24:MI');

  if v_minutes < v_open_min then
    raise exception 'CHECKIN_NOT_OPEN: Waktu check-in shift ini belum dibuka (dibuka pukul %). Izin terlambat dapat diajukan setelah jendela check-in berakhir.',
      v_open_time;
  end if;

  if v_minutes <= v_close_min then
    raise exception 'LATE_REQUEST_NOT_ALLOWED: Jendela check-in QR masih terbuka hingga pukul %. Silakan lakukan check-in QR terlebih dahulu.',
      v_close_time;
  end if;

  if v_minutes > v_end_min then
    raise exception 'LATE_REQUEST_EXPIRED: Jam selesai shift telah lewat (pukul %). Izin terlambat tidak dapat diajukan; hubungi Manajer/HR.',
      v_end_time;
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
