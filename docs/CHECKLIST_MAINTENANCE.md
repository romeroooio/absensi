# Checklist Maintenance & Optimasi Biaya — GSU Absensi
Target: Menjaga proyek tetap aman, cepat, dan nyaman di paket **Gratis (Supabase Free + Vercel Hobby)** selama mungkin tanpa pengeluaran tambahan.

## Konteks Proyek
- Repo: `GSUABSEN'` (`https://github.com/romeroooio/absensi.git`)
- Hosting: Vercel (`https://absensi-psi-nine.vercel.app`)
- Backend/DB: Supabase Free (`jrimtmhxdxfocmcbatse`, org `fgsuzuspeielroqgpvqm`)
- Batas Supabase Free yang wajib dijaga:
  - Database Size: 500 MB (saat ini ~12 MB / 2,49%)
  - Egress: 5 GB / bulan
  - File Storage: 1 GB (saat ini 0 MB)
  - MAU: 50.000 user / bulan
  - Auto-pause: proyek otomatis pause jika 7 hari berturut-turut tidak ada aktivitas sama sekali.

---

## 1. Maintenance Kode (Prioritas Optimasi Hemat Kuota)
Kerjakan bertahap setelah trial berjalan / sebelum data menumpuk besar:

1. **[Selesai] Filter Query Absensi per Bulan/Periode (`src/services/supabaseRepository.js` → `fetchAttendanceRecords`)**
   - Masalah: Sebelumnya `select('*')` tanpa filter tanggal (berisiko boros Egress dan terpotong batas default 1.000 baris PostgREST jika data sudah banyak).
   - Penerapan: Memakai daftar kolom eksplisit, filter `startDate`/`endDate`/`employeeId` per periode aktif (`28–27`), cache periode di `App.jsx` saat berpindah periode atau ekspor `.xls`, mode ringan rute `/absen` (hanya data hari ini + profil & perangkat terkait), serta pagination aman per 1.000 baris.

2. **[Selesai] Efisiensi Supabase Realtime & Reload Data (`src/app/App.jsx` & `src/services/supabaseRepository.js`)**
   - Masalah: Tab Dashboard HR yang dibiarkan terbuka seharian bisa memicu re-fetch berulang setiap ada karyawan scan absen, sehingga menambah Egress.
   - Penerapan:
     - Pembaruan state Realtime langsung dari payload baris yang berubah (`INSERT`/`UPDATE`/`DELETE`) tanpa re-fetch penuh seluruh tabel.
     - Fallback re-fetch per tabel tunggal dengan debounce `1200ms` (khusus absensi tetap terfilter periode aktif).
     - Tunda fallback re-fetch saat tab browser tidak aktif (`document.visibilityState === 'hidden'`), dan matikan subscription Realtime pada rute scan `/absen`.

3. **Kebijakan Tanpa File Berat di Storage**
   - Pertahankan tanpa upload foto profil/selfie absen (Storage & Egress gambar tetap 0 MB).
   - Jika suatu saat menambah lampiran (mis. surat sakit), wajib kompres di sisi browser (maks ~150 KB, WebP/JPEG) dan hapus otomatis file yang sudah lewat masa retensi.

4. **Arsip & Pembersihan Data Lama (Retensi)**
   - Buat query/skrip pembersihan berkala (setelah HR backup ekspor `.xls`) untuk:
     - Menghapus `password_change_requests` dan `device_change_requests` yang sudah selesai/kadaluarsa > 6 bulan.
     - Mengarsipkan/menghapus `attendance_records` > 12–24 bulan bila DB mulai mendekati 300–400 MB.

5. **Manajemen Akun Karyawan Resign**
   - Pastikan ada prosedur/fitur menonaktifkan atau menghapus akun Auth karyawan yang sudah keluar agar tidak menyisakan akses aktif.

---

## 2. Maintenance Operasional Rutin (Gratis)

### Mingguan / Saat Libur Panjang
- Pastikan ada minimal 1 aktivitas ke aplikasi dalam rentang 7 hari agar database Supabase Free tidak terkena **auto-pause**.

### 2 Mingguan (Jadwal Utama: 1x Setiap 2 Minggu)
- Jalankan audit penuh menggunakan **Prompt Pemeliharaan Rutin** pada bagian `## 4` di bawah (mulai setelah masa trial tanggal 27, lalu rutin 1x setiap 2 minggu).
- Buka halaman **Supabase Usage** (`https://supabase.com/dashboard/org/fgsuzuspeielroqgpvqm/usage`) dan ambil screenshot bila ingin dibacakan sekalian dengan metrik Egress bulanan.
- Evaluasi kendala lapangan dari cabang (akurasi GPS / izin perangkat) dan tindak lanjuti segera jika ada karyawan resign agar akun loginnya ikut dirapikan.

