// Satu-satunya flag frontend Device Binding. Harus dipasangkan dengan RPC server:
// validasi server dimatikan lewat migrasi 20261226, jadi membalik flag ini saja
// TIDAK mengaktifkan binding di server (dan sebaliknya).
export const DEVICE_BINDING_ENABLED = false;

const DEVICE_STORAGE_KEY = 'gsu_absensi_device_id_v1';

function generateFallbackUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}

/** Mengambil atau membuat ID perangkat unik yang tersimpan di browser perangkat ini. */
export function getOrCreateDeviceId() {
  if (typeof window === 'undefined') return 'server';
  try {
    const existing = window.localStorage.getItem(DEVICE_STORAGE_KEY);
    if (existing && existing.trim()) {
      return existing.trim();
    }
    const created = generateFallbackUuid();
    window.localStorage.setItem(DEVICE_STORAGE_KEY, created);
    return created;
  } catch {
    return generateFallbackUuid();
  }
}

/** Mendeteksi nama OS dari user agent (dipakai label perangkat & pesan izin lokasi). */
export function detectOS(userAgent) {
  const ua =
    typeof userAgent === 'string'
      ? userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent || ''
        : '';

  if (/android/i.test(ua)) return 'Android';
  if (/iphone/i.test(ua)) return 'iPhone';
  if (/ipad/i.test(ua)) return 'iPad';
  if (/windows/i.test(ua)) return 'Windows';
  if (/mac os x|macintosh/i.test(ua)) return 'macOS';
  if (/linux/i.test(ua)) return 'Linux';
  return 'Perangkat';
}

/** Mendeteksi nama aplikasi in-app browser (WebView) dari user agent, atau null. */
export function getInAppBrowserName(userAgent) {
  const ua =
    typeof userAgent === 'string'
      ? userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent || ''
        : '';
  if (!ua) return null;

  if (/whatsapp/i.test(ua)) return 'WhatsApp';
  if (/telegram/i.test(ua)) return 'Telegram';
  if (/\bLINE\//i.test(ua)) return 'LINE';
  if (/instagram/i.test(ua)) return 'Instagram';
  if (/FBAN|FBAV|FB_IAB|Facebook/i.test(ua)) return 'Facebook';
  if (/TikTok|musical_ly/i.test(ua)) return 'TikTok';
  if (/Microsoft Teams|Teams\/\d/i.test(ua)) return 'Microsoft Teams';
  if (/\bGSA\//i.test(ua)) return 'Google App';
  return null;
}

/** True bila halaman dibuka dari in-app browser/WebView aplikasi lain. */
export function isInAppBrowser(userAgent) {
  return getInAppBrowserName(userAgent) !== null;
}

/** Menghasilkan label perangkat ringkas (OS · Browser) untuk ditinjau Manajer/HR. */
export function getCurrentDeviceLabel() {
  if (typeof navigator === 'undefined') return 'Perangkat Web';
  const ua = navigator.userAgent || '';

  const os = detectOS(ua);

  let browser = 'Browser';
  if (/edg\//i.test(ua)) browser = 'Edge';
  else if (/opr\//i.test(ua) || /opera/i.test(ua)) browser = 'Opera';
  else if (/samsungbrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
  else if (/crios|chrome/i.test(ua)) browser = 'Chrome';
  else if (/safari/i.test(ua)) browser = 'Safari';

  const inAppName = getInAppBrowserName(ua);
  if (inAppName) return `${os} · ${browser} · ${inAppName}`;

  return `${os} · ${browser}`;
}
