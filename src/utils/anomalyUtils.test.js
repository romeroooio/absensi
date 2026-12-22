import { describe, it, expect } from 'vitest';
import {
  formatMeters,
  getAnomalyInfo,
  getRecordAnomalyCodes,
  getRecordSeverity,
  summarizeAnomalies,
} from './anomalyUtils.js';

const TODAY = '2026-12-20';

function makeRecord(overrides = {}) {
  return {
    id: 'rec-1',
    employeeId: 'emp-1',
    employeeName: 'Made Wirawan',
    date: '2026-12-19',
    time: '08:00',
    checkInTime: '08:00',
    checkOutTime: '16:00',
    office: 'Tanah Lot 1',
    status: 'Hadir',
    source: 'qr-absen',
    fraudFlags: [],
    ...overrides,
  };
}

describe('getAnomalyInfo', () => {
  it('maps shared-device flag to a high-severity plain Indonesian explanation', () => {
    const info = getAnomalyInfo('SHARED_DEVICE_SAME_DAY');
    expect(info.severity).toBe('high');
    expect(info.label).toContain('Perangkat Sama');
    expect(info.label).not.toContain('SHARED_DEVICE');
    expect(info.guidance.length).toBeGreaterThan(0);
  });

  it('maps identical-coords flag to a medium-severity fake-GPS explanation', () => {
    const info = getAnomalyInfo('IDENTICAL_COORDS');
    expect(info.severity).toBe('medium');
    expect(info.label).toContain('Koordinat Check-in');
    expect(info.label).not.toContain('IDENTICAL_COORDS');
  });

  it('maps no-GPS flag to an info-severity explanation', () => {
    const info = getAnomalyInfo('NO_GPS_VERIFICATION');
    expect(info.severity).toBe('info');
    expect(info.label).toContain('Tanpa GPS');
  });

  it('maps the client-derived missing-checkout flag', () => {
    const info = getAnomalyInfo('MISSING_CHECKOUT');
    expect(info.severity).toBe('medium');
    expect(info.label).toContain('Lupa Check-out');
  });

  it('returns null for unknown flag codes instead of throwing', () => {
    expect(getAnomalyInfo('SOME_FUTURE_FLAG')).toBeNull();
    expect(getAnomalyInfo(null)).toBeNull();
    expect(getAnomalyInfo(undefined)).toBeNull();
  });
});

