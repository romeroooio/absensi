import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  calculateWorkTenure,
  countDurationDays,
  formatShortDateId,
  formatWorkTenure,
  getDateRange,
  getEmployeeDayStatus,
  getInitials,
  getPeriodSummary,
  getPresentShiftLabel,
  getRecapPeriodDays,
  getRecapPeriodOptions,
  getRecapPeriodRange,
  getRecapPeriodStartIso,
  getTodayIso,
  getWitaParts,
  parseIsoDate,
} from './attendanceService.js';

afterEach(() => {
  vi.useRealTimers();
});

describe('getWitaParts', () => {
  it('converts 2026-12-19T16:05:00Z to WITA day 20 hour 0 minute 5', () => {
    const parts = getWitaParts(new Date('2026-12-19T16:05:00Z'));
    expect(parts.year).toBe(2026);
    expect(parts.month).toBe(12);
    expect(parts.day).toBe(20);
    expect(parts.hour).toBe(0);
    expect(parts.minute).toBe(5);
  });

  it('converts 2026-12-19T17:30:00Z to WITA day 20 hour 1 minute 30', () => {
    const parts = getWitaParts(new Date('2026-12-19T17:30:00Z'));
    expect(parts.year).toBe(2026);
    expect(parts.month).toBe(12);
    expect(parts.day).toBe(20);
    expect(parts.hour).toBe(1);
    expect(parts.minute).toBe(30);
  });

  it('handles midnight exactly and the last minute of the WITA day', () => {
    expect(getWitaParts(new Date('2026-12-19T16:00:00Z'))).toMatchObject({
      day: 20,
      hour: 0,
      minute: 0,
    });
    expect(getWitaParts(new Date('2026-12-19T15:59:00Z'))).toMatchObject({
      day: 19,
      hour: 23,
      minute: 59,
    });
  });

  it('rolls the date at WITA midnight across month/year boundaries', () => {
    expect(getWitaParts(new Date('2026-12-31T16:00:00Z'))).toMatchObject({
      year: 2027,
      month: 1,
      day: 1,
      hour: 0,
      minute: 0,
    });
  });
});

describe('parseIsoDate', () => {
  it('parses a plain ISO date using local calendar getters', () => {
    const date = parseIsoDate('2026-12-19');
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(11);
    expect(date.getDate()).toBe(19);
  });

  it('slices a full ISO timestamp down to the same calendar date', () => {
    const date = parseIsoDate('2026-12-19T10:24:00.000Z');
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(11);
    expect(date.getDate()).toBe(19);
  });

  it('returns an invalid date for malformed input', () => {
    expect(Number.isNaN(parseIsoDate('19-12-2026').getTime())).toBe(true);
    expect(Number.isNaN(parseIsoDate(null).getTime())).toBe(true);
    expect(Number.isNaN(parseIsoDate('').getTime())).toBe(true);
  });
});

