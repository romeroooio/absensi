-- GSU Absensi — Skema Database Supabase (PostgreSQL + RLS + Realtime)
-- Jalankan seluruh skrip ini di Supabase Dashboard -> SQL Editor.

create extension if not exists pgcrypto;

-- Schema private (tidak diekspos ke Data API) untuk fungsi helper RLS
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- 1. Tabel Kantor
create table if not exists public.offices (
  id text primary key,
  name text not null,
  latitude double precision,
  longitude double precision,
  radius_meters integer check (radius_meters is null or (radius_meters >= 10 and radius_meters <= 5000)),
  created_at timestamptz not null default now()
);

alter table public.offices add column if not exists latitude double precision;
alter table public.offices add column if not exists longitude double precision;
alter table public.offices add column if not exists radius_meters integer;
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'offices_radius_meters_check'
      and conrelid = 'public.offices'::regclass
  ) then
    alter table public.offices
      add constraint offices_radius_meters_check
      check (radius_meters is null or (radius_meters >= 10 and radius_meters <= 5000));
  end if;
end $$;

-- 2. Tabel Shift per Kantor
create table if not exists public.office_shifts (
  id uuid primary key default gen_random_uuid(),
  office_id text not null references public.offices(id) on delete cascade,
  shift_code text not null check (shift_code in ('pagi', 'mid', 'sore', 'pagi-sore')),
  label text not null,
  start_time time not null,
  end_time time not null,
  weekend_end_time time,
  is_active boolean not null default true,
  checkin_open_time time,
  checkin_close_time time,
  checkout_open_time time,
  weekend_checkout_open_time time,
  checkout_close_time time,
  sort_order smallint not null default 0,
  unique (office_id, shift_code)
);

alter table public.office_shifts
  add column if not exists is_active boolean not null default true,
  add column if not exists checkin_open_time time,
  add column if not exists checkin_close_time time,
  add column if not exists checkout_open_time time,
  add column if not exists weekend_checkout_open_time time,
  add column if not exists checkout_close_time time;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'office_shifts_time_order_check'
      and conrelid = 'public.office_shifts'::regclass
  ) then
    alter table public.office_shifts
      add constraint office_shifts_time_order_check
      check (end_time > start_time and (weekend_end_time is null or weekend_end_time > start_time));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'office_shifts_checkin_window_check'
      and conrelid = 'public.office_shifts'::regclass
  ) then
    alter table public.office_shifts
      add constraint office_shifts_checkin_window_check
      check (checkin_open_time is null or checkin_close_time is null or checkin_open_time <= checkin_close_time);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'office_shifts_checkout_window_check'
      and conrelid = 'public.office_shifts'::regclass
  ) then
    alter table public.office_shifts
      add constraint office_shifts_checkout_window_check
      check (
        (checkout_open_time is null or checkout_close_time is null or checkout_open_time <= checkout_close_time)
        and (weekend_checkout_open_time is null or checkout_close_time is null or weekend_checkout_open_time <= checkout_close_time)
      );
  end if;
end $$;

-- 3. Tabel Karyawan
create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  nip text not null default '',
  name text not null,
  initials text not null,
  role text not null default 'Karyawan',
  division text not null default 'Umum',
  email text unique,
  phone text not null default '',
  join_date date,
  work_schedule text not null default '-',
  off_weekdays smallint[] not null default '{}',
  leave_quota integer not null default 0 check (leave_quota >= 0),
  used_leave integer not null default 0 check (used_leave >= 0),
  office_id text references public.offices(id) on delete set null,
  trusted_device_id text,
  trusted_device_label text not null default '',
  trusted_device_bound_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.employees add column if not exists nip text not null default '';
alter table public.employees add column if not exists join_date date;
alter table public.employees add column if not exists trusted_device_id text;
alter table public.employees add column if not exists trusted_device_label text not null default '';
alter table public.employees add column if not exists trusted_device_bound_at timestamptz;

create unique index if not exists idx_employees_trusted_device_unique
  on public.employees (trusted_device_id)
  where trusted_device_id is not null;

