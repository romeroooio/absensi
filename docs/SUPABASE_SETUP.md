# Panduan Setup Database Supabase — GSU Absensi

Ikuti langkah berikut untuk menjalankan sistem **GSU Absensi** secara nyata dengan Supabase (Database PostgreSQL, Auth, RLS, Realtime, dan Edge Functions).

## 1. Jalankan Skema SQL & Seed Kantor

1. Buka [Supabase Dashboard](https://supabase.com/dashboard) dan pilih proyekmu.
2. Masuk ke menu **SQL Editor** → **New query**.
3. Salin seluruh isi file [`supabase/schema.sql`](../supabase/schema.sql) lalu klik **Run**.
4. Pastikan eksekusi berhasil tanpa error. Skrip ini otomatis membuat:
   - **10 tabel utama:** `offices`, `office_shifts`, `employees`, `user_profiles`, `attendance_records`, `leave_requests`, `device_change_requests`, `password_change_requests`, `late_checkin_requests`, dan `attendance_audit_logs` (audit append-only edit manual HR, Fase 1; SELECT khusus Manajer/HR, ditulis hanya oleh trigger `SECURITY DEFINER`).
   - **9 RPC `SECURITY DEFINER`:** `register_first_trusted_device` & `submit_qr_attendance` (validasi shift, jendela check-in `-10` s.d. `+30` menit, geofence bila kantor terkonfigurasi — fail-open sementara bila belum, akurasi GPS, waktu WITA, dan guard cuti/izin `Disetujui` pada check-in; Device Binding saat ini nonaktif via migrasi `20261226`), `decide_leave_request` (menolak approval bila sudah ada check-in/Izin Terlambat aktif pada rentang tanggal), `decide_device_change_request`, `decide_password_change_request`, `decide_late_checkin_request` (persetujuan Izin Terlambat yang memvalidasi ulang kantor/shift/jam dan otomatis mencatat status `'Terlambat'`), `submit_late_checkin_request` (pengajuan Izin Terlambat server-authoritative — seluruh field diturunkan dari DB + WITA, mengunci baris karyawan, menolak bila jendela check-in QR masih terbuka, ada cuti/izin aktif, atau jam selesai shift sudah lewat), serta `set_self_off_day` & `cancel_self_off_day` (OFF/Libur mandiri karyawan tanpa persetujuan, pilih tanggal, tanpa batas OFF, batal sendiri khusus `source = 'self-off'`).
   - **2 Edge Functions** (`verify_jwt: true`, diatur di [`supabase/config.toml`](../supabase/config.toml)): `create-employee-account` (wajib peran manager) dan `change-own-password` (wajib izin ganti password yang sudah disetujui HR).
   - Seed 6 kantor resmi dan jadwal shift sesuai [`README.md`](../README.md) dan [`AGENTS.md`](../AGENTS.md).
   - Kebijakan keamanan **Row Level Security (RLS)** ketat dan publikasi **Realtime**.

> **Catatan untuk database yang sudah berjalan:** Terapkan skrip inkremental di [`supabase/migrations/`](../supabase/migrations) sesuai urutan tanggal (`20261213_office_geofence.sql` → `20261214_device_binding.sql` → `20261216_tanahlot1_pagisore_shift.sql` → `20261216_cleanup_indexes.sql` → `20261217_security_hardening_p0.sql` → `20261218_transactions_p1.sql` → `20261219_employee_tenure_and_nip.sql` → `20261220_password_change_requests.sql` → `20261221_grant_service_role_requests.sql` → `20261222_allow_qr_without_geofence.sql` → `20261223_tanahlot2_sore_shift_11_19.sql` → `20261224_late_grace_30_minutes.sql` → `20261225_checkin_open_10_minutes_before.sql` → `20261226_temporarily_disable_device_binding.sql` → `20261227_data_integrity_hardening.sql` → `20261228_anti_fraud_telemetry_and_audit.sql` → `20261229_revoke_trigger_fn_execute.sql` → `20261230_late_checkin_approval_and_off_status.sql` → `20261231_tanjung_benoa_weekend_end_time.sql` → `20261232_late_checkin_rpc_hardening.sql` → `20261233_lockdown_late_checkin_direct_writes.sql` → `20261234_harden_late_request_validation.sql` → `20261235_custom_shift_windows.sql` → `20261236_update_gsu_shift_schedules_and_30m_checkin.sql` → `20261237_employee_self_off.sql`).

> **Urutan Deploy Zero-Downtime (migrasi `20261231` → `20261232` → deploy frontend → `20261233` → `20261234`):**
> 0. Pastikan prasyarat **`20261231_tanjung_benoa_weekend_end_time.sql`** sudah terpasang di Supabase Production (kolom `weekend_end_time`, nilai `'22:00'` untuk shift `sore` & `pagi-sore` Tanjung Benoa). `20261232` menggunakan kolom ini; jangan menjalankannya bila kolom belum ada.
> 1. Jalankan **Migration A** `20261232_late_checkin_rpc_hardening.sql` di Supabase Production — backward-compatible, masih membuka direct write `late_checkin_requests` untuk frontend lama.
> 2. Merge frontend rilis (`createLateCheckinRequestInDb` → RPC `submit_late_checkin_request`) dan pastikan deploy Vercel berstatus `READY`.
> 3. Jalankan **Migration B** `20261233_lockdown_late_checkin_direct_writes.sql` di Supabase Production untuk mencabut insert/update/delete langsung oleh `authenticated` pada `late_checkin_requests` (satu-satunya jalur tulis menjadi RPC `SECURITY DEFINER`).
> 4. Jalankan `20261234_harden_late_request_validation.sql` untuk menolak Izin Terlambat setelah jam selesai shift, memvalidasi ulang kantor/shift/jam saat approval, dan memblokir approval cuti bila sudah ada catatan kehadiran atau Izin Terlambat aktif pada rentang tanggal yang sama.

## 2. Buat Akun Login Pertama (Manajer/HR & Karyawan)

1. Buka **Authentication** → **Users** → **Add user** → **Create new user**.
2. Buat akun pertama untuk Manajer/HR (misalnya `hr@perusahaan.com`), lalu salin **User UID** yang dihasilkan.
3. Kembali ke **SQL Editor** dan jalankan query berikut untuk memberi peran `manager`:
   ```sql
   insert into public.user_profiles (user_id, role, display_name)
   values ('TEMPEL_USER_UID_HR', 'manager', 'Admin HR')
   on conflict (user_id) do update
   set role = 'manager', display_name = excluded.display_name;
   ```
4. Setelah login sebagai **Manajer/HR**:
   - Atur **koordinat (`latitude`, `longitude`) dan `radius_meters` keenam kantor** melalui menu **Persetujuan HR → Lokasi Kantor** (geofence fail-open sementara: kantor yang sudah diatur menolak absensi di luar radius, kantor yang belum diatur masih menerima QR tanpa GPS sampai semua kantor terkonfigurasi).
   - Tambahkan data dan akun karyawan di menu **Karyawan** → **Tambah Karyawan** (atau **Persetujuan HR** → **+ Tambah Karyawan**).
5. Jika ingin menghubungkan akun login **Karyawan** secara manual lewat SQL:
   - Buat user di **Authentication** → **Users** untuk karyawan tersebut dan salin **User UID**-nya.
   - Ambil `id` karyawan dari tabel `public.employees`, lalu hubungkan lewat **SQL Editor**:
     ```sql
     insert into public.user_profiles (user_id, role, employee_id, display_name)
     values ('TEMPEL_USER_UID_KARYAWAN', 'employee', 'TEMPEL_ID_EMPLOYEE', 'Nama Karyawan')
     on conflict (user_id) do update
     set role = 'employee',
         employee_id = excluded.employee_id,
         display_name = excluded.display_name;
     ```

## 3. Isi `.env.local` & Jalankan Aplikasi

1. Di **root folder proyek** (tempat `package.json` berada), salin `.env.example` menjadi `.env.local` lalu isi nilainya:
   ```env
   VITE_SUPABASE_URL=https://PROJECT_REF_KAMU.supabase.co
   VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY=PUBLISHABLE_OR_ANON_KEY_KAMU
   ```
   > **Penting:** Gunakan **Publishable / Anon Key**, jangan pernah menaruh `service_role` key di file `.env.local` frontend.
2. Jalankan Vite dari root folder proyek (gunakan `--host` bila ingin diakses dari HP pada Wi-Fi yang sama):
   ```powershell
   npm install
   npm run dev -- --host
   ```

## 4. Daftar URL QR 6 Kantor Resmi

URL produksi QR masing-masing kantor resmi (file PNG siap cetak tersedia di folder [`assets/qr/`](../assets/qr)):

- **Tanah Lot 1:** `https://absensi-psi-nine.vercel.app/absen?kantor=tanah-lot-1`
- **Tanah Lot 2:** `https://absensi-psi-nine.vercel.app/absen?kantor=tanah-lot-2`
- **Sanur:** `https://absensi-psi-nine.vercel.app/absen?kantor=sanur`
- **Tanjung Benoa:** `https://absensi-psi-nine.vercel.app/absen?kantor=tanjung-benoa`
- **KS Square:** `https://absensi-psi-nine.vercel.app/absen?kantor=ks-square`
- **Semat:** `https://absensi-psi-nine.vercel.app/absen?kantor=semat`
