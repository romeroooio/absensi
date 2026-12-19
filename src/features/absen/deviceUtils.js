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

/** Menghasilkan label perangkat ringkas (OS · Browser) untuk ditinjau Manajer/HR. */
export function getCurrentDeviceLabel() {
  if (typeof navigator === 'undefined') return 'Perangkat Web';
  const ua = navigator.userAgent || '';

  let os = 'Perangkat';
  if (/android/i.test(ua)) os = 'Android';
  else if (/iphone/i.test(ua)) os = 'iPhone';
  else if (/ipad/i.test(ua)) os = 'iPad';
  else if (/windows/i.test(ua)) os = 'Windows';
  else if (/mac os x|macintosh/i.test(ua)) os = 'macOS';
  else if (/linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/edg\//i.test(ua)) browser = 'Edge';
  else if (/opr\//i.test(ua) || /opera/i.test(ua)) browser = 'Opera';
  else if (/samsungbrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
  else if (/crios|chrome/i.test(ua)) browser = 'Chrome';
  else if (/safari/i.test(ua)) browser = 'Safari';

  return `${os} · ${browser}`;
}
