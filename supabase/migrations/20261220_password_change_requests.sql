-- Migrasi: Permintaan Izin Ganti Password (Persetujuan HR, sekali pakai 24 jam, tanpa simpan password di DB)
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

grant select, insert, update, delete on public.password_change_requests to authenticated;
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

do $$
begin
  alter publication supabase_realtime add table public.password_change_requests;
exception
  when duplicate_object then null;
end $$;
