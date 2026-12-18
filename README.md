# GSU Absensi

Aplikasi manajemen absensi karyawan berbasis **React 19 + Vite 6 + Supabase** (Auth, PostgreSQL + RLS, Realtime) dengan halaman scan QR kantor (`/absen`), validasi GPS Geofencing *fail-closed*, penguncian perangkat (*Device Binding*), pengajuan & persetujuan cuti/izin atomik, serta ekspor laporan `.xls`.

> **Untuk developer & AI coding agent:** Baca [`AGENTS.md`](./AGENTS.md) terlebih dahulu untuk peta arsitektur, aturan shift, aturan keamanan, dan keputusan UI/UX yang berlaku di proyek ini.

---

## Link Produksi

- **Website Aplikasi (Login & Dashboard):** https://absensi-psi-nine.vercel.app
- **Repositori GitHub:** https://github.com/romeroooio/absensi

### Link QR Absensi 6 Kantor Resmi

Semua QR Code siap cetak tersedia dalam format PNG di folder [`assets/qr/`](./assets/qr). Parameter query mendukung `?kantor=<id>` maupun `?office=<id>`.

| Kantor | ID Kantor | Jadwal Shift Resmi | URL Tujuan QR | File QR Siap Cetak |
| :--- | :--- | :--- | :--- | :--- |
| **Tanah Lot 1** | `tanah-lot-1` | Pagi (`08.00–16.00`), Sore (`11.00–19.00`), Pagi & Sore (`08.00–19.00`) | https://absensi-psi-nine.vercel.app/absen?kantor=tanah-lot-1 | [`qr-absen-tanah-lot-1.png`](./assets/qr/qr-absen-tanah-lot-1.png) |
| **Tanah Lot 2** | `tanah-lot-2` | Sore (`11.00–16.00`) | https://absensi-psi-nine.vercel.app/absen?kantor=tanah-lot-2 | [`qr-absen-tanah-lot-2.png`](./assets/qr/qr-absen-tanah-lot-2.png) |
| **Sanur** | `sanur` | Pagi (`07.00–15.00`) | https://absensi-psi-nine.vercel.app/absen?kantor=sanur | [`qr-absen-sanur.png`](./assets/qr/qr-absen-sanur.png) |
| **Tanjung Benoa** | `tanjung-benoa` | Pagi (`08.00–16.00`), Sore (`15.00–23.00`), Pagi & Sore (`08.00–23.00`) | https://absensi-psi-nine.vercel.app/absen?kantor=tanjung-benoa | [`qr-absen-tanjung-benoa.png`](./assets/qr/qr-absen-tanjung-benoa.png) |
| **KS Square** | `ks-square` | Pagi (`08.00–16.00`), Sore (`15.00–22.00`), Pagi & Sore (`08.00–22.00`) | https://absensi-psi-nine.vercel.app/absen?kantor=ks-square | [`qr-absen-ks-square.png`](./assets/qr/qr-absen-ks-square.png) |
| **Semat** | `semat` | Pagi (`08.00–16.00`), Mid (`10.00–18.00`), Sore (`15.00–22.00`), Pagi & Sore (`08.00–22.00`) | https://absensi-psi-nine.vercel.app/absen?kantor=semat | [`qr-absen-semat.png`](./assets/qr/qr-absen-semat.png) |

---

## Fitur Utama & Keamanan

- **Dashboard Berbasis Peran (`/`):**
  - **Manajer / HR (`role: 'manager'`):** Rekap kehadiran seluruh karyawan, pencatatan absensi manual, manajemen direktori karyawan, persetujuan cuti/izin & izin ganti perangkat dalam transaksi atomik (`decide_leave_request` & `decide_device_change_request`), pengaturan koordinat GPS & radius per kantor, serta ekspor laporan `.xls`.
  - **Karyawan (`role: 'employee'`):** Ringkasan kehadiran pribadi, status cuti & izin, pengajuan cuti/izin sakit, serta aktivitas harian.
- **Absensi QR Tervalidasi di Server (`/absen`):**
  - Check-in dibuka **1 jam sebelum** jam mulai shift dan ditutup **1 jam setelah** jam mulai shift; tombol otomatis terkunci abu-abu di luar jam.
  - Check-out terbuka **20 menit sebelum** jam selesai shift hingga pukul `23:59`.
  - Seluruh pencatatan QR diproses atomik di server lewat RPC `public.submit_qr_attendance` yang memvalidasi geofence *fail-closed*, akurasi GPS (`<= 150 m`), device binding, jadwal shift, waktu WITA server, serta menentukan status otomatis `'Hadir'` atau `'Terlambat'`.
- **Keamanan Berlapis (Database, Edge Function & HTTP):**
  - **RLS Ketat:** Karyawan hanya dapat membaca data miliknya sendiri (`employees`, `attendance_records`, `leave_requests`, `device_change_requests`), tidak bisa melakukan *direct write* ke `attendance_records`, dan role `anon` hanya bisa membaca `id, name` kantor serta katalog shift.
  - **GPS Geofencing & Device Binding:** Mencegah absensi di luar radius kantor dan titip absen lintas HP (penggunaan perangkat baru wajib persetujuan Manajer/HR).
  - **Edge Function `create-employee-account`:** Membutuhkan `verify_jwt: true`, `role = 'manager'`, dan pembatasan CORS ke allowlist origin resmi.
  - **HTTP Security Headers & Enforcing CSP:** Diterapkan pada semua route melalui [`vercel.json`](./vercel.json) (`Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` dengan `geolocation=(self)`, dan `Content-Security-Policy` enforcing).
