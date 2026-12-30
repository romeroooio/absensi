# AGENTS.md — Panduan Pengembangan GSU Absensi

Dokumen ini menjadi panduan utama bagi developer maupun AI coding agent agar dapat melanjutkan pengembangan **GSU Absensi** di sesi atau perangkat mana pun tanpa kehilangan konteks teknis dan aturan bisnis.

---

## 1. Ringkasan Proyek & Tech Stack

- **Nama Proyek:** `gsu-absensi-dashboard` (GSU Absensi)
- **Frontend:** React 19 + Vite 6 + plain CSS (`src/styles/tokens.css`, `src/styles/global.css`, `src/features/auth/login.css`)
- **Backend / Database:** Supabase (PostgreSQL, Supabase Auth, Row Level Security / RLS, Realtime Subscriptions, Edge Functions `create-employee-account` & `change-own-password`)
- **Hosting:** Vercel (SPA rewrite via `vercel.json`)
- **Bahasa UI:** Bahasa Indonesia

---

## 2. Setup Awal di Perangkat Baru

1. **Prasyarat:** Node.js >= 20 LTS, npm, dan Git.
2. **Instalasi dependensi:**
   ```bash
   npm install
   ```
3. **Konfigurasi Environment:**
   - Salin `.env.example` menjadi `.env.local`.
   - Isi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY` dari Dashboard Supabase proyek terkait.
   - **Dilarang keras** meng-commit `.env.local`, service role key, atau kredensial akun ke Git.
4. **Database Supabase (untuk proyek Supabase baru):**
   - Jalankan seluruh isi `supabase/schema.sql` di **Supabase SQL Editor**.
   - Untuk proyek Supabase yang sudah berjalan, terapkan file migrasi inkremental di `supabase/migrations/` sesuai urutan tanggal.
5. **Perintah Utama:**
   - `npm run dev` — Jalankan dev server lokal Vite (`http://localhost:5173`).
   - `npm run build` — Build produksi ke folder `dist/` (**wajib lulus sebelum selesai atau push**).
   - `npm run preview` — Pratinjau hasil build produksi secara lokal.

> **Catatan `package.json`:** Pertahankan `"allowScripts": { "esbuild": false }` agar build npm/Vercel tidak memunculkan peringatan `allowScripts` pada `esbuild`.

---

## 3. Struktur Folder & File Penting

