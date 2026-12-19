import { describe, it, expect } from 'vitest';
import {
  calculateDistanceMeters,
  evaluateOfficeGeofence,
  GPS_FRESHNESS_TTL_MS,
} from './geoUtils.js';

const OFFICE = {
  name: 'Tanah Lot 1',
  latitude: -8.65,
  longitude: 115.21,
  radiusMeters: 75,
};

describe('calculateDistanceMeters', () => {
  it('measures roughly 111 m for a 0.001 degree latitude offset', () => {
    const distance = calculateDistanceMeters(-8.65, 115.21, -8.649, 115.21);
    expect(distance).toBeCloseTo(111, 0);
    expect(distance).toBeGreaterThan(110);
    expect(distance).toBeLessThan(113);
  });
});

describe('GPS_FRESHNESS_TTL_MS', () => {
  it('is 60000 ms', () => {
    expect(GPS_FRESHNESS_TTL_MS).toBe(60000);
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

  it('rejects accuracy of 151 m as accuracy_too_low', () => {
    const result = evaluateOfficeGeofence(OFFICE, {
      latitude: -8.65,
      longitude: 115.21,
      accuracy: 151,
    });
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('accuracy_too_low');
  });

  it('rejects accuracy of 200 m as accuracy_too_low', () => {
    const result = evaluateOfficeGeofence(OFFICE, {
      latitude: -8.65,
      longitude: 115.21,
      accuracy: 200,
    });
    expect(result.allowed).toBe(false);
    expect(result.reason).toBe('accuracy_too_low');
  });

  it('allows a fix at the office coordinates with 50 m accuracy', () => {
    const result = evaluateOfficeGeofence(OFFICE, {
      latitude: -8.65,
      longitude: 115.21,
      accuracy: 50,
    });
    expect(result.required).toBe(true);
    expect(result.allowed).toBe(true);
    expect(result.distanceMeters).toBeLessThanOrEqual(OFFICE.radiusMeters);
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
  });
});
