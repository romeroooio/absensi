// Mapper error user-facing: pesan teknis (Supabase Auth/PostgREST/RPC/jaringan)
// tidak pernah diteruskan mentah ke user. Selalu kembalikan kalimat Indonesia
// yang tenang dan jelas langkah berikutnya.

const CONNECTION_MESSAGE =
  'Tidak dapat terhubung. Periksa koneksi internet Anda, lalu coba lagi.';
const SESSION_EXPIRED_MESSAGE =
  'Sesi Anda telah berakhir. Silakan masuk kembali, lalu coba lagi.';
const SERVICE_NOT_READY_MESSAGE =
  'Layanan absensi belum siap saat ini. Silakan coba lagi sebentar lagi atau hubungi Manajer/HR.';
const GENERIC_MESSAGE =
  'Terjadi kesalahan. Silakan coba lagi, dan bila berlanjut hubungi Manajer/HR.';

const RPC_CODE_MESSAGES = {
  // GEOFENCE_NOT_CONFIGURED sengaja tidak dipetakan: hanya ada di migrasi 20261217
  // yang sudah digantikan oleh kebijakan fail-open sementara (20261222).
  GPS_ACCURACY_TOO_LOW:
    'Akurasi GPS terlalu rendah. Berpindah ke area yang lebih terbuka atau dekat jendela, lalu tekan "Perbarui Lokasi".',
  GPS_INVALID:
    'Lokasi GPS tidak terbaca dengan benar. Aktifkan GPS perangkat, lalu tekan "Perbarui Lokasi".',
  OUTSIDE_GEOFENCE:
    'Anda berada di luar area kantor. Mendekat ke area kantor lalu tekan "Perbarui Lokasi". Bila sudah di area kantor, hubungi Manajer/HR.',
  CHECKIN_NOT_OPEN: 'Waktu check-in shift ini belum dibuka. Lihat jam buka pada halaman ini.',
  CHECKIN_CLOSED:
    'Batas waktu check-in shift ini sudah tutup. Silakan ajukan Izin Terlambat dari halaman ini agar ditinjau Manajer/HR.',
  CHECKOUT_LOCKED: 'Check-out belum dibuka. Lihat jam tersedia pada halaman ini.',
  CHECKOUT_CLOSED:
    'Batas waktu check-out shift ini sudah tutup. Hubungi Manajer/HR untuk bantuan pencatatan.',
  ALREADY_CHECKED_IN: 'Anda sudah check-in hari ini. Silakan lanjutkan check-out pada jam yang tersedia.',
  ALREADY_CHECKED_OUT: 'Check-out hari ini sudah tercatat sebelumnya.',
  CHECKIN_NOT_FOUND: 'Data check-in hari ini belum ditemukan. Hubungi Manajer/HR untuk bantuan.',
  OFFICE_MISMATCH:
    'Check-in hari ini tercatat di kantor lain, jadi absensi tidak dapat dilakukan dari QR ini. Pindai QR di kantor tempat Anda check-in.',
  SHIFT_INVALID: 'Shift tidak tersedia untuk kantor ini. Periksa pilihan shift atau hubungi Manajer/HR.',
  SHIFT_INACTIVE:
    'Shift ini sedang ditutup sementara oleh Manajer/HR. Pilih shift lain yang aktif atau hubungi Manajer/HR.',
  OFFICE_INVALID: 'Kantor dari QR ini tidak dikenali. Pindai ulang QR resmi kantor Anda.',
  NO_EMPLOYEE: 'Akun Anda belum terhubung ke profil karyawan. Hubungi Manajer/HR.',
  ACTION_INVALID: 'Aksi absensi tidak valid. Muat ulang halaman lalu coba lagi.',
  OFF_DATE_INVALID: 'Tanggal OFF tidak valid. Pilih tanggal yang benar lalu coba lagi.',
  OFF_CONFLICT:
    'Tanggal tersebut sudah memiliki catatan absensi lain sehingga tidak dapat ditandai OFF. Hubungi Manajer/HR bila perlu perubahan.',
  OFF_NOT_FOUND:
    'Catatan OFF mandiri pada tanggal tersebut tidak ditemukan atau sudah dibatalkan.',
  OFF_CANCEL_FORBIDDEN:
    'Hanya catatan OFF yang Anda buat sendiri yang dapat dibatalkan. Hubungi Manajer/HR untuk mengubah catatan ini.',
  MANUAL_RECORD_EXISTS:
    'Absensi hari ini sudah dicatat manual oleh HR, sehingga tidak dapat ditimpa. Hubungi Manajer/HR bila perlu perubahan.',
  NON_ATTENDANCE_RECORD_EXISTS:
    'Absensi hari ini sudah dicatat HR sebagai izin/sakit/cuti/OFF/tidak hadir, sehingga tidak dapat diubah lewat QR. Hubungi Manajer/HR bila ini keliru.',
  LEAVE_OVERLAP:
    'Tanggal ini tumpang tindih dengan pengajuan cuti/izin yang masih aktif atau sudah disetujui. Absensi tidak dapat dilakukan; hubungi Manajer/HR bila perlu perubahan.',
  LEAVE_QUOTA_INSUFFICIENT:
    'Kuota cuti tidak mencukupi untuk pengajuan ini. Hubungi Manajer/HR untuk penyesuaian.',
  REQUEST_ALREADY_DECIDED: 'Pengajuan ini sudah diputuskan sebelumnya.',
  REQUEST_NOT_FOUND: 'Pengajuan tidak ditemukan. Muat ulang halaman lalu coba lagi.',
  DECISION_INVALID: 'Keputusan tidak valid. Muat ulang halaman lalu coba lagi.',
  LATE_REQUEST_NOT_ALLOWED:
    'Jendela check-in QR masih terbuka. Silakan lakukan check-in QR terlebih dahulu; Izin Terlambat hanya dapat diajukan setelah batas waktu check-in berakhir.',
  LATE_REQUEST_EXPIRED:
    'Jam selesai shift sudah lewat, sehingga Izin Terlambat tidak dapat diajukan. Hubungi Manajer/HR untuk pencatatan manual.',
  LATE_REQUEST_INVALID:
    'Data pengajuan izin terlambat tidak valid atau berada di luar jam shift. Hubungi Manajer/HR bila perlu bantuan.',
  ATTENDANCE_CONFLICT:
    'Sudah ada catatan kehadiran atau pengajuan izin terlambat aktif pada tanggal tersebut. Selesaikan catatan tersebut terlebih dahulu sebelum menyetujui cuti/izin.',
  ATTENDANCE_DATE_FUTURE:
    'Pengajuan izin terlambat untuk tanggal yang akan datang tidak dapat disetujui. Pilih Ditolak untuk membersihkan pengajuan ini.',
  REASON_INVALID:
    'Alasan keterlambatan harus diisi minimal 5 karakter dan maksimal 500 karakter.',
  EMPLOYEE_NOT_FOUND:
    'Data karyawan untuk akun ini tidak ditemukan. Hubungi Manajer/HR untuk memeriksa profil Anda.',
  FORBIDDEN: 'Anda tidak memiliki akses untuk tindakan ini.',
  DEVICE_MISMATCH:
    'Perangkat ini belum disetujui untuk akun Anda. Hubungi Manajer/HR untuk bantuan perangkat.',
  DEVICE_CONFLICT:
    'Perangkat ini sudah terdaftar untuk akun lain. Gunakan perangkat Anda sendiri atau hubungi Manajer/HR.',
  DEVICE_REQUIRED: 'Perangkat tidak dikenali. Muat ulang halaman absensi lalu coba lagi.',
};

