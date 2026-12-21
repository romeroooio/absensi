# Overnight Pre-Launch Hardening, UI Polish & Deep QA Report

**Repo:** `D:\GitHub\03-Software\absensi`  
**Branch:** `chore/pre-launch-hardening` (lokal, dari `main` `1d75ddf`)  
**Tanggal:** 22 Desember 2026  
**Target go-live:** 28 Desember 2026  
**Status Git:** Tidak ada `git push`, `git merge`, `git rebase`, atau perubahan pada branch `main`. Tidak ada file migrasi Supabase lama yang diubah dan tidak ada eksekusi ke database production.

---

## 1. Verdict Kesiapan Sistem

### **CONDITIONAL GO**

Aplikasi siap dilanjutkan ke tahap merge, deploy, dan UAT perangkat nyata. Seluruh temuan **Critical** dan **High** yang dapat diselesaikan di kode aplikasi sudah ditangani, test suite lulus 100%, lint bersih, dan production build berhasil. Namun status belum `GO` mutlak karena kondisi berikut wajib dipenuhi sebelum atau saat hari-H:

1. **Merge & deploy belum dilakukan** (memang dilarang di sprint ini). Branch `chore/pre-launch-hardening` perlu direview lalu di-merge ke `main` dan di-deploy ke Vercel.
2. **UAT fisik Android & iPhone asli belum dijalankan** di lingkungan ini. Checklist lengkap ada di `docs/GOLIVE_CHECKLIST.md`; pengujian otomatis browser hanya mencakup halaman login dan `/absen?kantor=sanur` pada viewport 360×800 (tanpa login Supabase nyata).
3. **Prasyarat operasional Supabase** harus diverifikasi: migrasi sampai `20261230_late_checkin_approval_and_off_status.sql`, Edge Function `verify_jwt: true`, koordinat/radius kantor, akun & role, serta QR fisik.
4. **Gap server-side yang tersisa** membutuhkan keputusan pemilik repo untuk menerapkan `docs/DRAFT_SQL_RECOMMENDATIONS.sql` setelah diuji di staging: RPC `decide_late_checkin_request` masih bisa menimpa catatan manual lewat panggilan langsung/race (UI sudah memblokir), `late_checkin_requests` masih menerima insert langsung dengan metadata dari klien, dan cuti/izin yang disetujui belum memblokir check-in QR di server. Selama draft SQL belum diterapkan, celah ini termitigasi sebagian di UI tetapi belum tertutup penuh di database.

---

## 2. Daftar Atomic Commit (Panduan Review GitHub Desktop)

Urutan dari yang paling lama ke terbaru di branch `chore/pre-launch-hardening`:

