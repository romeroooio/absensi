# GSU Absensi

Aplikasi manajemen absensi karyawan berbasis **React 19 + Vite 6 + Supabase** (Auth, PostgreSQL + RLS, Realtime) dengan halaman scan QR kantor (`/absen`), GPS Geofencing per kantor (fail-open sementara untuk kantor yang belum diatur), Device Binding yang **sementara dinonaktifkan**, pengajuan & persetujuan cuti/izin atomik, serta ekspor laporan `.xls`.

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
| **Tanah Lot 2** | `tanah-lot-2` | Sore (`11.00–19.00`) | https://absensi-psi-nine.vercel.app/absen?kantor=tanah-lot-2 | [`qr-absen-tanah-lot-2.png`](./assets/qr/qr-absen-tanah-lot-2.png) |
| **Sanur** | `sanur` | Pagi (`07.00–15.00`) | https://absensi-psi-nine.vercel.app/absen?kantor=sanur | [`qr-absen-sanur.png`](./assets/qr/qr-absen-sanur.png) |
| **Tanjung Benoa** | `tanjung-benoa` | Pagi (`08.00–16.00`), Sore (`15.00–23.00` Sen–Jum / `15.00–22.00` Sab–Min), Pagi & Sore (`08.00–23.00` Sen–Jum / `08.00–22.00` Sab–Min) | https://absensi-psi-nine.vercel.app/absen?kantor=tanjung-benoa | [`qr-absen-tanjung-benoa.png`](./assets/qr/qr-absen-tanjung-benoa.png) |
| **KS Square** | `ks-square` | Pagi (`08.00–16.00`), Sore (`15.00–22.00`), Pagi & Sore (`08.00–22.00`) | https://absensi-psi-nine.vercel.app/absen?kantor=ks-square | [`qr-absen-ks-square.png`](./assets/qr/qr-absen-ks-square.png) |
| **Semat** | `semat` | Pagi (`08.00–16.00`), Mid (`10.00–18.00`), Sore (`15.00–22.00`), Pagi & Sore (`08.00–22.00`) | https://absensi-psi-nine.vercel.app/absen?kantor=semat | [`qr-absen-semat.png`](./assets/qr/qr-absen-semat.png) |

---

## Fitur Utama & Keamanan

- **Dashboard Berbasis Peran (`/`):**
  - **Manajer / HR (`role: 'manager'`):** Rekap kehadiran seluruh karyawan, pencatatan absensi manual, manajemen direktori karyawan, persetujuan cuti/izin dalam transaksi atomik (`decide_leave_request`), izin ganti perangkat (`decide_device_change_request`, saat ini dibekukan karena Device Binding nonaktif), izin ganti password (`decide_password_change_request`), pengaturan koordinat GPS & radius per kantor, serta ekspor laporan `.xls`.
  - **Karyawan (`role: 'employee'`):** Ringkasan kehadiran pribadi, status cuti & izin, pengajuan cuti/izin sakit, serta aktivitas harian.
- **Absensi QR Tervalidasi di Server (`/absen`):**
  - Check-in dibuka **10 menit sebelum** jam mulai shift dan ditutup **30 menit setelah** jam mulai shift; tombol otomatis terkunci abu-abu di luar jam.
  - Di luar jendela check-in, karyawan dapat mengajukan **Izin Terlambat** (`late_checkin_requests`, satu pengajuan `Menunggu` per karyawan per hari). Setelah disetujui Manajer/HR lewat RPC `decide_late_checkin_request`, absensi otomatis tercatat `'Terlambat'` dan tombol Check-out QR terbuka.
  - Check-out terbuka **20 menit sebelum** jam selesai shift hingga pukul `23:59`.
  - Seluruh pencatatan QR diproses atomik di server lewat RPC `public.submit_qr_attendance` yang memvalidasi geofence bila kantor sudah diatur (fail-open sementara bila belum), akurasi GPS (`<= 150 m`, bila geofence aktif), jadwal shift, dan waktu WITA server, serta mencatat status `'Hadir'` untuk check-in dalam jendela `-10` s.d. `+30` menit. Manajer/HR dapat mengubah status sel matriks (termasuk `OFF`, `Terlambat`, `Cuti`, `Sakit`, atau `Hapus / Reset`). Device Binding saat ini **nonaktif** di frontend flag dan RPC server (migrasi `20261226`). Anti-Fraud Fase 1 (`20261228`) mencatat telemetri perangkat/GPS secara **flag-only** (tidak pernah memblokir): `NO_GPS_VERIFICATION` untuk kantor tanpa GPS terkonfigurasi, `SHARED_DEVICE_SAME_DAY` (termasuk penandaan retroaktif akun pertama) bila perangkat yang sama dipakai karyawan lain di hari yang sama, dan `IDENTICAL_COORDS` bila koordinat check-out persis sama dengan check-in.
