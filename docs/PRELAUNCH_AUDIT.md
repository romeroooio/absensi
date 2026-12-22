# Pre-Launch Multi-Agent Audit Report — GSU Absensi

Tanggal audit: 22 Desember 2026
Branch: `chore/pre-launch-hardening` (basis `main` @ `1d75ddf`)
Target: production go-live 28 Desember 2026
Metode: 3 subagent spesialis read-only berjalan paralel (Backend/RLS/Anti-Fraud, Mobile/PWA/GPS/Network, UI/UX/Mobile Ergonomics) ditambah 1 audit paralel oleh parent agent (Performance/Resource Cleanup/Code Health) karena batas konfigurasi `max_concurrent_children = 3`. Seluruh temuan di bawah berbasis pembacaan kode dan verifikasi statis; tidak ada perubahan kode, database, atau git remote yang dilakukan pada fase audit.

## Ringkasan Eksekutif

| Severity | Jumlah temuan |
| :--- | ---: |
| Critical | 1 |
| High | 11 |
| Medium | 29 |
| Low | 15 |

Kondisi baseline sebelum perbaikan:

- `npm run test`: **GAGAL** — 2 test gagal di `src/features/absen/shiftConfig.test.js` (masih mengharapkan batas check-in 60 menit, sedangkan kode dan migrasi `20261230` memakai 30 menit).
- `npm run lint`: lulus, 0 error, 0 warning.
- `npm run build`: lulus. Ukuran baseline: `index` 118.63 kB (30.76 kB gzip), `react-vendor` 223.08 kB (69.17 kB gzip), CSS 84.76 kB (14.45 kB gzip), chunk route lazy 3.20–35.00 kB.
- `npm run typecheck`: tidak tersedia. Aplikasi `src/` memakai JavaScript/JSX tanpa TypeScript; Edge Functions memakai Deno/TypeScript tetapi `deno` tidak terpasang di mesin ini. Verifikasi memakai `lint`, `test`, dan `build`.

Rincian lengkap ada di bagian per severity di bawah. ID temuan dipakai di laporan akhir dan commit untuk memudahkan review.

---

## Critical

### CRI-1 — Release gate merah: 2 test check-in gagal di baseline
- **Lokasi:** `src/features/absen/shiftConfig.test.js:16`, `src/features/absen/shiftConfig.test.js:48-52`; kode: `src/features/absen/shiftConfig.js:4`, `src/features/absen/shiftConfig.js:178`.
- **Bukti kode:** test mengharapkan `CHECKIN_CLOSE_AFTER_MINUTES === 60` dan check-in `pagi` masih terbuka pukul 09:00 WITA; kode menetapkan `CHECKIN_CLOSE_AFTER_MINUTES = 30` dan migrasi `20261230_late_checkin_approval_and_off_status.sql` menutup check-in pada `+30` menit lalu mengalihkan ke Izin Terlambat.
- **Reproduksi:** jalankan `npm run test` di `main`; hasil `Test Files 1 failed | 6 passed`, `Tests 2 failed | 75 passed`.
- **Dampak:** CI `.github/workflows/ci.yml` merah, sehingga PR/rilis tidak bisa lolos gate tanpa memperbaiki test. Ini bukan regresi runtime, melainkan test usang yang tertinggal dari perubahan aturan bisnis.
- **Rencana:** perbaiki ekspektasi test ke aturan 30 menit dan tambah batas boundary di Fase 2.

---

## High

### H-1 — Persetujuan Izin Terlambat dapat menimpa catatan HR Cuti/Izin/Sakit/OFF/Tidak Hadir
- **Lokasi:** `supabase/migrations/20261230_late_checkin_approval_and_off_status.sql:146-196` (mirror `supabase/schema.sql:1515-1565`).
- **Bukti kode:** approval hanya menolak bila `v_existing.check_in_time is not null`, lalu menjalankan `insert ... on conflict (employee_id, attendance_date) do update set status = 'Terlambat', check_in_time = excluded.check_in_time, ..., source = 'manual'`. Catatan manual non-kehadiran memiliki `check_in_time = null`, sehingga lolos guard dan tertimpa. RPC juga tidak mengunci baris `employees`, berbeda dari `submit_qr_attendance` yang mengunci `employees ... for update`.
- **Reproduksi:** HR mencatat `Cuti`/`OFF` manual untuk hari ini (lewat matriks/modal; `check_in_time` null). Karyawan mengajukan Izin Terlambat; HR menyetujui. Baris `Cuti`/`OFF` berubah menjadi `Terlambat`, catatan dan status sebelumnya hilang. Race antara approval dan check-in/check-out QR pada tanggal sama juga bisa saling menimpa.
- **Rencana:** guard di UI approval (blokir persetujuan bila sudah ada catatan non-kehadiran/check-in atau pengajuan cuti/izin aktif) sudah diterapkan; perbaikan RPC/RLS di server dicatat untuk ditindaklanjuti sebagai migrasi terpisah di luar PR frontend ini.

### H-2 — `late_checkin_requests` mempercayai tanggal, kantor, shift, waktu, dan label dari client
- **Lokasi:** `supabase/migrations/20261230_late_checkin_approval_and_off_status.sql:27-45` (tabel), `:67-78` (policy insert), `:156-196` (approval copy ke `attendance_records`), `:534-545` (lookup shift check-out). Mirror: `supabase/schema.sql:1404-1455`, `:1525-1565`.
- **Bukti kode:** policy insert hanya memeriksa `employee_id = private.current_employee_id() and user_id = (select auth.uid()) and status = 'Menunggu'`. `attendance_date`, `office_id`, `office_name`, `shift_code`, `shift_label`, `requested_time`, `reason`, `employee_name` semuanya dapat diisi client. `shift_code` hanya check enum global, bukan keanggotaan di `office_shifts` kantor tersebut. Approval menyalin nilai-nilai itu menjadi `attendance_records` berstatus `Terlambat` dengan `source = 'manual'`.
- **Reproduksi:** user authenticated mem-POST `/rest/v1/late_checkin_requests` dengan `attendance_date` besok atau tanggal lampau, `shift_code = 'mid'` untuk Tanah Lot 1, `requested_time = '23:59'`, label kantor palsu. HR melihatnya di modal approval biasa dan menyetujui; record `Terlambat` fiktif dibuat; check-out QR kemudian gagal `SHIFT_INVALID` karena shift tidak ada untuk kantor tersebut.
- **Rencana:** rekomendasi SQL (trigger/RPC insert yang memvalidasi tanggal = hari ini WITA, `requested_time` format dan batas shift, pasangan office+shift ada di `office_shifts`, derive label dari DB, batasi panjang alasan, paksa `created_at = now()` dan field keputusan kosong). Client tetap memvalidasi untuk UX.

