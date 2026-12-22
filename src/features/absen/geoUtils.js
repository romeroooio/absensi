import { detectOS, getInAppBrowserName } from './deviceUtils.js';

export const DEFAULT_OFFICE_RADIUS_METERS = 75;
// Samakan dengan batas akurasi GPS di RPC server (GPS_ACCURACY_TOO_LOW).
export const MAX_GPS_ACCURACY_METERS = 150;
// Koordinat GPS di cache hanya boleh dipakai ulang untuk submit bila masih segar.
export const GPS_FRESHNESS_TTL_MS = 60000;

function isAppleMobileOS() {
  const os = detectOS();
  return os === 'iPhone' || os === 'iPad';
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function toFiniteCoordinate(value, min, max) {
  const num = toFiniteNumber(value);
  if (num === null || num < min || num > max) return null;
  return num;
}

function createAbortError() {
  const message = 'Pembacaan lokasi GPS dibatalkan.';
  if (typeof DOMException === 'function') {
    return new DOMException(message, 'AbortError');
  }
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

/** Pesan penolakan izin lokasi yang disesuaikan dengan OS/browser perangkat. */
export function getPermissionDeniedMessage() {
  const inAppName = getInAppBrowserName();
  if (inAppName) {
    return isAppleMobileOS()
      ? `Izin lokasi ditolak. Browser di dalam ${inAppName} tidak mendukung lokasi dengan baik. Salin link absensi lalu buka di Safari.`
      : `Izin lokasi ditolak. Browser di dalam ${inAppName} tidak mendukung lokasi dengan baik. Salin link absensi lalu buka di Chrome.`;
  }
  if (isAppleMobileOS()) {
    return (
      'Izin lokasi ditolak. Ketuk ikon AA/gembok di bilah alamat > Pengaturan Situs > Lokasi > Izinkan. ' +
      'Bila tidak ada, buka Pengaturan iPhone > Privasi & Keamanan > Layanan Lokasi > Situs Web Safari, ' +
      'lalu tekan "Perbarui Lokasi".'
    );
  }
  return 'Izin lokasi ditolak. Ketuk ikon gembok di bilah alamat > Izin situs > Lokasi > Izinkan, lalu tekan "Perbarui Lokasi".';
}

function getPositionUnavailableMessage() {
  return isAppleMobileOS()
    ? 'Sinyal GPS tidak tersedia. Pastikan Layanan Lokasi aktif di Pengaturan iPhone, lalu coba lagi di area terbuka.'
    : 'Sinyal GPS tidak tersedia. Pastikan GPS/Lokasi aktif di pengaturan HP, lalu coba lagi di area terbuka.';
}

function getPositionTimeoutMessage() {
  return isAppleMobileOS()
    ? 'Waktu tunggu pembacaan lokasi GPS habis. Coba bergerak ke area lebih terbuka. Bila berlanjut, periksa Layanan Lokasi di Pengaturan iPhone, lalu tekan "Perbarui Lokasi".'
    : 'Waktu tunggu pembacaan lokasi GPS habis. Coba bergerak ke area lebih terbuka. Bila berlanjut, periksa izin Lokasi di pengaturan HP, lalu tekan "Perbarui Lokasi".';
}

function toGeoErrorMessage(code) {
  if (code === 1) return getPermissionDeniedMessage();
  if (code === 2) return getPositionUnavailableMessage();
  if (code === 3) return getPositionTimeoutMessage();
  return 'Gagal membaca lokasi GPS perangkat.';
}

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

/** Mengecek apakah kantor sudah memiliki koordinat dan radius GPS aktif. */
export function hasOfficeGeofence(office) {
  if (!office) return false;
  const lat = toFiniteCoordinate(office.latitude, -90, 90);
  const lng = toFiniteCoordinate(office.longitude, -180, 180);
  const radius = toFiniteNumber(office.radiusMeters);
  return lat !== null && lng !== null && radius !== null && radius > 0;
}

/** Menghitung jarak (meter) antara dua koordinat GPS menggunakan rumus Haversine. */
export function calculateDistanceMeters(lat1, lng1, lat2, lng2) {
  const aLat = toFiniteCoordinate(lat1, -90, 90);
  const aLng = toFiniteCoordinate(lng1, -180, 180);
  const bLat = toFiniteCoordinate(lat2, -90, 90);
  const bLng = toFiniteCoordinate(lng2, -180, 180);
  if (aLat === null || aLng === null || bLat === null || bLng === null) {
    return Number.NaN;
  }
  const earthRadiusMeters = 6371000;
  const dLat = toRadians(bLat - aLat);
  const dLng = toRadians(bLng - aLng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(aLat)) *
      Math.cos(toRadians(bLat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusMeters * c;
}

/** Memformat jarak meter agar mudah dibaca user di UI. */
export function formatDistanceMeters(meters) {
  const val = toFiniteNumber(meters);
  if (val === null) return '-';
  if (val < 1000) return `${Math.round(val)} m`;
  return `${(val / 1000).toFixed(2).replace('.', ',')} km`;
}

/** Meminta posisi GPS perangkat saat ini lewat browser Geolocation API. */
export function requestCurrentPosition({ timeout = 12000, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Browser atau perangkat ini tidak mendukung pembacaan lokasi GPS.'));
      return;
    }

    let settled = false;
    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', handleAbort);
    };
    const handleAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(createAbortError());
    };
    if (signal) signal.addEventListener('abort', handleAbort, { once: true });

    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          });
        },
        (err) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(new Error(toGeoErrorMessage(err?.code)));
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout,
        }
      );
    } catch (err) {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    }
  });
}

