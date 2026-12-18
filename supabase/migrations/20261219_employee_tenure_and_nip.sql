-- Migrasi: Tambah kolom NIP dan Tanggal Mulai Kerja (join_date) pada public.employees
alter table public.employees add column if not exists nip text not null default '';
alter table public.employees add column if not exists join_date date;
