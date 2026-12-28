# Checklist Go-Live GSU Absensi — 28 Desember 2026

Dokumen operasional untuk Manajer/HR dan pengembang saat rilis produksi. Isi setiap checkbox dengan bukti nyata (screenshot, output query, atau tautan), bukan asumsi. Perubahan kode pra-rilis harus melalui branch rilis yang sudah direview dan lulus `npm run lint`, `npm run test`, `npm run build`.

---

## 1. Sebelum Merge (Pengembang)

- [ ] Review seluruh commit sejak `main` pada branch rilis (`git log --oneline main..HEAD`), lalu merge sesuai kebijakan repo.
- [ ] `npm install` bersih di mesin/CI, lalu `npm run lint`, `npm run test`, `npm run build` lulus tanpa error.
- [ ] `.env.local` dan kredensial tidak ikut ter-stage (`git status --short`).
- [ ] Pastikan tidak ada perubahan pada file migrasi lama di `supabase/migrations/`.

## 2. Vercel & Environment

- [ ] Project Vercel terhubung ke branch produksi yang benar; Framework Preset Vite, Build Command `npm run build`, Output Directory `dist`.
- [ ] Environment Variables Production (dan Preview bila dipakai) terisi:
  - [ ] `VITE_SUPABASE_URL`
  - [ ] `VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY` (publishable/anon key, bukan `service_role`)