### H-3 — PWA terpasang tidak punya jalan kembali ke `/absen`; `start_url` adalah `/`
- **Lokasi:** `public/manifest.webmanifest:5-6`; `src/app/App.jsx:127-132`, `:1138`; `src/features/approvals/OfficeLocationModal.jsx:51`.
- **Bukti kode:** manifest `"start_url": "/"`, `"display": "standalone"`. Satu-satunya pembentuk URL `/absen` adalah `Salin Link QR` di modal HR. Tidak ada tautan/CTA ke `/absen` di dashboard karyawan maupun topbar.
- **Reproduksi:** karyawan membuka `https://.../absen?office=sanur` di Chrome, memilih "Add to Home screen", lalu membuka ikon. Aplikasi membuka `/` (login/dashboard) tanpa kontrol untuk memulai check-in; karyawan harus membuka ulang link WhatsApp/QR setiap shift.
- **Rencana:** simpan kantor terakhir di `localStorage` saat `/absen` berhasil resolve, tambahkan CTA "Buka Absensi" di dashboard karyawan yang mengarah ke `/absen?office=<terakhir>`, tambahkan `id` dan `shortcuts` di manifest, serta `apple-mobile-web-app-title`. `start_url` tetap `/` karena HR juga memasang aplikasi ini dan kantor berasal dari QR.

### H-4 — KPI dashboard karyawan menampilkan pecahan tidak bermakna "1 / 1" dan "0 / 1"
- **Lokasi:** `src/features/dashboard/EmployeeDashboardPage.jsx:114-172`; `src/app/App.jsx:142-150`; `src/styles/global.css:586-589`.
- **Bukti kode:** `scopeEmployeeWorkspace` memfilter `employees` menjadi baris milik karyawan sendiri, sehingga `{myPresentCount} / {employees.length}` selalu berdenominator 1. Empat kartu saling mengulang fakta yang sama ("Sudah Absen", "Belum Absen", "Status Saya Hari Ini"). Dua span memakai inline style alih-alih `.kpi-fraction`.
- **Reproduksi:** login sebagai karyawan dengan profil tertaut; kartu menampilkan "Sudah Absen 1 / 1", "Belum Absen 0 / 1".
- **Rencana:** sederhanakan menjadi kartu status utama + sisa cuti + ringkasan 2 kolom yang relevan; hapus pecahan `/1` dan inline style.

### H-5 — HR di mobile tidak bisa mengubah sel OFF/Cuti/Sakit/Tidak Hadir
- **Lokasi:** `src/features/dashboard/AttendanceMatrix.jsx:32`, `:681-683`, `:924-999`.
- **Bukti kode:** `HIDDEN_MOBILE_STATUS_CODES = new Set(['off','leave','sick','absent'])`; `mobileWorkingRows` membuang baris berstatus tersebut sebelum render, padahal mode edit sel (`canEditCells`) juga aktif di mobile. Menu ubah status tidak pernah bisa dibuka untuk karyawan berstatus itu.
- **Reproduksi:** buka dashboard HR di layar ≤768px, pilih tanggal saat seorang karyawan OFF/Cuti. Karyawan tidak muncul di daftar; hanya muncul di ringkasan jumlah. Mengubahnya ke Pagi hanya bisa lewat matriks desktop.
- **Rencana:** saat `canEditCells`, tampilkan semua karyawan (dengan toggle "Bekerja / Semua" atau default semua di mode edit) sambil mempertahankan filter default untuk tampilan read-only karyawan.

### H-6 — Target sentuh di bawah 44px pada matriks HR mobile, filter kantor, dan menu status
- **Lokasi:** `src/styles/global.css:1390-1405` (`.matrix-cell-menu-item`), `:3099-3104` (`.matrix-mobile-office-btn` min-height 28px), `:3153-3159` (opsi kantor min-height 36px), `:1328-1345` (`.matrix-mobile-status-btn` hanya membungkus badge ~25px).
- **Bukti kode:** CSS menetapkan `min-height: 28px` dan `36px`; tombol status mobile tidak punya `min-height`/padding. Aturan `@media (pointer: coarse)` di `global.css:4813-4841` tidak mencakup selector-selector ini.
- **Reproduksi:** buka HR dashboard di iPhone/Android 360–390px; tombol "Filter Kantor", opsi kantor, tombol status sel, dan item menu ubah status sulit ditekan dan lebih kecil dari pedoman 44px yang dipakai tombol lain.
- **Rencana:** naikkan ke `min-height: 44px` untuk tombol/opsi/menu, beri padding pada tombol status mobile, dan pastikan aturan coarse pointer mencakupnya.

### H-7 — Ganti periode di dashboard karyawan dan profil tidak memberi loading feedback
- **Lokasi:** `src/features/dashboard/EmployeeDashboardPage.jsx:39-58`, `src/features/employees/EmployeeProfile.jsx:43-55`; pembanding: `src/features/dashboard/DashboardPage.jsx:35-48`, `:156-160`.
- **Bukti kode:** `DashboardPage` punya `isPeriodLoading` dan caption "Memuat periode absensi..."; dua komponen lain hanya `await onEnsurePeriodLoaded(...)` tanpa state loading. Matriks langsung merender periode baru dari data lama/kosong.
- **Reproduksi:** di koneksi lambat, pilih periode sebelumnya di dashboard karyawan atau profil. Seluruh sel sementara tampil "Belum/—" tanpa indikator, seolah rekap kosong/salah.
- **Rencana:** tambahkan state `isPeriodLoading` + caption/skeleton `aria-busy` di kedua komponen dan nonaktifkan select periode saat memuat.

### H-8 — Toast menutupi footer modal di mobile dan error tampil ganda
- **Lokasi:** `src/app/App.jsx:196-200`, `:778-803`, `:1049-1052`, `:1488-1497`; `src/styles/global.css:2793-2803`, `:2810-2814`.
- **Bukti kode:** pada ≤820px, `.modal-footer` sticky di bawah (z-index 2 di dalam backdrop z 50), sedangkan `.toast` fixed `bottom: max(16px, safe-area)` dengan z-index 60. `handleUpdateOfficeLocation` memicu toast sukses sementara modal tetap terbuka dan sudah menampilkan pesan inline; error save juga memunculkan toast dan error inline.
- **Reproduksi:** simpan lokasi kantor di HP; toast "Lokasi GPS ... disimpan" menutupi tombol "Selesai"/"Simpan" selama 3,6 detik. Gagal simpan di modal form menampilkan pesan error dua kali (toast + inline).
- **Rencana:** tambahkan offset toast saat modal terbuka (class body), hilangkan toast ganda untuk aksi modal yang sudah punya feedback inline, dan pertahankan toast untuk hasil yang menutup dialog/aksi non-modal.

