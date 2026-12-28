-- Migrasi B (Direct-Write Lockdown): kunci semua tulis langsung ke public.late_checkin_requests.
--
-- ============================================================================
-- PERINGATAN URUTAN DEPLOY — JALANKAN MIGRASI INI HANYA SETELAH PR #9 DI-MERGE DAN VERCEL READY:
--   1. Migrasi 20261232_late_checkin_rpc_hardening.sql sudah dijalankan di Supabase Production
--      (setelah prasyarat 20261231_tanjung_benoa_weekend_end_time.sql terkonfirmasi terpasang).
--   2. PR #9 (createLateCheckinRequestInDb -> RPC submit_late_checkin_request) sudah
--      di-merge ke main dan deploy Vercel berstatus READY.
-- Jika dijalankan lebih awal, frontend lama yang masih direct INSERT ke late_checkin_requests
-- akan gagal "permission denied" / RLS violation.
-- ============================================================================
--
-- Setelah migrasi ini:
-- - authenticated hanya dapat SELECT (policy late_checkin_select_authenticated tetap ada,
--   dibatasi ke milik sendiri atau Manajer/HR).
-- - Satu-satunya jalur tulis adalah RPC SECURITY DEFINER:
--     * public.submit_late_checkin_request  (pengajuan baru, status 'Menunggu')
--     * public.decide_late_checkin_request  (keputusan HR, status 'Disetujui'/'Ditolak')
--   Keduanya berjalan dengan hak pemilik fungsi sehingga grant/service_role tetap utuh.
-- - service_role (backend/Edge Function) tidak diubah haknya.
-- Idempoten: drop policy if exists + revoke/grant berulang aman.

drop policy if exists "late_checkin_insert_authenticated" on public.late_checkin_requests;
drop policy if exists "late_checkin_update_manager" on public.late_checkin_requests;
drop policy if exists "late_checkin_delete_manager" on public.late_checkin_requests;

revoke insert, update, delete on public.late_checkin_requests from authenticated;
grant select on public.late_checkin_requests to authenticated;