describe('recap period helpers', () => {
  it('getRecapPeriodRange returns 2026-11-28 through 2026-12-27 for 2026-12-19', () => {
    expect(getRecapPeriodRange('2026-12-19')).toEqual({
      startIso: '2026-11-28',
      endIso: '2026-12-27',
    });
  });

  it('getRecapPeriodStartIso maps the 27th to the previous 28th', () => {
    expect(getRecapPeriodStartIso('2026-12-27')).toBe('2026-11-28');
  });

  it('getRecapPeriodStartIso maps the 28th to itself', () => {
    expect(getRecapPeriodStartIso('2026-12-28')).toBe('2026-12-28');
  });

  it('handles year boundaries and February correctly', () => {
    expect(getRecapPeriodRange('2026-12-28')).toEqual({
      startIso: '2026-12-28',
      endIso: '2027-01-27',
    });
    expect(getRecapPeriodRange('2027-01-01')).toEqual({
      startIso: '2026-12-28',
      endIso: '2027-01-27',
    });
    expect(getRecapPeriodRange('2026-03-01')).toEqual({
      startIso: '2026-02-28',
      endIso: '2026-03-27',
    });
    expect(getRecapPeriodRange('2026-03-27')).toEqual({
      startIso: '2026-02-28',
      endIso: '2026-03-27',
    });
  });

  it('getRecapPeriodDays returns the exact number of days in the 28-27 period', () => {
    const decemberPeriod = getRecapPeriodDays('2026-12-19');
    expect(decemberPeriod).toHaveLength(30);
    expect(decemberPeriod[0]).toMatchObject({ iso: '2026-11-28' });
    expect(decemberPeriod[decemberPeriod.length - 1]).toMatchObject({ iso: '2026-12-27' });

    const newYearPeriod = getRecapPeriodDays('2027-01-01');
    expect(newYearPeriod).toHaveLength(31);
    expect(newYearPeriod[0].iso).toBe('2026-12-28');
    expect(newYearPeriod[newYearPeriod.length - 1].iso).toBe('2027-01-27');

    const februaryPeriod = getRecapPeriodDays('2026-03-27');
    expect(februaryPeriod).toHaveLength(28);
  });

  it('getRecapPeriodOptions honors min start and marks the current period', () => {
    const options = getRecapPeriodOptions('2026-12-19', 2, 1, '2026-11-28');
    expect(options.map((option) => option.startIso)).toEqual(['2026-11-28', '2026-12-28']);
    expect(options[0].isCurrent).toBe(true);
    expect(options[0].endIso).toBe('2026-12-27');
    expect(options[1].label).toContain('2027');
  });

  it('getDateRange and formatShortDateId produce Indonesian labels', () => {
    const range = getDateRange('2026-12-30', 4);
    expect(range.map((day) => day.iso)).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
    expect(range[0].weekdayShort.length).toBeGreaterThan(0);
    expect(formatShortDateId('2026-12-19')).toContain('Des');
  });
});

describe('getTodayIso', () => {
  it('matches YYYY-MM-DD and equals the current WITA calendar date', () => {
    const witaIso = (date) => {
      const parts = getWitaParts(date);
      return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
    };
    const before = witaIso(new Date());
    const iso = getTodayIso();
    const after = witaIso(new Date());

    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Tolerate a midnight rollover between the two surrounding reads.
    expect([before, after]).toContain(iso);
  });

  it('uses the WITA date at UTC evening and UTC morning', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T15:59:00Z'));
    expect(getTodayIso()).toBe('2026-12-19');
    vi.setSystemTime(new Date('2026-12-19T16:05:00Z'));
    expect(getTodayIso()).toBe('2026-12-20');
    vi.setSystemTime(new Date('2026-12-31T16:00:00Z'));
    expect(getTodayIso()).toBe('2027-01-01');
  });
});

describe('getPresentShiftLabel', () => {
  it('maps shift codes and labels to friendly Indonesian names', () => {
    expect(getPresentShiftLabel({ shiftId: 'pagi' })).toBe('Pagi');
    expect(getPresentShiftLabel({ shiftId: 'mid' })).toBe('Mid');
    expect(getPresentShiftLabel({ shiftId: 'sore' })).toBe('Sore');
    expect(getPresentShiftLabel({ shiftId: 'pagi-sore' })).toBe('Pagi dan Sore');
    expect(getPresentShiftLabel({ shiftLabel: 'Pagi dan Sore (08.00–22.00)' })).toBe(
      'Pagi dan Sore'
    );
    expect(getPresentShiftLabel({ shiftLabel: 'Shift Sore' })).toBe('Sore');
    expect(getPresentShiftLabel({ shiftLabel: 'Mid (10.00–18.00)' })).toBe('Mid');
    expect(getPresentShiftLabel({})).toBe('Hadir');
    expect(getPresentShiftLabel(null)).toBe('Hadir');
  });
});