### H-9 — Akun belum tertaut mendapat copy HR-facing; `/absen` membocorkan nilai role internal
- **Lokasi:** `src/features/dashboard/EmployeeDashboardPage.jsx:92-197`; `src/features/dashboard/AttendanceMatrix.jsx:749-753`; `src/app/App.jsx:1476-1482`; `src/features/absen/AbsenPage.jsx:1096-1109`.
- **Bukti kode:** bila `user_profiles.employee_id` null, `employees = []`; dashboard karyawan menampilkan "Sudah Absen 0 / 0" dan pesan "Tambahkan karyawan melalui tombol Tambah Karyawan di menu HR". `/absen` menampilkan `Akun x@y (tanpa profil)` atau `(employee)`/`(manager)` karena `{userProfile?.role || 'tanpa profil'}`.
- **Reproduksi:** login dengan akun Auth yang profilnya belum dihubungkan ke karyawan. Dashboard menampilkan instruksi untuk HR; halaman absen menampilkan role mentah.
- **Rencana:** tampilkan kartu ramah "Akun Anda belum tertaut ke data karyawan. Hubungi Manajer/HR." di dashboard karyawan; hapus parenthetical role di `/absen`.

### H-10 — Performa matriks: status dihitung ulang O(karyawan × 31 hari × record) dan kedua tampilan dirender bersamaan
- **Lokasi:** `src/features/dashboard/AttendanceMatrix.jsx:630-643`, `:692-705`, `:757`, `:932-997`, `:1043-1131`; `src/services/attendanceService.js:256-257`, `:311-317`.
- **Bukti kode:** setiap render memanggil `getEmployeeDayStatus` untuk daftar mobile, untuk `mobileDayHasStatus` (31×N), dan lagi untuk tabel desktop (31×N). Setiap panggilan melakukan `attendanceRecords.find` dan `requests.filter`. Untuk 300 karyawan × 31 hari × 3.000 record, ini puluhan juta perbandingan per render, ditambah DOM ganda (mobile + desktop) yang hanya disembunyikan CSS.
- **Reproduksi:** buka HR dashboard dengan ratusan karyawan, lalu ketuk chip tanggal/menu status; UI terasa tersendat di perangkat mid-range.
- **Rencana:** bangun indeks `WeakMap` record/request di `attendanceService.js`, hitung peta status per karyawan×tanggal sekali dengan `useMemo` di `AttendanceMatrix`, dan pakai peta itu di kedua tampilan; hindari perhitungan ganda per render.

### H-11 — Pembacaan GPS tanpa pembatalan: watch tetap hidup setelah unmount dan menunggu 15 detik saat di luar radius/akurasi rendah
- **Lokasi:** `src/features/absen/geoUtils.js:149-250`; `src/features/absen/AbsenPage.jsx:220-272`, `:494-530`.
- **Bukti kode:** `requestBestPosition` tidak menerima `AbortSignal`/cancel; `watchPosition` baru dibersihkan saat settle/timeout (hingga 15 detik) meskipun komponen sudah unmount atau pengguna pindah ke dashboard. `checkOfficeLocation` tidak memakai generation token, sehingga hasil lama bisa menimpa state baru setelah resume. Selain itu `isAcceptable` di `AbsenPage` hanya true bila `evaluateOfficeGeofence(...).allowed`; pengguna di luar radius atau dengan akurasi rendah selalu menunggu 15 detik penuh sebelum melihat hasil.
- **Reproduksi:** berdiri di luar radius kantor lalu tekan "Periksa Lokasi Saya": spinner bertahan ~15 detik. Buka GPS lalu segera tekan "Buka Dashboard": watch tetap berjalan di belakang. Latar belakang lalu kembali: hasil lama dapat menimpa status baru.
- **Rencana:** dukung `AbortSignal` di `requestBestPosition`/`requestCurrentPosition`, batalkan pembacaan sebelumnya saat check ulang/unmount, pakai generation token, dan hentikan pencarian lebih awal begitu bacaan sudah akurat (di dalam atau di luar radius), hanya lanjut menunggu bila akurasi masih buruk.

---

## Medium

### M-1 — Tidak ada indikator offline di `/absen`
- **Lokasi:** `src/app/App.jsx:1138-1167`, `:1280-1284`; `src/features/absen/AbsenPage.jsx:133-155`.
- **Bukti:** `AbsenPage` dikembalikan sebelum `AppShell`, sehingga `offline-banner` yang hanya dirender di workspace tidak pernah muncul di `/absen`. `AbsenPage` tidak menerima prop `isOnline`.
- **Reproduksi:** aktifkan mode pesawat di `/absen`; form check-in tetap terlihat normal dan submit baru gagal setelah GPS dibaca.
- **Rencana:** teruskan `isOnline` dari `App` ke `AbsenPage` dan render banner peringatan di dalam kartu absen.

### M-2 — `/absen` tidak berlangganan Realtime dan tidak refresh saat jaringan kembali
- **Lokasi:** `src/app/App.jsx:529-533` (early return sebelum `subscribeToWorkspaceChanges` di `:567`); `src/features/absen/AbsenPage.jsx:1424-1432`.
- **Bukti:** seluruh `useEffect` realtime dilewati untuk route `absen`; refresh hanya lewat tombol "Muat Ulang Status" dan event visibility/pageshow (throttle 5 detik). Tidak ada listener `online` di `/absen`.
- **Reproduksi:** karyawan mengajukan Izin Terlambat lalu menunggu; HR menyetujui di perangkat lain. Layar karyawan tidak berubah sampai refresh manual/reopen. Juga tidak refresh otomatis saat sinyal kembali.
- **Rencana:** aktifkan langganan realtime terbatas untuk `/absen` (attendance_records, late_checkin_requests milik karyawan) atau minimal poll ringan + listener `online`; pastikan cleanup.

### M-3 — Panduan izin di in-app browser tidak bisa ditindaklanjuti; deteksi belum mencakup Telegram/Teams
- **Lokasi:** `src/features/absen/geoUtils.js:15-24`; `src/features/absen/AbsenPage.jsx:1701-1709`; `src/features/absen/deviceUtils.js:50-66`.
- **Bukti:** pesan izin lokasi menyarankan "ketuk ikon gembok di bilah alamat" yang tidak ada di WebView WhatsApp/Instagram/Facebook, dan banner hanya berupa teks tanpa tombol salin/buka browser. Deteksi belum mengenali Telegram/Teams.
- **Reproduksi:** buka QR dari Facebook/Instagram di iOS; GPS ditolak dan instruksi tidak sesuai UI WebView.
- **Rencana:** tambah deteksi Telegram/Teams, ganti instruksi bila in-app browser terdeteksi, dan tambahkan tombol "Salin Link" / langkah "Buka di Chrome/Safari" yang konkret.

