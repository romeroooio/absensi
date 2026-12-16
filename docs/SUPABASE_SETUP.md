# Panduan Setup Database Supabase — GSU Absensi

Ikuti langkah berikut untuk menjalankan sistem **GSU Absensi** secara nyata dengan Supabase (Database PostgreSQL, Auth, RLS, Realtime, dan Edge Functions).

## 1. Jalankan Skema SQL & Seed Kantor

1. Buka [Supabase Dashboard](https://supabase.com/dashboard) dan pilih proyekmu.
2. Masuk ke menu **SQL Editor** → **New query**.
3. Salin seluruh isi file [`supabase/schema.sql`](../supabase/schema.sql) lalu klik **Run**.
4. Pastikan eksekusi berhasil tanpa error. Skrip ini otomatis membuat:
   - **7 tabel utama:** `offices`, `office_shifts`, `employees`, `user_profiles`, `attendance_records`, `leave_requests`, dan `device_change_requests`.
   - **4 RPC `SECURITY DEFINER`:** `register_first_trusted_device`, `submit_qr_attendance` (validasi shift, geofence *fail-closed*, akurasi GPS, device binding, dan waktu WITA), `decide_leave_request`, dan `decide_device_change_request`.
   - Seed 6 kantor resmi dan jadwal shift sesuai [`README.md`](../README.md) dan [`AGENTS.md`](../AGENTS.md).
   - Kebijakan keamanan **Row Level Security (RLS)** ketat dan publikasi **Realtime**.

> **Catatan untuk database yang sudah berjalan:** Terapkan skrip inkremental di [`supabase/migrations/`](../supabase/migrations) sesuai urutan tanggal (`20261213_office_geofence.sql` → `20261214_device_binding.sql` → `20261216_tanahlot1_pagisore_shift.sql` → `20261216_cleanup_indexes.sql` → `20261217_security_hardening_p0.sql` → `20261218_transactions_p1.sql`).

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
   - Atur **koordinat (`latitude`, `longitude`) dan `radius_meters` keenam kantor** melalui menu **Persetujuan HR → Lokasi Kantor** (wajib diisi karena geofence bersifat *fail-closed*).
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