function getErrorText(err) {
  if (!err) return '';
  if (typeof err === 'string') return err;
  return String(err.message || err.error_description || err.details || '');
}

const TECHNICAL_MESSAGE_PATTERN =
  /(failed to|error:|exception|pgrst|jwt|sql\b|postgres|schema|constraint|violates|undefined|null|stack|could not find|does not exist|permission denied|row-level|row level|edge function)/i;

function getErrorCode(err, text) {
  const prefix = text.match(/^([A-Z][A-Z0-9_]+):/);
  if (prefix) return prefix[1];
  if (err && typeof err === 'object') {
    const direct = String(err.code || '').trim().toUpperCase();
    if (direct) return direct;
    const status = err.status ?? err.statusCode;
    if (status === 401) return 'UNAUTHORIZED';
  }
  return '';
}

function isSafeUserFacingMessage(text) {
  const trimmed = String(text || '').trim();
  if (trimmed.length < 5 || trimmed.length > 350) return false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code < 32 || code === 127) return false;
  }
  return !TECHNICAL_MESSAGE_PATTERN.test(trimmed);
}

export function mapUserError(err, fallbackMessage) {
  const text = getErrorText(err);
  const lower = text.toLowerCase();
  const code = getErrorCode(err, text);

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return CONNECTION_MESSAGE;
  }

  if (
    code === 'UNAUTHORIZED' ||
    lower.includes('jwt expired') ||
    lower.includes('token expired') ||
    lower.includes('token is expired') ||
    lower.includes('session expired') ||
    lower.includes('session_not_found') ||
    lower.includes('invalid jwt')
  ) {
    return SESSION_EXPIRED_MESSAGE;
  }

  if (
    lower.includes('invalid login credentials') ||
    lower.includes('invalid credentials') ||
    lower.includes('user not found') ||
    lower.includes('wrong password') ||
    lower.includes('invalid email or password')
  ) {
    return 'Email atau password tidak cocok. Periksa kembali pengetikan Anda; hubungi Manajer/HR bila lupa password.';
  }

  if (lower.includes('email not confirmed')) {
    return 'Email akun ini belum dikonfirmasi. Hubungi Manajer/HR untuk bantuan.';
  }

  if (
    lower.includes('over_email_send_rate_limit') ||
    lower.includes('too many requests') ||
    lower.includes('rate limit')
  ) {
    return 'Terlalu banyak percobaan. Tunggu beberapa menit, lalu coba lagi.';
  }

  if (code && RPC_CODE_MESSAGES[code]) {
    return RPC_CODE_MESSAGES[code];
  }
  // Beberapa error RPC/PostgREST membawa kode hanya di dalam teks pesan.
  for (const knownCode of Object.keys(RPC_CODE_MESSAGES)) {
    if (text.startsWith(`${knownCode}:`)) return RPC_CODE_MESSAGES[knownCode];
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('fetchfailed') ||
    lower.includes('timeout')
  ) {
    return CONNECTION_MESSAGE;
  }

  if (
    code === '23505' ||
    lower.includes('duplicate key') ||
    lower.includes('already exists') ||
    lower.includes('unique constraint') ||
    lower.includes('one_pending') ||
    lower.includes('unique') && lower.includes('menunggu')
  ) {
    return 'Data tersebut sudah ada atau masih menunggu keputusan. Muat ulang halaman untuk melihat status terbaru.';
  }

  if (
    code === '42501' ||
    lower.includes('permission denied') ||
    lower.includes('row-level security') ||
    lower.includes('row level security')
  ) {
    return 'Anda tidak memiliki akses untuk data tersebut. Hubungi Manajer/HR bila ini keliru.';
  }

  if (
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    code === '42703' ||
    code === '42P01' ||
    code === '42883' ||
    lower.includes('could not find') && lower.includes('function') ||
    lower.includes('schema cache') ||
    lower.includes('does not exist') ||
    lower.includes('edge function') && lower.includes('deploy') ||
    lower.includes('failed to send a request to the edge function')
  ) {
    return SERVICE_NOT_READY_MESSAGE;
  }

  if (err && typeof err === 'object' && err.userFacing === true && isSafeUserFacingMessage(text)) {
    return text.trim();
  }

  if (fallbackMessage) return fallbackMessage;
  return GENERIC_MESSAGE;
}