### M-4 — Retry setelah respons hilang dapat memunculkan pesan yang salah
- **Lokasi:** `src/services/supabaseRepository.js:660-711`; `src/app/App.jsx:834-841`, `:860-867`; `supabase/migrations/20261230_late_checkin_approval_and_off_status.sql:374-402`; `src/utils/errorMessages.js:25-26`.
- **Bukti:** server memeriksa jendela waktu (`CHECKIN_CLOSED`) sebelum cek duplikat (`ALREADY_CHECKED_IN`). Client tidak punya idempotency token; saat error, `loadAbsenData` dipanggil tanpa await dan error dilempar ke UI.
- **Reproduksi:** check-in berhasil di server tetapi respons timeout; karyawan retry setelah 30 menit → server mengembalikan `CHECKIN_CLOSED`, UI menampilkan form Izin Terlambat padahal record `Hadir` sudah ada; approval HR nanti gagal `ALREADY_CHECKED_IN`.
- **Rencana:** client melakukan rekonsiliasi setelah error (muat data terbaru; bila record hari ini sudah memenuhi aksi, anggap sukses dan bersihkan error); rekomendasi SQL mengembalikan state idempoten untuk aksi berulang sebelum cek jendela waktu.

### M-5 — Kantor valid di URL ditolak saat katalog DB gagal dimuat; layar "QR tidak dikenali" tanpa retry
- **Lokasi:** `src/app/App.jsx:172`, `:247-256`; `src/features/absen/AbsenPage.jsx:156-159`, `:788-801`, `:1730-1731`.
- **Bukti:** `offices` awalnya `OFFICE_LIST`; kegagalan `fetchOfficesAndShifts` diabaikan. Render `{!office ? renderUnknownOffice() : isLoading || ...}` tidak memeriksa loading dan tidak menyediakan tombol Coba Lagi.
- **Reproduksi:** kantor baru di DB atau query katalog gagal saat first load; QR menampilkan "QR Kantor Tidak Dikenali" permanen sampai reload.
- **Rencana:** bedakan state katalog belum selesai vs benar-benar tidak dikenal; tampilkan loading saat memuat; sediakan tombol Coba Lagi yang memicu fetch ulang katalog.

### M-6 — Pre-check geofence client bisa mati diam-diam sementara server tetap menegakkan GPS
- **Lokasi:** `src/services/supabaseRepository.js:318-336`; `src/features/absen/AbsenPage.jsx:218`; `supabase/migrations/20261230_late_checkin_approval_and_off_status.sql:312-346`.
- **Bukti:** fallback select `id, name` saat kolom geo error/42501 tetap mengembalikan `authMode: 'auth'` dengan `latitude: null`; `hasOfficeGeofence` false sehingga UI tidak menampilkan panel GPS dan mengirim koordinat null; server tetap menolak `GPS_ACCURACY_TOO_LOW` dengan pesan yang menyuruh menekan "Perbarui Lokasi" yang tidak ada.
- **Reproduksi:** DB/role grant tidak mengizinkan kolom geo sementara server punya koordinat; karyawan melihat form biasa lalu selalu gagal.
- **Rencana:** pertahankan flag bahwa kantor seharusnya ber-geofence, atau saat RPC mengembalikan error GPS paksa tampilkan panel/perintah muat ulang.

### M-7 — Cuti/Izin disetujui tidak memblokir check-in QR
- **Lokasi:** `supabase/migrations/20261230_...sql:354-409`; `src/services/attendanceService.js:256-267`.
- **Bukti:** `submit_qr_attendance` hanya memeriksa `attendance_records`, tidak `leave_requests`. `getEmployeeDayStatus` mengembalikan `present` bila ada record `Hadir`, sebelum mengevaluasi cuti. QR berhasil membuat `Hadir` dan menutupi Cuti yang sudah disetujui, sementara `used_leave` tetap terpotong.
- **Reproduksi:** karyawan dengan Cuti disetujui hari ini memindai QR pada jam shift; check-in sukses, matriks/ekspor menampilkan Hadir.
- **Rencana:** keputusan bisnis diperlukan (tolak check-in QR pada hari cuti, atau tampilkan konflik untuk HR). Rekomendasi SQL disiapkan; untuk sementara tidak mengubah perilaku agar tidak memblokir operasional tanpa persetujuan pemilik.

### M-8 — Overwrite manual HR via "Catat Absensi" menghapus office, shift, dan check-out record QR
- **Lokasi:** `src/features/dashboard/AttendanceRecordModal.jsx:78-86`; `src/services/supabaseRepository.js:574-588`.
- **Bukti:** modal hanya mengirim `{employeeId, employeeName, date, time, status, note}`, sedangkan `upsertAttendanceRecordToDb` menulis `office_id: null`, `shift_code: null`, `check_out_time: null` untuk payload tanpa field tersebut. Waktu default juga jam saat modal dibuka, bukan jam tanggal terpilih.
- **Reproduksi:** HR menimpa record QR `Hadir` shift Pagi yang sudah check-out; office/shift/check-out terhapus (audit log mencatat perubahan destruktif). Untuk tanggal lampau, jam masuk default jam sekarang.
- **Rencana:** saat menimpa, sertakan field existing yang tidak diisi modal (officeId/office/shiftId/shiftLabel/checkOutTime) atau merge di server; reset waktu default saat tanggal berubah; pertahankan konfirmasi timpa.

### M-9 — Flag `SHARED_DEVICE_SAME_DAY` bisa terlewat pada check-in bersamaan
- **Lokasi:** `supabase/migrations/20261230_...sql:418-426`, `:494-502` (sama di `schema.sql:864-872`, `:940-948`).
- **Bukti:** flag memakai `exists (...)` sebelum insert; hanya baris karyawan yang dikunci, bukan device id. Dua transaksi check-in bersamaan dengan device id sama tidak saling melihat uncommitted insert dan keduanya lolos tanpa flag; retro-mark hanya jalan jika flag sudah ada di transaksi tersebut.
- **Reproduksi:** dua akun check-in dari perangkat/deviceId sama secara bersamaan; tidak ada flag `SHARED_DEVICE_SAME_DAY`.
- **Rencana:** rekomendasi SQL memakai `pg_advisory_xact_lock(hashtext(v_device_id)::bigint)` sebelum cek/insert dan/atau update pasca-insert untuk menandai semua baris tanggal+device tersebut.

### M-10 — Cache GPS 60 detik membuat check-out cepat sah terkena flag `IDENTICAL_COORDS`
- **Lokasi:** `src/features/absen/geoUtils.js:7`; `src/features/absen/AbsenPage.jsx:591-603`, `:668-680`; `supabase/migrations/20261230_...sql:558-567`.
- **Bukti:** checkout memakai ulang `geoState.coords` bila status `inside` dan umur < 60 detik; server menandai `IDENTICAL_COORDS` bila koordinat check-out persis sama dengan check-in.
- **Reproduksi:** check-in lalu check-out dalam <60 detik (salah pilih shift/uji coba); koordinat dikirim byte-identik dan muncul temuan "Indikasi Fake GPS" palsu.
- **Rencana:** paksa pembacaan GPS baru untuk check-out (jangan pakai cache), dan/atau rekomendasi SQL melunakkan heuristik agar tidak menandai pemakaian ulang koordinat dalam waktu sangat dekat.