describe('getRecordAnomalyCodes', () => {
  it('returns server flags deduplicated in canonical order, dropping unknowns', () => {
    const record = makeRecord({
      fraudFlags: ['NO_GPS_VERIFICATION', 'SHARED_DEVICE_SAME_DAY', 'SHARED_DEVICE_SAME_DAY', 'UNKNOWN_X'],
    });
    expect(getRecordAnomalyCodes(record, TODAY)).toEqual([
      'SHARED_DEVICE_SAME_DAY',
      'NO_GPS_VERIFICATION',
    ]);
  });

  it('is safe for historical records with null or missing fraudFlags', () => {
    expect(getRecordAnomalyCodes(makeRecord({ fraudFlags: null }), TODAY)).toEqual([]);
    const legacy = makeRecord();
    delete legacy.fraudFlags;
    expect(getRecordAnomalyCodes(legacy, TODAY)).toEqual([]);
    expect(getRecordAnomalyCodes(null, TODAY)).toEqual([]);
    expect(getRecordAnomalyCodes(undefined, TODAY)).toEqual([]);
  });

  it('derives MISSING_CHECKOUT only for past dates with check-in and no check-out', () => {
    const past = makeRecord({ date: '2026-12-19', checkOutTime: null, checkInTime: '08:00' });
    expect(getRecordAnomalyCodes(past, TODAY)).toEqual(['MISSING_CHECKOUT']);

    const pastLegacyQr = makeRecord({
      source: 'qr',
      date: '2026-12-19',
      checkOutTime: null,
      checkInTime: '08:00',
    });
    expect(getRecordAnomalyCodes(pastLegacyQr, TODAY)).toEqual(['MISSING_CHECKOUT']);

    const today = makeRecord({ date: TODAY, checkOutTime: null, checkInTime: '08:00' });
    expect(getRecordAnomalyCodes(today, TODAY)).toEqual([]);

    const future = makeRecord({ date: '2026-12-21', checkOutTime: null, checkInTime: '08:00' });
    expect(getRecordAnomalyCodes(future, TODAY)).toEqual([]);

    const noCheckIn = makeRecord({ date: '2026-12-19', checkOutTime: null, checkInTime: null, time: '' });
    expect(getRecordAnomalyCodes(noCheckIn, TODAY)).toEqual([]);

    const checkedOut = makeRecord({ date: '2026-12-19', checkOutTime: '16:00' });
    expect(getRecordAnomalyCodes(checkedOut, TODAY)).toEqual([]);
  });

  it('does not derive MISSING_CHECKOUT for manual HR records or non-attendance statuses', () => {
    for (const status of ['Hadir', 'Terlambat']) {
      const manualRecord = makeRecord({
        source: 'manual',
        status,
        date: '2026-12-19',
        checkInTime: '08:00',
        checkOutTime: null,
      });
      expect(getRecordAnomalyCodes(manualRecord, TODAY)).toEqual([]);
    }

    for (const status of ['Izin', 'Sakit', 'Cuti', 'Tidak Hadir', 'OFF']) {
      const nonAttendance = makeRecord({
        source: 'qr-absen',
        status,
        date: '2026-12-19',
        checkInTime: '08:00',
        checkOutTime: null,
      });
      expect(getRecordAnomalyCodes(nonAttendance, TODAY)).toEqual([]);
    }
  });

  it('handles snake_case telemetry fields, time fallback, and timestamp dates', () => {
    const legacyShape = {
      id: 'rec-legacy',
      employeeId: 'emp-1',
      status: 'Hadir',
      source: 'qr-absen',
      date: '2026-12-19T08:00:00.000Z',
      time: '08:00',
      check_out_time: null,
      fraudFlags: [],
    };
    expect(getRecordAnomalyCodes(legacyShape, TODAY)).toEqual(['MISSING_CHECKOUT']);

    const checkedOutSnake = { ...legacyShape, check_out_time: '16:00' };
    expect(getRecordAnomalyCodes(checkedOutSnake, TODAY)).toEqual([]);

    const noCheckIn = { ...legacyShape, time: '', checkOutTime: null, check_out_time: null };
    expect(getRecordAnomalyCodes(noCheckIn, TODAY)).toEqual([]);
  });

  it('keeps server flags even when the record is malformed or has unknown status', () => {
    const record = {
      id: 'rec-x',
      date: '2026-12-19',
      status: 'StatusBaru',
      source: 'qr-absen',
      checkInTime: '08:00',
      fraudFlags: ['SHARED_DEVICE_SAME_DAY', 42, null, 'UNKNOWN_FLAG'],
    };
    expect(getRecordAnomalyCodes(record, TODAY)).toEqual([
      'SHARED_DEVICE_SAME_DAY',
      'MISSING_CHECKOUT',
    ]);
    expect(getRecordAnomalyCodes(record, '')).toEqual(['SHARED_DEVICE_SAME_DAY']);
    expect(getRecordAnomalyCodes({ ...record, fraudFlags: 'not-an-array' }, '')).toEqual([]);
  });

  it('does not derive MISSING_CHECKOUT without a reference today', () => {
    const past = makeRecord({ date: '2026-12-19', checkOutTime: null });
    expect(getRecordAnomalyCodes(past)).toEqual([]);
    expect(getRecordAnomalyCodes(past, '')).toEqual([]);
  });

  it('combines server flags with the derived flag without duplicates', () => {
    const record = makeRecord({
      date: '2026-12-18',
      checkOutTime: null,
      fraudFlags: ['MISSING_CHECKOUT', 'IDENTICAL_COORDS'],
    });
    expect(getRecordAnomalyCodes(record, TODAY)).toEqual(['IDENTICAL_COORDS', 'MISSING_CHECKOUT']);
  });
});

describe('getRecordSeverity', () => {
  it('returns the highest severity among the record anomalies', () => {
    expect(getRecordSeverity(makeRecord({ fraudFlags: ['NO_GPS_VERIFICATION'] }), TODAY)).toBe('info');
    expect(
      getRecordSeverity(makeRecord({ fraudFlags: ['NO_GPS_VERIFICATION', 'IDENTICAL_COORDS'] }), TODAY)
    ).toBe('medium');
    expect(
      getRecordSeverity(makeRecord({ fraudFlags: ['IDENTICAL_COORDS', 'SHARED_DEVICE_SAME_DAY'] }), TODAY)
    ).toBe('high');
  });

  it('returns null when the record has no anomalies', () => {
    expect(getRecordSeverity(makeRecord(), TODAY)).toBeNull();
    expect(getRecordSeverity(null, TODAY)).toBeNull();
  });
});