-- 4. Tabel Profil Akun (menghubungkan auth.users ke peran dan karyawan)
create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'employee' check (role in ('manager', 'employee')),
  employee_id uuid unique references public.employees(id) on delete set null,
  display_name text not null default '',
  created_at timestamptz not null default now()
);

-- 5. Tabel Catatan Absensi Harian
create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  employee_name text not null,
  attendance_date date not null,
  status text not null check (status in ('Hadir', 'Terlambat', 'Izin', 'Sakit', 'Cuti', 'Tidak Hadir', 'OFF')),
  check_in_time text,
  check_out_time text,
  office_id text references public.offices(id) on delete set null,
  office_name text not null default '',
  shift_code text check (shift_code is null or shift_code in ('pagi', 'mid', 'sore', 'pagi-sore')),
  shift_label text not null default '',
  source text not null default 'manual' check (source in ('manual', 'qr-absen', 'self-off')),
  note text not null default '',
  check_in_device_id text,
  check_in_lat double precision,
  check_in_lng double precision,
  check_in_accuracy double precision,
  check_in_distance_meters integer,
  check_out_lat double precision,
  check_out_lng double precision,
  check_out_accuracy double precision,
  check_out_distance_meters integer,
  fraud_flags text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (employee_id, attendance_date)
);

-- Kolom telemetri Anti-Fraud Fase 1 untuk DB lama yang menjalankan schema.sql ulang.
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

-- 5b. Tabel audit append-only edit manual HR atas attendance_records (Fase 1).
-- Sengaja tanpa FK: jejak audit tetap utuh meski record/karyawan terhapus.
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

-- 6. Tabel Pengajuan Cuti / Izin Sakit
create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  employee_name text not null,
  division text not null default 'Umum',
  type text not null check (type in ('Cuti', 'Izin Sakit')),
  start_date date not null,
  end_date date not null,
  check (end_date >= start_date),
  reason text not null,
  status text not null default 'Menunggu' check (status in ('Menunggu', 'Disetujui', 'Ditolak')),
  submitted_at date not null default current_date,
  decision_note text not null default '',
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Index foreign key & query utama
create index if not exists idx_employees_office_id on public.employees (office_id);
create index if not exists idx_employees_name_lower on public.employees (lower(name));
create index if not exists idx_attendance_date on public.attendance_records (attendance_date desc);
create index if not exists idx_attendance_records_office_id on public.attendance_records (office_id);
create index if not exists idx_attendance_records_same_day_device
  on public.attendance_records (attendance_date, check_in_device_id)
  where check_in_device_id is not null;
create index if not exists idx_attendance_audit_logs_created_at
  on public.attendance_audit_logs (created_at desc);
create index if not exists idx_attendance_audit_logs_employee_date
  on public.attendance_audit_logs (employee_id, attendance_date);
create index if not exists idx_leave_requests_employee_id on public.leave_requests (employee_id);
create index if not exists idx_leave_requests_status on public.leave_requests (status);
create index if not exists idx_leave_requests_dates on public.leave_requests (start_date, end_date);
create index if not exists idx_leave_requests_decided_by on public.leave_requests (decided_by);

-- Trigger updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_employees_updated_at on public.employees;
create trigger trg_employees_updated_at
  before update on public.employees
  for each row execute function public.set_updated_at();

drop trigger if exists trg_attendance_updated_at on public.attendance_records;
create trigger trg_attendance_updated_at
  before update on public.attendance_records
  for each row execute function public.set_updated_at();

-- Audit append-only Fase 1: catat setiap mutasi langsung attendance_records di luar RPC QR.
-- Mutasi QR di dalam submit_qr_attendance membawa penanda transaksi
-- (app.attendance_mutation_source = 'qr-absen') dan dilewati di sini.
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

drop trigger if exists trg_attendance_records_audit_log on public.attendance_records;
create trigger trg_attendance_records_audit_log
  after insert or update or delete on public.attendance_records
  for each row
  execute function public.log_attendance_audit();

drop trigger if exists trg_leave_requests_updated_at on public.leave_requests;
create trigger trg_leave_requests_updated_at
  before update on public.leave_requests
  for each row execute function public.set_updated_at();

