-- ============================================================================
-- DRAFT REKOMENDASI SQL/RLS — BELUM DIJALANKAN DI PRODUCTION
-- ----------------------------------------------------------------------------
-- Disusun dari audit pra-rilis (docs/PRELAUNCH_AUDIT.md). File ini TIDAK
-- menggantikan atau mengubah migrasi lama di supabase/migrations/ dan tidak
-- dieksekusi otomatis oleh aplikasi. Jalankan hanya setelah review Manajer/HR
-- + pengujian di staging, lalu salin menjadi migrasi bertanggal baru bila
-- disetujui.
--
-- Fokus rekomendasi:
--   1. decide_late_checkin_request: kunci baris employees lebih dulu (urutan
--      lock konsisten dengan submit_qr_attendance), tolak approval bila sudah
--      ada catatan HR non-Terlambat/manual pada tanggal tersebut, tolak bila
--      masih ada pengajuan cuti/izin aktif yang mencakup tanggal tersebut, dan
--      tolak tanggal yang belum terjadi.
--   2. submit_late_checkin_request: RPC pengganti insert langsung dari klien.
--      Server menurunkan employee/user/office_name/shift_label/time dari
--      database + jam WITA sehingga metadata pengajuan tidak bisa dipalsukan
--      lewat payload PostgREST.
--   3. Tutup jalur tulis langsung late_checkin_requests untuk role
--      authenticated (insert/update/delete); select tetap sesuai RLS, keputusan
--      HR lewat RPC decide_late_checkin_request.
--   4. Constraint format requested_time dan panjang reason (NOT VALID agar
--      aman untuk data lama; VALIDATE setelah pembersihan).
--
-- CATATAN IMPLEMENTASI FRONTEND (wajib bila rekomendasi #2 diadopsi):
--   - createLateCheckinRequestInDb() di src/services/supabaseRepository.js
--     perlu memanggil rpc('submit_late_checkin_request', {...}) dan bukan
--     insert ke tabel.
--   - Tambahkan mapping pesan error LATE_REQUEST_NOT_ALLOWED / CHECKIN_CLOSED
--     di src/utils/errorMessages.js bila kode baru dipakai.
-- ============================================================================

-- 1. Guard + urutan lock pada RPC keputusan izin terlambat.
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
  v_leave public.leave_requests%rowtype;
  v_record public.attendance_records%rowtype;
  v_emp_id uuid;
  v_emp_name text;
  v_today date;
begin
  if not private.is_manager() then
    raise exception 'FORBIDDEN: Hanya Manajer/HR yang dapat memutuskan pengajuan izin terlambat.';
  end if;

  if p_decision is null or p_decision not in ('Disetujui', 'Ditolak') then
    raise exception 'DECISION_INVALID: Keputusan harus Disetujui atau Ditolak.';
  end if;

  -- Kunci baris employees lebih dulu agar urutan lock sejalan dengan
  -- submit_qr_attendance (employees -> attendance_records) dan tidak deadlock.
  select r.employee_id into v_emp_id
  from public.late_checkin_requests r
  where r.id = p_request_id;

  if v_emp_id is null then
    raise exception 'REQUEST_NOT_FOUND: Pengajuan izin terlambat tidak ditemukan.';
  end if;

  perform 1
  from public.employees e
  where e.id = v_emp_id
  for update;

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

  v_today := (now() at time zone 'Asia/Makassar')::date;
  if v_request.attendance_date > v_today then
    raise exception 'DECISION_INVALID: Tanggal pengajuan izin terlambat berada di masa depan.';
  end if;

  if p_decision = 'Disetujui' then
    select name into v_emp_name
    from public.employees
    where id = v_request.employee_id;

    v_emp_name := coalesce(nullif(btrim(coalesce(v_emp_name, '')), ''), v_request.employee_name);

    select * into v_existing
    from public.attendance_records
    where employee_id = v_request.employee_id
      and attendance_date = v_request.attendance_date
    for update;

    -- Jangan menimpa catatan HR manual non-kehadiran atau catatan yang sudah
    -- punya check-in.
    if found
       and v_existing.check_in_time is null
       and (
         v_existing.status in ('Izin', 'Sakit', 'Cuti', 'Tidak Hadir', 'OFF')
         or (v_existing.source = 'manual' and v_existing.status <> 'Terlambat')
       ) then
      raise exception 'NON_ATTENDANCE_RECORD_EXISTS: Absensi tanggal tersebut sudah dicatat HR sebagai %. Ubah atau hapus catatan di Matriks Absensi terlebih dahulu.',
        v_existing.status;
    end if;

    if found and v_existing.check_in_time is not null then
      raise exception 'ALREADY_CHECKED_IN: Karyawan sudah memiliki catatan check-in pada tanggal tersebut.';
    end if;

    -- Jangan menimpa/menggandakan pengajuan cuti/izin aktif yang mencakup tanggal tersebut.
    select * into v_leave
    from public.leave_requests
    where employee_id = v_request.employee_id
      and status in ('Menunggu', 'Disetujui')
      and v_request.attendance_date between start_date and end_date
    order by created_at desc
    limit 1
    for update;

    if found then
      raise exception 'LEAVE_OVERLAP: Tanggal % masih memiliki pengajuan % berstatus %. Selesaikan pengajuan cuti/izin tersebut terlebih dahulu.',
        v_request.attendance_date, v_leave.type, v_leave.status;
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

-- 2. RPC pengajuan izin terlambat (server-authoritative).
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
  v_employee public.employees%rowtype;
  v_office public.offices%rowtype;
  v_shift public.office_shifts%rowtype;
  v_attendance public.attendance_records%rowtype;
  v_leave public.leave_requests%rowtype;
  v_existing public.late_checkin_requests%rowtype;
  v_record public.late_checkin_requests%rowtype;
  v_office_id text;
  v_shift_code text;
  v_reason text;
  v_now timestamp;
  v_today date;
  v_hhmm text;
  v_minutes integer;
  v_start_min integer;
  v_close_min integer;
begin
  v_emp_id := private.current_employee_id();
  if v_emp_id is null then
    raise exception 'NO_EMPLOYEE: Akun ini belum terhubung ke profil karyawan.';
  end if;

  select * into v_employee
  from public.employees
  where id = v_emp_id;
  if not found then
    raise exception 'NO_EMPLOYEE: Profil karyawan tidak ditemukan.';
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
  if char_length(v_reason) < 5 then
    raise exception 'ACTION_INVALID: Alasan keterlambatan minimal 5 karakter.';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'ACTION_INVALID: Alasan keterlambatan maksimal 500 karakter.';
  end if;

  v_now := now() at time zone 'Asia/Makassar';
  v_today := v_now::date;
  v_hhmm := to_char(v_now, 'HH24:MI');
  v_minutes := extract(hour from v_now)::integer * 60 + extract(minute from v_now)::integer;

  v_start_min := extract(hour from v_shift.start_time)::integer * 60
    + extract(minute from v_shift.start_time)::integer;
  v_close_min := least(1439, v_start_min + 30);

  -- Izin terlambat hanya masuk akal setelah jendela check-in QR shift ditutup.
  if v_minutes <= v_close_min then
    raise exception 'LATE_REQUEST_NOT_ALLOWED: Jendela check-in QR untuk shift ini masih terbuka. Lakukan check-in QR terlebih dahulu.';
  end if;

  -- Tolak bila hari ini sudah ada catatan kehadiran/non-kehadiran atau cuti/izin aktif.
  select * into v_attendance
  from public.attendance_records
  where employee_id = v_emp_id
    and attendance_date = v_today
  for update;

  if found then
    if v_attendance.status in ('Izin', 'Sakit', 'Cuti', 'Tidak Hadir', 'OFF') then
      raise exception 'NON_ATTENDANCE_RECORD_EXISTS: Absensi hari ini sudah dicatat HR sebagai %. Izin terlambat tidak dapat diajukan.', v_attendance.status;
    end if;
    if v_attendance.check_in_time is not null then
      raise exception 'ALREADY_CHECKED_IN: Anda sudah check-in hari ini. Lanjutkan check-out sesuai jamnya.';
    end if;
  end if;

  select * into v_leave
  from public.leave_requests
  where employee_id = v_emp_id
    and status in ('Menunggu', 'Disetujui')
    and v_today between start_date and end_date
  order by created_at desc
  limit 1
  for update;

  if found then
    raise exception 'LEAVE_OVERLAP: Tanggal hari ini sudah memiliki pengajuan cuti/izin aktif (%). Selesaikan pengajuan tersebut terlebih dahulu.', v_leave.status;
  end if;

  -- Serialkan submit paralel untuk pasangan (karyawan, tanggal) yang sama agar
  -- check-then-insert tidak balapan dengan partial unique index.
  perform pg_advisory_xact_lock(
    hashtext(v_emp_id::text || '|' || v_today::text)::bigint
  );

  -- Idempoten-friendly: satu pengajuan Menunggu per karyawan per hari.
  select * into v_existing
  from public.late_checkin_requests
  where employee_id = v_emp_id
    and attendance_date = v_today
    and status = 'Menunggu'
  order by created_at desc
  limit 1;

  if found then
    return to_jsonb(v_existing);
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
    auth.uid(),
    v_emp_id,
    v_employee.name,
    coalesce(nullif(btrim(v_employee.division), ''), 'Umum'),
    v_today,
    v_office.id,
    v_office.name,
    v_shift.shift_code,
    v_shift.label,
    v_hhmm,
    v_reason,
    'Menunggu'
  )
  returning * into v_record;

  return to_jsonb(v_record);
