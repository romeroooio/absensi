-- Migrasi: Data integrity hardening (F09, F10)
-- - F09: cegah cuti/izin tumpang tindih (trigger + cek di decide_leave_request) dan
--   satu pengajuan Menunggu per karyawan untuk ganti password & izin perangkat
--   (unique partial index; duplikat lama ditutup aman sebelum index dibuat).
-- - F10: submit_qr_attendance menolak menimpa record manual HR (NON_ATTENDANCE_RECORD_EXISTS /
--   MANUAL_RECORD_EXISTS) alih-alih ON CONFLICT menimpanya diam-diam.
-- PERTAHANKAN kebijakan 20261222-20261226: geofence fail-open bila kantor belum diatur,
-- jendela shift -10/+60 menit, grace terlambat 30 menit, check-out -20 menit, WITA server,
-- dan Device Binding tetap NONAKTIF (stub register + bypass di submit 20261226 dipertahankan).
-- Aman dijalankan di DB produksi berisi data: idempoten, tidak menghapus record historis.

-- F09a: Tutup duplikat Menunggu lama (sisakan yang terbaru per karyawan) sebelum index unik.
-- Baris lama tidak dihapus: status menjadi Ditolak dengan catatan otomatis.
update public.password_change_requests as r
set
  status = 'Ditolak',
  decision_note = 'Ditutup otomatis (migrasi 20261227): ada pengajuan Menunggu yang lebih baru untuk karyawan ini.',
  decided_at = now()
where r.status = 'Menunggu'
  and exists (
    select 1
    from public.password_change_requests as newer
    where newer.employee_id = r.employee_id
      and newer.status = 'Menunggu'
      and (newer.created_at, newer.id) > (r.created_at, r.id)
  );

update public.device_change_requests as r
set
  status = 'Ditolak',
  decision_note = 'Ditutup otomatis (migrasi 20261227): ada pengajuan Menunggu yang lebih baru untuk karyawan ini.',
  decided_at = now()
where r.status = 'Menunggu'
  and exists (
    select 1
    from public.device_change_requests as newer
    where newer.employee_id = r.employee_id
      and newer.status = 'Menunggu'
      and (newer.created_at, newer.id) > (r.created_at, r.id)
  );

create unique index if not exists idx_password_requests_one_pending_per_employee
  on public.password_change_requests (employee_id)
  where (status = 'Menunggu');

create unique index if not exists idx_device_requests_one_pending_per_employee
  on public.device_change_requests (employee_id)
  where (status = 'Menunggu');

-- F09b: Trigger anti-overlap cuti/izin untuk status aktif (Menunggu/Disetujui).
create or replace function public.prevent_overlapping_leave_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_statuses text[] := array['Menunggu', 'Disetujui'];
begin
  if new.status not in ('Menunggu', 'Disetujui') then
    return new;
  end if;

  -- Pengecualian legacy: approve satu pengajuan Menunggu lama yang tumpang tindih
  -- dengan Menunggu lain hanya dicek terhadap yang sudah Disetujui. Insert dan
  -- perubahan karyawan/tanggal tetap dicek terhadap Menunggu + Disetujui.
  if tg_op = 'UPDATE'
     and old.status = 'Menunggu'
     and new.status = 'Disetujui'
     and old.employee_id = new.employee_id
     and old.start_date = new.start_date
     and old.end_date = new.end_date then
    v_statuses := array['Disetujui'];
  end if;

  if exists (
    select 1
    from public.leave_requests as other
    where other.employee_id = new.employee_id
      and (new.id is null or other.id <> new.id)
      and other.status = any (v_statuses)
      and other.start_date <= new.end_date
      and new.start_date <= other.end_date
  ) then
    raise exception 'LEAVE_OVERLAP: Tanggal pengajuan cuti/izin ini tumpang tindih dengan pengajuan lain yang masih aktif untuk karyawan yang sama.';
  end if;

  return new;
end;
$$;

revoke all on function public.prevent_overlapping_leave_request() from public, anon;
grant execute on function public.prevent_overlapping_leave_request() to authenticated;

drop trigger if exists trg_leave_requests_no_overlap on public.leave_requests;
create trigger trg_leave_requests_no_overlap
  before insert or update of employee_id, start_date, end_date, status
  on public.leave_requests
  for each row
  when (new.status in ('Menunggu', 'Disetujui'))
  execute function public.prevent_overlapping_leave_request();