### M-11 — Trigger anti-overlap cuti rentan race (tidak ada serialisasi per karyawan)
- **Lokasi:** `supabase/migrations/20261227_data_integrity_hardening.sql:76-86` (mirror `schema.sql:300-310`).
- **Bukti:** trigger BEFORE INSERT/UPDATE memakai `if exists (select ...)` tanpa advisory lock/exclusion constraint. Dua pengajuan tumpang tindih bersamaan untuk karyawan yang sama bisa sama-sama lolos.
- **Reproduksi:** dua tab mengirim cuti dengan tanggal overlap pada saat yang sama; keduanya tersimpan `Menunggu`. Approval nanti menolak double-approve, tetapi antrean HR sudah berisi duplikat.
- **Rencana:** rekomendasi SQL menambahkan `pg_advisory_xact_lock(hashtext(new.employee_id::text)::bigint)` di awal trigger dan menyelaraskan urutan lock dengan `decide_leave_request`.

### M-12 — Pergantian hari WITA memblokir check-out terlambat; shift lintas tengah malam belum didukung
- **Lokasi:** `supabase/migrations/20261230_...sql:349-352`, `:505-509`, `:547-554`; seed shift `schema.sql:1605`; client `shiftConfig.js:232-257`; `AbsenPage.jsx:276-283`.
- **Bukti:** check-out selalu mencari record pada `v_today`; Tanjung Benoa Sore berakhir 23:00 dan buka check-out 22:40. Check-out pukul 00:03 WITA dicari di tanggal baru → `CHECKIN_NOT_FOUND`. UI juga berganti ke form check-in saat lewat tengah malam. Model waktu hanya menit dalam hari; shift yang berakhir lewat tengah malam akan salah hitung.
- **Reproduksi:** check-in Tanjung Benoa Sore, check-out 00:03 WITA; ditolak dan record kemarin tetap tanpa check-out.
- **Rencana:** konfirmasi aturan bisnis (toleransi check-out setelah tengah malam vs wajib sebelum 23:59). Bila diperlukan, rekomendasi SQL + client mendukung lookback tanggal sebelumnya sampai batas jam tertentu. Untuk saat ini didokumentasikan di runbook go-live.

### M-13 — README dan dokumen setup menjelaskan aturan check-in usang dan melewatkan migrasi terbaru
- **Lokasi:** `README.md:35`, `:37`, `:74-91`; `docs/ROLE_BASED_DASHBOARD_FLOW.md:41`; `docs/SUPABASE_SETUP.md:17`.
- **Bukti:** README masih menulis check-in ditutup "1 jam setelah jam mulai shift" dan status `Terlambat` untuk 30–60 menit; daftar migrasi berhenti di `20261228` (tidak memuat `20261229`, `20261230`). `docs/ROLE_BASED_DASHBOARD_FLOW.md` mengulang "terkunci 1 jam".
- **Reproduksi:** operator mengikuti README mengharapkan jendela 1 jam, atau setup DB lama melewatkan migrasi `OFF`/Izin Terlambat.
- **Rencana:** perbarui seluruh dokumen ke aturan +30 menit, alur Izin Terlambat, status `OFF`, dan daftar migrasi lengkap sampai `20261230`.

### M-14 — Proteksi double-submit belum konsisten (hanya state, bukan ref sinkron)
- **Lokasi:** `EmployeeFormModal.jsx:113-118`, `PasswordChangeModal.jsx:24-27`, `AttendanceRecordModal.jsx:66-76`, `ApprovalDetailModal.jsx:31-66`, `AbsenPage.jsx:703-706`, `:746-749`, `AttendanceMatrix.jsx:456-457`, `LoginPage.jsx:179-183`, `App.jsx:719-730`.
- **Bukti:** handler memeriksa `isSubmitting`/`submitting` dari state, lalu memanggil `setState(true)`; dua event dalam tick yang sama (double tap/Enter cepat) dapat sama-sama lolos sebelum re-render. Hanya `AbsenPage` check-in/out dan `LeaveRequestModal` yang memakai `useRef` sinkron.
- **Reproduksi:** double-tap cepat "Kirim Pengajuan"/"Setujui"/"Masuk"; dua request terkirim, salah satu memunculkan error duplikat/race.
- **Rencana:** ekstrak pola `submittingRef` ke hook kecil atau tambahkan ref sinkron di semua handler aksi.

### M-15 — `mapUserError` membuang pesan Indonesia spesifik dari Edge Function
- **Lokasi:** `src/utils/errorMessages.js:113-119`, `:167`; `src/services/supabaseRepository.js:479-487`, `:1046-1054`; `src/features/employees/EmployeeFormModal.jsx:147`.
- **Bukti:** Edge Function mengembalikan pesan Indonesia yang jelas (mis. "Gagal membuat akun login karyawan. Periksa kembali email lalu coba lagi."), repository melempar `new Error(serverMessage)`, lalu `mapUserError` tidak menemukan kode dikenal dan mengembalikan fallback generik "Gagal menyimpan data karyawan. Coba lagi.".
- **Reproduksi:** buat akun karyawan dengan email duplikat; pesan spesifik hilang dan berganti fallback yang tidak memberi petunjuk.
- **Rencana:** tandai error pesan server sebagai `userFacing` di repository (atau tambahkan kode eksplisit) dan hormati di `mapUserError` hanya bila teks tidak mengandung pola teknis.

### M-16 — Modal Lokasi Kantor membuang perubahan tanpa konfirmasi, feedback ganda, dan menampilkan pesan error mentah
- **Lokasi:** `src/features/approvals/OfficeLocationModal.jsx:97`, `:103-146`, `:331-340`; `src/app/App.jsx:1037-1053`.
- **Bukti:** Modal tidak menerima `hasUnsavedChanges`; mengetik koordinat lalu menekan Selesai/Escape/backdrop membuang input tanpa prompt. Sukses menampilkan "Tersimpan" inline sekaligus toast dari `App`. `handleCaptureGps`/`handleSave`/`handleClear` memakai `err?.message` langsung.
- **Reproduksi:** ubah latitude lalu tekan Escape; perubahan hilang. Simpan; muncul dua notifikasi. Error DB/RLS tampil mentah.
- **Rencana:** lacak dirty state per baris, teruskan ke `hasUnsavedChanges`, hapus toast ganda untuk modal ini, dan bungkus error dengan `mapUserError`.

### M-17 — Gagal memuat audit log disamarkan sebagai "Belum ada riwayat"
- **Lokasi:** `src/features/dashboard/AnomalyPanel.jsx:74-84`, `:237-238`; `src/services/supabaseRepository.js:554-569`.
- **Bukti:** `catch { setAuditLogs([]) }`; state kosong menampilkan "Belum ada riwayat edit manual." Retry mengganti error jaringan/RLS menjadi empty state yang menyesatkan.
- **Reproduksi:** buka "Riwayat Edit Manual HR" saat offline atau RLS gagal; tampil seolah belum ada riwayat.
- **Rencana:** simpan `auditError`, tampilkan pesan gagal + tombol Coba Lagi; hanya tampilkan empty state setelah respons sukses kosong.

