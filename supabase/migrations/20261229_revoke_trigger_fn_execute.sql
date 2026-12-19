-- Migrasi: Cabut hak EXECUTE langsung pada fungsi trigger prevent_overlapping_leave_request.
-- Trigger BEFORE INSERT/UPDATE pada public.leave_requests tetap berjalan normal tanpa
-- GRANT EXECUTE ke role authenticated (menyamai log_attendance_audit di 20261228).
revoke all on function public.prevent_overlapping_leave_request() from public, anon, authenticated;