```text
.
├── AGENTS.md                        # Panduan agent & konteks bisnis (dokumen ini)
├── README.md                        # Panduan setup & alur kerja developer
├── .editorconfig                    # Standar indentasi & line ending lintas editor
├── .env.example                     # Template variabel env Vite/Supabase (tanpa rahasia)
├── vercel.json                      # SPA rewrite (/index.html) & HTTP security headers
├── vite.config.js                   # Konfigurasi Vite + @vitejs/plugin-react
├── src/
│   ├── main.jsx                     # Entry point React + import tokens.css & global.css
│   ├── app/
│   │   └── App.jsx                  # Routing client-side, auth/profile/realtime state, handlers
│   ├── utils/
│   │   └── supabase.js              # Inisialisasi client Supabase (VITE_SUPABASE_URL & key)
│   ├── services/
│   │   ├── supabaseRepository.js    # Semua query CRUD, RPC, Edge Function, & Realtime Supabase
│   │   └── attendanceService.js     # Logika kalender periode, status matriks, helper tanggal
│   ├── components/
│   │   ├── common/                  # Icons.jsx, Modal.jsx, StatusBadge.jsx
│   │   └── layout/                  # AppShell.jsx, Topbar.jsx
│   ├── features/
│   │   ├── absen/
│   │   │   ├── AbsenPage.jsx        # Halaman scan QR (/absen): check-in, check-out, GPS, device lock
│   │   │   ├── shiftConfig.js       # Jadwal shift 6 kantor, jendela check-in/out & helper waktu
│   │   │   ├── geoUtils.js          # Geolocation API, hitung jarak Haversine, validasi radius
│   │   │   └── deviceUtils.js       # ID perangkat browser (`gsu_absensi_device_id_v1`) & label OS/Browser
│   │   ├── approvals/
│   │   │   ├── ApprovalsPage.jsx    # Persetujuan Cuti/Izin & Izin Perangkat + Ekspor .xls + Lokasi Kantor
│   │   │   ├── ApprovalDetailModal.jsx # Detail & aksi setujui/tolak pengajuan cuti maupun perangkat
│   │   │   └── OfficeLocationModal.jsx # Pengaturan koordinat Latitude/Longitude & Radius GPS per kantor
│   │   ├── auth/
│   │   │   ├── LoginPage.jsx        # Halaman login email/password
│   │   │   └── login.css            # Styling khusus halaman login
│   │   ├── dashboard/
│   │   │   ├── DashboardPage.jsx    # Dashboard Manajer/HR
│   │   │   ├── EmployeeDashboardPage.jsx # Dashboard Karyawan (termasuk panel aktivitas & cuti)
│   │   │   ├── AttendanceMatrix.jsx # Matriks rekap desktop + Daily Feed & Date Strip mobile
│   │   │   ├── AttendanceRecordModal.jsx # Pencatatan/edit absensi manual oleh HR
│   │   │   ├── EmployeeActivity.jsx # Panel Aktivitas Karyawan (scrollable > 4 item di desktop)
│   │   │   └── FutureEvents.jsx     # Panel "Status Cuti & Izin" (scrollable > 4 item di desktop)
│   │   └── employees/
│   │       ├── EmployeePage.jsx     # Direktori karyawan (desktop lengkap, mobile 2 kolom)
│   │       ├── EmployeeProfile.jsx  # Detail profil karyawan & riwayat absensi
│   │       ├── EmployeeFormModal.jsx # Tambah/edit karyawan (+ pembuatan akun Auth)
│   │       └── LeaveRequestModal.jsx # Form ajukan cuti / izin sakit
│   └── styles/
│       ├── tokens.css               # Design tokens (warna, radius, shadow, durasi transisi)
│       └── global.css               # Styling global aplikasi, modal, tabel, /absen, skeleton loading
├── supabase/
│   ├── schema.sql                   # Skema lengkap idempoten (tabel, RLS, RPC, seed, realtime)
│   ├── migrations/                  # Skrip migrasi inkremental bertanggal (YYYYMMDD_*.sql)
│   ├── config.toml                  # verify_jwt kedua Edge Function (true)
│   └── functions/
│       ├── create-employee-account/ # Edge Function Supabase untuk buat akun karyawan baru
│       └── change-own-password/     # Edge Function izin ganti password (sekali pakai, 24 jam)
└── docs/                            # Dokumentasi setup, role, deployment, & checklist maintenance (CHECKLIST_MAINTENANCE.md)
```

---

## 4. Routing & Peran Pengguna

- `/` — Jika belum login menampilkan `LoginPage`; jika sudah login menampilkan workspace sesuai `public.user_profiles.role`:
  - `'manager'`: akses penuh (`Dashboard`, `Karyawan`, `Persetujuan`, `Jadwal Shift`, `Lokasi Kantor`, `Ekspor .xls`).
  - `'employee'`: akses `Dashboard` karyawan (`EmployeeDashboardPage`) dan `Profil Saya` (`EmployeeProfile`).
- `/absen?office=<id>` atau `/absen?kantor=<id>` — Halaman absensi QR karyawan (`AbsenPage.jsx`).

---

## 5. Aturan Bisnis & Invarian (Wajib Dipatuhi)

### A. Daftar Kantor & Jadwal Shift Resmi
1. `tanah-lot-1` (**Tanah Lot 1**): `pagi` (`08:00–15:30`), `sore` (`11:30–19:00`), `pagi-sore` (`08:00–19:00`).
2. `tanah-lot-2` (**Tanah Lot 2**): `sore` (`11:00–19:00`, `checkout_open_time = '18:40'`).
3. `sanur` (**Sanur**): `pagi` (`07:00–15:00`).
4. `tanjung-benoa` (**Tanjung Benoa**): `pagi` (`08:00–15:30`), `sore` (`15:30–23:00` Sen–Jum / `15:30–22:00` Sab–Min), `pagi-sore` (`08:00–23:00` Sen–Jum / `08:00–22:00` Sab–Min).
5. `ks-square` (**KS Square**): `pagi` (`08:00–15:30`), `sore` (`14:30–22:00`), `pagi-sore` (`08:00–22:00`).
6. `semat` (**Semat**): `pagi` (`08:00–15:30`), `mid` (`10:00–18:00`), `sore` (`15:30–23:00`), `pagi-sore` (`08:00–23:00`).