- [ ] `vercel.json` aktif: SPA rewrite ke `/index.html`, header keamanan (`Strict-Transport-Security`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Content-Security-Policy`), serta cache (`index.html`/`/absen` no-store, `/assets/*` immutable, manifest no-cache).
- [ ] Domain produksi `https://absensi-psi-nine.vercel.app` mengembalikan halaman login dan `/absen?kantor=sanur` mengembalikan aplikasi (bukan 404 saat hard refresh).
- [ ] Cek header respons dengan `curl -I https://absensi-psi-nine.vercel.app/` (atau DevTools Network) dan pastikan header keamanan muncul.
- [ ] Bila memakai domain kustom/preview baru, set secret Edge Function `ALLOWED_ORIGINS` (origin dipisah koma, tanpa slash akhir).

## 3. Supabase (Database, Auth, RLS, Realtime, Edge Functions)

### 3.1 Skema & migrasi

- [ ] Backup database production sebelum perubahan apa pun, lalu buka & verifikasi file backup tersebut: pada paket Free Supabase tidak tersedia backup terkelola, jadi lakukan ekspor mandiri (CSV per tabel penting / `pg_dump` bila akses langsung tersedia). Jika proyek berpaket Pro, boleh tambah Database → Backups.
- [ ] Untuk proyek baru: jalankan `supabase/schema.sql` di SQL Editor dan pastikan tanpa error.
- [ ] Untuk proyek berjalan: terapkan seluruh migrasi berurutan sampai `20261234_harden_late_request_validation.sql`. Urutan zero-downtime wajib:
  1. Pastikan `20261231_tanjung_benoa_weekend_end_time.sql` sudah terpasang — cek kolom `public.office_shifts.weekend_end_time` ada. Jangan jalankan `20261232` bila kolom belum ada.
  2. Jalankan Migration A `20261232_late_checkin_rpc_hardening.sql` (backward-compatible).
  3. Merge & deploy frontend yang memanggil RPC `submit_late_checkin_request`, pastikan Vercel berstatus **READY**.
  4. Jalankan Migration B `20261233_lockdown_late_checkin_direct_writes.sql` (mencabut write langsung `late_checkin_requests` oleh `authenticated`).
  5. Jalankan `20261234_harden_late_request_validation.sql` (batas jam selesai Izin Terlambat, validasi ulang approval, konflik cuti vs kehadiran).
- [ ] Verifikasi cepat di SQL Editor:
  - [ ] Tabel `late_checkin_requests` ada, RLS aktif, Realtime aktif, dan setelah Migration B hanya `SELECT` yang tersedia untuk `authenticated` (tidak ada policy/grant insert/update/delete — cek `pg_policies` & `information_schema.role_table_grants`).
  - [ ] `attendance_records.fraud_flags` dan kolom telemetri GPS/device ada.
  - [ ] `attendance_audit_logs` ada dan hanya dapat dibaca Manajer/HR.
  - [ ] RPC `submit_qr_attendance`, `submit_late_checkin_request`, `decide_late_checkin_request`, `decide_leave_request`, `decide_password_change_request`, `decide_device_change_request` dapat dipanggil role `authenticated` (dengan pengecekan `private.is_manager()` untuk RPC keputusan).
  - [ ] `submit_qr_attendance` menolak check-in QR bila ada cuti/izin `Disetujui` (kode `LEAVE_OVERLAP`), menerima check-out untuk record lama dengan `office_id` NULL memakai kantor QR, dan tetap memakai `weekend_end_time` Tanjung Benoa.
  - [ ] `submit_late_checkin_request` menolak pengajuan setelah jam selesai shift (`LATE_REQUEST_EXPIRED`), `decide_late_checkin_request` menolak baris dengan kantor/shift/jam tidak valid (`LATE_REQUEST_INVALID`), dan `decide_leave_request` menolak approval bila sudah ada check-in / Izin Terlambat `Menunggu` (`ATTENDANCE_CONFLICT`).
  - [ ] Constraint status `attendance_records` menerima `Hadir`, `Terlambat`, `Izin`, `Sakit`, `Cuti`, `Tidak Hadir`, `OFF`.
- [ ] Device Binding tetap nonaktif: `DEVICE_BINDING_ENABLED = false` di kode dan migrasi `20261226` sudah diterapkan; jangan aktifkan satu sisi saja.

### 3.2 Data operasional

- [ ] Enam kantor ada: Tanah Lot 1, Tanah Lot 2, Sanur, Tanjung Benoa, KS Square, Semat.
- [ ] Jadwal shift sesuai aturan resmi (termasuk Tanah Lot 2 `sore` 11.00–19.00, Semat `mid` 10.00–18.00).
- [ ] Koordinat `latitude`, `longitude`, dan `radius_meters` (10–5000 m) keenam kantor sudah diisi HR melalui **Persetujuan HR → Lokasi Kantor**, bukan diedit langsung di database.
- [ ] Uji satu kantor di dalam radius dan di luar radius setelah koordinat disimpan; bila kantor belum diatur, ingat geofence masih fail-open sementara.
- [ ] Semua akun Manajer/HR memiliki row `user_profiles.role = 'manager'`; akun karyawan memiliki `employee_id` yang sesuai.
- [ ] QR code fisik keenam kantor mengarah ke URL production dengan `?kantor=<id>` yang benar dan tidak diubah sejak dicetak.

### 3.3 Edge Functions

- [ ] `create-employee-account` dan `change-own-password` ter-deploy dengan `verify_jwt = true` (lihat `supabase/config.toml`).
- [ ] Smoke test dari akun Manajer/HR:
  - [ ] Tambah karyawan + akun login berhasil (email unik).
  - [ ] Karyawan mengajukan izin ganti password; setelah disetujui HR, karyawan berhasil mengganti password dan dapat login dengan password baru.
  - [ ] Karyawan biasa tidak dapat memanggil `create-employee-account` (403).
- [ ] Temuan audit database/RLS internal sudah ditinjau terpisah sebelum migrasi baru dibuat; arsip audit internal tidak disimpan di dokumentasi publik repo.

## 4. UAT Wajib di Android & iPhone Asli

Gunakan minimal satu HP Android (Chrome) dan satu iPhone (Safari), lalu ulangi skenario inti di layar 360–390px. Catat hasil tiap butir.

### 4.1 Akses & PWA

- [ ] Buka link QR dari aplikasi chat (WhatsApp/Instagram/Telegram/Teams): banner peringatan in-app browser muncul, tombol **Salin Link Absensi** bekerja, lalu buka link di Chrome/Safari.
- [ ] Android Chrome: menu → **Tambahkan ke layar utama**; ikon dan nama **GSU Absensi** muncul benar.
- [ ] iPhone Safari: Bagikan → **Tambahkan ke Layar Utama**; ikon 180px dan judul **GSU Absensi** muncul benar.
- [ ] Buka dari ikon home screen: halaman `/absen` termuat dalam mode standalone, input tidak ter-zoom otomatis saat difokuskan.
- [ ] Tekan lama ikon aplikasi (Android): shortcut **Absen <nama kantor>** muncul dan membuka `/absen?office=<id>` yang benar.
- [ ] Dari dashboard karyawan, tombol **Buka Absensi QR** membuka halaman absensi kantor karyawan tersebut (bukan QR kantor lain).
- [ ] Buka `/absen` tanpa parameter kantor: tampil pesan QR tidak dikenali dengan tombol **Coba Lagi** dan tanpa layar kosong.

### 4.2 Login & Absensi QR

- [ ] Login email dengan huruf besar/spasi di awal/akhir tetap berhasil (email dinormalisasi).
- [ ] Double-tap tombol Masuk tidak memicu dua proses login.
- [ ] Izin lokasi:
  - [ ] Izinkan: status GPS berubah menjadi di dalam area; tombol Check-in aktif.
  - [ ] Tolak: pesan penolakan menyebut langkah pengaturan sesuai OS/browser (bukan pesan teknis).
  - [ ] GPS akurasi rendah (> 150 m): aplikasi menunggu bacaan lebih baik hingga batas waktu lalu menampilkan pesan akurasi, bukan macet.
- [ ] Di luar radius: aplikasi berhenti menunggu lebih awal setelah bacaan akurat dan menampilkan jarak; tombol check-in terkunci.
- [ ] Sebelum jam buka (10 menit sebelum mulai): tombol terkunci dan menampilkan hitung mundur.
- [ ] Dalam jendela `-10` s.d. `+30` menit: check-in berhasil, status `Hadir` tercatat dengan label shift.
- [ ] Setelah `+30` menit: form **Ajukan Izin Terlambat** muncul; alasan minimal 5 karakter; pengajuan kedua tidak membuat duplikat.
- [ ] HR menyetujui Izin Terlambat: record berubah menjadi `Terlambat`, halaman `/absen` karyawan (realtime atau tombol Muat Ulang) masuk ke tahap Check-out.
- [ ] Bila tanggal tersebut sudah memiliki catatan manual HR (mis. `Cuti`/`OFF`), tombol Setujui di modal HR terkunci dan menjelaskan langkah perbaikannya.
- [ ] Check-out sebelum 20 menit sebelum jam selesai: tombol terkunci; setelahnya terbuka hingga 23.59.
- [ ] Check-out singkat setelah check-in tetap membaca GPS baru (tidak memakai cache koordinat check-in) dan tidak memunculkan flag palsu di HR.
- [ ] Coba check-in/check-out dari QR kantor berbeda pada hari yang sama: ditolak dengan pesan kantor lain.
- [ ] Mode pesawat/offline: banner koneksi terputus muncul, tombol aksi terkunci, tidak ada data ganda setelah kembali online.
- [ ] Sinyal lemot: setelah respons hilang, tekan ulang/Muat Ulang; bila record sudah ada, UI menampilkan langkah berikutnya, bukan error buntu.
- [ ] Double-tap tombol Check-in/Check-out tidak menghasilkan dua RPC.

### 4.3 Karyawan & HR

- [ ] Dashboard karyawan: 4 kartu ringkas terbaca di 360px; nama/email panjang tidak overflow; status hari ini, hadir periode, sisa cuti, dan pengajuan menunggu sesuai data.
- [ ] Profil karyawan: seluruh info terbaca, email panjang terpotong rapi, kalender dapat dipilih, legenda tidak menumpuk, riwayat pengajuan terurut.
- [ ] Dashboard HR di desktop dan mobile:
  - [ ] Matriks periode 28–27 tampil, geser horizontal desktop dan Daily Feed + date strip mobile berfungsi.
  - [ ] Klik/ketuk sel membuka menu status; item menu nyaman ditekan (≥44px di mobile) dan tidak terpotong di tepi layar.
  - [ ] Pilih status `Pagi`/`Sore`/`Pagi dan Sore`/`Terlambat`/`OFF`/`Cuti`/`Sakit`/`Tidak Hadir`; data tersimpan dan badge berubah.
  - [ ] Di mobile HR, karyawan berstatus `OFF`/`Cuti`/`Sakit`/`Tidak Hadir` tetap muncul di grup **OFF / Cuti / Sakit / Tidak Hadir** dan statusnya dapat diubah.
  - [ ] `Hapus / Reset` meminta konfirmasi kedua sebelum menghapus; memilih status lain membatalkan mode konfirmasi hapus.
  - [ ] Ribuan record (atau simulasi data besar) tetap responsif saat berpindah tanggal/periode.
- [ ] Persetujuan HR: filter tab/jenis, pencarian, modal detail, catatan penolakan wajib, dan riwayat edit manual HR.
  - [ ] Bila tabel audit gagal dimuat, muncul pesan error + **Coba Lagi**, bukan "Belum ada riwayat".
- [ ] Ekspor `.xls`: buka di Excel/LibreOffice; struktur kolom dan warna (`PAGI`, `MID`, `SORE`, `PAGI-SORE`, `CUTI`, `OFF`, dll.) tidak berubah; file tidak rusak.
- [ ] Lokasi Kantor: ubah koordinat tanpa menyimpan lalu tekan Esc/backdrop → muncul konfirmasi perubahan belum disimpan; **Ambil Lokasi Saya** mengisi koordinat; simpan mendarat di DB dan menghilangkan status dirty.
- [ ] Modal di iPhone menyentuh safe area, dapat di-scroll, tombol footer terjangkau, dan konten di belakang tidak bisa diklik.

## 5. Uji Jam & Timezone Spesifik

- [ ] Pukul 00.00–00.30 WITA: tanggal absensi mengikuti hari WITA (bukan UTC hari sebelumnya).
- [ ] Shift Semat `sore`/`pagi-sore` 22.00: check-out terbuka 21.40 WITA.
- [ ] Shift Tanjung Benoa `sore`/`pagi-sore` 23.00: check-out terbuka 22.40 WITA dan tetap dapat dilakukan pukul 23.59.
- [ ] Pergantian periode rekap tanggal 27 → 28 menghasilkan periode baru yang benar (28 bulan ini – 27 bulan depan).
- [ ] Izin Terlambat lintas tengah malam tidak disetujui untuk tanggal yang belum terjadi.

## 6. Playbook Darurat HR — Hari-H Karyawan Gagal Absen

### 6.1 Diagnosa cepat (urutan)

1. **Pastikan QR benar:** minta karyawan memindai QR resmi kantor; cek URL berisi `?kantor=<id>` yang sesuai. Bila muncul "QR Kantor Tidak Dikenali", tekan **Coba Lagi**; bila tetap, kirim ulang link `/absen?kantor=<id>`.
2. **Cek jam & shift:** lihat jam WITA dan shift yang dipilih. Sebelum jam buka (10 menit sebelum mulai) atau setelah `+30` menit, check-in mandiri memang terkunci.
3. **Cek browser:** bila link dibuka dari WhatsApp/Instagram/Telegram/Teams, minta tekan **Salin Link Absensi**, lalu buka di Chrome (Android) atau Safari (iPhone). Jangan sarankan mode incognito/clear storage.
4. **Cek izin lokasi:** minta izin lokasi diizinkan untuk browser tersebut; tutup dan buka ulang halaman; tekan **Perbarui Lokasi** di area terbuka. Tolak permintaan "pakai lokasi perkiraan" bila akurasi > 150 m.
5. **Cek akun & data:** pastikan karyawan login dengan email yang terhubung ke profil karyawan (`user_profiles.employee_id`). Bila belum terhubung, hubungkan di Supabase sesuai `docs/SUPABASE_SETUP.md`.
6. **Cek catatan yang sudah ada:** di Matriks Absensi HR, lihat tanggal hari ini. Bila sudah ada catatan `Hadir`/`Terlambat`, karyawan tidak perlu check-in lagi; lanjutkan ke check-out saat jendelanya buka. Bila ada `Cuti`/`Izin`/`Sakit`/`OFF`/`Tidak Hadir` manual, check-in QR memang ditolak.
7. **Cek waktu server:** pastikan perangkat karyawan tidak memakai jam manual yang jauh meleset; validasi final tetap memakai jam server WITA.

### 6.2 Jalur manual HR (bila QR tetap gagal)

- **Check-in terlewat tetapi karyawan hadir fisik:**
  1. Buka **Dashboard HR → Matriks Absensi** (atau **Catat Absensi**).
  2. Pilih sel karyawan/tanggal hari ini → pilih shift (`Pagi`/`Sore`/`Pagi dan Sore`) atau `Terlambat` sesuai kondisi.
  3. Tambahkan catatan di kolom Catatan, misalnya `Check-in manual HR: kendala GPS/browser, kehadiran terverifikasi atasan`.
  4. Simpan; minta karyawan melakukan **check-out QR** saat jendela check-out buka. Bila check-out juga gagal, catat check-out manual pada record yang sama dan pertahankan metadata kantor/shift.
- **Karyawan telat > 30 menit:**
  1. Minta karyawan mengajukan **Izin Terlambat** dari halaman `/absen` (pastikan form muncul, bukan tombol check-in).
  2. HR membuka **Persetujuan HR → Izin Terlambat → Tinjau → Setujui**; sistem mencatat `Terlambat` dan membuka check-out QR.
  3. Bila tombol Setujui terkunci karena sudah ada catatan lain, perbaiki dulu catatan di Matriks Absensi (ubah/hapus), lalu tinjau ulang pengajuan.
- **Izin/cuti mendadak:** HR mencatat status `Cuti`/`Izin`/`Sakit`/`OFF` di Matriks Absensi atau meminta pengajuan melalui menu karyawan. Ingat: status non-kehadiran manual memblokir check-in/check-out QR hari itu.
- **Karyawan salah pilih shift/check-in:** HR dapat mengubah status sel menjadi shift yang benar (Pagi/Sore/Pagi dan Sore) atau `Hapus / Reset` (dengan konfirmasi), lalu minta karyawan mengulang alur QR bila perlu. Semua perubahan manual tercatat di `attendance_audit_logs`.
- **Ganti password/login bermasalah:** pastikan email benar; bila lupa password, alur izin ganti password lewat HR (sekali pakai, 24 jam). Jangan meminta karyawan menuliskan password di chat atau catatan pengajuan.

### 6.3 Bila terjadi gangguan massal

- Cek status Vercel dan Supabase; bila ada insiden platform, catat waktu mulai dan jumlah karyawan terdampak.
- Umumkan ke grup bahwa absensi dicatat manual sementara oleh HR dengan catatan insiden; minta karyawan tetap mencatat jam hadir/pulang di buku manual atau screenshot.
- Setelah layanan pulih, HR memasukkan catatan manual hari tersebut (atau membiarkan karyawan check-out QR bila check-in sudah tercatat). Simpan daftar nama + jam sebagai bukti.
- Jangan mengubah data langsung di SQL production tanpa backup; gunakan UI HR agar audit log tetap lengkap.
- Setelah insiden selesai: ekspor `.xls` periode terkait sebagai arsip, lalu catat ringkasan insiden (waktu, penyebab, tindakan, jumlah terdampak) untuk review internal.

### 6.4 Kontak eskalasi

- [ ] Nama & nomor/chat pengembang: ____________________
- [ ] Nama & nomor/chat pemilik repo/IT: ____________________
- [ ] Akses darurat Supabase/Vercel: ____________________

## 7. Smoke Test Pasca Deploy

- [ ] Login Manajer/HR dan Karyawan di production berhasil.
- [ ] Satu check-in QR dan satu check-out QR di production (kantor uji dengan data uji yang disepakati) tercatat benar; setelahnya bersihkan data uji lewat UI HR.
- [ ] Satu pengajuan cuti/izin dan satu izin terlambat diuji dari akun uji, lalu ditolak/disetujui dan hasilnya sesuai.
- [ ] Ekspor `.xls` production berhasil dibuka.
- [ ] Log Vercel tidak menunjukkan error runtime berulang; log Edge Functions bersih.
- [ ] Simpan salinan `docs/GOLIVE_CHECKLIST.md` di arsip rilis internal (bukan di repo publik).