### Bulanan (1x di Akhir Bulan)
- **Backup laporan:** HR ekspor rekap `.xls` bulanan dan simpan di Google Drive/penyimpanan kantor.
- **Cek Supabase Usage** (`https://supabase.com/dashboard/org/fgsuzuspeielroqgpvqm/usage`):
  - Database Size (< 500 MB)
  - Egress (< 5 GB / bulan)
  - MAU (< 50.000 / bulan)
  - Edge Function invocations (< 500.000 / bulan)
- **Cek Vercel Dashboard:** pastikan bandwidth / build minutes masih jauh di bawah batas gratis, dan hindari push commit kecil berulang-ulang tanpa perlu.
- **Cek Koordinat & Radius Kantor:** evaluasi akurasi GPS tiap cabang (hindari radius terlalu sempit seperti 15 m di area indoor yang bikin karyawan gagal scan berulang kali).

### Per Kuartal (3–6 Bulan Sekali)
- Jalankan audit keamanan & performa Supabase (`get_advisors`) setiap selesai perubahan skema/migrasi.
- Jalankan `npm audit` untuk memeriksa celah keamanan dependensi kritis.

---

## 3. Indikator Kapan Baru Perlu Pertimbangkan Biaya / Upgrade
- Egress Supabase konsisten > 80% (4 GB/bulan) meskipun query sudah difilter per periode.
- Database > 400 MB meskipun data lama sudah diarsipkan.
- Sudah dipakai operasional penuh jangka panjang yang membutuhkan: domain custom, backup otomatis harian (PITR), bebas auto-pause, serta lisensi komersial resmi.

---

## 4. Prompt Pemeliharaan Rutin (1x Setiap 2 Minggu — Siap Copy-Paste)

Salin prompt di bawah ini setiap kali menjalankan pemeliharaan rutin 2 mingguan (boleh sambil melampirkan screenshot halaman Supabase Usage / Vercel):

```text
Lakukan pemeliharaan & audit menyeluruh (rutin 2 mingguan) untuk proyek GSU Absensi dengan mengacu pada AGENTS.md dan docs/CHECKLIST_MAINTENANCE.md (Supabase project_id: jrimtmhxdxfocmcbatse, org: fgsuzuspeielroqgpvqm).

Jalankan pemeriksaan berikut secara lengkap:
1. Usage Storage & Database (Supabase):
   - Cek ukuran database total (vs batas 500 MB), File Storage (vs 1 GB), jumlah baris seluruh tabel public, dan jumlah akun auth.users.
   - Cek konsistensi akun: apakah ada akun auth.users / user_profiles yang tidak terhubung ke employees atau perlu dirapikan.

2. Trafik API, Error, & Efisiensi Egress:
   - Periksa log terbaru (edge_logs, postgres_logs, realtime_logs, function_edge_logs) untuk mendeteksi lonjakan request tidak wajar, error 4xx/5xx, atau endpoint yang boros Egress.
   - Jika saya melampirkan screenshot halaman Supabase Usage / Vercel, ikut analisis angka Egress bulanan & batas paket gratisnya.

3. Audit Keamanan & Performa:
   - Jalankan Supabase Advisors (security & performance) dan laporkan jika ada celah RLS, fungsi, atau indeks yang perlu diperbaiki.
   - Periksa konfigurasi koordinat & radius GPS 6 kantor (pastikan semua terisi dan radiusnya wajar untuk operasional).

4. Kesehatan Kode & Dependensi:
   - Jalankan npm audit untuk cek celah keamanan dependensi kritis.
   - Pastikan npm run build berjalan sukses tanpa error dan cek git status agar repo tetap bersih.

5. Kebersihan & Retensi Data:
   - Cek apakah ada pengajuan Menunggu yang menumpuk.
   - Cek apakah ada log lama (device_change_requests / password_change_requests selesai > 6 bulan) yang sudah waktunya dibersihkan (jangan pernah menyentuh data cuti tanpa izin saya).

Aturan laporan:
- Jelaskan hasil tiap poin dengan bahasa Indonesia yang sangat sederhana dan ringkas, beri status jelas (AMAN / PERLU PERHATIAN / SEGERA PERBAIKI).
- JANGAN langsung menghapus data database atau mengubah kode terlebih dahulu; tampilkan dulu temuan + rekomendasi terbaiknya, lalu tunggu persetujuan saya untuk eksekusi.

Catatan tambahan dari lapangan (opsional):
- [Tulis keluhan trial / karyawan resign / atau hapus baris ini jika tidak ada]
```
