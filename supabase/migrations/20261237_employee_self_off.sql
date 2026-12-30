-- 20261237_employee_self_off.sql
-- Fitur OFF (Libur) mandiri oleh karyawan tanpa persetujuan Manajer/HR:
-- - Dapat dipilih untuk tanggal mana pun tanpa batas jumlah OFF.
-- - Dapat dibatalkan sendiri tanpa persetujuan (hanya baris source = 'self-off').
-- - Tidak mengubah kebijakan RLS langsung attendance_records (tetap manager-only)
--   dan tidak mengubah logika submit_qr_attendance / submit_late_checkin_request /
--   decide_late_checkin_request / decide_leave_request.
--
-- Urutan deploy: jalankan setelah 20261236_update_gsu_shift_schedules_and_30m_checkin.sql.
-- Idempoten; aman dijalankan ulang.

alter table public.attendance_records
  drop constraint if exists attendance_records_source_check;

alter table public.attendance_records
  add constraint attendance_records_source_check
  check (source in ('manual', 'qr-absen', 'self-off'));

create or replace function public.log_attendance_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
begin
  -- Mutasi QR dan OFF mandiri membawa penanda transaksi ini dan dilewati;
  -- setiap INSERT/UPDATE/DELETE langsung di luar RPC tersebut (termasuk edit
  -- manual HR) selalu dicatat di tabel audit.
  if coalesce(current_setting('app.attendance_mutation_source', true), '') in ('qr-absen', 'self-off') then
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

create or replace function public.set_self_off_day(p_attendance_date date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_emp_id uuid;
  v_employee public.employees%rowtype;
  v_existing public.attendance_records%rowtype;
  v_record public.attendance_records%rowtype;
  v_leave_type text;
begin
  v_emp_id := private.current_employee_id();
  if v_emp_id is null then
    raise exception 'NO_EMPLOYEE: Akun ini belum terhubung ke profil karyawan.';
  end if;

  if p_attendance_date is null then
    raise exception 'OFF_DATE_INVALID: Pilih tanggal OFF yang valid.';
  end if;

  perform set_config('app.attendance_mutation_source', 'self-off', true);

  select * into v_employee
  from public.employees
  where id = v_emp_id
  for update;

  if not found then
    raise exception 'NO_EMPLOYEE: Profil karyawan tidak ditemukan.';
  end if;

  select * into v_existing
  from public.attendance_records
  where employee_id = v_emp_id
    and attendance_date = p_attendance_date
  for update;

  if found then
    if v_existing.status = 'OFF' and v_existing.source = 'self-off' then
      return to_jsonb(v_existing);
    end if;
    raise exception 'OFF_CONFLICT: Tanggal tersebut sudah memiliki catatan absensi (%). Hubungi Manajer/HR bila perlu perubahan.',
      v_existing.status;
  end if;

  select type into v_leave_type
  from public.leave_requests
  where employee_id = v_emp_id
    and status in ('Menunggu', 'Disetujui')
    and p_attendance_date between start_date and end_date
  order by created_at desc
  limit 1;

  if found then
    raise exception 'LEAVE_OVERLAP: Anda memiliki pengajuan % yang masih aktif pada tanggal tersebut. OFF tidak dapat dicatat.',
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
    v_emp_id,
    v_employee.name,
    p_attendance_date,
    'OFF',
    null,
    null,
    null,
    '',
    null,
    '',
    'self-off',
    'OFF mandiri oleh karyawan'
  )
  returning * into v_record;

  return to_jsonb(v_record);
end;
$$;

revoke all on function public.set_self_off_day(date) from public, anon;
grant execute on function public.set_self_off_day(date) to authenticated;

create or replace function public.cancel_self_off_day(p_attendance_date date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_emp_id uuid;
  v_employee public.employees%rowtype;
  v_existing public.attendance_records%rowtype;
begin
  v_emp_id := private.current_employee_id();
  if v_emp_id is null then
    raise exception 'NO_EMPLOYEE: Akun ini belum terhubung ke profil karyawan.';
  end if;

  if p_attendance_date is null then
    raise exception 'OFF_DATE_INVALID: Pilih tanggal OFF yang valid.';
  end if;

  perform set_config('app.attendance_mutation_source', 'self-off', true);

  select * into v_employee
  from public.employees
  where id = v_emp_id
  for update;

  if not found then
    raise exception 'NO_EMPLOYEE: Profil karyawan tidak ditemukan.';
  end if;

  select * into v_existing
  from public.attendance_records
  where employee_id = v_emp_id
    and attendance_date = p_attendance_date
  for update;

  if not found then
    raise exception 'OFF_NOT_FOUND: Tidak ada catatan OFF mandiri pada tanggal tersebut.';
  end if;

  if v_existing.status <> 'OFF' or v_existing.source <> 'self-off' then
    raise exception 'OFF_CANCEL_FORBIDDEN: Hanya catatan OFF yang Anda buat sendiri yang dapat dibatalkan. Hubungi Manajer/HR bila perlu perubahan.';
  end if;

  delete from public.attendance_records
  where id = v_existing.id;

  return jsonb_build_object(
    'deleted_id', v_existing.id,
    'attendance_date', v_existing.attendance_date
  );
end;
$$;

revoke all on function public.cancel_self_off_day(date) from public, anon;
grant execute on function public.cancel_self_off_day(date) to authenticated;
