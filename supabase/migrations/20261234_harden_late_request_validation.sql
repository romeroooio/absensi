-- 20261234_harden_late_request_validation.sql
-- Penguatan validasi Izin Terlambat & konflik persetujuan cuti (kompatibel mundur).
--
-- Isi:
-- 1. Precondition: gagal cepat bila kolom office_shifts.weekend_end_time (20261231)
--    atau tabel late_checkin_requests (20261230) belum tersedia.
-- 2. submit_late_checkin_request: tetap idempoten untuk pengajuan Menunggu hari yang sama,
--    namun menolak pengajuan setelah jam selesai shift efektif (termasuk weekend_end_time
--    Tanjung Benoa pada Sabtu–Minggu) dengan kode LATE_REQUEST_EXPIRED. requested_time
--    tetap waktu pengajuan (WITA) di dalam jendela (setelah check-in QR ditutup s.d. jam selesai shift).
-- 3. decide_late_checkin_request: memvalidasi ulang kantor, pasangan kantor+shift, format
--    jam, dan rentang requested_time terhadap office_shifts sebelum membuat attendance_records
--    'Terlambat' (LATE_REQUEST_INVALID). Nama kantor & label shift ditulis dari tabel master,
--    bukan dari baris pengajuan. Ini menutup celah approval atas baris forged bila lockdown
--    20261233 tertunda.
-- 4. decide_leave_request: menolak approval cuti/izin bila sudah ada catatan kehadiran
--    (check_in_time) atau pengajuan Izin Terlambat Menunggu pada rentang tanggal (ATTENDANCE_CONFLICT).
--    Penolakan (Ditolak) tetap dapat dilakukan agar antrean dapat dibersihkan.
-- 5. Semua RPC tetap SECURITY DEFINER, search_path = '', hanya Manajer/HR untuk keputusan.
--
-- Urutan deploy: jalankan setelah 20261232 & 20261233 (lihat docs/GOLIVE_CHECKLIST.md).
-- Idempoten; aman dijalankan ulang.

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'office_shifts'
      and column_name = 'weekend_end_time'
  ) then
    raise exception 'PRECONDITION_FAILED: kolom office_shifts.weekend_end_time belum ada. Jalankan migrasi 20261231 terlebih dahulu.';
  end if;

  if not exists (
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name = 'late_checkin_requests'
  ) then
    raise exception 'PRECONDITION_FAILED: tabel late_checkin_requests belum ada. Jalankan migrasi 20261230 terlebih dahulu.';
  end if;
end $$;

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

    if exists (
      select 1
      from public.attendance_records as ar
      where ar.employee_id = v_request.employee_id
        and ar.attendance_date between v_request.start_date and v_request.end_date
        and ar.check_in_time is not null
    ) or exists (
      select 1
      from public.late_checkin_requests as lr
      where lr.employee_id = v_request.employee_id
        and lr.status = 'Menunggu'
        and lr.attendance_date between v_request.start_date and v_request.end_date
    ) then
      raise exception 'ATTENDANCE_CONFLICT: Sudah ada catatan kehadiran atau pengajuan izin terlambat aktif pada rentang tanggal pengajuan. Selesaikan catatan tersebut terlebih dahulu.';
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
  v_office public.offices%rowtype;
  v_shift public.office_shifts%rowtype;
  v_requested_min integer;
  v_start_min integer;
  v_close_min integer;
  v_end_min integer;
  v_effective_end time;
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

    select * into v_office
    from public.offices
    where id = v_request.office_id;

    if not found then
      raise exception 'OFFICE_INVALID: Kantor pada pengajuan izin terlambat tidak ditemukan.';
    end if;

    select * into v_shift
    from public.office_shifts
    where office_id = v_request.office_id
      and shift_code = v_request.shift_code;

    if not found then
      raise exception 'SHIFT_INVALID: Shift pada pengajuan izin terlambat tidak valid untuk kantor tersebut.';
    end if;

    if v_request.requested_time is null
       or v_request.requested_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception 'LATE_REQUEST_INVALID: Format jam pengajuan izin terlambat tidak valid.';
    end if;

    v_start_min := extract(hour from v_shift.start_time)::integer * 60
      + extract(minute from v_shift.start_time)::integer;
    v_close_min := least(1439, v_start_min + 30);
    v_effective_end := case
      when extract(isodow from v_request.attendance_date) in (6, 7) and v_shift.weekend_end_time is not null
        then v_shift.weekend_end_time
      else v_shift.end_time
    end;
    v_end_min := extract(hour from v_effective_end)::integer * 60
      + extract(minute from v_effective_end)::integer;
    v_requested_min := split_part(v_request.requested_time, ':', 1)::integer * 60
      + split_part(v_request.requested_time, ':', 2)::integer;

    if v_requested_min <= v_close_min or v_requested_min > v_end_min then
      raise exception 'LATE_REQUEST_INVALID: Jam pengajuan (%) berada di luar rentang izin terlambat shift %.',
        v_request.requested_time, v_shift.label;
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
      v_office.name,
      v_request.shift_code,
      v_shift.label,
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