### M-18 — "Hapus / Reset" menghapus record absensi sekali tap tanpa konfirmasi
- **Lokasi:** `src/features/dashboard/AttendanceMatrix.jsx:512-524`, `:1225-1239`.
- **Bukti:** item menu danger langsung memanggil `onQuickDeleteAttendance`; tidak ada undo atau konfirmasi. Audit log mencatat DELETE, tetapi tidak ada UI restore.
- **Reproduksi:** HR membuka menu sel lalu tidak sengaja menekan "Hapus / Reset"; record langsung terhapus.
- **Rencana:** konfirmasi dua langkah inline di menu ("Hapus / Reset" → "Yakin hapus? Ya / Batal") sebelum memanggil handler.

### M-19 — Teks batas datar teknis internal dan inline style banner di App
- **Lokasi:** `src/app/App.jsx:1286-1319`.
- **Bukti:** banner peringatan menulis "melebihi batas 10.000 baris" (detail query internal) dan memakai lima properti inline style untuk border/background/color/flex.
- **Reproduksi:** muat periode dengan >10.000 baris; HR melihat istilah teknis "10.000 baris".
- **Rencana:** ganti copy menjadi "Rekap periode ini terlalu besar untuk dimuat penuh. Persempit periode..." dan pindahkan style ke class CSS.

### M-20 — Error boundary menampilkan `error.message` mentah ke pengguna
- **Lokasi:** `src/main.jsx:13-14`, `:30-31`.
- **Bukti:** `getDerivedStateFromError` menyimpan `error?.message` lalu merendernya langsung; kegagalan chunk lazy (umum di jaringan seluler flaky) menampilkan pesan teknis Inggris.
- **Reproduksi:** blokir jaringan saat transisi route lazy; layar menampilkan "Failed to fetch dynamically imported module: ...".
- **Rencana:** render pesan Indonesia tetap, log detail ke console, sediakan tombol muat ulang/beranda.

### M-21 — Copy kurang tepat: label menuduh, tombol Cuti untuk Izin Sakit, empty state menyesatkan, istilah campur
- **Lokasi:** `src/utils/anomalyUtils.js:9`, `:17`; `AnomalyPanel.jsx:8-9`; `EmployeeDashboardPage.jsx:109`; `EmployeePage.jsx:105`; `EmployeeProfile.jsx:144`; `AttendanceMatrix.jsx:925-930`; `AbsenPage.jsx:1309-1311`, `:1655`; `OfficeLocationModal.jsx:344`; `App.jsx:1113`, `:1230`.
- **Bukti:** label "Titip Absen / Perangkat Sama" dan "Indikasi Fake GPS" terkesan menuduh; tombol "Ajukan Cuti" membuka modal Cuti/Izin Sakit; pesan "Tidak ada karyawan yang terjadwal bekerja" padahal semua berstatus OFF/Cuti/Sakit; hint shift menjelaskan label UI bukan aturan; campuran "scan" dan "pindai", "klik" pada UI mobile, "Manajer/HR/Admin".
- **Rencana:** perbaiki copy menjadi netral dan konsisten tanpa mengubah struktur data/ekspor `.xls`.

### M-22 — Error validasi form belum terhubung ke input dan tidak diumumkan screen reader
- **Lokasi:** `EmployeeFormModal.jsx:214-245`, `:268`, `:300`, `:338`, `:390-405`, `:463-481`; `LeaveRequestModal.jsx:140-230`; `AbsenPage.jsx:853-863`, `:1007`, `:1312`, `:1373-1382`, `:1473`.
- **Bukti:** error dirender sebagai `<div className="field-error">` tanpa `role="alert"`, input tanpa `aria-invalid`/`aria-describedby`; `actionError` utama `/absen` tidak diumumkan dan berada setelah kotak geofence. Tidak ada fokus ke field error pertama.
- **Rencana:** tambahkan `role="alert"` pada pesan error, `aria-invalid`/`aria-describedby` pada input utama, dan fokus ke error pertama saat submit gagal.

### M-23 — Angka KPI "Menunggu" HR tidak sama dengan badge navigasi dan badge tab
- **Lokasi:** `src/features/dashboard/DashboardPage.jsx:83`, `:144-153`; `src/app/App.jsx:1258-1264`; `src/features/approvals/ApprovalsPage.jsx:464-467`, `:664`.
- **Bukti:** KPI hanya menghitung `requests` Menunggu; badge nav menghitung cuti + password + late (+ device saat aktif); badge tab selalu tampil walau 0.
- **Reproduksi:** 1 izin terlambat + 1 ganti password Menunggu; KPI menunjukkan 1, badge HR menunjukkan 3.
- **Rencana:** teruskan `pendingCount` dari App ke DashboardPage dan pakai di KPI; selaraskan label.

### M-24 — Nama/email panjang overflow di topbar dan profil; riwayat pengajuan tidak dibatasi
- **Lokasi:** `src/components/layout/Topbar.jsx:106-115`; `src/styles/global.css:298-343`, `:1975-1986`; `src/features/employees/EmployeeProfile.jsx:307-327`.
- **Bukti:** `.user-chip-text` tidak punya `min-width: 0`/ellipsis; fallback nama adalah email lengkap. `.profile-info-list strong` tidak punya `overflow-wrap`; `employeeRequests` dirender semua tanpa batas di aside 320px.
- **Reproduksi:** nama 35+ karakter atau email panjang di topbar 360px mendorong tombol menu; email `.co.id` panjang keluar dari panel profil; karyawan dengan banyak pengajuan mendorong kalender jauh ke bawah.
- **Rencana:** tambahkan ellipsis/max-width pada chip, `overflow-wrap:anywhere` pada nilai profil, dan batasi riwayat awal (mis. 5) dengan tombol "Lihat semua".

### M-25 — Modal tidak membuat latar inert; semantik tab belum lengkap
- **Lokasi:** `src/components/common/Modal.jsx:202-212`; `src/features/approvals/ApprovalsPage.jsx:653-666`; `src/features/dashboard/AttendanceMatrix.jsx:758-799`.
- **Bukti:** Modal memakai `aria-modal` tetapi tidak `inert` pada konten di belakang; tanggal strip memakai `role="tablist"` + 28–31 `role="tab"` tanpa roving tabindex/arrow keys sehingga 31 Tab stop; tabs Approvals tanpa `aria-controls`/tabpanel.
- **Rencana:** portal Modal ke `document.body` dan set `inert` pada `#root` saat modal terbuka; roving tabindex + panah kiri/kanan untuk date strip; lengkapi atau sederhanakan role tab.