describe('getEmployeeDayStatus', () => {
  const employee = { id: 'emp-1', offWeekdays: [0] };

  it('prioritizes attendance records and maps all supported statuses', () => {
    const base = {
      id: 'att-1',
      employeeId: 'emp-1',
      date: '2026-12-19',
      checkInTime: '08:00',
    };
    const cases = [
      [{ ...base, status: 'Hadir', shiftId: 'pagi' }, 'present', 'Pagi'],
      [{ ...base, status: 'Terlambat' }, 'late', 'Terlambat'],
      [{ ...base, status: 'Sakit', time: '08:00' }, 'sick', 'Sakit'],
      [{ ...base, status: 'Izin' }, 'leave', 'Izin'],
      [{ ...base, status: 'Cuti' }, 'leave', 'Cuti'],
      [{ ...base, status: 'Tidak Hadir' }, 'absent', 'Tidak Hadir'],
      [{ ...base, status: 'OFF' }, 'off', 'OFF'],
    ];
    for (const [record, code, label] of cases) {
      const status = getEmployeeDayStatus(
        employee,
        '2026-12-19',
        [],
        [record],
        undefined,
        '2026-12-20'
      );
      expect(status).toMatchObject({ code, label });
    }
  });

  it('falls back to approved, pending, off weekday, then date-relative status', () => {
    const approved = getEmployeeDayStatus(
      employee,
      '2026-12-21',
      [
        {
          employeeId: 'emp-1',
          status: 'Disetujui',
          type: 'Cuti',
          startDate: '2026-12-21',
          endDate: '2026-12-22',
        },
      ],
      [],
      undefined,
      '2026-12-20'
    );
    expect(approved).toMatchObject({ code: 'leave', label: 'Cuti', detail: 'Disetujui' });

    const approvedSick = getEmployeeDayStatus(
      employee,
      '2026-12-21',
      [
        {
          employeeId: 'emp-1',
          status: 'Disetujui',
          type: 'Izin Sakit',
          startDate: '2026-12-21',
          endDate: '2026-12-21',
        },
      ],
      [],
      undefined,
      '2026-12-20'
    );
    expect(approvedSick).toMatchObject({ code: 'sick', label: 'Sakit' });

    const pending = getEmployeeDayStatus(
      employee,
      '2026-12-21',
      [
        {
          employeeId: 'emp-1',
          status: 'Menunggu',
          type: 'Cuti',
          startDate: '2026-12-21',
          endDate: '2026-12-21',
        },
      ],
      [],
      undefined,
      '2026-12-20'
    );
    expect(pending).toMatchObject({ code: 'pending', label: 'Cuti', detail: 'Menunggu' });

    const rejected = getEmployeeDayStatus(
      employee,
      '2026-12-21',
      [
        {
          employeeId: 'emp-1',
          status: 'Ditolak',
          type: 'Cuti',
          startDate: '2026-12-21',
          endDate: '2026-12-21',
        },
      ],
      [],
      undefined,
      '2026-12-20'
    );
    expect(rejected.code).toBe('not-yet');

    const offDay = getEmployeeDayStatus(
      { id: 'emp-1', offWeekdays: [6] },
      '2026-12-19',
      [],
      [],
      undefined,
      '2026-12-20'
    );
    expect(offDay).toMatchObject({ code: 'off', label: 'OFF', detail: 'Libur' });

    const today = getEmployeeDayStatus(employee, '2026-12-21', [], [], undefined, '2026-12-21');
    expect(today).toMatchObject({ code: 'not-yet', label: 'Belum' });

    const past = getEmployeeDayStatus(employee, '2026-12-18', [], [], undefined, '2026-12-20');
    expect(past).toMatchObject({ code: 'not-yet', label: 'Belum Dicatat' });

    const future = getEmployeeDayStatus(employee, '2026-12-22', [], [], undefined, '2026-12-20');
    expect(future).toMatchObject({ code: 'not-yet', label: 'Terjadwal' });
  });

  it('attendance record wins over approved leave (current documented behavior)', () => {
    const status = getEmployeeDayStatus(
      employee,
      '2026-12-21',
      [
        {
          employeeId: 'emp-1',
          status: 'Disetujui',
          type: 'Cuti',
          startDate: '2026-12-21',
          endDate: '2026-12-21',
        },
      ],
      [{ employeeId: 'emp-1', date: '2026-12-21', status: 'Hadir', shiftId: 'pagi' }],
      undefined,
      '2026-12-20'
    );
    expect(status.code).toBe('present');
  });

  it('uses immutable array indexes safely and keeps the first duplicate record', () => {
    const records = [
      { employeeId: 'emp-1', date: '2026-12-21', status: 'Hadir', shiftId: 'pagi' },
      { employeeId: 'emp-1', date: '2026-12-21', status: 'Terlambat' },
      { employeeId: 'emp-2', date: '2026-12-21', status: 'Cuti' },
    ];
    const requests = [
      {
        employeeId: 'emp-1',
        status: 'Disetujui',
        type: 'Cuti',
        startDate: '2026-12-22',
        endDate: '2026-12-23',
      },
    ];
    const first = getEmployeeDayStatus(employee, '2026-12-21', requests, records, undefined, '2026-12-20');
    expect(first.label).toBe('Pagi');

    // Array baru (immutable update ala React) memakai indeks baru.
    const updatedRecords = [
      { employeeId: 'emp-1', date: '2026-12-21', status: 'Terlambat' },
    ];
    expect(
      getEmployeeDayStatus(employee, '2026-12-21', requests, updatedRecords, undefined, '2026-12-20')
        .code
    ).toBe('late');
    expect(
      getEmployeeDayStatus(employee, '2026-12-22', requests, updatedRecords, undefined, '2026-12-20')
        .code
    ).toBe('leave');

    // Array di-mutasi in-place dengan panjang berbeda tetap dihitung ulang.
    updatedRecords.push({ employeeId: 'emp-1', date: '2026-12-24', status: 'Sakit' });
    expect(
      getEmployeeDayStatus(employee, '2026-12-24', requests, updatedRecords, undefined, '2026-12-20')
        .code
    ).toBe('sick');

    // Mengganti elemen pertama tanpa mengubah panjang juga membatalkan cache.
    updatedRecords[0] = { employeeId: 'emp-1', date: '2026-12-21', status: 'Hadir', shiftId: 'sore' };
    expect(
      getEmployeeDayStatus(employee, '2026-12-21', requests, updatedRecords, undefined, '2026-12-20')
        .label
    ).toBe('Sore');
  });
});