-- Anti-overlap cuti/izin: status aktif (Menunggu/Disetujui) tidak boleh tumpang tindih
-- untuk karyawan yang sama agar kuota tidak terpotong dua kali.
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

revoke all on function public.prevent_overlapping_leave_request() from public, anon, authenticated;

drop trigger if exists trg_leave_requests_no_overlap on public.leave_requests;
create trigger trg_leave_requests_no_overlap
  before insert or update of employee_id, start_date, end_date, status
  on public.leave_requests
  for each row
  when (new.status in ('Menunggu', 'Disetujui'))
  execute function public.prevent_overlapping_leave_request();

-- Helper RLS pada schema private (non-exposed)
create or replace function private.is_manager()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.user_profiles
      where user_id = (select auth.uid())
        and role = 'manager'
    );
$$;

create or replace function private.current_employee_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select employee_id
  from public.user_profiles
  where user_id = (select auth.uid())
  limit 1;
$$;

revoke all on function private.is_manager() from public, anon;
revoke all on function private.current_employee_id() from public, anon;
grant execute on function private.is_manager(), private.current_employee_id() to authenticated;

-- Grant akses Data API yang sesuai + aktifkan RLS di semua tabel public
revoke select on public.offices, public.office_shifts from anon;
grant select on public.offices, public.office_shifts to authenticated;
grant select (id, name) on public.offices to anon;
grant select (
  id, office_id, shift_code, label, start_time, end_time, weekend_end_time,
  is_active, checkin_open_time, checkin_close_time, checkout_open_time,
  weekend_checkout_open_time, checkout_close_time, sort_order
) on public.office_shifts to anon;
grant insert, update, delete on public.offices, public.office_shifts to authenticated;
grant select, insert, update, delete on public.employees, public.user_profiles, public.attendance_records, public.leave_requests, public.device_change_requests to authenticated;
revoke all on public.attendance_audit_logs from anon;
revoke insert, update, delete on public.attendance_audit_logs from authenticated;
grant select on public.attendance_audit_logs to authenticated;
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;

alter table public.offices enable row level security;
alter table public.office_shifts enable row level security;
alter table public.employees enable row level security;
alter table public.user_profiles enable row level security;
alter table public.attendance_records enable row level security;
alter table public.attendance_audit_logs enable row level security;
alter table public.leave_requests enable row level security;
alter table public.device_change_requests enable row level security;

-- Policies: offices
drop policy if exists "offices_select_public" on public.offices;
create policy "offices_select_public"
  on public.offices for select
  to anon, authenticated
  using (true);

drop policy if exists "offices_insert_manager" on public.offices;
create policy "offices_insert_manager"
  on public.offices for insert
  to authenticated
  with check (private.is_manager());

drop policy if exists "offices_update_manager" on public.offices;
create policy "offices_update_manager"
  on public.offices for update
  to authenticated
  using (private.is_manager())
  with check (private.is_manager());

drop policy if exists "offices_delete_manager" on public.offices;
create policy "offices_delete_manager"
  on public.offices for delete
  to authenticated
  using (private.is_manager());

-- Policies: office_shifts
drop policy if exists "office_shifts_select_public" on public.office_shifts;
create policy "office_shifts_select_public"
  on public.office_shifts for select
  to anon, authenticated
  using (true);

drop policy if exists "office_shifts_insert_manager" on public.office_shifts;
create policy "office_shifts_insert_manager"
  on public.office_shifts for insert
  to authenticated
  with check (private.is_manager());

drop policy if exists "office_shifts_update_manager" on public.office_shifts;
create policy "office_shifts_update_manager"
  on public.office_shifts for update
  to authenticated
  using (private.is_manager())
  with check (private.is_manager());

drop policy if exists "office_shifts_delete_manager" on public.office_shifts;
create policy "office_shifts_delete_manager"
  on public.office_shifts for delete
  to authenticated
  using (private.is_manager());

-- Policies: user_profiles
drop policy if exists "user_profiles_select_self_or_manager" on public.user_profiles;
create policy "user_profiles_select_self_or_manager"
  on public.user_profiles for select
  to authenticated
  using ((select auth.uid()) = user_id or private.is_manager());

