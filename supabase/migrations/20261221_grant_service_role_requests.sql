-- Migrasi: Berikan hak akses DML service_role pada tabel pengajuan agar Edge Function (change-own-password, dll.) dapat membaca/memperbarui status izin.
grant select, insert, update, delete on public.password_change_requests to service_role;
grant select, insert, update, delete on public.device_change_requests to service_role;