> **Penting:** `getShiftsForOffice(officeId, dbShifts)` di `src/features/absen/shiftConfig.js` selalu memprioritaskan data `public.office_shifts` dari Supabase bila tersedia. Jika menambah/mengubah shift di kode, **wajib** memperbarui `supabase/schema.sql` dan menambahkan skrip migrasi di `supabase/migrations/` agar Supabase ikut sinkron.

### B. Aturan Jendela Check-in & Check-out (`shiftConfig.js` & `AbsenPage.jsx`)
- **Check-in (`CHECKIN_OPEN_BEFORE_MINUTES = 30`, `CHECKIN_CLOSE_AFTER_MINUTES = 30`, `LATE_GRACE_MINUTES = 30`):**
  - Default dibuka **30 menit sebelum** jam mulai shift dan ditutup **30 menit setelah** jam mulai shift, berlaku seragam untuk semua shift (Pagi, Mid, Sore, Pagi & Sore) kecuali di-override per kantor/shift oleh Manajer/HR.
  - Selama belum memilih shift atau jika semua shift kantor tutup (`allShiftsClosed`) atau shift terpilih di luar jam (`isCheckInClosed`), tombol submit berwarna abu-abu terkunci (`.absen-submit-btn--locked`) dan dinonaktifkan.
  - Opsi pada dropdown shift yang di luar jam ditandai `· Tutup` atau `· Belum buka` (tetap dapat dipilih agar user melihat jam buka/tutupnya).
  - Check-in QR mandiri dalam jendela `-10` hingga `+30` menit tercatat `'Hadir'`. Lewat **30 menit** setelah jam mulai shift, check-in mandiri terkunci (`CHECKIN_CLOSED`) dan `/absen` menampilkan form **Ajukan Izin Terlambat** (`public.late_checkin_requests`, 1 pengajuan `Menunggu` per karyawan per hari). Pengajuan dikirim lewat RPC server-authoritative `public.submit_late_checkin_request(p_office_id, p_shift_code, p_reason)` (bukan lagi direct insert: seluruh field diturunkan dari DB + WITA, ditolak bila jendela check-in QR masih terbuka (`LATE_REQUEST_NOT_ALLOWED`) atau ada cuti/izin aktif yang tumpang tindih (`LEAVE_OVERLAP`)). Saat disetujui Manajer/HR lewat RPC `public.decide_late_checkin_request`, server secara atomik mencatat `attendance_records` berstatus `'Terlambat'` dengan `office_id`, `shift_code`, dan `requested_time` sehingga karyawan tetap dapat melakukan check-out QR; approval diblokir bila sudah ada check-in, catatan manual HR non-kehadiran/non-`Terlambat`, cuti/izin aktif, atau tanggal pengajuan di masa depan. Karyawan dengan cuti/izin berstatus `Disetujui` pada hari ini tidak dapat melakukan check-in QR (`LEAVE_OVERLAP`).
  - Validasi shift, GPS/geofence (aktif bila koordinat & radius kantor sudah dikonfigurasi), akurasi GPS, dan waktu WITA dilakukan atomik oleh RPC `public.submit_qr_attendance`. (Device Binding sementara nonaktif — lihat bagian D.)
- **Check-out (`CHECKOUT_EARLY_TOLERANCE_MINUTES = 0`):**
  - Tanpa pengaturan khusus, tombol Check-out terkunci (`.absen-checkout-btn--locked`) hingga **tepat pada jam selesai shift** (`checkoutTime`, atau `weekend_end_time` pada Sab–Min WITA seperti Tanjung Benoa `22:00`), lalu terbuka hingga pukul `23:59`.
- **Pengaturan Jadwal Shift Opsional (Manajer/HR → Persetujuan → `Jadwal Shift`):**
  - Manajer/HR dapat membuka/menutup shift (`is_active`), mengubah jam shift (`start_time`, `end_time`, `weekend_end_time`), serta mengisi opsional `checkin_open_time`, `checkin_close_time`, `checkout_open_time`, `weekend_checkout_open_time`, dan `checkout_close_time` per kantor pada `public.office_shifts` (Realtime aktif).
  - Bila kolom opsional dikosongkan, sistem otomatis memakai default (`-30` menit / `+30` menit untuk check-in, tepat di jam selesai shift s.d. `23:59` untuk check-out).
  - Shift yang ditutup (`is_active = false`) menolak check-in baru dan pengajuan Izin Terlambat baru (`SHIFT_INACTIVE`), namun karyawan yang sudah check-in tetap dapat check-out.