drop policy if exists "user_profiles_insert_manager" on public.user_profiles;
create policy "user_profiles_insert_manager"
  on public.user_profiles for insert
  to authenticated
  with check (private.is_manager());

drop policy if exists "user_profiles_update_manager" on public.user_profiles;
create policy "user_profiles_update_manager"
  on public.user_profiles for update
  to authenticated
  using (private.is_manager())
  with check (private.is_manager());

drop policy if exists "user_profiles_delete_manager" on public.user_profiles;
create policy "user_profiles_delete_manager"
  on public.user_profiles for delete
  to authenticated
  using (private.is_manager());

-- Policies: employees
drop policy if exists "employees_select_authenticated" on public.employees;
create policy "employees_select_authenticated"
  on public.employees for select
  to authenticated
  using (private.is_manager() or id = private.current_employee_id());

drop policy if exists "employees_insert_manager" on public.employees;
create policy "employees_insert_manager"
  on public.employees for insert
  to authenticated
  with check (private.is_manager());

drop policy if exists "employees_update_manager" on public.employees;
create policy "employees_update_manager"
  on public.employees for update
  to authenticated
  using (private.is_manager())
  with check (private.is_manager());

drop policy if exists "employees_delete_manager" on public.employees;
create policy "employees_delete_manager"
  on public.employees for delete
  to authenticated
  using (private.is_manager());

-- Policies: attendance_records
drop policy if exists "attendance_select_authenticated" on public.attendance_records;
create policy "attendance_select_authenticated"
  on public.attendance_records for select
  to authenticated
  using (private.is_manager() or employee_id = private.current_employee_id());

drop policy if exists "attendance_insert_manager_or_own_qr" on public.attendance_records;
drop policy if exists "attendance_update_manager_or_own_qr" on public.attendance_records;

drop policy if exists "attendance_insert_manager" on public.attendance_records;
create policy "attendance_insert_manager"
  on public.attendance_records for insert
  to authenticated
  with check (private.is_manager());

drop policy if exists "attendance_update_manager" on public.attendance_records;
create policy "attendance_update_manager"
  on public.attendance_records for update
  to authenticated
  using (private.is_manager())
  with check (private.is_manager());

drop policy if exists "attendance_delete_manager" on public.attendance_records;
create policy "attendance_delete_manager"
  on public.attendance_records for delete
  to authenticated
  using (private.is_manager());

-- Policies: attendance_audit_logs (Fase 1). SELECT khusus Manajer/HR; tidak ada
-- policy INSERT/UPDATE/DELETE — hanya ditulis trigger SECURITY DEFINER.
drop policy if exists "attendance_audit_logs_manager_select" on public.attendance_audit_logs;
create policy "attendance_audit_logs_manager_select"
  on public.attendance_audit_logs for select
  to authenticated
  using (private.is_manager());

-- Policies: leave_requests
drop policy if exists "leave_requests_select_authenticated" on public.leave_requests;
create policy "leave_requests_select_authenticated"
  on public.leave_requests for select
  to authenticated
  using (private.is_manager() or employee_id = private.current_employee_id());

drop policy if exists "leave_requests_insert_manager_or_own_pending" on public.leave_requests;
create policy "leave_requests_insert_manager_or_own_pending"
  on public.leave_requests for insert
  to authenticated
  with check (
    private.is_manager()
    or (employee_id = private.current_employee_id() and status = 'Menunggu')
  );

drop policy if exists "leave_requests_update_manager" on public.leave_requests;
create policy "leave_requests_update_manager"
  on public.leave_requests for update
  to authenticated
  using (private.is_manager())
  with check (private.is_manager());

drop policy if exists "leave_requests_delete_manager" on public.leave_requests;
create policy "leave_requests_delete_manager"
  on public.leave_requests for delete
  to authenticated
  using (private.is_manager());

-- Tabel & Policies: device_change_requests (Permintaan Izin Perangkat Baru)
create table if not exists public.device_change_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  employee_name text not null,
  division text not null default 'Umum',
  current_device_label text not null default '',
  requested_device_id text not null,
  requested_device_label text not null,
  conflict_employee_id uuid references public.employees(id) on delete set null,
  conflict_employee_name text not null default '',
  reason text not null,
  status text not null default 'Menunggu' check (status in ('Menunggu', 'Disetujui', 'Ditolak')),
  decision_note text not null default '',
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_device_requests_employee
  on public.device_change_requests (employee_id, created_at desc);