create or replace function public.register_first_trusted_device(
  p_device_id text,
  p_device_label text default 'Browser'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_emp_id uuid;
  v_device_label text;
begin
  v_emp_id := private.current_employee_id();
  if v_emp_id is null then
    return jsonb_build_object('status', 'no_employee');
  end if;

  v_device_label := coalesce(nullif(btrim(coalesce(p_device_label, '')), ''), 'Browser');

  return jsonb_build_object(
    'status', 'trusted',
    'trusted_device_id', null,
    'trusted_device_label', v_device_label
  );
end;
$$;

revoke all on function public.register_first_trusted_device(text, text) from public, anon;
grant execute on function public.register_first_trusted_device(text, text) to authenticated;

-- F09c: RPC persetujuan cuti atomik (salinan fungsi saat ini + cek anti-overlap saat approve).
create or replace function public.decide_leave_request(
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
  v_decision text;
  v_request public.leave_requests%rowtype;
  v_employee public.employees%rowtype;
  v_updated public.leave_requests%rowtype;
  v_note text;
  v_days integer := 0;
  v_quota_days integer := 0;
  v_remaining integer;
begin
  if not private.is_manager() then
    raise exception 'FORBIDDEN: Hanya Manajer/HR yang dapat memproses persetujuan.';
  end if;

  v_decision := btrim(coalesce(p_decision, ''));
  if v_decision not in ('Disetujui', 'Ditolak') then
    raise exception 'DECISION_INVALID: Keputusan harus Disetujui atau Ditolak.';
  end if;

  select * into v_request
  from public.leave_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'REQUEST_NOT_FOUND: Pengajuan tidak ditemukan.';
  end if;

  if v_request.status <> 'Menunggu' then
    raise exception 'REQUEST_ALREADY_DECIDED: Pengajuan ini sudah diputuskan sebelumnya.';
  end if;

  select * into v_employee
  from public.employees
  where id = v_request.employee_id
  for update;

  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND: Data karyawan pengaju tidak ditemukan.';
  end if;

  if v_decision = 'Disetujui' then
    if exists (
      select 1
      from public.leave_requests as other
      where other.employee_id = v_request.employee_id
        and other.id <> v_request.id
        and other.status = 'Disetujui'
        and other.start_date <= v_request.end_date
        and v_request.start_date <= other.end_date
    ) then
      raise exception 'LEAVE_OVERLAP: Tanggal pengajuan ini tumpang tindih dengan cuti/izin lain yang sudah disetujui untuk karyawan yang sama.';
    end if;
  end if;

  if v_decision = 'Disetujui' and v_request.type = 'Cuti' then
    v_days := greatest(1, (v_request.end_date - v_request.start_date) + 1);
    v_remaining := greatest(0, v_employee.leave_quota - v_employee.used_leave);

    if v_employee.used_leave + v_days > v_employee.leave_quota then
      raise exception 'LEAVE_QUOTA_INSUFFICIENT: Kuota cuti tidak mencukupi. Sisa kuota % hari, pengajuan % hari.',
        v_remaining, v_days;
    end if;

    update public.employees
    set used_leave = used_leave + v_days
    where id = v_employee.id
    returning * into v_employee;

    v_quota_days := v_days;
  end if;

  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if v_note is null then
    v_note := case when v_decision = 'Disetujui' then 'Disetujui oleh HR.' else '' end;
  end if;

  update public.leave_requests
  set status = v_decision,
      decision_note = v_note,
      decided_by = auth.uid(),
      decided_at = now()
  where id = p_request_id
  returning * into v_updated;

  return jsonb_build_object(
    'request', to_jsonb(v_updated),
    'quota_deducted_days', v_quota_days
  );
end;
$$;

revoke all on function public.decide_leave_request(uuid, text, text) from public, anon;
grant execute on function public.decide_leave_request(uuid, text, text) to authenticated;

-- F10: submit_qr_attendance (identik 20261226 kecuali guard record manual di jalur check-in).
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
begin
  v_emp_id := private.current_employee_id();
  if v_emp_id is null then
    raise exception 'NO_EMPLOYEE: Akun ini belum terhubung ke profil karyawan.';
  end if;

  v_action := lower(btrim(coalesce(p_action, '')));
  if v_action not in ('check_in', 'check_out') then
    raise exception 'ACTION_INVALID: Aksi absensi tidak valid.';
  end if;

  v_office_id := nullif(btrim(coalesce(p_office_id, '')), '');
  if v_office_id is null then
    raise exception 'OFFICE_INVALID: Kantor tidak valid.';
  end if;

  v_shift_code := nullif(btrim(coalesce(p_shift_code, '')), '');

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
      ''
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
      updated_at = now()
    returning * into v_record;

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

    update public.attendance_records
    set check_out_time = v_hhmm,
        updated_at = now()
    where id = v_existing.id
    returning * into v_record;
  end if;

  return to_jsonb(v_record);
end;
$$;

revoke all on function public.submit_qr_attendance(text, text, text, double precision, double precision, double precision, text) from public, anon;
grant execute on function public.submit_qr_attendance(text, text, text, double precision, double precision, double precision, text) to authenticated;