describe('getPeriodSummary', () => {
  const employee = {
    id: 'emp-1',
    name: 'Made Wirawan',
    leaveQuota: 12,
    usedLeave: 3,
    offWeekdays: [],
  };

  it('summarizes present, leave, off days and calendar metadata for a 28-27 period', () => {
    const requests = [
      {
        employeeId: 'emp-1',
        status: 'Disetujui',
        type: 'Cuti',
        startDate: '2026-12-29',
        endDate: '2026-12-30',
      },
      {
        employeeId: 'emp-1',
        status: 'Disetujui',
        type: 'Izin Sakit',
        startDate: '2027-01-02',
        endDate: '2027-01-02',
      },
      {
        employeeId: 'emp-1',
        status: 'Menunggu',
        type: 'Cuti',
        startDate: '2027-01-05',
        endDate: '2027-01-05',
      },
      {
        employeeId: 'emp-1',
        status: 'Ditolak',
        type: 'Cuti',
        startDate: '2027-01-06',
        endDate: '2027-01-06',
      },
      {
        employeeId: 'emp-2',
        status: 'Disetujui',
        type: 'Cuti',
        startDate: '2026-12-28',
        endDate: '2026-12-28',
      },
    ];
    const attendanceRecords = [
      { employeeId: 'emp-1', date: '2026-12-28', status: 'Hadir', shiftId: 'pagi' },
      { employeeId: 'emp-1', date: '2026-12-31', status: 'Terlambat' },
      { employeeId: 'emp-1', date: '2027-01-01', status: 'OFF' },
      { employeeId: 'emp-1', date: '2027-01-03', status: 'Sakit' },
      { employeeId: 'emp-2', date: '2026-12-28', status: 'Hadir' },
    ];

    const summary = getPeriodSummary(
      employee,
      '2026-12-28',
      requests,
      attendanceRecords,
      '2027-01-10'
    );

    expect(summary.presentDays).toBe(2);
    expect(summary.offDays).toBe(1);
    expect(summary.approvedLeaveDays).toBe(2);
    expect(summary.remainingLeave).toBe(9);
    expect(summary.calendarDays).toHaveLength(31);
    expect(summary.calendarDays[0]).toMatchObject({ iso: '2026-12-28', day: 28 });
    expect(summary.calendarDays[30]).toMatchObject({ iso: '2027-01-27', day: 27 });
    expect(summary.calendarDays[0].status.label).toBe('Pagi');
    expect(summary.calendarDays[1].status).toMatchObject({ code: 'leave', label: 'Cuti' });
    expect(summary.calendarDays[5].status).toMatchObject({ code: 'sick', label: 'Sakit' });
    expect(summary.calendarDays[8].status).toMatchObject({ code: 'pending', label: 'Cuti' });
    expect(summary.firstWeekday).toBeGreaterThanOrEqual(0);
    expect(summary.firstWeekday).toBeLessThanOrEqual(6);
  });

  it('handles missing employee quota fields safely', () => {
    const summary = getPeriodSummary(
      { id: 'emp-x', offWeekdays: [] },
      '2026-12-28',
      [],
      [],
      '2027-01-10'
    );
    expect(summary.presentDays).toBe(0);
    expect(summary.remainingLeave).toBe(0);
    expect(summary.calendarDays).toHaveLength(31);
  });
});