create index if not exists idx_device_requests_status
  on public.device_change_requests (status, created_at desc);

create index if not exists idx_device_change_requests_conflict_employee_id
  on public.device_change_requests (conflict_employee_id);

create index if not exists idx_device_change_requests_decided_by
  on public.device_change_requests (decided_by);

-- Satu pengajuan Menunggu per karyawan (duplikat lama ditutup, yang terbaru dipertahankan).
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

create unique index if not exists idx_device_requests_one_pending_per_employee
  on public.device_change_requests (employee_id)
  where (status = 'Menunggu');

grant select, insert, update, delete on public.device_change_requests to authenticated, service_role;

drop policy if exists "device_requests_select_own_or_manager" on public.device_change_requests;
create policy "device_requests_select_own_or_manager"
  on public.device_change_requests for select
  to authenticated
  using (private.is_manager() or employee_id = private.current_employee_id());

drop policy if exists "device_requests_insert_manager_or_own_pending" on public.device_change_requests;
create policy "device_requests_insert_manager_or_own_pending"
  on public.device_change_requests for insert
  to authenticated
  with check (
    private.is_manager()
    or (employee_id = private.current_employee_id() and status = 'Menunggu')
  );

drop policy if exists "device_requests_update_manager" on public.device_change_requests;
create policy "device_requests_update_manager"
  on public.device_change_requests for update
  to authenticated
  using (private.is_manager())
  with check (private.is_manager());

drop policy if exists "device_requests_delete_manager" on public.device_change_requests;
create policy "device_requests_delete_manager"
  on public.device_change_requests for delete
  to authenticated
  using (private.is_manager());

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

-- RPC absensi QR: validasi geofence, akurasi GPS, device binding, shift, waktu WITA,
-- telemetri silent + fraud_flags Anti-Fraud Fase 1 (20261228; flag-only, tidak memblokir),
-- guard cuti/izin Disetujui pada check-in (20261232), dan jendela kustom per shift (20261235).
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

-- RPC persetujuan cuti atomik: cek manager, anti double-approve, cek kuota, update used_leave + status.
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