- **Sinkronisasi Realtime:** Perubahan data karyawan, absensi, cuti/izin, dan izin perangkat disinkronkan secara otomatis via Supabase Realtime.

---

## Prasyarat

- **Node.js** versi `20 LTS` atau lebih baru
- **npm** dan **Git**
- Akun & proyek **Supabase** (untuk database, Auth, dan Edge Function)

---

## Cara Setup di Laptop / Perangkat Baru

1. **Clone repositori & masuk ke folder proyek:**
   ```bash
   git clone https://github.com/romeroooio/absensi.git
   cd absensi
   npm install
   ```

2. **Siapkan file environment (`.env.local`):**
   - Salin `.env.example` menjadi `.env.local`:
     ```powershell
     Copy-Item .env.example .env.local
     ```
   - Isi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY` dari **Project Settings → API** di Dashboard Supabase.
   - Jangan pernah meng-commit `.env.local` ke Git.

3. **Siapkan Database & Edge Function Supabase:**
   - **Untuk proyek Supabase baru:** buka **SQL Editor**, lalu jalankan seluruh isi [`supabase/schema.sql`](./supabase/schema.sql).
   - **Untuk proyek Supabase yang sudah berjalan:** jalankan file migrasi yang belum diterapkan di folder [`supabase/migrations/`](./supabase/migrations) sesuai urutan tanggal:
     1. `20261213_office_geofence.sql`
     2. `20261214_device_binding.sql`
     3. `20261216_tanahlot1_pagisore_shift.sql`
     4. `20261216_cleanup_indexes.sql`
     5. `20261217_security_hardening_p0.sql`
     6. `20261218_transactions_p1.sql`
   - Deploy Edge Function [`supabase/functions/create-employee-account/index.ts`](./supabase/functions/create-employee-account/index.ts) dengan `verify_jwt: true`.
     - *(Opsional)* Set secret **`ALLOWED_ORIGINS`** (daftar origin dipisah koma) bila menggunakan domain kustom/preview baru; jika belum diset, function otomatis memakai fallback allowlist produksi (`https://absensi-psi-nine.vercel.app`, URL preview Vercel proyek ini, serta `http://localhost` / `http://127.0.0.1`).
   - Tambahkan akun Manajer/HR dan profil awal mengikuti panduan di [`docs/SUPABASE_SETUP.md`](./docs/SUPABASE_SETUP.md) dan [`docs/PANDUAN_TAMBAH_AKUN_DAN_ROLE.md`](./docs/PANDUAN_TAMBAH_AKUN_DAN_ROLE.md).

   > **Wajib untuk operasional QR:** Pastikan **koordinat (`latitude`, `longitude`) dan `radius_meters` keenam cabang** sudah diisi melalui menu **Persetujuan HR → Lokasi Kantor**. Geofence bersifat *fail-closed*: cabang yang koordinat/radiusnya belum diisi akan menolak Check-in / Check-out QR.

4. **Jalankan server pengembangan lokal:**
   ```bash
   npm run dev
   ```
   Buka alamat lokal yang muncul di terminal (umumnya `http://localhost:5173/`). Untuk menguji halaman QR secara lokal, akses misalnya `http://localhost:5173/absen?kantor=tanah-lot-1`.

5. **Build produksi:**
   ```bash
   npm run build
   ```
   Untuk pratinjau hasil build di lokal, jalankan `npm run preview`.

> **Di VS Code:** Anda juga dapat menjalankan task melalui **Terminal → Run Task...** (`Start GSU Dashboard`, `Build GSU Dashboard`, atau `Preview GSU Dashboard`) yang sudah dikonfigurasi di [`.vscode/tasks.json`](./.vscode/tasks.json).

---

## Deploy ke Vercel

Proyek ini sudah dilengkapi [`vercel.json`](./vercel.json) untuk SPA rewrite (`/absen` dan route lainnya ke `/index.html`) serta HTTP security headers + enforcing CSP.

1. Hubungkan repositori ke Vercel (Framework Preset: **Vite**, Production URL: https://absensi-psi-nine.vercel.app).
2. Tambahkan environment variable `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY` di **Project Settings → Environment Variables** di Vercel.
3. Panduan lengkap deployment tersedia di [`docs/PANDUAN_DEPLOY_VERCEL.md`](./docs/PANDUAN_DEPLOY_VERCEL.md).

---

## Dokumentasi Terkait

- [`AGENTS.md`](./AGENTS.md) — Panduan arsitektur, aturan bisnis, dan konteks pengembangan untuk agent & developer
- [`docs/SUPABASE_SETUP.md`](./docs/SUPABASE_SETUP.md) — Setup Supabase Auth, database, & profil awal
- [`docs/PANDUAN_TAMBAH_AKUN_DAN_ROLE.md`](./docs/PANDUAN_TAMBAH_AKUN_DAN_ROLE.md) — Manajemen akun HR & karyawan
- [`docs/ROLE_BASED_DASHBOARD_FLOW.md`](./docs/ROLE_BASED_DASHBOARD_FLOW.md) — Alur akses berdasarkan peran
- [`docs/PANDUAN_DEPLOY_VERCEL.md`](./docs/PANDUAN_DEPLOY_VERCEL.md) — Panduan deploy ke Vercel
- [`docs/CHECKLIST_MAINTENANCE.md`](./docs/CHECKLIST_MAINTENANCE.md) — Checklist maintenance rutin & optimasi biaya (Supabase Free + Vercel Hobby)