describe('countDurationDays, getInitials, tenure', () => {
  it('counts inclusive duration days across month and year boundaries', () => {
    expect(countDurationDays('2026-12-19', '2026-12-19')).toBe(1);
    expect(countDurationDays('2026-12-30', '2027-01-02')).toBe(4);
    expect(countDurationDays('2026-02-28', '2026-03-01')).toBe(2);
  });

  it('builds initials from names', () => {
    expect(getInitials('')).toBe('KR');
    expect(getInitials('   ')).toBe('KR');
    expect(getInitials('Budi')).toBe('BU');
    expect(getInitials('Budi Santoso')).toBe('BS');
    expect(getInitials('Made  Putra  Wirawan')).toBe('MW');
  });

  it('calculates tenure and rejects invalid or future dates', () => {
    expect(calculateWorkTenure('2020-01-15', '2026-12-22')).toMatchObject({
      years: 6,
      months: 11,
      days: 7,
    });
    expect(formatWorkTenure('2020-01-15', '2026-12-22')).toBe('6 Tahun, 11 Bulan, 7 Hari');
    expect(calculateWorkTenure('2026-12-22', '2026-12-22')).toMatchObject({
      years: 0,
      months: 0,
      days: 0,
    });
    expect(calculateWorkTenure('2027-01-01', '2026-12-22')).toBeNull();
    expect(calculateWorkTenure('', '2026-12-22')).toBeNull();
    expect(calculateWorkTenure('2026-02-30', '2026-12-22')).toBeNull();
    expect(formatWorkTenure(null)).toBe('');
  });

  it('normalizes ISO timestamp suffixes and surrounding whitespace in tenure calculation', () => {
    expect(calculateWorkTenure('2024-05-15T00:00:00.000Z', '2026-12-27')).toMatchObject({
      years: 2,
      months: 7,
      days: 12,
    });
    expect(formatWorkTenure(' 2024-05-15 ', '2026-12-27')).toBe('2 Tahun, 7 Bulan, 12 Hari');
    expect(calculateWorkTenure('2024-05-15abc', '2026-12-27')).toBeNull();
  });
});
