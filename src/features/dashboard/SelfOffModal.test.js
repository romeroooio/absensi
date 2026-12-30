import { describe, expect, it } from 'vitest';
import { evaluateSelfOffDateState } from './SelfOffModal.jsx';

const employee = {
  id: 'emp-1',
  name: 'Sari Dewi',
  offWeekdays: [0], // Minggu
};

describe('evaluateSelfOffDateState', () => {
  it('returns invalid for empty or malformed dates', () => {
    expect(evaluateSelfOffDateState({ dateIso: '', employee })).toEqual({ kind: 'invalid' });
    expect(evaluateSelfOffDateState({ dateIso: '2026-13-40', employee })).toEqual({ kind: 'invalid' });
  });

  it('returns available when there is no record, no leave, and not a routine off day', () => {
    // 2026-12-30 is Wednesday
    expect(
      evaluateSelfOffDateState({
        dateIso: '2026-12-30',
        employee,
        attendanceRecords: [],
        requests: [],
      })
    ).toEqual({ kind: 'available' });
  });

  it('returns routine_off on employee weekly off weekday when no record exists', () => {
    // 2026-12-27 is Sunday
    expect(
      evaluateSelfOffDateState({
        dateIso: '2026-12-27',
        employee,
        attendanceRecords: [],
        requests: [],
      })
    ).toEqual({ kind: 'routine_off' });
  });

  it('returns self_off for a self-off record and prefers remoteRecord over local list', () => {
    const remoteRecord = {
      id: 'att-remote',
      employeeId: 'emp-1',
      date: '2026-12-30',
      status: 'OFF',
      source: 'self-off',
    };
    const state = evaluateSelfOffDateState({
      dateIso: '2026-12-30',
      employee,
      attendanceRecords: [],
      remoteRecord,
    });
    expect(state).toEqual({ kind: 'self_off', record: remoteRecord });
  });

  it('returns manual_off for HR-recorded OFF rows', () => {
    const manualOff = {
      id: 'att-manual',
      employeeId: 'emp-1',
      date: '2026-12-30',
      status: 'OFF',
      source: 'manual',
    };
    expect(
      evaluateSelfOffDateState({
        dateIso: '2026-12-30',
        employee,
        attendanceRecords: [manualOff],
      })
    ).toEqual({ kind: 'manual_off', record: manualOff });
  });

  it('returns attendance_conflict for non-OFF records', () => {
    const present = {
      id: 'att-1',
      employeeId: 'emp-1',
      date: '2026-12-30',
      status: 'Hadir',
      source: 'qr-absen',
    };
    expect(
      evaluateSelfOffDateState({
        dateIso: '2026-12-30',
        employee,
        attendanceRecords: [present],
      })
    ).toEqual({ kind: 'attendance_conflict', record: present });
  });

  it('returns leave_conflict for active leave requests and ignores rejected ones', () => {
    const rejected = {
      id: 'lv-0',
      employeeId: 'emp-1',
      type: 'Cuti',
      status: 'Ditolak',
      startDate: '2026-12-30',
      endDate: '2026-12-30',
    };
    expect(
      evaluateSelfOffDateState({
        dateIso: '2026-12-30',
        employee,
        requests: [rejected],
      })
    ).toEqual({ kind: 'available' });

    const pending = {
      id: 'lv-1',
      employeeId: 'emp-1',
      type: 'Cuti',
      status: 'Menunggu',
      startDate: '2026-12-29',
      endDate: '2026-12-31',
    };
    expect(
      evaluateSelfOffDateState({
        dateIso: '2026-12-30',
        employee,
        requests: [pending],
      })
    ).toEqual({ kind: 'leave_conflict', request: pending });
  });

  it('ignores remoteRecord when it belongs to another date or employee', () => {
    const otherDate = {
      id: 'att-x',
      employeeId: 'emp-1',
      date: '2026-12-29',
      status: 'OFF',
      source: 'self-off',
    };
    expect(
      evaluateSelfOffDateState({
        dateIso: '2026-12-30',
        employee,
        remoteRecord: otherDate,
      })
    ).toEqual({ kind: 'available' });
  });
});
