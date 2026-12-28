import { describe, it, expect } from 'vitest';
import {
  getEmployeeDayStatus,
  getPeriodSummary,
  getRecapPeriodDays,
  getRecapPeriodOptions,
  getRecapPeriodRange,
  getRecapPeriodStartIso,
  getTodayIso,
  getWitaParts,
  parseIsoDate,
} from './attendanceService.js';

describe('normalisasi WITA di batas tengah malam & tahun baru', () => {
  it('23:59 WITA masih tanggal yang sama; 00:00 WITA sudah tanggal berikutnya', () => {
    expect(getWitaParts(new Date('2026-12-27T15:59:59Z'))).toEqual({
      year: 2026,
      month: 12,
      day: 27,
      hour: 23,
      minute: 59,
    });
    expect(getWitaParts(new Date('2026-12-27T16:00:00Z'))).toEqual({
      year: 2026,
      month: 12,
      day: 28,
      hour: 0,
      minute: 0,
    });
    expect(getWitaParts(new Date('2026-12-31T16:30:00Z'))).toEqual({
      year: 2027,
      month: 1,
      day: 1,
      hour: 0,
      minute: 30,
    });
  });

  it('00:05 WITA tanggal 28 tidak terbaca sebagai tanggal 27 UTC', () => {
    const parts = getWitaParts(new Date('2026-12-27T16:05:00Z'));
    expect(`${parts.year}-${parts.month}-${parts.day}`).toBe('2026-12-28');
    expect(parts.hour).toBe(0);
    expect(parts.minute).toBe(5);
  });

  it('getTodayIso selalu berformat YYYY-MM-DD sesuai tanggal WITA saat ini', () => {
    const today = getTodayIso();
    expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const parts = getWitaParts(new Date());
    expect(today).toBe(
      `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`
    );
  });

  it('parseIsoDate menolak tanggal kalender yang tidak ada', () => {
    expect(Number.isNaN(parseIsoDate('2026-02-30').getTime())).toBe(true);
    expect(Number.isNaN(parseIsoDate('2026-13-01').getTime())).toBe(true);
    expect(parseIsoDate('2026-12-28').getDate()).toBe(28);
  });
});

describe('periode rekap 28–27 pada go-live 28 Desember 2026', () => {
  it('27 Des masih periode 28 Nov–27 Des; 28 Des mulai periode 28 Des–27 Jan', () => {
    expect(getRecapPeriodStartIso('2026-12-27')).toBe('2026-11-28');
    expect(getRecapPeriodRange('2026-12-27')).toEqual({
      startIso: '2026-11-28',
      endIso: '2026-12-27',
    });
    expect(getRecapPeriodStartIso('2026-12-28')).toBe('2026-12-28');
    expect(getRecapPeriodRange('2026-12-28')).toEqual({
      startIso: '2026-12-28',
      endIso: '2027-01-27',
    });
  });

  it('jumlah hari periode tepat (30 hari dan 31 hari, termasuk Februari)', () => {
    expect(getRecapPeriodDays('2026-11-28')).toHaveLength(30);
    expect(getRecapPeriodDays('2026-12-28')).toHaveLength(31);
    const feb = getRecapPeriodRange('2027-01-28');
    expect(feb).toEqual({ startIso: '2027-01-28', endIso: '2027-02-27' });
    expect(getRecapPeriodDays('2027-01-28')).toHaveLength(31);
    expect(getRecapPeriodDays('2027-02-28')).toHaveLength(28);
  });

  it('opsi periode menandai periode aktif dan tidak memuat periode sebelum Nov 2026', () => {
    const options = getRecapPeriodOptions('2026-12-22', 5, 1);
    const current = options.find((option) => option.isCurrent);
    expect(current).toMatchObject({
      value: '2026-11-28',
      startIso: '2026-11-28',
      endIso: '2026-12-27',
    });
    expect(options.some((option) => option.startIso < '2026-11-28' && !option.isCurrent)).toBe(
      false
    );
    expect(options.find((option) => option.value === '2026-12-28')).toBeTruthy();
  });

  it('ringkasan periode karyawan menghitung hadir, terlambat, cuti, dan OFF dengan benar', () => {
    const employee = {
      id: 'emp-1',
      name: 'Sari',
      leaveQuota: 12,
      usedLeave: 2,
      offWeekdays: [0],
    };
    const records = [
      { id: 'r1', employeeId: 'emp-1', date: '2026-12-28', status: 'Hadir', shiftId: 'pagi', shiftLabel: 'Pagi' },
      { id: 'r2', employeeId: 'emp-1', date: '2026-12-29', status: 'Terlambat', checkInTime: '08:45' },
      { id: 'r3', employeeId: 'emp-1', date: '2026-12-30', status: 'OFF' },
    ];
    const requests = [
      {
        id: 'q1',
        employeeId: 'emp-1',
        type: 'Cuti',
        status: 'Disetujui',
        startDate: '2026-12-31',
        endDate: '2026-12-31',
      },
    ];
    const summary = getPeriodSummary(
      employee,
      '2026-12-28',
      requests,
      records,
      '2026-12-28'
    );
    expect(summary.presentDays).toBe(2);
    expect(summary.offDays).toBeGreaterThanOrEqual(1);
    expect(summary.approvedLeaveDays).toBe(1);
    expect(summary.remainingLeave).toBe(10);
    expect(summary.calendarDays[0].status).toMatchObject({ code: 'present', label: 'Pagi' });
    expect(summary.calendarDays[1].status).toMatchObject({ code: 'late', label: 'Terlambat' });
    expect(summary.calendarDays[2].status).toMatchObject({ code: 'off', label: 'OFF' });
    expect(summary.calendarDays[3].status).toMatchObject({ code: 'leave', label: 'Cuti' });
  });

  it('status sehari: record Terlambat manual tanpa check-in tetap terbaca late; OFF/absen/not-yet aman', () => {
    const employee = { id: 'emp-1', offWeekdays: [0] };
    expect(
      getEmployeeDayStatus(
        employee,
        '2026-12-28',
        [],
        [{ employeeId: 'emp-1', date: '2026-12-28', status: 'Terlambat' }],
        undefined,
        '2026-12-28'
      )
    ).toMatchObject({ code: 'late', label: 'Terlambat' });
    expect(
      getEmployeeDayStatus(employee, '2026-12-28', [], [], undefined, '2026-12-29')
    ).toMatchObject({ code: 'not-yet', label: 'Belum Dicatat' });
    expect(
      getEmployeeDayStatus(employee, '2026-12-28', [], [], undefined, '2026-12-28')
    ).toMatchObject({ code: 'not-yet', label: 'Belum' });
  });
});
