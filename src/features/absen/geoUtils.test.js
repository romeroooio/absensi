import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  GPS_FRESHNESS_TTL_MS,
  MAX_GPS_ACCURACY_METERS,
  calculateDistanceMeters,
  evaluateOfficeGeofence,
  formatDistanceMeters,
  getGeolocationPermissionState,
  getPermissionDeniedMessage,
  hasOfficeGeofence,
  isGeofenceFixFinal,
  requestBestPosition,
  requestCurrentPosition,
} from './geoUtils.js';

const OFFICE = {
  name: 'Tanah Lot 1',
  latitude: -8.65,
  longitude: 115.21,
  radiusMeters: 75,
};

const ORIGINAL_NAVIGATOR = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

function installNavigator(value) {
  Object.defineProperty(globalThis, 'navigator', {
    value,
    configurable: true,
    writable: true,
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  if (ORIGINAL_NAVIGATOR) {
    Object.defineProperty(globalThis, 'navigator', ORIGINAL_NAVIGATOR);
  } else {
    delete globalThis.navigator;
  }
});

describe('calculateDistanceMeters', () => {
  it('measures roughly 111 m for a 0.001 degree latitude offset', () => {
    const distance = calculateDistanceMeters(-8.65, 115.21, -8.649, 115.21);
    expect(distance).toBeCloseTo(111, 0);
    expect(distance).toBeGreaterThan(110);
    expect(distance).toBeLessThan(113);
  });

  it('returns 0 for identical coordinates and NaN for invalid numbers', () => {
    expect(calculateDistanceMeters(-8.65, 115.21, -8.65, 115.21)).toBe(0);
    expect(Number.isNaN(calculateDistanceMeters(Number.NaN, 115.21, -8.65, 115.21))).toBe(true);
    expect(Number.isNaN(calculateDistanceMeters(0, 0, null, 0))).toBe(true);
    expect(Number.isNaN(calculateDistanceMeters(0, 0, '', 0))).toBe(true);
    expect(Number.isNaN(calculateDistanceMeters(95, 115.21, -8.65, 115.21))).toBe(true);
    expect(Number.isNaN(calculateDistanceMeters(-8.65, 181, -8.65, 115.21))).toBe(true);
  });
});

describe('GPS constants', () => {
  it('exposes the agreed freshness TTL and accuracy limit', () => {
    expect(GPS_FRESHNESS_TTL_MS).toBe(60000);
    expect(MAX_GPS_ACCURACY_METERS).toBe(150);
  });
});

describe('formatDistanceMeters', () => {
  it('formats meters and kilometers for Indonesian users', () => {
    expect(formatDistanceMeters(0)).toBe('0 m');
    expect(formatDistanceMeters(75.4)).toBe('75 m');
    expect(formatDistanceMeters(1000)).toBe('1,00 km');
    expect(formatDistanceMeters(1234)).toBe('1,23 km');
  });

  it('returns a dash for missing or invalid values', () => {
    expect(formatDistanceMeters(null)).toBe('-');
    expect(formatDistanceMeters(undefined)).toBe('-');
    expect(formatDistanceMeters('')).toBe('-');
    expect(formatDistanceMeters(Number.NaN)).toBe('-');
    expect(formatDistanceMeters('abc')).toBe('-');
  });
});

describe('hasOfficeGeofence', () => {
  it('accepts a complete office configuration including coordinates at 0,0', () => {
    expect(hasOfficeGeofence(OFFICE)).toBe(true);
    expect(
      hasOfficeGeofence({ name: 'Nol', latitude: 0, longitude: 0, radiusMeters: 75 })
    ).toBe(true);
    expect(
      hasOfficeGeofence({ name: 'String', latitude: '-8.65', longitude: '115.21', radiusMeters: '75' })
    ).toBe(true);
  });

  it('rejects missing, empty, non-finite, or non-positive configuration', () => {
    expect(hasOfficeGeofence(null)).toBe(false);
    expect(hasOfficeGeofence({})).toBe(false);
    expect(hasOfficeGeofence({ latitude: null, longitude: 115, radiusMeters: 75 })).toBe(false);
    expect(hasOfficeGeofence({ latitude: -8, longitude: undefined, radiusMeters: 75 })).toBe(false);
    expect(hasOfficeGeofence({ latitude: '', longitude: 115, radiusMeters: 75 })).toBe(false);
    expect(hasOfficeGeofence({ latitude: 'abc', longitude: 115, radiusMeters: 75 })).toBe(false);
    expect(hasOfficeGeofence({ latitude: -8, longitude: 115, radiusMeters: 0 })).toBe(false);
    expect(hasOfficeGeofence({ latitude: -8, longitude: 115, radiusMeters: -10 })).toBe(false);
    expect(hasOfficeGeofence({ latitude: -8, longitude: 115, radiusMeters: null })).toBe(false);
    expect(hasOfficeGeofence({ latitude: Number.NaN, longitude: 115, radiusMeters: 75 })).toBe(false);
    expect(hasOfficeGeofence({ latitude: 91, longitude: 115, radiusMeters: 75 })).toBe(false);
    expect(hasOfficeGeofence({ latitude: -8, longitude: -181, radiusMeters: 75 })).toBe(false);
  });
});

describe('evaluateOfficeGeofence', () => {
  it('allows fail-open when the office has no configured coordinates', () => {
    const office = { name: 'Tanah Lot 1', latitude: null, longitude: null, radiusMeters: 0 };
    const result = evaluateOfficeGeofence(office, {
      latitude: -8.65,
      longitude: 115.21,
      accuracy: 20,
    });
    expect(result.required).toBe(false);
    expect(result.allowed).toBe(true);
  });

  it('rejects accuracy of 151 m and 200 m as accuracy_too_low', () => {
    for (const accuracy of [151, 200]) {
      const result = evaluateOfficeGeofence(OFFICE, {
        latitude: -8.65,
        longitude: 115.21,
        accuracy,
      });
      expect(result.allowed).toBe(false);
      expect(result.reason).toBe('accuracy_too_low');
      expect(result.message).toContain('Akurasi GPS terlalu rendah');
    }
  });

  it('rejects zero, negative, NaN, or missing accuracy', () => {
    for (const accuracy of [0, -5, Number.NaN, null, undefined, 'abc']) {
      const result = evaluateOfficeGeofence(OFFICE, {
        latitude: -8.65,
        longitude: 115.21,
        accuracy,
      });
      expect(result.allowed).toBe(false);
      expect(result.reason).toBe('accuracy_too_low');
    }
  });

  it('accepts accuracy exactly at the 150 m limit', () => {
    const result = evaluateOfficeGeofence(OFFICE, {
      latitude: -8.65,
      longitude: 115.21,
      accuracy: 150,
    });
    expect(result.allowed).toBe(true);
    expect(result.accuracyMeters).toBe(150);
  });

  it('allows a fix at the office coordinates with 50 m accuracy', () => {
    const result = evaluateOfficeGeofence(OFFICE, {
      latitude: -8.65,
      longitude: 115.21,
      accuracy: 50,
    });
    expect(result.required).toBe(true);
    expect(result.allowed).toBe(true);
    expect(result.reason).toBe('inside');
    expect(result.distanceMeters).toBeLessThanOrEqual(OFFICE.radiusMeters);
    expect(result.message).toContain('di dalam area');
  });

  it('allows a fix exactly at the radius boundary (distance == radius)', () => {
    const target = { latitude: -8.649, longitude: 115.21 };
    const distance = calculateDistanceMeters(
      target.latitude,
      target.longitude,
      OFFICE.latitude,
      OFFICE.longitude
    );
    const exactOffice = { ...OFFICE, radiusMeters: distance };
    const result = evaluateOfficeGeofence(exactOffice, { ...target, accuracy: 20 });
    expect(result.allowed).toBe(true);
    expect(result.reason).toBe('inside');

    const justOutsideOffice = { ...OFFICE, radiusMeters: distance - 0.001 };
    const outside = evaluateOfficeGeofence(justOutsideOffice, { ...target, accuracy: 20 });
    expect(outside.allowed).toBe(false);
    expect(outside.reason).toBe('outside_radius');
  });

  it('rejects a fix about 1 km away as outside_radius', () => {
    const result = evaluateOfficeGeofence(OFFICE, {
      latitude: -8.641,
      longitude: 115.21,
      accuracy: 20,
    });
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('outside_radius');
    expect(result.distanceMeters).toBeGreaterThan(900);
    expect(result.distanceMeters).toBeLessThan(1100);
    expect(result.message).toContain('di luar radius');
  });

  it('rejects null, NaN, empty, or out-of-range coordinates when geofence is configured', () => {
    for (const coords of [
      null,
      undefined,
      { latitude: null, longitude: 115.21, accuracy: 20 },
      { latitude: -8.65, longitude: null, accuracy: 20 },
      { latitude: '', longitude: 115.21, accuracy: 20 },
      { latitude: Number.NaN, longitude: 115.21, accuracy: 20 },
      { latitude: -8.65, longitude: Number.NaN, accuracy: 20 },
      { latitude: 91, longitude: 115.21, accuracy: 20 },
      { latitude: -8.65, longitude: -181, accuracy: 20 },
    ]) {
      const result = evaluateOfficeGeofence(OFFICE, coords);
      expect(result.allowed).toBe(false);
      expect(result.message).toContain('Lokasi GPS perangkat diperlukan');
    }
  });

  it('treats an office at 0,0 as configured and allows a 0,0 fix', () => {
    const zeroOffice = { name: 'Nol', latitude: 0, longitude: 0, radiusMeters: 75 };
    const result = evaluateOfficeGeofence(zeroOffice, {
      latitude: 0,
      longitude: 0,
      accuracy: 10,
    });
    expect(result.required).toBe(true);
    expect(result.allowed).toBe(true);
    expect(result.distanceMeters).toBe(0);
  });
});

describe('isGeofenceFixFinal', () => {
  it('stops early for an accurate inside or clearly outside reading', () => {
    expect(isGeofenceFixFinal(OFFICE, { latitude: -8.65, longitude: 115.21, accuracy: 20 })).toBe(
      true
    );
    expect(isGeofenceFixFinal(OFFICE, { latitude: -8.641, longitude: 115.21, accuracy: 20 })).toBe(
      true
    );
  });

  it('keeps waiting for a coarse reading just outside the radius edge', () => {
    // ~133 m dari kantor, akurasi ±120 m: belum cukup pasti untuk memblokir.
    expect(
      isGeofenceFixFinal(OFFICE, { latitude: -8.6488, longitude: 115.21, accuracy: 120 })
    ).toBe(false);
    // Bacaan yang sama dengan akurasi ±20 m sudah jelas di luar radius 75 m.
    expect(
      isGeofenceFixFinal(OFFICE, { latitude: -8.6488, longitude: 115.21, accuracy: 20 })
    ).toBe(true);
  });

  it('keeps waiting for low accuracy, invalid, or missing readings', () => {
    expect(isGeofenceFixFinal(OFFICE, { latitude: -8.65, longitude: 115.21, accuracy: 151 })).toBe(
      false
    );
    expect(isGeofenceFixFinal(OFFICE, { latitude: -8.65, longitude: 115.21, accuracy: 0 })).toBe(
      false
    );
    expect(isGeofenceFixFinal(OFFICE, null)).toBe(false);
    expect(isGeofenceFixFinal(OFFICE, { latitude: null, longitude: 115.21, accuracy: 20 })).toBe(
      false
    );
  });
});

describe('getPermissionDeniedMessage', () => {
  it('returns OS-specific Indonesian guidance', () => {
    installNavigator({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X)' });
    expect(getPermissionDeniedMessage()).toContain('Pengaturan iPhone');
    installNavigator({ userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7)' });
    expect(getPermissionDeniedMessage()).toContain('Izin situs');
  });

  it('gives actionable in-app browser guidance instead of padlock steps', () => {
    installNavigator({
      userAgent:
        'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36 WhatsApp/2.24.3',
    });
    const androidMessage = getPermissionDeniedMessage();
    expect(androidMessage).toContain('WhatsApp');
    expect(androidMessage).toContain('Chrome');
    expect(androidMessage).not.toContain('ikon gembok');

    installNavigator({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 320.0',
    });
    const iosMessage = getPermissionDeniedMessage();
    expect(iosMessage).toContain('Instagram');
    expect(iosMessage).toContain('Safari');
  });
});

describe('requestCurrentPosition', () => {
  it('resolves coordinates from navigator.geolocation', async () => {
    const getCurrentPosition = vi.fn((success) =>
      success({ coords: { latitude: -8.65, longitude: 115.21, accuracy: 12.4 } })
    );
    installNavigator({ userAgent: '', geolocation: { getCurrentPosition } });
    await expect(requestCurrentPosition()).resolves.toEqual({
      latitude: -8.65,
      longitude: 115.21,
      accuracy: 12.4,
    });
    expect(getCurrentPosition.mock.calls[0][2]).toMatchObject({
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 12000,
    });
  });

  it('maps permission, unavailable, and timeout errors to Indonesian', async () => {
    for (const [code, expected] of [
      [1, 'Izin lokasi ditolak'],
      [2, 'Sinyal GPS tidak tersedia'],
      [3, 'Waktu tunggu pembacaan lokasi GPS habis'],
    ]) {
      const getCurrentPosition = vi.fn((_success, error) => error({ code }));
      installNavigator({ userAgent: '', geolocation: { getCurrentPosition } });
      await expect(requestCurrentPosition()).rejects.toThrow(expected);
    }
  });

  it('rejects when geolocation is unsupported', async () => {
    installNavigator({ userAgent: '' });
    await expect(requestCurrentPosition()).rejects.toThrow('tidak mendukung');
    await expect(requestBestPosition()).rejects.toThrow('tidak mendukung');
  });
});

describe('requestCurrentPosition and requestBestPosition cancellation', () => {
  it('rejects immediately when the abort signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const getCurrentPosition = vi.fn();
    installNavigator({ userAgent: '', geolocation: { getCurrentPosition } });
    await expect(requestCurrentPosition({ signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(getCurrentPosition).not.toHaveBeenCalled();
    await expect(requestBestPosition({ signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  it('aborts an in-flight one-shot request and ignores late callbacks', async () => {
    let successCb;
    const getCurrentPosition = vi.fn((success) => {
      successCb = success;
    });
    installNavigator({ userAgent: '', geolocation: { getCurrentPosition } });
    const controller = new AbortController();
    const promise = requestCurrentPosition({ signal: controller.signal });
    const assertion = expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await assertion;
    successCb({ coords: { latitude: 0, longitude: 0, accuracy: 10 } });
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('aborts an active watchPosition and clears it on abort', async () => {
    vi.useFakeTimers();
    const clearWatch = vi.fn();
    const watchPosition = vi.fn(() => 23);
    installNavigator({
      userAgent: '',
      geolocation: { watchPosition, clearWatch, getCurrentPosition: vi.fn() },
    });
    const controller = new AbortController();
    const promise = requestBestPosition({ signal: controller.signal });
    const assertion = expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    await assertion;
    expect(clearWatch).toHaveBeenCalledWith(23);
    await vi.advanceTimersByTimeAsync(20000);
    expect(clearWatch).toHaveBeenCalledTimes(1);
  });

  it('aborts during the one-shot fallback and rejects cleanly', async () => {
    vi.useFakeTimers();
    const clearWatch = vi.fn();
    const watchPosition = vi.fn(() => 29);
    const getCurrentPosition = vi.fn();
    installNavigator({
      userAgent: '',
      geolocation: { watchPosition, clearWatch, getCurrentPosition },
    });
    const controller = new AbortController();
    const promise = requestBestPosition({ timeoutMs: 1000, signal: controller.signal });
    const assertion = expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    controller.abort();
    await assertion;
    expect(clearWatch).toHaveBeenCalledWith(29);
  });

  it('ignores null or out-of-range coordinates from watchPosition', async () => {
    vi.useFakeTimers();
    let successCb;
    const clearWatch = vi.fn();
    const watchPosition = vi.fn((success) => {
      successCb = success;
      return 31;
    });
    installNavigator({
      userAgent: '',
      geolocation: { watchPosition, clearWatch, getCurrentPosition: vi.fn() },
    });
    const promise = requestBestPosition({ isAcceptable: (coords) => coords.accuracy < 20 });
    successCb({ coords: { latitude: null, longitude: 115.21, accuracy: 5 } });
    successCb({ coords: { latitude: 95, longitude: 115.21, accuracy: 5 } });
    successCb({ coords: { latitude: -8.65, longitude: 115.21, accuracy: '8' } });
    await expect(promise).resolves.toMatchObject({ latitude: -8.65, accuracy: '8' });
    expect(clearWatch).toHaveBeenCalledWith(31);
  });
});

describe('getGeolocationPermissionState', () => {
  it('returns granted, denied, or prompt from Permissions API', async () => {
    for (const state of ['granted', 'denied', 'prompt']) {
      installNavigator({
        userAgent: '',
        permissions: { query: vi.fn().mockResolvedValue({ state }) },
      });
      await expect(getGeolocationPermissionState()).resolves.toBe(state);
    }
  });

  it('returns unsupported when Permissions API is missing or throws', async () => {
    installNavigator({ userAgent: '' });
    await expect(getGeolocationPermissionState()).resolves.toBe('unsupported');

    installNavigator({
      userAgent: '',
      permissions: { query: vi.fn().mockRejectedValue(new Error('not supported')) },
    });
    await expect(getGeolocationPermissionState()).resolves.toBe('unsupported');

    installNavigator({
      userAgent: '',
      permissions: { query: vi.fn().mockResolvedValue({ state: 'weird' }) },
    });
    await expect(getGeolocationPermissionState()).resolves.toBe('unsupported');
  });
});

describe('requestBestPosition', () => {
  it('resolves immediately on an acceptable fix and clears the watcher and timer', async () => {
    vi.useFakeTimers();
    let successCb;
    const clearWatch = vi.fn();
    const watchPosition = vi.fn((success) => {
      successCb = success;
      return 7;
    });
    const getCurrentPosition = vi.fn();
    installNavigator({ userAgent: '', geolocation: { watchPosition, clearWatch, getCurrentPosition } });

    const promise = requestBestPosition({
      isAcceptable: (coords) => coords.accuracy < 20,
    });
    successCb({ coords: { latitude: -8.65, longitude: 115.21, accuracy: 8 } });

    await expect(promise).resolves.toMatchObject({ latitude: -8.65, accuracy: 8 });
    expect(clearWatch).toHaveBeenCalledWith(7);
    expect(getCurrentPosition).not.toHaveBeenCalled();
    vi.advanceTimersByTime(30000);
    expect(clearWatch).toHaveBeenCalledTimes(1);
  });

  it('keeps the best accuracy reading until timeout, then resolves with it', async () => {
    vi.useFakeTimers();
    let successCb;
    const clearWatch = vi.fn();
    const watchPosition = vi.fn((success) => {
      successCb = success;
      return 9;
    });
    const getCurrentPosition = vi.fn();
    installNavigator({ userAgent: '', geolocation: { watchPosition, clearWatch, getCurrentPosition } });

    const promise = requestBestPosition({
      timeoutMs: 15000,
      isAcceptable: () => false,
    });
    successCb({ coords: { latitude: -8.65, longitude: 115.21, accuracy: 42 } });
    successCb({ coords: { latitude: -8.65, longitude: 115.21, accuracy: 18 } });
    successCb({ coords: { latitude: -8.65, longitude: 115.21, accuracy: 30 } });

    await vi.advanceTimersByTimeAsync(15000);
    await expect(promise).resolves.toMatchObject({ accuracy: 18 });
    expect(clearWatch).toHaveBeenCalledWith(9);
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it('ignores non-finite coordinates and falls back to one-shot after timeout', async () => {
    vi.useFakeTimers();
    let successCb;
    const clearWatch = vi.fn();
    const watchPosition = vi.fn((success) => {
      successCb = success;
      return 11;
    });
    const getCurrentPosition = vi.fn((success) =>
      success({ coords: { latitude: -8.66, longitude: 115.2, accuracy: 25 } })
    );
    installNavigator({ userAgent: '', geolocation: { watchPosition, clearWatch, getCurrentPosition } });

    const promise = requestBestPosition({ timeoutMs: 15000 });
    successCb({ coords: { latitude: Number.NaN, longitude: 115.21, accuracy: 10 } });
    successCb({ coords: { latitude: 'abc', longitude: 115.21, accuracy: 10 } });

    await vi.advanceTimersByTimeAsync(15000);
    await expect(promise).resolves.toMatchObject({ latitude: -8.66, accuracy: 25 });
    expect(clearWatch).toHaveBeenCalledWith(11);
    expect(getCurrentPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 8000,
    });
  });

  it('rejects immediately on permission denied and clears the watcher', async () => {
    vi.useFakeTimers();
    let errorCb;
    const clearWatch = vi.fn();
    const watchPosition = vi.fn((_success, error) => {
      errorCb = error;
      return 13;
    });
    installNavigator({ userAgent: '', geolocation: { watchPosition, clearWatch, getCurrentPosition: vi.fn() } });

    const promise = requestBestPosition();
    const assertion = expect(promise).rejects.toThrow('Izin lokasi ditolak');
    errorCb({ code: 1 });
    await assertion;
    expect(clearWatch).toHaveBeenCalledWith(13);
  });

  it('keeps waiting through transient geolocation errors until a fix arrives', async () => {
    vi.useFakeTimers();
    let successCb;
    let errorCb;
    const clearWatch = vi.fn();
    const watchPosition = vi.fn((success, error) => {
      successCb = success;
      errorCb = error;
      return 15;
    });
    installNavigator({ userAgent: '', geolocation: { watchPosition, clearWatch, getCurrentPosition: vi.fn() } });

    const promise = requestBestPosition();
    errorCb({ code: 2 });
    errorCb({ code: 3 });
    successCb({ coords: { latitude: -8.65, longitude: 115.21, accuracy: 20 } });

    await expect(promise).resolves.toMatchObject({ accuracy: 20 });
    expect(clearWatch).toHaveBeenCalledWith(15);
  });

  it('rejects when the one-shot fallback also fails', async () => {
    vi.useFakeTimers();
    const clearWatch = vi.fn();
    const watchPosition = vi.fn(() => 17);
    const getCurrentPosition = vi.fn((_success, error) => error({ code: 3 }));
    installNavigator({ userAgent: '', geolocation: { watchPosition, clearWatch, getCurrentPosition } });

    const promise = requestBestPosition({ timeoutMs: 5000 });
    const assertion = expect(promise).rejects.toThrow('Waktu tunggu pembacaan lokasi GPS habis');
    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(clearWatch).toHaveBeenCalledWith(17);
  });

  it('falls back to one-shot when watchPosition throws', async () => {
    vi.useFakeTimers();
    const watchPosition = vi.fn(() => {
      throw new Error('watch unavailable');
    });
    const getCurrentPosition = vi.fn((success) =>
      success({ coords: { latitude: -8.65, longitude: 115.21, accuracy: 30 } })
    );
    installNavigator({ userAgent: '', geolocation: { watchPosition, clearWatch: vi.fn(), getCurrentPosition } });

    await expect(requestBestPosition()).resolves.toMatchObject({ accuracy: 30 });
  });

  it('treats a throwing isAcceptable callback as not acceptable', async () => {
    vi.useFakeTimers();
    let successCb;
    const clearWatch = vi.fn();
    const watchPosition = vi.fn((success) => {
      successCb = success;
      return 19;
    });
    installNavigator({ userAgent: '', geolocation: { watchPosition, clearWatch, getCurrentPosition: vi.fn() } });

    const promise = requestBestPosition({ timeoutMs: 2000, isAcceptable: () => { throw new Error('bad'); } });
    successCb({ coords: { latitude: -8.65, longitude: 115.21, accuracy: 12 } });
    await vi.advanceTimersByTimeAsync(2000);
    await expect(promise).resolves.toMatchObject({ accuracy: 12 });
  });
});