end;
$$;

revoke all on function public.submit_late_checkin_request(text, text, text) from public, anon;
grant execute on function public.submit_late_checkin_request(text, text, text) to authenticated;

-- 3. Tutup jalur tulis langsung tabel pengajuan untuk authenticated.
--    (Select tetap terbuka sesuai RLS employee_id = current_employee_id atau manager.)
drop policy if exists "late_checkin_insert_authenticated" on public.late_checkin_requests;
drop policy if exists "late_checkin_update_manager" on public.late_checkin_requests;
drop policy if exists "late_checkin_delete_manager" on public.late_checkin_requests;
revoke insert, update, delete on public.late_checkin_requests from authenticated;
grant select on public.late_checkin_requests to authenticated;

-- 4. Constraint data pengajuan (NOT VALID dulu agar data lama tidak menggagalkan deploy).
alter table public.late_checkin_requests
  drop constraint if exists late_checkin_requested_time_format_check;
alter table public.late_checkin_requests
  add constraint late_checkin_requested_time_format_check
  check (requested_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') not valid;

alter table public.late_checkin_requests
  drop constraint if exists late_checkin_reason_length_check;
alter table public.late_checkin_requests
  add constraint late_checkin_reason_length_check
  check (char_length(btrim(reason)) between 5 and 500) not valid;

-- Setelah query verifikasi tidak menemukan baris lama yang melanggar:
-- alter table public.late_checkin_requests validate constraint late_checkin_requested_time_format_check;
-- alter table public.late_checkin_requests validate constraint late_checkin_reason_length_check;

-- ============================================================================
-- QUERY VERIFIKASI (jalankan manual di staging setelah draft diterapkan)
-- ============================================================================
-- 1) Pastikan tidak ada baris lama yang melanggar constraint baru:
--    select count(*) filter (where requested_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') as bad_time,
--           count(*) filter (where char_length(btrim(reason)) not between 5 and 500) as bad_reason
--    from public.late_checkin_requests;
-- 2) Uji: karyawan mengajukan lewat rpc('submit_late_checkin_request', ...) dalam
--    jendela check-in QR -> harus ditolak LATE_REQUEST_NOT_ALLOWED.
-- 3) Uji: HR setujui izin terlambat saat attendance_records tanggal itu berstatus
--    manual 'Cuti'/'Izin'/'Sakit'/'OFF'/'Tidak Hadir' -> harus ditolak
--    NON_ATTENDANCE_RECORD_EXISTS dan tidak ada baris yang berubah.
-- 4) Uji: karyawan insert langsung ke late_checkin_requests -> ditolak RLS/privilege.
-- 5) Uji: dua pengajuan Menunggu terbentuk paralel -> hanya satu yang tersimpan.
-- ============================================================================