### M-26 — Ekspor `.xls` melakukan scan record per sel (O(karyawan × 31 × record))
- **Lokasi:** `src/features/approvals/ApprovalsPage.jsx:87-142`, `:144-173`.
- **Bukti:** `resolveExportCell` memanggil `attendanceRecords.find` dan `requests.find` untuk setiap sel matriks; untuk ratusan karyawan dan ribuan record, klik ekspor dapat membekukan UI beberapa detik.
- **Rencana:** bangun `Map` record per `employeeId|date` dan indeks pengajuan sekali sebelum membangun matriks ekspor, lalu pakai lookup O(1).

### M-27 — `submitted_at` memakai `current_date` database (kemungkinan UTC), bukan WITA
- **Lokasi:** `supabase/schema.sql:161`; tampilan `ApprovalsPage.jsx:730`, `ApprovalDetailModal.jsx:223`.
- **Bukti:** default `current_date` mengikuti timezone session database (umumnya UTC); pengajuan pukul 00:00–07:59 WITA tercatat tanggal kemarin.
- **Reproduksi:** ajukan cuti pukul 01:00 WITA; "Tanggal Pengajuan" bisa tampil tanggal sebelumnya.
- **Rencana:** rekomendasi SQL default `((now() at time zone 'Asia/Makassar')::date)` atau set dari server pada insert.

### M-28 — `late_checkin_requests` menerima spoof label/nama/created_at dan field keputusan dari client
- **Lokasi:** `supabase/migrations/20261230_...sql:67-78`; `schema.sql:1444-1455`; `ApprovalDetailModal.jsx:185-203`.
- **Bukti:** policy insert tidak membatasi `employee_name`, `office_name`, `shift_label`, `requested_time`, `created_at`, `decision_note`, `decided_by`, `decided_at`. Approval hanya menurunkan ulang `employee_name` dari tabel employees; label kantor/shift tetap dari client.
- **Rencana:** gabungkan dengan rekomendasi SQL H-2 (trigger/RPC insert server-side).

### M-29 — Perubahan password tidak mencabut sesi lain dan verifikasi password saat ini tanpa throttle
- **Lokasi:** `supabase/functions/change-own-password/index.ts:200-235`.
- **Bukti:** setelah `admin.updateUserById`, tidak ada pemanggilan revoke/sign-out sesi lain; verifikasi password saat ini memakai `signInWithPassword` yang bisa dipanggil berulang selama izin valid.
- **Rencana:** rekomendasi di runbook/backlog: revoke sesi setelah ganti password dan throttle percobaan; alur `used_at` atomik sudah benar.

---

## Low

### L-1 — Status `OFF` belum masuk daftar non-kehadiran pada derivasi `MISSING_CHECKOUT`
- **Lokasi:** `src/utils/anomalyUtils.js:65`; test `src/utils/anomalyUtils.test.js:121`.
- **Bukti:** `NON_ATTENDANCE_STATUSES` hanya berisi Izin/Sakit/Cuti/Tidak Hadir; `OFF` ditambahkan di migrasi `20261230`.
- **Rencana:** tambahkan `OFF` dan test.

### L-2 — `getErrorCode` lebih memilih kode generik `P0001` daripada prefix pesan RPC
- **Lokasi:** `src/utils/errorMessages.js:59-68`; `src/app/App.jsx:56-62`.
- **Bukti:** error PostgREST membawa `code: 'P0001'` dan `message: 'CHECKIN_CLOSED: ...'`; `getErrorCode` mengembalikan `P0001` lebih dulu sehingga `toMappedError` kehilangan kode spesifik. Mapping pesan masih tertolong loop prefix, tetapi kode error menjadi generik.
- **Rencana:** prioritaskan prefix `^[A-Z][A-Z0-9_]+:` dari pesan bila ada.

### L-3 — `fetchAttendanceRecords` bisa salah menandai truncated saat tepat 10 halaman penuh
- **Lokasi:** `src/services/supabaseRepository.js:527-547`.
- **Bukti:** bila halaman ke-10 berisi tepat 1.000 baris dan tidak ada data lagi, `lastBatchLength === 1000` tetap memanggil `onTruncated`.
- **Rencana:** hanya tandai truncated setelah fetch halaman berikutnya masih berisi data atau gunakan hitungan eksplisit.

### L-4 — Validasi form karyawan meloloskan kuota pecahan / cuti terpakai > kuota
- **Lokasi:** `src/features/employees/EmployeeFormModal.jsx:84-92`; `src/services/supabaseRepository.js:423-424`.
- **Bukti:** hanya cek `Number.isNaN` dan `< 0`; `1.5` lolos, dan `usedLeave` boleh melebihi `leaveQuota` saat edit. Edge Function memakai `clampInteger` dan `Math.min(usedLeave, leaveQuota)` hanya untuk pembuatan akun; update via tabel tidak.
- **Rencana:** validasi bilangan bulat dan `usedLeave <= leaveQuota` di client + payload.

### L-5 — Overwrite catatan QR lewat modal Catat Absensi tidak memperingatkan hilangnya check-out/office
- **Lokasi:** `AttendanceRecordModal.jsx:201-224`; `supabaseRepository.js:574-588`.
- **Bukti:** info "Absensi Sudah Tercatat" menampilkan check-out, tetapi checkbox hanya "Timpa data absensi yang sudah tercatat"; user tidak tahu field lain akan dikosongkan.
- **Rencana:** gabungkan dengan M-8 (preserve data atau jelaskan konsekuensi).

### L-6 — `Modal` memakai `window.scrollTo({ behavior: 'instant' })` yang belum didukung semua Safari lama
- **Lokasi:** `src/components/common/Modal.jsx:57`.
- **Bukti:** `behavior: 'instant'` adalah nilai baru; browser lama mengabaikan objek options atau melempar. Kode lain sudah memakai fallback reduced motion.
- **Rencana:** gunakan `window.scrollTo(0, savedScrollY)` (dua argumen) untuk restore.

### L-7 — Nama channel Realtime tetap berpotensi bentrok saat remount cepat
- **Lokasi:** `src/services/supabaseRepository.js:1198-1233`.
- **Bukti:** `client.channel('gsu-absensi-realtime')` memakai topik tetap; `removeChannel` async saat cleanup, mount berikutnya bisa membuat channel topik sama sebelum unsubscribe selesai.
- **Rencana:** gunakan nama unik per subscription atau `await` cleanup (tidak bisa di useEffect cleanup); topik unik lebih aman.

### L-8 — Meta description publik menyebut Device Binding sedang nonaktif
- **Lokasi:** `index.html:6-9`.
- **Bukti:** `content="GSU Absensi — Dashboard manajemen kehadiran karyawan berbasis QR dan GPS Geofencing per kantor (Device Binding sementara nonaktif)."` Bertentangan dengan aturan AGENTS agar tidak membocorkan postur keamanan.
- **Rencana:** hapus parenthetical; tambah `apple-mobile-web-app-title`.