/**
 * Membaca status izin geolocation lewat Permissions API bila tersedia.
 * Safari/iOS dapat melempar error atau tidak mendukungnya: kembalikan 'unsupported'.
 */
export async function getGeolocationPermissionState() {
  try {
    if (
      typeof navigator === 'undefined' ||
      !navigator.permissions ||
      typeof navigator.permissions.query !== 'function'
    ) {
      return 'unsupported';
    }
    const status = await navigator.permissions.query({ name: 'geolocation' });
    if (status?.state === 'granted' || status?.state === 'prompt' || status?.state === 'denied') {
      return status.state;
    }
    return 'unsupported';
  } catch {
    return 'unsupported';
  }
}

/**
 * Mengambil posisi GPS terbaik lewat jendela perbaikan watchPosition.
 * Selesai segera bila isAcceptable(coords) benar; bila habis waktu, kembalikan
 * bacaan dengan akurasi terkecil yang terkumpul. Error izin (kode 1) langsung
 * menolak; error lain ditunggu sampai timeout lalu fallback ke one-shot.
 */
export function requestBestPosition({ timeoutMs = 15000, isAcceptable, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Browser atau perangkat ini tidak mendukung pembacaan lokasi GPS.'));
      return;
    }

    const windowMs =
      Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0 ? Number(timeoutMs) : 15000;
    let settled = false;
    let watchId = null;
    let timer = null;
    let bestCoords = null;

    const onAbort = () => {
      settleReject(createAbortError());
    };
    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (watchId !== null) {
        try {
          navigator.geolocation.clearWatch(watchId);
        } catch {
          // Abaikan: watch sudah tidak aktif.
        }
        watchId = null;
      }
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    const settleResolve = (coords) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(coords);
    };
    const settleReject = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    const isAcceptableSafe = (coords) => {
      if (typeof isAcceptable !== 'function') return true;
      try {
        return Boolean(isAcceptable(coords));
      } catch {
        return false;
      }
    };

    const fallbackToOneShot = () => {
      if (settled) return;
      if (bestCoords) {
        settleResolve(bestCoords);
        return;
      }
      cleanup();
      requestCurrentPosition({ timeout: 8000, signal })
        .then((coords) => settleResolve(coords))
        .catch((err) => settleReject(err));
    };

    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(fallbackToOneShot, windowMs);

    const onSuccess = (pos) => {
      if (settled) return;
      const latitude = toFiniteCoordinate(pos?.coords?.latitude, -90, 90);
      const longitude = toFiniteCoordinate(pos?.coords?.longitude, -180, 180);
      if (latitude === null || longitude === null) return;
      const coords = {
        latitude,
        longitude,
        accuracy: pos?.coords?.accuracy,
      };
      const acc = toFiniteNumber(coords.accuracy);
      const bestAcc = bestCoords ? toFiniteNumber(bestCoords.accuracy) : null;
      if (!bestCoords || (acc !== null && (bestAcc === null || acc < bestAcc))) {
        bestCoords = coords;
      }
      if (isAcceptableSafe(coords)) {
        settleResolve(coords);
      }
    };
    const onError = (err) => {
      if (settled) return;
      if (err?.code === 1) {
        settleReject(new Error(getPermissionDeniedMessage()));
      }
      // Error lain (kode 2/3): lanjutkan sampai timeout, lalu fallback one-shot.
    };

    try {
      watchId = navigator.geolocation.watchPosition(onSuccess, onError, {
        enableHighAccuracy: true,
        maximumAge: 0,
      });
    } catch {
      fallbackToOneShot();
    }
  });
}