| # | Hash | Judul | Ringkasan perubahan |
|---|------|-------|---------------------|
| 1 | `3d4db56` | docs: add pre-launch multi-agent audit report | Menambahkan `docs/PRELAUNCH_AUDIT.md`: 1 Critical, 11 High, 29 Medium, 15 Low dari 4 subagent + review kode langsung. |
| 2 | `9969e07` | test: expand pre-launch field scenario coverage and fix stale shift window assertions | Memperbaiki ekspektasi jendela check-in 30 menit yang usang; memperluas test geofence, error mapping, WITA, device/in-app browser, anomaly, dan repository. |
| 3 | `911b521` | fix(gps): validate geofence coordinates and cancel stale location reads | Validasi rentang koordinat, `formatDistanceMeters(null)`, dukungan `AbortSignal`, test abort/late callback. |
| 4 | `59e63e4` | fix(absen): cancel stale GPS reads, fail fast outside radius, and force fresh checkout location | Pembersihan watch/timeout GPS, `isGeofenceFixFinal`, check-out selalu membaca GPS baru (menghindari `IDENTICAL_COORDS` palsu). |
| 5 | `a3a681b` | fix(absen): add offline notice, scoped realtime updates, and catalog retry | Banner offline & tombol terkunci saat offline, skeleton katalog, realtime `/absen` terpisah, retry katalog, `renderGeoSyncError`. |
| 6 | `d7dd0ff` | fix(absen): detect more in-app browsers and add copy-link escape path | Deteksi Telegram/Teams dll., tombol **Salin Link Absensi** dan panduan membuka di browser luar. |
| 7 | `af46127` | fix(errors): preserve safe Edge Function messages, map RPC prefixes, and hide raw render errors | `isSafeUserFacingMessage`, prioritas prefix RPC, `userFacing` error, `AppErrorBoundary` tanpa `error.message` mentah. |
| 8 | `a509557` | fix(approvals): block late approval over manual records and surface audit log errors | Guard awal konflik catatan manual di modal approval, error + retry riwayat audit (tidak lagi menyamar sebagai kosong). |
| 9 | `edcc21d` | fix(forms): guard duplicate submits, preserve record metadata, and protect office edits | Ref guard double-submit, metadata kantor/shift/check-out dipertahankan saat edit HR, `check_out_time` null untuk status non-kehadiran, dirty tracking Lokasi Kantor. |
| 10 | `192dd2e` | perf(matrix): index attendance lookups, memoize recap data, and confirm cell resets | WeakMap index rekap, memoization baris/status, konfirmasi kedua `Hapus / Reset`, posisi menu mobile terjaga. |
| 11 | `a0677cf` | fix(pwa): align app metadata with QR/GPS flow and add 192px manifest icon | Meta description tidak menyebut Device Binding nonaktif, manifest `id` + ikon 192px + `apple-mobile-web-app-title`. |
| 12 | `2a2fdc3` | fix(a11y): portal modals, mark app inert behind dialogs, and make toasts dismissible | Modal via portal + `inert` pada `#root`, toast punya tombol tutup dan durasi error lebih lama. |
| 13 | `e546b37` | ui(employee): clarify dashboard KPIs, sort leave requests, and tighten mobile wrapping | Copy KPI jelas (tanpa pecahan), pengajuan cuti terurut, wrapping nama/email/tombol mobile, target sentuh 44px. |
| 14 | `fb021e1` | ui(hr): clarify approvals heading, enlarge mobile edit targets, and contain long topbar names | Judul “Persetujuan HR” konsisten, target sentuh sel/tab/menu lebih nyaman, nama panjang topbar dibatasi rapi. |
| 15 | `9a515d6` | fix(forms): guard modal submits and connect login/form errors for assistive tech | Submit guard modal password/employee/izin terlambat; error login terhubung `aria-describedby`, error form diumumkan. |
| 16 | `fbbb1c3` | refactor: remove unused monthly summary and time comparator helpers | Menghapus `getMonthlySummary` dan `isTimeBeforeOrEqual` yang tidak direferensikan. |
| 17 | `13bea81` | docs: sync attendance and migration docs with late-checkin flow, add draft SQL recommendations | README, `SUPABASE_SETUP.md`, `ROLE_BASED_DASHBOARD_FLOW.md` sinkron dengan check-in 30 menit, Izin Terlambat, OFF; menambah `docs/DRAFT_SQL_RECOMMENDATIONS.sql`. |
| 18 | `86a3295` | fix(approvals): verify exact attendance and leave conflicts before late approval | Lookup baris absensi tepat `(karyawan, tanggal)` saat modal dibuka (fail-closed), guard cuti/izin aktif, helper `approvalConflict` + test, fallback telemetry repository. |
| 19 | `9ffe43f` | fix(modal): guard footer close actions against unsaved changes | `Modal` meneruskan `requestClose` ke footer; tombol **Selesai** Lokasi Kantor kini menghormati konfirmasi buang perubahan. |
| 20 | `97f5e34` | fix(gps): avoid false outside lock, keep submit reads alive, and clear stale geo sync banner | Outside radius hanya final bila `jarak − akurasi > radius`; resume tidak membatalkan GPS submit; error jelas bila bacaan diganti; banner GPS stale dibersihkan. |
| 21 | `b1fa640` | fix(styles): keep KPI cards single-column on narrow phones | Grid KPI dua kolom hanya 420–560px; di bawah 420px kembali satu kolom agar badge status tidak overflow. |
| 22 | `ae8df98` | fix(matrix): reset delete confirmation when choosing another status | Mode konfirmasi `Hapus / Reset` dibatalkan saat HR memilih status lain. |
| 23 | `447b50e` | perf(attendance): strengthen index cache invalidation for in-place updates | Cache index memeriksa `length`, elemen pertama, dan terakhir; test penggantian elemen tanpa ubah panjang. |
| 24 | `c32847c` | docs: strengthen draft late-checkin guards against leave conflicts and races | Draft SQL: guard cuti/izin aktif, lock + validasi tanggal, RPC pengajuan memeriksa absensi/cuti, advisory lock anti-race, constraint format. |
| 25 | `999b90f` | fix(pwa): add office QR shortcuts, dashboard link, and remove internal role label | Shortcut PWA 6 kantor, tombol **Buka Absensi QR** di dashboard karyawan, copy akun belum tertaut tanpa nilai role internal. |
| 26 | `23c89e0` | fix(matrix): expose non-working rows and Tidak Hadir status on mobile HR | Grup `OFF / Cuti / Sakit / Tidak Hadir` di mobile HR tetap bisa diedit; opsi status `Tidak Hadir` ditambahkan ke menu. |
| 27 | `9d9768b` | fix(absen): reconcile attendance state after ambiguous QR RPC errors | Setelah error RPC non-GPS, data dimuat ulang; bila record hari ini ternyata sudah tercatat, UI pindah tahap/bersihkan error. |
| 28 | `785f1a3` | docs: add go-live checklist and HR emergency playbook | Menambahkan `docs/GOLIVE_CHECKLIST.md` (Vercel, Supabase, UAT Android/iPhone, playbook darurat HR, smoke test). |