- **Keamanan Berlapis (Database, Edge Function & HTTP):**
  - **RLS Ketat:** Karyawan hanya dapat membaca data miliknya sendiri (`employees`, `attendance_records`, `leave_requests`, `device_change_requests`), tidak bisa melakukan *direct write* ke `attendance_records`, dan role `anon` hanya bisa membaca `id, name` kantor serta katalog shift.
  - **GPS Geofencing & Device Binding:** Bila koordinat & radius kantor sudah diatur HR, absensi di luar radius ditolak di server. Kantor yang belum diatur masih menerima QR (fail-open sementara) sampai semua kantor terkonfigurasi. Device Binding (satu HP per akun, perangkat baru wajib izin HR) **sementara dinonaktifkan**; antrean izin perangkat di Persetujuan HR dibekukan selama itu.
  - **Edge Function `create-employee-account` & `change-own-password`:** Membutuhkan `verify_jwt: true`, pembatasan CORS ke allowlist origin resmi; `create-employee-account` wajib `role = 'manager'`, `change-own-password` wajib izin ganti password yang sudah disetujui HR.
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
     7. `20261219_employee_tenure_and_nip.sql`
     8. `20261220_password_change_requests.sql`
     9. `20261221_grant_service_role_requests.sql`
     10. `20261222_allow_qr_without_geofence.sql`
     11. `20261223_tanahlot2_sore_shift_11_19.sql`
     12. `20261224_late_grace_30_minutes.sql`
     13. `20261225_checkin_open_10_minutes_before.sql`
     14. `20261226_temporarily_disable_device_binding.sql`
     15. `20261227_data_integrity_hardening.sql`
     16. `20261228_anti_fraud_telemetry_and_audit.sql`
     17. `20261229_revoke_trigger_fn_execute.sql`
     18. `20261230_late_checkin_approval_and_off_status.sql`
     19. `20261231_tanjung_benoa_weekend_end_time.sql`
     20. `20261232_late_checkin_rpc_hardening.sql` *(Migration A — jalankan SETELAH `20261231` terkonfirmasi terpasang di prod, SEBELUM merge frontend rilis)*
     21. `20261233_lockdown_late_checkin_direct_writes.sql` *(Migration B — jalankan HANYA SETELAH frontend rilis di-merge & deploy Vercel READY)*
     22. `20261234_harden_late_request_validation.sql` *(validasi jam selesai Izin Terlambat, validasi ulang approval, dan konflik cuti vs kehadiran)*
     23. `20261235_custom_shift_windows.sql` *(pengaturan jadwal shift, buka/tutup shift, dan jendela check-in/check-out opsional per kantor oleh Manajer/HR; check-out default tepat di jam selesai shift)*
     24. `20261236_update_gsu_shift_schedules_and_30m_checkin.sql` *(pembaruan jadwal resmi 6 kantor GSU, default check-in buka -30 s.d. +30 menit, dan Tanah Lot 2 Sore check-out buka 18:40)*
     25. `20261237_employee_self_off.sql` *(fitur OFF/Libur mandiri karyawan via RPC `set_self_off_day` & `cancel_self_off_day`: tanpa persetujuan, pilih tanggal, tanpa batas OFF, batal sendiri)*
   - **Urutan deploy zero-downtime:** (0) pastikan `20261231_tanjung_benoa_weekend_end_time.sql` sudah terpasang di Supabase Production, (1) jalankan Migration A, (2) merge frontend rilis & pastikan deploy Vercel `READY`, (3) jalankan Migration B untuk mengunci direct write `late_checkin_requests`, (4) jalankan `20261234` untuk penguatan validasi Izin Terlambat & konflik cuti.
   - Deploy Edge Functions [`create-employee-account`](./supabase/functions/create-employee-account/index.ts) dan [`change-own-password`](./supabase/functions/change-own-password/index.ts) dengan `verify_jwt: true` (dinyatakan di [`supabase/config.toml`](./supabase/config.toml)).
     - *(Opsional)* Set secret **`ALLOWED_ORIGINS`** (daftar origin dipisah koma) bila menggunakan domain kustom/preview baru; jika belum diset, kedua function otomatis memakai fallback allowlist produksi (`https://absensi-psi-nine.vercel.app`, URL preview Vercel proyek ini, serta `http://localhost` / `http://127.0.0.1`).
   - Tambahkan akun Manajer/HR dan profil awal mengikuti panduan di [`docs/SUPABASE_SETUP.md`](./docs/SUPABASE_SETUP.md) dan [`docs/PANDUAN_TAMBAH_AKUN_DAN_ROLE.md`](./docs/PANDUAN_TAMBAH_AKUN_DAN_ROLE.md).

   > **Konfigurasi GPS per kantor:** Isi **koordinat (`latitude`, `longitude`) dan `radius_meters`** tiap cabang melalui menu **Persetujuan HR → Lokasi Kantor**. Geofence saat ini bersifat **fail-open sementara**: cabang yang sudah diatur menolak absensi di luar radius, sedangkan cabang yang belum diatur masih menerima check-in/check-out QR tanpa pengecekan jarak. Selesaikan konfigurasi keenam cabang agar semua kantor terlindungi GPS.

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
