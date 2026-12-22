import { describe, it, expect } from 'vitest';
import {
  MAX_GPS_ACCURACY_METERS,
  calculateDistanceMeters,
  evaluateOfficeGeofence,
  formatDistanceMeters,
  hasOfficeGeofence,
  isGeofenceFixFinal,
} from './geoUtils.js';

const CENTER = { latitude: -8.6505, longitude: 115.2165, accuracy: 10 };
const METERS_PER_DEG_LAT = 111194.926644;

function pointNorthOfCenter(meters) {
  return {
    latitude: CENTER.latitude + meters / METERS_PER_DEG_LAT,
    longitude: CENTER.longitude,
    accuracy: 10,
  };
}

function officeWithRadius(radiusMeters) {
  return { name: 'Uji', ...CENTER, radiusMeters };
}

describe('batas radius kecil 15 m vs 30–40 m', () => {
  it('radius 15 m: 12 m diterima, 18 m ditolak', () => {
    const office = officeWithRadius(15);
    expect(evaluateOfficeGeofence(office, pointNorthOfCenter(12)).allowed).toBe(true);
    expect(evaluateOfficeGeofence(office, pointNorthOfCenter(18))).toMatchObject({
      allowed: false,
      reason: 'outside_radius',
    });
  });

  it('radius 30–40 m: 29,5 m diizinkan pada radius 30; 40 m ditolak pada radius 30 tapi diterima pada radius 40', () => {
    const point30 = pointNorthOfCenter(29.5);
    const point40 = pointNorthOfCenter(39.5);
    expect(evaluateOfficeGeofence(officeWithRadius(30), point30).allowed).toBe(true);
    expect(evaluateOfficeGeofence(officeWithRadius(30), pointNorthOfCenter(40)).allowed).toBe(false);
    expect(evaluateOfficeGeofence(officeWithRadius(40), point30).allowed).toBe(true);
    expect(evaluateOfficeGeofence(officeWithRadius(40), point40).allowed).toBe(true);
  });

  it('titik 1.5 m di luar radius 15 m tetap ditolak (tidak ada toleransi tersembunyi)', () => {
    const office = officeWithRadius(45);
    const justOutside = pointNorthOfCenter(46.5);
    const distance = calculateDistanceMeters(
      justOutside.latitude,
      justOutside.longitude,
      office.latitude,
      office.longitude
    );
    expect(distance).toBeGreaterThan(45);
    expect(evaluateOfficeGeofence(office, justOutside).allowed).toBe(false);
  });
});

describe('akurasi GPS & batas 150 m', () => {
  it('akurasi 51–150 m masih diterima bila jarak di dalam radius, >150 m ditolak', () => {
    const office = officeWithRadius(75);
    for (const accuracy of [51, 75, 100, MAX_GPS_ACCURACY_METERS]) {
      const result = evaluateOfficeGeofence(office, { ...pointNorthOfCenter(5), accuracy });
      expect(result.allowed, `accuracy ${accuracy}`).toBe(true);
      expect(result.accuracyMeters).toBe(accuracy);
    }
    const tooLow = evaluateOfficeGeofence(office, {
      ...pointNorthOfCenter(5),
      accuracy: MAX_GPS_ACCURACY_METERS + 1,
    });
    expect(tooLow.allowed).toBe(false);
    expect(tooLow.reason).toBe('accuracy_too_low');
  });

  it('akurasi string angka valid tetap diproses; string kosong/negatif ditolak', () => {
    const office = officeWithRadius(75);
    expect(evaluateOfficeGeofence(office, { ...pointNorthOfCenter(5), accuracy: '50' }).allowed).toBe(
      true
    );
    expect(evaluateOfficeGeofence(office, { ...pointNorthOfCenter(5), accuracy: '' }).reason).toBe(
      'accuracy_too_low'
    );
    expect(evaluateOfficeGeofence(office, { ...pointNorthOfCenter(5), accuracy: '0' }).reason).toBe(
      'accuracy_too_low'
    );
  });

  it('radius 0 / negatif / NaN tidak mengaktifkan geofence', () => {
    for (const radiusMeters of [0, -1, NaN, 'abc', null]) {
      expect(hasOfficeGeofence({ ...CENTER, radiusMeters })).toBe(false);
    }
  });
});

describe('Haversine & klasifikasi akhir pembacaan', () => {
  it('simetris dan tetap finite untuk titik antipodal / kutub', () => {
    const a = { lat: -8.65, lng: 115.21 };
    const b = { lat: -8.641, lng: 115.22 };
    expect(calculateDistanceMeters(a.lat, a.lng, b.lat, b.lng)).toBeCloseTo(
      calculateDistanceMeters(b.lat, b.lng, a.lat, a.lng),
      6
    );
    expect(Number.isFinite(calculateDistanceMeters(90, 0, -90, 0))).toBe(true);
    expect(calculateDistanceMeters(0, 0, 0, 180)).toBeCloseTo(20015086, -2);
  });

  it('isGeofenceFixFinal: luar radius dengan margin akurasi jelas berhenti, ambigu menunggu', () => {
    const office = officeWithRadius(30);
    expect(isGeofenceFixFinal(office, { ...pointNorthOfCenter(10), accuracy: 15 })).toBe(true);
    expect(isGeofenceFixFinal(office, { ...pointNorthOfCenter(45), accuracy: 10 })).toBe(true);
    expect(isGeofenceFixFinal(office, { ...pointNorthOfCenter(35), accuracy: 10 })).toBe(false);
    expect(isGeofenceFixFinal(office, { ...pointNorthOfCenter(35), accuracy: 20 })).toBe(false);
    expect(isGeofenceFixFinal(office, { ...pointNorthOfCenter(10), accuracy: 151 })).toBe(false);
  });

  it('formatDistanceMeters memakai koma desimal Indonesia', () => {
    expect(formatDistanceMeters(1000)).toBe('1,00 km');
    expect(formatDistanceMeters(999.4)).toBe('999 m');
    expect(formatDistanceMeters(-1)).toBe('-1 m');
  });
});