- Karyawan yang sudah Check-in di satu kantor pada hari yang sama tidak boleh Check-in/Check-out dari QR kantor berbeda.

### C. Keamanan Lapis 1 — GPS Geofencing per Kantor
- Kolom di `public.offices`: `latitude`, `longitude`, `radius_meters` (rentang valid `10–5000` meter, default rekomendasi `75` m saat mengisi lewat tombol **"Ambil Lokasi Saya"** di `OfficeLocationModal.jsx`).
- Pengaturan koordinat & radius dilakukan oleh Manajer/HR di menu **Persetujuan → Lokasi Kantor**, **tidak** mengubah isi URL QR code yang sudah dicetak (`?office=<id>`).
- Geofence bersifat **opsional sementara** di server: bila kantor sudah memiliki `latitude`, `longitude`, dan `radius_meters` > 0, validasi jarak & akurasi GPS wajib lulus di RPC `public.submit_qr_attendance` (client hanya pre-check UX via `evaluateOfficeGeofence`). Bila lokasi kantor belum dikonfigurasi HR, check-in/check-out QR tetap diperbolehkan.

### D. Keamanan Lapis 2 — Device Binding & Izin Perangkat (`deviceUtils.js`)
> **Status sementara (2026-12-19):** Keamanan Lapis 2 (Device Binding) **dinonaktifkan sementara**. Satu-satunya flag frontend adalah `DEVICE_BINDING_ENABLED = false` yang diekspor dari `src/features/absen/deviceUtils.js` dan dipakai `AbsenPage.jsx`, `ApprovalsPage.jsx`, dan `App.jsx`; di server, validasi di-bypass pada RPC `public.register_first_trusted_device` dan `public.submit_qr_attendance` lewat migrasi `20261226_temporarily_disable_device_binding.sql`. Membalik flag frontend saja **tidak** mengaktifkan binding di server (keduanya harus dipasangkan). Selama nonaktif, antrean izin perangkat di Persetujuan HR disembunyikan/dibekukan (tidak dihitung di badge pending dan tidak bisa disetujui/ditolak) agar `trusted_device_*` tidak berubah diam-diam. Tabel, kolom `trusted_device_*`, riwayat `device_change_requests`, dan kode UI persetujuan tetap dipertahankan agar mudah diaktifkan kembali atau diganti.