/** Mengevaluasi apakah koordinat user masuk dalam radius GPS kantor. */
export function evaluateOfficeGeofence(office, coords) {
  if (!hasOfficeGeofence(office)) {
    return {
      required: false,
      allowed: true,
      distanceMeters: null,
      radiusMeters: null,
      accuracyMeters: toFiniteNumber(coords?.accuracy),
      message: '',
    };
  }

  const radiusMeters = toFiniteNumber(office.radiusMeters);
  const latitude = toFiniteCoordinate(coords?.latitude, -90, 90);
  const longitude = toFiniteCoordinate(coords?.longitude, -180, 180);
  if (!coords || latitude === null || longitude === null) {
    return {
      required: true,
      allowed: false,
      distanceMeters: null,
      radiusMeters,
      accuracyMeters: null,
      message: `Lokasi GPS perangkat diperlukan untuk absen di ${office.name}.`,
    };
  }

  const distanceMeters = calculateDistanceMeters(
    latitude,
    longitude,
    Number(office.latitude),
    Number(office.longitude)
  );
  const rawAccuracy = toFiniteNumber(coords.accuracy);
  const accuracyMeters = rawAccuracy !== null ? Math.round(rawAccuracy) : null;
  const accuracyTooLow =
    rawAccuracy === null || rawAccuracy <= 0 || rawAccuracy > MAX_GPS_ACCURACY_METERS;

  if (accuracyTooLow) {
    return {
      required: true,
      allowed: false,
      reason: 'accuracy_too_low',
      distanceMeters,
      radiusMeters,
      accuracyMeters,
      message:
        `Akurasi GPS terlalu rendah${accuracyMeters !== null ? ` (±${accuracyMeters} m, batas maksimal ${MAX_GPS_ACCURACY_METERS} m)` : ''}. ` +
        'Berpindah ke area yang lebih terbuka atau dekat jendela, lalu tekan "Perbarui Lokasi".',
    };
  }

  const allowed = distanceMeters <= radiusMeters;

  return {
    required: true,
    allowed,
    reason: allowed ? 'inside' : 'outside_radius',
    distanceMeters,
    radiusMeters,
    accuracyMeters,
    message: allowed
      ? `Berada di dalam area ${office.name} (±${formatDistanceMeters(distanceMeters)} dari titik kantor, batas ${radiusMeters} m).`
      : `Anda berada di luar radius ${office.name}. Jarak Anda sekitar ${formatDistanceMeters(distanceMeters)}, sedangkan batas maksimal adalah ${radiusMeters} m.`,
  };
}

/**
 * True bila bacaan GPS sudah cukup pasti untuk dihentikan lebih awal:
 * di dalam radius, atau di luar radius dengan margin akurasi yang jelas
 * (jarak - akurasi > radius). Bacaan di luar radius tetapi masih dekat batas
 * dengan akurasi kasar tetap ditunggu sampai timeout supaya tidak salah
 * memblokir karyawan yang sebenarnya berada di dalam area.
 */
export function isGeofenceFixFinal(office, coords) {
  const result = evaluateOfficeGeofence(office, coords);
  if (result.allowed) return true;
  if (result.reason !== 'outside_radius') return false;
  const distance = Number(result.distanceMeters);
  const accuracy = Number(result.accuracyMeters);
  const radius = Number(result.radiusMeters);
  if (!Number.isFinite(distance) || !Number.isFinite(accuracy) || !Number.isFinite(radius)) {
    return false;
  }
  return distance - accuracy > radius;
}