describe('summarizeAnomalies', () => {
  it('counts flagged records, flags, and severities while skipping clean records', () => {
    const records = [
      makeRecord({
        id: 'a',
        fraudFlags: ['SHARED_DEVICE_SAME_DAY', 'NO_GPS_VERIFICATION'],
        checkInDistanceMeters: 42,
        checkInAccuracy: 9,
      }),
      makeRecord({ id: 'b', employeeId: 'emp-2', employeeName: 'Ketut Ayu', fraudFlags: ['IDENTICAL_COORDS'] }),
      makeRecord({ id: 'c', employeeId: 'emp-3', employeeName: 'Putu Sari', date: '2026-12-18', checkOutTime: null }),
      makeRecord({ id: 'd', employeeId: 'emp-4', employeeName: 'Clean', fraudFlags: null }),
    ];

    const summary = summarizeAnomalies(records, TODAY);
    expect(summary.totalFlagged).toBe(3);
    expect(summary.countsByFlag).toEqual({
      SHARED_DEVICE_SAME_DAY: 1,
      IDENTICAL_COORDS: 1,
      NO_GPS_VERIFICATION: 1,
      MISSING_CHECKOUT: 1,
    });
    expect(summary.countsBySeverity).toEqual({ high: 1, medium: 2, info: 0 });
    expect(summary.items.map((item) => item.recordId)).toEqual(['a', 'b', 'c']);
    expect(summary.items[0]).toMatchObject({
      employeeName: 'Made Wirawan',
      date: '2026-12-19',
      officeName: 'Tanah Lot 1',
      severity: 'high',
      checkInDistanceMeters: 42,
      checkInAccuracy: 9,
    });
    expect(summary.items[0].anomalies.map((a) => a.code)).toEqual([
      'SHARED_DEVICE_SAME_DAY',
      'NO_GPS_VERIFICATION',
    ]);
    expect(summary.items[2].codes).toEqual(['MISSING_CHECKOUT']);
  });

  it('passes through check-out telemetry and safe null defaults', () => {
    const summary = summarizeAnomalies(
      [makeRecord({ fraudFlags: ['IDENTICAL_COORDS'], checkOutDistanceMeters: 15, checkOutAccuracy: 7 })],
      TODAY
    );
    expect(summary.items[0].checkOutDistanceMeters).toBe(15);
    expect(summary.items[0].checkOutAccuracy).toBe(7);
    expect(summary.items[0].checkInDistanceMeters).toBeNull();
    expect(summary.items[0].checkInAccuracy).toBeNull();
  });

  it('returns an empty summary for null or empty input', () => {
    for (const input of [null, undefined, []]) {
      const summary = summarizeAnomalies(input, TODAY);
      expect(summary.totalFlagged).toBe(0);
      expect(summary.items).toEqual([]);
      expect(summary.countsBySeverity).toEqual({ high: 0, medium: 0, info: 0 });
    }
  });
});

describe('formatMeters', () => {
  it('formats meter values for HR display', () => {
    expect(formatMeters(0)).toBe('0 m');
    expect(formatMeters(75)).toBe('75 m');
    expect(formatMeters('12')).toBe('12 m');
  });

  it('formats values at or above one kilometre in km', () => {
    const formatted = formatMeters(1500);
    expect(formatted).toContain('km');
    expect(formatted).toContain('1');
  });

  it('switches from meters to kilometers at the 1000 m boundary', () => {
    expect(formatMeters(999)).toMatch(/m$/);
    expect(formatMeters(999)).not.toContain('km');
    expect(formatMeters(1000)).toContain('km');
    expect(formatMeters(1000)).toContain('1');
  });

  it('returns null for missing or invalid values', () => {
    expect(formatMeters(null)).toBeNull();
    expect(formatMeters(undefined)).toBeNull();
    expect(formatMeters('')).toBeNull();
    expect(formatMeters(Number.NaN)).toBeNull();
    expect(formatMeters('abc')).toBeNull();
    expect(formatMeters(-5)).toBeNull();
  });
});