- Saat Device Binding diaktifkan kembali: HP/browser pertama karyawan saat membuka `/absen` otomatis didaftarkan ke `employees.trusted_device_id` via RPC `public.register_first_trusted_device` (indeks unik per `trusted_device_id`).
- Saat aktif kembali: jika akun dibuka di perangkat lain, atau perangkat tersebut sudah terdaftar ke akun karyawan lain (`mismatch` / `device_conflict`), akses absen diblokir (`renderDeviceBlockedStage`) dan karyawan hanya bisa mengajukan izin ganti perangkat ke `public.device_change_requests`.
- Saat aktif kembali: Manajer/HR meninjau, menyetujui, atau menolak permintaan izin perangkat di halaman **Persetujuan** (`ApprovalsPage.jsx` & `ApprovalDetailModal.jsx`), tergabung bersama persetujuan cuti/izin.
- **Aturan pesan keamanan:** Jangan pernah menampilkan tips atau kalimat di UI yang membocorkan celah atau cara mengakali sistem (mis. menyarankan incognito/clear storage).
- **Keamanan HTTP & Edge Function:** `vercel.json` menerapkan header keamanan (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` dengan `geolocation=(self)` dan `camera=(), microphone=()`, `Strict-Transport-Security` `max-age=63072000`, serta `Content-Security-Policy` enforcing yang mengizinkan Google Fonts dan Supabase HTTPS/WSS). Edge Functions `create-employee-account` dan `change-own-password` membatasi CORS ke origin produksi/preview Vercel proyek ini dan `localhost`/`127.0.0.1` (bukan `*`); env `ALLOWED_ORIGINS` (comma-separated) menjadi prioritas, dengan fallback ke allowlist produksi tersebut bila belum diset. Kedua function wajib `verify_jwt: true`; `create-employee-account` wajib `role = 'manager'`, sedangkan `change-own-password` mewajibkan izin ganti password yang sudah disetujui HR (sekali pakai, 24 jam).

### E. Keputusan UI/UX yang Sudah Final
- **Layout navigasi:** Hanya memakai navigasi atas (`Topbar.jsx`); jangan mengembalikan sidebar kiri. Pada mobile, topbar tetap sticky menempel ke tepi atas.
- **Penempatan widget:** Panel `Aktivitas Karyawan` dan `Status Cuti & Izin` berada di area dashboard karyawan (`EmployeeDashboardPage.jsx`); kedua panel memiliki scroll internal di mobile maupun saat item > 4 di desktop.
- **Tampilan mobile:** Matriks absensi menggunakan mode *Daily Feed + Horizontal Date Strip* (`AttendanceMatrix.jsx`); tabel direktori karyawan di mobile menampilkan 2 kolom (`Karyawan & Divisi` dan `Kontak`) tanpa scroll horizontal.
- **Loading & Animasi:** Gunakan skeleton shimmer dan class `.btn--loading` secara konsisten di semua aksi async; pertahankan token animasi di `tokens.css` (`--ease-smooth`, `--dur-fast`, `--dur-base`).
- **Teks UI:** Jangan menampilkan teks teknis internal seperti `"(tersinkron dengan Supabase)"` di subtitle atau footer halaman pengguna/HR.
- **Ekspor `.xls`:** Di `ApprovalsPage.jsx`, format ekspor Excel (`Ekspor .xls`) mengikuti template laporan harian perusahaan (`PAGI`, `MID`, `SORE`, `PAGI-SORE` berlatar `#FFC000`, `CUTI`, `OFF`, dll.). Jangan ubah struktur kolom/warnanya tanpa izin user.

---

## 6. Alur Perubahan Database Supabase

1. Setiap perubahan skema/seed harus ditulis di dua tempat:
   - File migrasi baru di `supabase/migrations/YYYYMMDD_<nama_singkat>.sql` (idempoten, aman dijalankan di DB produksi yang sudah berisi data).
   - Disinkronkan ke `supabase/schema.sql` agar setup proyek baru tetap lengkap dalam satu kali eksekusi.
2. Ingat: kode lokal yang terhubung ke Supabase live akan membaca tabel live (`offices`, `office_shifts`, dll.). Pastikan migrasi SQL sudah dijalankan di Supabase SQL Editor saat mengetes fitur yang bergantung pada tabel/kolom/RPC baru.
3. Urutan migrasi hardening setelah `20261216_cleanup_indexes.sql`: `20261217_security_hardening_p0.sql` (RLS ketat, `submit_qr_attendance`, geofence fail-closed saat itu — dilonggarkan menjadi fail-open sementara oleh `20261222`) lalu `20261218_transactions_p1.sql` (`decide_leave_request` & `decide_device_change_request` atomik). RPC persetujuan hanya untuk `private.is_manager()` dan menolak keputusan ulang.
4. Migrasi `20261219_employee_tenure_and_nip.sql` menambahkan kolom opsional `employees.nip` (`text`, default `''`) dan `employees.join_date` (`date`) untuk input NIP, tampilan masa kerja real-time di `EmployeeProfile.jsx`, serta pengisian baris `Mulai Kerja` & `MASA KERJA` pada ekspor `.xls` di `ApprovalsPage.jsx`.
5. Migrasi `20261220_password_change_requests.sql` menambahkan tabel `public.password_change_requests`, RLS ketat, Realtime, serta RPC atomik `public.decide_password_change_request` untuk alur izin ganti password (sekali pakai, berlaku 24 jam, tanpa menyimpan password di tabel DB) yang dieksekusi lewat Edge Function `change-own-password` (`verify_jwt: true`).
6. Migrasi `20261221_grant_service_role_requests.sql` memberikan hak akses DML `service_role` pada `public.password_change_requests` dan `public.device_change_requests`.
7. Migrasi `20261222_allow_qr_without_geofence.sql` melonggarkan RPC `public.submit_qr_attendance` agar kantor yang belum diatur koordinat/radius GPS tetap dapat melakukan check-in dan check-out QR, sembari tetap memvalidasi GPS & radius untuk kantor yang sudah dikonfigurasi.
8. Migrasi `20261223_tanahlot2_sore_shift_11_19.sql` memperbarui jam selesai shift `sore` kantor `tanah-lot-2` menjadi `11:00–19:00` WITA.
9. Migrasi `20261224_late_grace_30_minutes.sql` menambahkan toleransi keterlambatan check-in QR selama 30 menit (`<= 30` menit = `Hadir`, `> 30–60` menit = `Terlambat`, `> 60` menit = terkunci/tutup).
10. Migrasi `20261225_checkin_open_10_minutes_before.sql` mengubah waktu buka jendela check-in QR menjadi 10 menit sebelum jam mulai shift (`CHECKIN_OPEN_BEFORE_MINUTES = 10`).
11. Migrasi `20261226_temporarily_disable_device_binding.sql` menonaktifkan sementara validasi & penguncian Device Binding (Keamanan Lapis 2) pada RPC `public.register_first_trusted_device` dan `public.submit_qr_attendance` tanpa menghapus tabel/kolom/riwayat, sembari menjaga seluruh validasi geofence GPS (bila dikonfigurasi), akurasi GPS, jendela shift, toleransi terlambat, batas check-out, `OFFICE_MISMATCH`, dan waktu server WITA.
12. Migrasi `20261227_data_integrity_hardening.sql` menambahkan trigger anti-overlap cuti/izin + cek overlap di `decide_leave_request`, unique partial index satu pengajuan `Menunggu` per karyawan pada `password_change_requests` & `device_change_requests` (duplikat lama ditutup aman, baris terbaru dipertahankan), serta guard `submit_qr_attendance` menolak menimpa record manual HR (`NON_ATTENDANCE_RECORD_EXISTS` / `MANUAL_RECORD_EXISTS`) — tanpa mengubah fail-open geofence, jendela shift, maupun Device Binding nonaktif. `supabase/config.toml` menyatakan `verify_jwt = true` untuk kedua Edge Function.
13. Migrasi `20261228_anti_fraud_telemetry_and_audit.sql` (Anti-Fraud Fase 1, **flag-only — tidak pernah memblokir check-in/check-out**): menambah kolom telemetri `attendance_records` (`check_in_*`/`check_out_lat|lng|accuracy|distance_meters`, `check_in_device_id`, `fraud_flags text[]`), partial index `(attendance_date, check_in_device_id)`; `submit_qr_attendance` menyimpan telemetri dan menghitung flag `NO_GPS_VERIFICATION` (kantor tanpa GPS terkonfigurasi), `SHARED_DEVICE_SAME_DAY` (perangkat sama dipakai karyawan lain hari yang sama, termasuk menandai retroaktif akun pertama tanpa duplikat), dan `IDENTICAL_COORDS` (koordinat check-out persis sama dengan check-in); serta tabel append-only `attendance_audit_logs` + trigger `trg_attendance_records_audit_log` (`SECURITY DEFINER`, RLS SELECT hanya `private.is_manager()`, tanpa policy tulis) yang mencatat mutasi manual HR atas `attendance_records` dan melewati mutasi QR lewat penanda transaksi `app.attendance_mutation_source` — tanpa mengubah fail-open geofence, jendela shift, guard 20261227, maupun Device Binding nonaktif. Frontend membaca flag lewat `src/utils/anomalyUtils.js` (label/panduan Indonesia + turunan `MISSING_CHECKOUT`) dan panel HR `AnomalyPanel.jsx`; bila migrasi belum diterapkan, data absensi lama tetap render aman (`fraudFlags: []`) dan fetch audit gagal-lembut ke `[]`.
14. Migrasi `20261229_revoke_trigger_fn_execute.sql` mencabut hak `EXECUTE` langsung pada fungsi trigger `public.prevent_overlapping_leave_request()` dari `public`, `anon`, dan `authenticated` (trigger `BEFORE INSERT/UPDATE` pada `public.leave_requests` tetap aktif normal, menyamai `log_attendance_audit` di `20261228`).
15. Migrasi `20261230_late_checkin_approval_and_off_status.sql` menambahkan status `'OFF'` ke `attendance_records_status_check`, membuat tabel `public.late_checkin_requests` (RLS ketat, unique partial index satu `Menunggu` per karyawan per hari, grant `authenticated` & `service_role`, Realtime), membuat RPC atomik `public.decide_late_checkin_request` (saat disetujui HR otomatis mencatat `attendance_records` berstatus `'Terlambat'` agar karyawan dapat check-out), serta memperbarui `public.submit_qr_attendance` (`v_close_min = v_start_min + 30`, status check-in mandiri `'Hadir'`, dan `'OFF'` pada guard `NON_ATTENDANCE_RECORD_EXISTS`) sambil mempertahankan seluruh logika `20261222`–`20261228`. Pada UI Manajer/HR (`DashboardPage.jsx` → `AttendanceMatrix.jsx`), sel matriks absensi dapat diklik untuk membuka dropdown ubah status (`Pagi`, `Sore`, `Pagi dan Sore`, `Terlambat`, `OFF`, `Cuti`, `Sakit`, dan `Hapus / Reset`); seluruh catatan `'Hadir'` (termasuk scan QR) otomatis menampilkan label shift (`Pagi`, `Mid`, `Sore`, `Pagi dan Sore`) di live absen lewat `getPresentShiftLabel` tanpa mengubah `code: 'present'` atau ekspor `.xls`; role karyawan tetap read-only.
16. Migrasi `20261231_tanjung_benoa_weekend_end_time.sql` menambahkan kolom opsional `weekend_end_time time` pada `public.office_shifts` (diisi `'22:00'` untuk shift `sore` & `pagi-sore` kantor `tanjung-benoa`) dan memperbarui `public.submit_qr_attendance` agar memakai `weekend_end_time` pada hari Sabtu–Minggu WITA (check-out buka `21:40` Sab–Min, `22:40` Sen–Jum; label shift tercatat `–22.00)` saat akhir pekan) sambil menjaga seluruh aturan `20261222`–`20261230`.
17. Migrasi `20261232_late_checkin_rpc_hardening.sql` (**Migration A — jalankan SEBELUM merge frontend rilis Izin Terlambat, SETELAH `20261231_tanjung_benoa_weekend_end_time.sql` terkonfirmasi terpasang di prod**): membuat RPC `public.submit_late_checkin_request` (server-authoritative, lock `employees` FOR UPDATE, idempoten untuk pengajuan `Menunggu` hari yang sama, jendela check-in persis `submit_qr_attendance`/`shiftConfig.js` yaitu buka `-10` menit & tutup `+30` menit WITA), mengunci `decide_late_checkin_request` dengan urutan `employees` → `late_checkin_requests` → `attendance_records` → `leave_requests`, memindahkan cek tanggal masa depan ke dalam cabang `Disetujui` (`ATTENDANCE_DATE_FUTURE`, sehingga `Ditolak` tetap bisa membersihkan baris malformed), memblokir approval bila ada check-in/catatan manual non-kehadiran/non-`Terlambat`/cuti-izin aktif (`LEAVE_OVERLAP`), menambahkan guard cuti/izin `Disetujui` pada check-in `submit_qr_attendance` di atas definisi `20261231` (logika `weekend_end_time`, fail-open geofence, Device Binding nonaktif, telemetri fraud flags, dan `app.attendance_mutation_source` dipertahankan utuh; check-out menoleransi `office_id` NULL pada baris manual lama dengan memakai kantor QR), serta menambahkan constraint `NOT VALID` format jam `HH:MM` dan panjang alasan 5–500 karakter pada `late_checkin_requests`.
18. Migrasi `20261233_lockdown_late_checkin_direct_writes.sql` (**Migration B — jalankan HANYA SETELAH frontend rilis di-merge & deploy Vercel READY**): menghapus policy insert/update/delete langsung pada `late_checkin_requests`, mencabut `insert, update, delete` dari `authenticated`, dan menyisakan `select` untuk `authenticated`; satu-satunya jalur tulis adalah RPC `SECURITY DEFINER` (`submit_late_checkin_request` & `decide_late_checkin_request`).
19. Migrasi `20261234_harden_late_request_validation.sql`: menambahkan precondition gagal-cepat bila kolom `office_shifts.weekend_end_time` (20261231) atau tabel `late_checkin_requests` (20261230) belum ada; memperbarui `submit_late_checkin_request` agar menolak pengajuan setelah jam selesai shift efektif (termasuk `weekend_end_time` Tanjung Benoa Sabtu–Minggu) dengan `LATE_REQUEST_EXPIRED`; memperbarui `decide_late_checkin_request` agar memvalidasi ulang keberadaan kantor, pasangan `office_id + shift_code` di `office_shifts`, format jam, serta rentang `requested_time` (setelah jendela check-in QR s.d. jam selesai shift) sebelum mencatat `'Terlambat'` (`LATE_REQUEST_INVALID`) dan memakai nama kantor/label shift dari tabel master; serta memperbarui `decide_leave_request` agar menolak approval cuti/izin bila sudah ada check-in (`attendance_records.check_in_time`) atau pengajuan Izin Terlambat `Menunggu` pada rentang tanggal (`ATTENDANCE_CONFLICT`), tanpa memblokir aksi `Ditolak`. Idempoten, `search_path = ''`, dan disinkronkan ke `supabase/schema.sql`.
20. Migrasi `20261235_custom_shift_windows.sql`: menambahkan kolom opsional pada `public.office_shifts` (`is_active`, `checkin_open_time`, `checkin_close_time`, `checkout_open_time`, `weekend_checkout_open_time`, `checkout_close_time`) beserta constraint validasi urutan jam, memperbarui grant kolom SELECT untuk `anon`, mengaktifkan Realtime pada `public.office_shifts`, serta memperbarui RPC `submit_qr_attendance`, `decide_late_checkin_request`, dan `submit_late_checkin_request` agar mengikuti jendela kustom dan `is_active` (default check-out tepat di jam selesai shift tanpa toleransi `-20` menit; kode `SHIFT_INACTIVE` & `CHECKOUT_CLOSED`; karyawan yang sudah check-in tetap dapat check-out walau shift ditutup). Idempoten, `search_path = ''`, dan disinkronkan ke `supabase/schema.sql`.
21. Migrasi `20261236_update_gsu_shift_schedules_and_30m_checkin.sql`: memperbarui seluruh 15 baris `public.office_shifts` ke jadwal resmi GSU terbaru (`tanah-lot-1`: pagi `08:00–15:30`, sore `11:30–19:00`; `tanah-lot-2`: sore `11:00–19:00` dengan `checkout_open_time = '18:40'`; `sanur`: tetap `07:00–15:00`; `tanjung-benoa`: pagi `08:00–15:30`, sore `15:30–23:00` / Sab–Min `22:00`, pagi-sore `08:00–23:00` / Sab–Min `22:00`; `ks-square`: pagi `08:00–15:30`, sore `14:30–22:00`, pagi-sore `08:00–22:00`; `semat`: pagi `08:00–15:30`, mid `10:00–18:00`, sore `15:30–23:00`, pagi-sore `08:00–23:00`), serta mengubah default buka check-in menjadi `-30` menit sebelum `start_time` pada `submit_qr_attendance` dan `submit_late_checkin_request`. Idempoten, `search_path = ''`, dan disinkronkan ke `supabase/schema.sql`.
22. Migrasi `20261237_employee_self_off.sql`: menambahkan nilai `'self-off'` pada constraint `attendance_records_source_check`, memperbarui `log_attendance_audit()` agar melewati penanda transaksi `'self-off'`, serta menambahkan RPC `SECURITY DEFINER` `public.set_self_off_day(date)` dan `public.cancel_self_off_day(date)` (`search_path = ''`, khusus `authenticated`). Memungkinkan karyawan menandai dan membatalkan OFF (Libur) sendiri dari 1 tombol **Atur OFF (Libur)** di `EmployeeDashboardPage.jsx` (`SelfOffModal.jsx`) untuk tanggal pilihan mana pun tanpa persetujuan dan tanpa batas jumlah OFF; menolak menimpa catatan absensi lain (`OFF_CONFLICT`) atau cuti/izin aktif (`LEAVE_OVERLAP`), serta hanya mengizinkan pembatalan baris `source = 'self-off'` (`OFF_CANCEL_FORBIDDEN`). Kebijakan RLS `attendance_records` tetap manager-only, dan logika `submit_qr_attendance` / `submit_late_checkin_request` / `decide_late_checkin_request` / `decide_leave_request` tidak diubah. Disinkronkan ke `supabase/schema.sql`.

---

## 7. Checklist Sebelum Commit & Deploy

1. Pastikan `npm run build` berjalan sukses (`exit code 0`).
2. Pastikan tidak ada file `.env.local` atau rahasia yang ikut ter-stage di `git status`.
3. Ingat bahwa `https://absensi-psi-nine.vercel.app` hanya memantau branch Git yang sudah di-push; saat mengetes perubahan lokal sebelum push, gunakan URL `localhost` dari `npm run dev` (bukan link QR Vercel).
4. Perbarui `AGENTS.md` jika menambah kantor, shift, tabel Supabase, atau aturan bisnis baru.