### L-9 — Cell modern vs legacy QR tidak konsisten antar halaman
- **Lokasi:** `AttendanceRecordModal.jsx:45`; `anomalyUtils.js:68`.
- **Bukti:** sebagian memeriksa `source === 'qr'`, sebagian `source === 'qr-absen'`. Saat ini data QR memakai `qr-absen`; dukungan legacy dipertahankan, tetapi membingungkan.
- **Rencana:** jadikan helper bersama `isQrSource()` atau dokumentasikan; tidak mendesak.

### L-10 — Celah manifest PWA: tidak ada 192×192, maskable, atau `id`
- **Lokasi:** `public/manifest.webmanifest:11-30`; `public/icons/`.
- **Bukti:** hanya 180, 512, SVG dengan `purpose: "any"`. Chrome Android mengharapkan 192 dan 512 untuk pengalaman install terbaik.
- **Rencana:** tambahkan ikon 192 (dan maskable bila aset tersedia), `id`, `shortcuts`.

### L-11 — Record manual `Hadir` tanpa `office_id` selalu gagal check-out QR
- **Lokasi:** `supabase/migrations/20261230_...sql:528-532`; `AbsenPage.jsx:285-298`.
- **Bukti:** client membandingkan nama kantor saat `recordedOfficeId` null; server membandingkan `office_id is distinct from v_office_id` sehingga null vs id dianggap berbeda → `OFFICE_MISMATCH`.
- **Rencana:** samakan aturan (server fallback nama atau client blokir); masukkan ke rekomendasi SQL.

### L-12 — Drift token desain dan lebar kolom matriks ganda (104px vs 118px)
- **Lokasi:** `src/styles/global.css:717-723` vs `AttendanceMatrix.jsx:20-21`; radii/shadows hardcoded di `global.css:1670-1673`, `:2004-2008`, `:2087-2091`, `:2986`, `:3051-3053`, `:4304-4311`; `login.css:1-24`.
- **Bukti:** CSS menetapkan kolom hari 104px padahal `<col>`/inline table memakai 118px dan perhitungan scroll memakai 118; beberapa radius/shadow tidak lewat token.
- **Rencana:** selaraskan lebar kolom ke 118px (atau variabel CSS), tambah token radius/shadow ringan, map palet login ke token.

### L-13 — Tipografi mikro <11px dan status kalender hanya warna
- **Lokasi:** `global.css:799`, `:3015-3021`, `:3543-3545`, `:1676-1678`; `EmployeeProfile.jsx:362-380`.
- **Bukti:** label hari 9.5px, bulan 8.5px, label "CHECK-IN" 10px; sel kalender hanya berbeda warna (aria-label dan legenda ada, tetapi pengguna color-blind sulit membedakan).
- **Rencana:** floor label 11px, tambah indikator bentuk/huruf kecil pada sel kalender.

### L-14 — Sisa copy/istilah kecil dan header HR mobile padat
- **Lokasi:** `ApprovalsPage.jsx:597-635`; `FutureEvents.jsx:20`; `LoginPage.jsx:215`, `:231`; `AbsenPage.jsx:819`; `EmployeeFormModal.jsx:261`; `Icons.jsx:126`; `EmployeeProfile.jsx:358-361`.
- **Bukti:** select periode ekspor hanya punya `aria-label` tanpa label terlihat; header HR mobile memuat 2 tombol + select + tombol ekspor panjang; "Lihat Menu HR" vs "Persetujuan"; placeholder domain `.com` vs `.id`; `SparkleIcon` tidak dipakai; minggu kalender profil mulai Min sedangkan login mulai Sen.
- **Rencana:** rapikan header HR mobile (label periode ekspor terlihat, kelompokkan kontrol ekspor), samakan istilah, hapus ikon mati.

### L-15 — Dead code kecil
- **Lokasi:** `src/services/attendanceService.js:214-217` (`isTimeBeforeOrEqual`), `:370-424` (`getMonthlySummary`); `src/components/common/Icons.jsx:126` (`SparkleIcon`).
- **Bukti:** tidak ada pemakaian di komponen/route; hanya tersisa di file sumber.
- **Rencana:** hapus atau biarkan bila direncanakan dipakai; tidak memengaruhi runtime.

---

## Yang Sudah Kuat (Jangan Diregresi)
- RLS ketat: karyawan tidak dapat direct-write `attendance_records`; select dibatasi `private.current_employee_id()`; anon hanya kolom `id, name` kantor dan katalog shift; `attendance_audit_logs` hanya SELECT untuk manager; seluruh helper/RPC `SECURITY DEFINER` dengan `search_path = ''`; decide RPC menolak keputusan ulang dan mengecek role manager.
- `submit_qr_attendance` memakai waktu server WITA, mengunci baris karyawan, validasi geofence/akurasi saat dikonfigurasi, fail-open terdokumentasi, `OFFICE_MISMATCH`, guard manual/non-kehadiran termasuk `OFF`, telemetri flag-only, dan penanda audit transaksi.
- Edge Functions: `verify_jwt = true` (`supabase/config.toml`), CORS allowlist + `Vary: Origin`, cek role manager via service role, validasi UUID/format, konsumsi izin password sekali pakai 24 jam dengan conditional update, rollback saat gagal, pesan error Indonesia.
- Tidak ada kamera/QR scanner di aplikasi (`getUserMedia`/`BarcodeDetector` absen) sehingga `camera=()` konsisten; QR berupa URL cetak. Tidak ada Service Worker sehingga tidak ada risiko cache versi lama.
- Header keamanan `vercel.json` dan CSP konsisten dengan kode; ekspor `.xls` meng-escape HTML dan menetralkan teks berawalan formula.
- UI sudah punya identitas brick/sand yang konsisten, token warna status, `:focus-visible`, reduced-motion, safe-area, input 16px mobile, skeleton, Modal focus trap + scroll lock + unsaved guard, dan status tidak hanya bergantung warna di matriks.
- Double-submit sinkron sudah ada di check-in/check-out `/absen` dan form cuti; `requestBestPosition` membersihkan watch saat settle/timeout; error mapping umum sudah Bahasa Indonesia.

## Catatan Penanganan
- Perbaikan kode akan dikerjakan di Fase 3 dengan commit atomik terpisah (functional hardening, UI karyawan, UI HR, docs).
- Rekomendasi perubahan database/RLS tidak dijalankan ke production dan tidak mengubah file migrasi lama; PR frontend ini tidak menyertakan perubahan `supabase/`. Temuan server-side yang tersisa perlu ditangani lewat migrasi baru setelah review terpisah.
- Temuan yang memerlukan keputusan bisnis (M-7 cuti vs check-in QR, M-12 check-out setelah tengah malam) tidak diubah perilakunya tanpa persetujuan pemilik dan dicantumkan di runbook go-live.