Commit yang menambahkan `OVERNIGHT_REPORT.md` ini adalah commit terakhir setelah tabel di atas; hash-nya dapat dilihat di `git log --oneline -1`.

---

## 3. Ringkasan Perbaikan UI/UX (Sebelum vs Sesudah)

Guardrail dipatuhi: tidak ada perombakan identitas visual, tidak ada gradient dekoratif/animasi berat; perubahan memakai token warna, spacing, radius, dan font yang sudah ada. Semua copy baru berbahasa Indonesia dan pesan teknis mentah tidak ditampilkan ke pengguna.

| Halaman / Komponen | Sebelum | Sesudah |
|---|---|---|
| Login | Error tidak terhubung ke input/assistive tech; tombol bisa dipicu ulang saat proses. | Error memakai `aria-describedby`/`role="alert"`, tombol memakai guard submit, copy error tetap manusiawi. |
| `/absen` — status & aksi | Tidak ada indikator offline; tombol tetap tampak aktif saat offline; katalog gagal membuat kantor valid ditolak tanpa retry. | Banner koneksi terputus, tombol terkunci saat offline, skeleton saat memuat, pesan QR tidak dikenali punya **Coba Lagi**, error GPS punya retry dan tidak bocor pesan mentah. |
| `/absen` — GPS & lapangan | Watch GPS terus hidup, bacaan luar radius langsung mengunci walau akurasi kasar, check-out memakai cache koordinat check-in, error respons hilang membingungkan. | Watch/timeout dibersihkan, outside hanya final bila jelas secara akurasi, check-out membaca GPS baru, error ambigu memicu rekonsiliasi data, alur in-app browser punya tombol salin link. |
| `/absen` — akun belum tertaut | Menampilkan nilai `role` internal (`employee`/`manager`/`tanpa profil`). | Copy ramah: akun belum terhubung ke profil karyawan, hubungi Manajer/HR. |
| Dashboard karyawan | KPI menampilkan pecahan mentah seperti “1 / 1” dan “0 / 1”; daftar cuti tidak terurut; target sentuh beberapa tombol kecil; nama/email panjang bisa meluber. | KPI berlabel jelas dan ringkas, pengajuan cuti terurut, tombol target ≥44px pada pointer kasar, wrapping aman, tombol **Buka Absensi QR** ke kantor karyawan. |
| Profil karyawan | Feedback loading ganti periode tidak jelas; riwayat/penulisan panjang kurang rapi. | Indikator memuat saat ganti periode, teks email/nama panjang dibungkus/terpotong aman, target sentuh diperbesar. |
| Dashboard HR — matriks | Menghitung ulang status tiap render; mobile menyembunyikan baris OFF/Cuti/Sakit/Tidak Hadir sehingga HR tidak bisa mengubahnya; `Hapus / Reset` sekali tap; menu bisa terpotong. | Index + memoization, baris non-kerja tetap tampil di grup sendiri dan bisa diedit di mobile, opsi `Tidak Hadir`, konfirmasi hapus dua langkah dan reset saat pindah aksi, posisi menu dihitung ulang. |
| Persetujuan HR | Modal approval hanya memeriksa record dalam periode rekap aktif; konflik bisa terlewat; audit log gagal tampil seolah kosong. | Lookup server untuk `(karyawan, tanggal)` sebelum Setujui (fail-closed), deteksi cuti/izin aktif, tombol Setujui terkunci dengan penjelasan, error audit log punya **Coba Lagi**, heading “Persetujuan HR” konsisten. |
| Modal & toast | Latar modal masih bisa diakses/diklik; tombol footer “Selesai” menutup tanpa konfirmasi perubahan; toast error cepat hilang dan tidak bisa ditutup. | Portal + `inert` pada latar, footer memakai `requestClose` yang menghormati dirty state, toast punya tombol tutup dan durasi error 6 detik. |
| Form HR (karyawan, catatan absensi, cuti, password) | Double-submit masih mungkin saat klik cepat; edit manual menghapus metadata kantor/shift/check-out; error validasi tidak selalu diumumkan. | Guard ref sinkron, metadata record dipertahankan atau dibersihkan konsisten sesuai status, error terhubung ke input/assistive tech. |
| Lokasi Kantor | Perubahan koordinat/radius bisa hilang tanpa konfirmasi; error muncul ganda (inline + toast); pesan mentah bisa lolos. | Dirty tracking per kantor, konfirmasi saat tutup/Esc/backdrop/**Selesai**, error inline saja, pesan Indonesia. |
| Realtime & jaringan | `/absen` tidak berlangganan perubahan; channel workspace kurang terisolasi; online resume tidak memuat ulang data. | Channel realtime terpisah dan dibersihkan, resume/online memicu refresh data, perubahan dari HR langsung tercermin. |

Verifikasi visual otomatis yang dijalankan: halaman login dan `/absen?kantor=sanur` pada viewport mobile 360×800 dengan Chromium headless. Hasil: tidak ada horizontal overflow, tidak ada elemen terpotong, kartu masuk/login Sanur dan tombol utama terbaca utuh. Halaman dashboard setelah login tidak bisa dirender dengan akun nyata karena tidak ada kredensial Supabase di lingkungan ini; kebenaran tata letaknya diverifikasi lewat review CSS/JSX, lint, dan build production.

---

## 4. Hasil Verifikasi

| Pemeriksaan | Sebelum (baseline `main`) | Sesudah (`chore/pre-launch-hardening`) |
|---|---|---|
| `npm run test` | **75 lulus, 2 gagal dari 77 test** (7 file); gagal di `shiftConfig.test.js` karena ekspektasi 60 menit. | **229 lulus dari 229 test** (9 file), 0 gagal. |
| `npm run lint` | 0 error, 0 warning. | 0 error, 0 warning. |
| `npm run typecheck` | Tidak tersedia di `package.json` (proyek JavaScript/JSX, bukan TypeScript). | Tidak tersedia di `package.json`; validasi sintaks/modul dilakukan lewat `npm run build` dan ESLint. Edge Functions TypeScript ditinjau statis (tidak ada `tsc` lokal). |
| `npm run build` | Sukses. | Sukses (`✓ built in ~0.9s`). |
| Bundle JS utama | `index` 118,63 kB (gzip 30,76 kB); `react-vendor` 223,08 kB (gzip 69,17 kB). | `index` 127,02 kB (gzip 33,22 kB); `react-vendor` 223,09 kB (gzip 69,19 kB). Kenaikan utama dari guard/feedback GPS, aksesibilitas modal/toast, dan helper konflik approval. |
| Bundle CSS | 84,76 kB (gzip 14,45 kB). | 87,33 kB (gzip 14,92 kB). |
| Code splitting | Sudah ada lazy loading halaman (terlihat chunk terpisah). | Tetap terpisah: `Modal` 3,97 kB, `EmployeeDashboardPage` 4,81 kB, `EmployeeProfile` 14,37 kB, `AttendanceMatrix` 24,67 kB, `ApprovalsPage` 39,36 kB, dll. |
| Browser smoke | — | Login & `/absen?kantor=sanur` 360×800: tidak ada overflow horizontal; copy dan tombol tampil benar. |

Semua commit di atas dibuat setelah menjalankan `npm run test`, `npm run lint`, dan `npm run build` (kecuali commit dokumen murni yang tidak mengubah kode). Working tree dibersihkan dan branch diverifikasi di akhir.

---

## 5. Temuan Medium/Low yang Sengaja Tidak Disentuh

Temuan berikut dibiarkan apa adanya karena membutuhkan perubahan skema/migrasi production, keputusan produk, atau berisiko mengubah perilaku yang sudah disepakati:

**Medium (sengaja tidak disentuh / sebagian):**

- **M-7** — Cuti/Izin yang sudah disetujui belum memblokir check-in QR di RPC server (butuh migrasi SQL; draft rekomendasi sudah menambahkan guard untuk pengajuan izin terlambat dan dapat diperluas ke `submit_qr_attendance`).
- **M-9** — Flag `SHARED_DEVICE_SAME_DAY` bisa terlewat pada check-in dua karyawan di perangkat sama secara bersamaan (server, flag-only, non-blocking).
- **M-11** — Trigger anti-overlap cuti belum diserialisasi per karyawan; race dua pengajuan paralel masih mungkin di server.
- **M-12** — Pergantian hari WITA dan shift yang check-out melewati tengah malam belum didukung; aturan bisnis saat ini berakhir pukul 23.59.
- **M-19 sisa** — Sebagian istilah/copy kecil dan inline style banner di `App.jsx` belum dirapikan seluruhnya.
- **M-21 sisa** — Sebagian copy kosong/istilah campur (mis. beberapa label “Cuti” untuk izin sakit) tidak diubah karena menyentuh alur produk.
- **M-22 sisa** — Belum semua field form memiliki `aria-describedby`; navigasi panah keyboard pada tab belum diimplementasikan.
- **M-23** — Angka KPI “Menunggu” di dashboard HR dan badge navigasi/tab masih berasal dari cakupan yang berbeda.
- **M-24 sisa** — Nama/email panjang sudah dibungkus di topbar/profil, tetapi daftar riwayat pengajuan panjang belum dibatasi tinggi scroll-nya.
- **M-25 sisa** — Latar modal sudah `inert`; semantik role tab/tabpanel dan navigasi panah belum lengkap.
- **M-26** — Ekspor `.xls` masih memindai record per sel; struktur kolom dan warna sengaja tidak diubah sesuai aturan proyek.
- **M-27** — `submitted_at` di database masih memakai default `current_date` (potensi UTC), belum diubah menjadi WITA karena butuh migrasi.
- **M-28/M-29** — Metadata `late_checkin_requests` dari klien dan penanganan sesi/throttle ganti password belum ditutup di server; rekomendasi SQL tersedia di draft.

**Low (sengaja tidak disentuh):**

- **L-4** — Validasi form karyawan belum menolak kuota cuti pecahan atau cuti terpakai melebihi kuota.
- **L-5** — Modal Catat Absensi mempertahankan metadata record, tetapi belum menampilkan peringatan eksplisit bahwa perubahan status non-kehadiran akan mengosongkan check-out.
- **L-6** — `Modal` masih memakai `window.scrollTo({ behavior: 'instant' })` yang belum didukung semua Safari lama.
- **L-9** — Representasi sel QR antara matriks dan halaman lama masih berbeda.
- **L-10 sisa** — Ikon `maskable` belum ditambahkan (ikon `any` 180/192/512 dan `id` sudah).
- **L-11** — Record manual `Hadir` tanpa `office_id` tetap tidak bisa check-out lewat QR (HR perlu mencatat check-out manual atau memilih record QR).
- **L-12** — Drift token desain dan lebar kolom matriks (104px vs 118px) belum diseragamkan.
- **L-13** — Beberapa tipografi mikro di bawah 11px dan indikator kalender yang hanya mengandalkan warna belum diubah.
- **L-14 sisa** — Sebagian copy kecil dan kepadatan header HR mobile masih bisa dipoles lagi.
- **L-15 sisa** — Helper kecil lain yang tidak terpakai tidak dihapus agar diff tetap fokus.

Selain daftar di atas, dokumen lengkap bukti, path, dan skenario reproduksi setiap temuan tersedia di `docs/PRELAUNCH_AUDIT.md`.

---

## 6. Dokumen yang Ditambahkan

- `docs/PRELAUNCH_AUDIT.md` — laporan audit 4 subagent (Critical/High/Medium/Low).
- `docs/DRAFT_SQL_RECOMMENDATIONS.sql` — draft rekomendasi SQL/RLS **belum dijalankan** di production (guard approval izin terlambat, RPC pengajuan server-authoritative, penutupan insert langsung, constraint format, lock anti-race).
- `docs/GOLIVE_CHECKLIST.md` — checklist Vercel/env/Supabase, UAT Android & iPhone, playbook darurat HR, smoke test pasca deploy.
- `OVERNIGHT_REPORT.md` — laporan ini.

---

## 7. Ringkasan Santai untuk Pemilik Repo

Malam ini repo `absensi` sudah dibersihkan dan diperkuat di branch lokal `chore/pre-launch-hardening` — belum di-push, `main` tidak disentuh, dan tidak ada migrasi lama atau database production yang diubah. Hasilnya: test dari 75 lulus/2 gagal menjadi **229 test lulus semua**, lint bersih, dan build production sukses.

Yang paling terasa untuk karyawan: halaman `/absen` sekarang lebih tahan sinyal jelek (ada peringatan offline, tombol terkunci saat tidak ada koneksi), lebih jelas saat GPS bermasalah atau dibuka dari WhatsApp/Instagram (ada tombol salin link), tidak lagi memakai lokasi bekas check-in untuk check-out, dan dashboard karyawan punya tombol langsung **Buka Absensi QR** plus shortcut kantor di ikon PWA. Untuk HR: matriks absensi lebih ringan, konfirmasi hapus tidak sekali tap, karyawan OFF/Cuti/Sakit/Tidak Hadir tetap bisa diedit di mobile, dan persetujuan Izin Terlambat sekarang memeriksa langsung catatan absensi serta pengajuan cuti/izin di tanggal tersebut supaya tidak menimpa data penting. Modal, toast, tombol simpan, dan pesan error juga sudah dirapikan tanpa mengubah warna atau identitas visual aplikasi.

Ada beberapa hal yang **sengaja belum** diubah karena butuh migrasi database atau keputusan produk (antara lain: cuti disetujui belum memblokir check-in QR di server, beberapa race di RPC izin terlambat, dan ekspor `.xls` belum dioptimalkan). Draft SQL-nya sudah disiapkan di `docs/DRAFT_SQL_RECOMMENDATIONS.sql`, tapi belum dijalankan dan sebaiknya diuji dulu di staging sebelum dipakai. Checklist UAT lengkap untuk HP Android/iPhone asli dan playbook darurat HR ada di `docs/GOLIVE_CHECKLIST.md`.

**Intinya: layak lanjut ke UAT dan deploy (CONDITIONAL GO).** Sebelum 28 Desember, tolong merge branch ini, deploy ke Vercel, pastikan migrasi Supabase sampai `20261230` dan Edge Function sudah aktif, lalu jalankan checklist UAT di HP asli. Detail commit ada di tabel atas dan siap direview satu per satu di GitHub Desktop.