-- RPC persetujuan izin perangkat atomik: cek manager, anti double-approve, transfer/lepas device.
create or replace function public.decide_device_change_request(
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
  v_request public.device_change_requests%rowtype;
  v_employee public.employees%rowtype;
  v_conflict public.employees%rowtype;
  v_updated_request public.device_change_requests%rowtype;
  v_updated_employee public.employees%rowtype;
  v_cleared_employee_id uuid;
  v_note text;
  v_now timestamptz := now();
begin
  if not private.is_manager() then
    raise exception 'FORBIDDEN: Hanya Manajer/HR yang dapat memproses persetujuan.';
  end if;

  v_decision := btrim(coalesce(p_decision, ''));
  if v_decision not in ('Disetujui', 'Ditolak') then
    raise exception 'DECISION_INVALID: Keputusan harus Disetujui atau Ditolak.';
  end if;

  select * into v_request
  from public.device_change_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'REQUEST_NOT_FOUND: Permintaan izin perangkat tidak ditemukan.';
  end if;

  if v_request.status <> 'Menunggu' then
    raise exception 'REQUEST_ALREADY_DECIDED: Permintaan ini sudah diproses sebelumnya.';
  end if;

  select * into v_employee
  from public.employees
  where id = v_request.employee_id
  for update;

  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND: Data karyawan pemohon tidak ditemukan.';
  end if;

  if v_decision = 'Disetujui' then
    select * into v_conflict
    from public.employees
    where trusted_device_id = v_request.requested_device_id
      and id <> v_request.employee_id
    for update;

    if found then
      update public.employees
      set trusted_device_id = null,
          trusted_device_label = '',
          trusted_device_bound_at = null
      where id = v_conflict.id;
      v_cleared_employee_id := v_conflict.id;
    end if;

    update public.employees
    set trusted_device_id = v_request.requested_device_id,
        trusted_device_label = coalesce(nullif(v_request.requested_device_label, ''), 'Perangkat Baru'),
        trusted_device_bound_at = v_now
    where id = v_request.employee_id
    returning * into v_updated_employee;
  end if;

  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if v_note is null then
    v_note := case
      when v_decision = 'Disetujui' then 'Perangkat baru disetujui oleh HR.'
      else ''
    end;
  end if;

  update public.device_change_requests
  set status = v_decision,
      decision_note = v_note,
      decided_by = auth.uid(),
      decided_at = v_now
  where id = p_request_id
  returning * into v_updated_request;

  return jsonb_build_object(
    'request', to_jsonb(v_updated_request),
    'updated_employee', case
      when v_updated_employee.id is not null then to_jsonb(v_updated_employee)
      else null
    end,
    'cleared_employee_id', v_cleared_employee_id
  );
end;
$$;

revoke all on function public.decide_device_change_request(uuid, text, text) from public, anon;
grant execute on function public.decide_device_change_request(uuid, text, text) to authenticated;

-- Permintaan Izin Ganti Password (Persetujuan HR, sekali pakai 24 jam, tanpa simpan password di DB)
create table if not exists public.password_change_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  employee_name text not null,
  division text not null default 'Umum',
  reason text not null,
  status text not null default 'Menunggu' check (status in ('Menunggu', 'Disetujui', 'Ditolak')),
  decision_note text not null default '',
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  expires_at timestamptz,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_password_requests_employee
  on public.password_change_requests (employee_id, created_at desc);

create index if not exists idx_password_requests_status
  on public.password_change_requests (status, created_at desc);

create index if not exists idx_password_requests_user_id
  on public.password_change_requests (user_id);

create index if not exists idx_password_requests_decided_by
  on public.password_change_requests (decided_by);

-- Satu pengajuan Menunggu per karyawan (duplikat lama ditutup, yang terbaru dipertahankan).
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

create unique index if not exists idx_password_requests_one_pending_per_employee
  on public.password_change_requests (employee_id)
  where (status = 'Menunggu');

grant select, insert, update, delete on public.password_change_requests to authenticated, service_role;
alter table public.password_change_requests enable row level security;

drop policy if exists "password_requests_select_own_or_manager" on public.password_change_requests;
create policy "password_requests_select_own_or_manager"
  on public.password_change_requests for select
  to authenticated
  using (private.is_manager() or employee_id = private.current_employee_id());

drop policy if exists "password_requests_insert_manager_or_own_pending" on public.password_change_requests;
create policy "password_requests_insert_manager_or_own_pending"
  on public.password_change_requests for insert
  to authenticated
  with check (
    private.is_manager()
    or (
      employee_id = private.current_employee_id()
      and user_id = (select auth.uid())
      and status = 'Menunggu'
      and used_at is null
      and expires_at is null
    )
  );

drop policy if exists "password_requests_update_manager" on public.password_change_requests;
create policy "password_requests_update_manager"
  on public.password_change_requests for update
  to authenticated
  using (private.is_manager())
  with check (private.is_manager());

drop policy if exists "password_requests_delete_manager" on public.password_change_requests;
create policy "password_requests_delete_manager"
  on public.password_change_requests for delete
  to authenticated
  using (private.is_manager());

create or replace function public.decide_password_change_request(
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
  v_request public.password_change_requests%rowtype;
  v_updated public.password_change_requests%rowtype;
  v_note text;
  v_now timestamptz := now();
  v_expires_at timestamptz;
begin
  if not private.is_manager() then
    raise exception 'FORBIDDEN: Hanya Manajer/HR yang dapat memproses persetujuan.';
  end if;

  v_decision := btrim(coalesce(p_decision, ''));
  if v_decision not in ('Disetujui', 'Ditolak') then
    raise exception 'DECISION_INVALID: Keputusan harus Disetujui atau Ditolak.';
  end if;

  select * into v_request
  from public.password_change_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'REQUEST_NOT_FOUND: Permintaan izin ganti password tidak ditemukan.';
  end if;

  if v_request.status <> 'Menunggu' then
    raise exception 'REQUEST_ALREADY_DECIDED: Permintaan ini sudah diproses sebelumnya.';
  end if;

  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if v_decision = 'Disetujui' then
    v_expires_at := v_now + interval '24 hours';
    if v_note is null then
      v_note := 'Izin ganti password disetujui oleh HR (berlaku 24 jam).';
    end if;
  else
    v_expires_at := null;
    if v_note is null then
      v_note := '';
    end if;
  end if;

  update public.password_change_requests
  set status = v_decision,
      decision_note = v_note,
      decided_by = auth.uid(),
      decided_at = v_now,
      expires_at = v_expires_at
  where id = p_request_id
  returning * into v_updated;

  return jsonb_build_object(
    'request', to_jsonb(v_updated)
  );
end;
$$;

revoke all on function public.decide_password_change_request(uuid, text, text) from public, anon;
grant execute on function public.decide_password_change_request(uuid, text, text) to authenticated;

-- 20261230 + 20261232 + 20261233: Tabel pengajuan izin terlambat, RPC server-authoritative
-- (submit_late_checkin_request, decide_late_checkin_request), dan lockdown direct write.
create table if not exists public.late_checkin_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  employee_name text not null,
  division text not null default 'Umum',
  attendance_date date not null,
  office_id text not null references public.offices(id) on delete restrict,
  office_name text not null,
  shift_code text not null check (shift_code in ('pagi', 'mid', 'sore', 'pagi-sore')),
  shift_label text not null,
  requested_time text not null,
  reason text not null,
  status text not null default 'Menunggu' check (status in ('Menunggu', 'Disetujui', 'Ditolak')),
  decision_note text not null default '',
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_late_checkin_requests_employee
  on public.late_checkin_requests (employee_id, attendance_date desc);

create index if not exists idx_late_checkin_requests_status_created
  on public.late_checkin_requests (status, created_at desc);

create unique index if not exists uq_late_checkin_requests_one_pending_per_day
  on public.late_checkin_requests (employee_id, attendance_date)
  where status = 'Menunggu';

-- Constraint data (20261232, NOT VALID agar rollout produksi aman): format jam HH:MM 24 jam
-- dan panjang alasan 5-500 karakter setelah trim.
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

alter table public.late_checkin_requests enable row level security;

-- Direct write dikunci (setara migrasi 20261233): satu-satunya jalur tulis adalah RPC
-- SECURITY DEFINER submit_late_checkin_request (pengajuan) dan decide_late_checkin_request
-- (keputusan HR). authenticated hanya boleh SELECT sesuai RLS; service_role tetap penuh.
revoke insert, update, delete on public.late_checkin_requests from authenticated;
grant select on public.late_checkin_requests to authenticated;
grant select, insert, update, delete on public.late_checkin_requests to service_role;

drop policy if exists "late_checkin_select_authenticated" on public.late_checkin_requests;
create policy "late_checkin_select_authenticated"
  on public.late_checkin_requests for select
  to authenticated
  using (private.is_manager() or employee_id = private.current_employee_id());

-- Policy tulis langsung lama (insert_authenticated, update_manager, delete_manager) dihapus
-- agar DB yang menjalankan ulang schema.sql juga terkunci.
drop policy if exists "late_checkin_insert_authenticated" on public.late_checkin_requests;
drop policy if exists "late_checkin_update_manager" on public.late_checkin_requests;
drop policy if exists "late_checkin_delete_manager" on public.late_checkin_requests;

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
    v_close_min := case
      when v_shift.checkin_close_time is not null
        then extract(hour from v_shift.checkin_close_time)::integer * 60
          + extract(minute from v_shift.checkin_close_time)::integer
      else least(1439, v_start_min + 30)
    end;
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

-- RPC pengajuan Izin Terlambat server-authoritative (20261232): field diturunkan dari DB + WITA.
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

-- RPC OFF (Libur) mandiri oleh karyawan (tanpa persetujuan, pilih tanggal, batal sendiri)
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

-- Seed 6 kantor resmi sesuai docs/ABSENSI_CHECKIN_CHECKOUT.md
insert into public.offices (id, name) values
  ('tanah-lot-1', 'Tanah Lot 1'),
  ('tanah-lot-2', 'Tanah Lot 2'),
  ('sanur', 'Sanur'),
  ('tanjung-benoa', 'Tanjung Benoa'),
  ('ks-square', 'KS Square'),
  ('semat', 'Semat')
on conflict (id) do update set name = excluded.name;

-- Seed jadwal shift resmi per kantor
insert into public.office_shifts (office_id, shift_code, label, start_time, end_time, weekend_end_time, checkout_open_time, sort_order) values
  ('tanah-lot-1', 'pagi', 'Pagi (08.00–15.30)', '08:00', '15:30', null, null, 1),
  ('tanah-lot-1', 'sore', 'Sore (11.30–19.00)', '11:30', '19:00', null, null, 3),
  ('tanah-lot-1', 'pagi-sore', 'Pagi dan Sore (08.00–19.00)', '08:00', '19:00', null, null, 4),
  ('tanah-lot-2', 'sore', 'Sore (11.00–19.00)', '11:00', '19:00', null, '18:40', 3),
  ('sanur', 'pagi', 'Pagi (07.00–15.00)', '07:00', '15:00', null, null, 1),
  ('tanjung-benoa', 'pagi', 'Pagi (08.00–15.30)', '08:00', '15:30', null, null, 1),
  ('tanjung-benoa', 'sore', 'Sore (15.30–23.00)', '15:30', '23:00', '22:00', null, 3),
  ('tanjung-benoa', 'pagi-sore', 'Pagi dan Sore (08.00–23.00)', '08:00', '23:00', '22:00', null, 4),
  ('ks-square', 'pagi', 'Pagi (08.00–15.30)', '08:00', '15:30', null, null, 1),
  ('ks-square', 'sore', 'Sore (14.30–22.00)', '14:30', '22:00', null, null, 3),
  ('ks-square', 'pagi-sore', 'Pagi dan Sore (08.00–22.00)', '08:00', '22:00', null, null, 4),
  ('semat', 'pagi', 'Pagi (08.00–15.30)', '08:00', '15:30', null, null, 1),
  ('semat', 'mid', 'Mid (10.00–18.00)', '10:00', '18:00', null, null, 2),
  ('semat', 'sore', 'Sore (15.30–23.00)', '15:30', '23:00', null, null, 3),
  ('semat', 'pagi-sore', 'Pagi dan Sore (08.00–23.00)', '08:00', '23:00', null, null, 4)
on conflict (office_id, shift_code) do update
set
  label = excluded.label,
  start_time = excluded.start_time,
  end_time = excluded.end_time,
  weekend_end_time = excluded.weekend_end_time,
  checkout_open_time = excluded.checkout_open_time,
  sort_order = excluded.sort_order;

-- Aktifkan Realtime untuk sinkronisasi otomatis lintas perangkat
do $$
begin
  alter publication supabase_realtime add table public.office_shifts, public.employees, public.attendance_records, public.leave_requests, public.device_change_requests, public.password_change_requests, public.late_checkin_requests;
exception
  when duplicate_object then null;
end $$;

-- ============================================================================
-- CONTOH MENGHUBUNGKAN AKUN PERTAMA SETELAH MEMBUAT USER DI SUPABASE AUTH
-- (Jalankan secara manual setelah membuat user di Authentication -> Users)
-- ============================================================================
-- 1) Menjadikan akun sebagai Manajer/HR:
-- insert into public.user_profiles (user_id, role, display_name)
-- values ('UUID_USER_AUTH_HR', 'manager', 'Admin HR')
-- on conflict (user_id) do update set role = 'manager', display_name = excluded.display_name;
--
-- 2) Menghubungkan akun Karyawan ke baris public.employees:
-- insert into public.user_profiles (user_id, role, employee_id, display_name)
-- values ('UUID_USER_AUTH_KARYAWAN', 'employee', 'UUID_BARIS_EMPLOYEES', 'Nama Karyawan')
-- on conflict (user_id) do update set
--   role = 'employee',
--   employee_id = excluded.employee_id,
--   display_name = excluded.display_name;
