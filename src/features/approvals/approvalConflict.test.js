import { describe, it, expect } from 'vitest';
import { findLateApprovalConflict } from './approvalConflict.js';

const REQUEST = {
  id: 'late-1',
  kind: 'late',
  employeeId: 'emp-1',
  attendanceDate: '2026-11-27',
  status: 'Menunggu',
};

const makeRecord = (overrides = {}) => ({
  id: 'att-1',
  employeeId: 'emp-1',
  date: '2026-11-27',
  status: 'Cuti',
  checkInTime: null,
  ...overrides,
});

describe('findLateApprovalConflict', () => {
  it('returns null for non-late requests and healthy late requests', () => {
    expect(findLateApprovalConflict({ request: { ...REQUEST, kind: 'leave' } })).toBeNull();
    expect(
      findLateApprovalConflict({
        request: REQUEST,
        attendanceRecords: [makeRecord({ status: 'Terlambat', checkInTime: null })],
        requests: [],
      })
    ).toBeNull();
    expect(findLateApprovalConflict({ request: REQUEST })).toBeNull();
  });

  it('blocks manual non-attendance records outside the loaded period via remote lookup', () => {
    const localRecords = [];
    const remote = makeRecord({ id: 'att-remote', status: 'Cuti', source: 'manual' });
    const conflict = findLateApprovalConflict({
      request: REQUEST,
      attendanceRecords: localRecords,
      remoteAttendanceRecord: remote,
    });
    expect(conflict).toMatchObject({
      kind: 'attendance',
      record: { id: 'att-remote', status: 'Cuti' },
    });
  });

  it('blocks any record with existing check-in time, including Terlambat', () => {
    for (const status of ['Hadir', 'Terlambat', 'Izin', 'Sakit', 'Cuti', 'OFF', 'Tidak Hadir']) {
      const conflict = findLateApprovalConflict({
        request: REQUEST,
        attendanceRecords: [makeRecord({ status, checkInTime: '08:10' })],
      });
      expect(conflict?.kind).toBe('attendance');
    }
  });

  it('deduplicates the remote row from loaded attendance records', () => {
    const same = makeRecord({ id: 'att-1', status: 'OFF' });
    const conflict = findLateApprovalConflict({
      request: REQUEST,
      attendanceRecords: [same],
      remoteAttendanceRecord: same,
    });
    expect(conflict).toMatchObject({ kind: 'attendance', record: { id: 'att-1' } });
  });

  it('ignores records for other employees or dates', () => {
    const conflict = findLateApprovalConflict({
      request: REQUEST,
      attendanceRecords: [
        makeRecord({ employeeId: 'emp-2', status: 'Cuti' }),
        makeRecord({ date: '2026-11-28', status: 'Cuti' }),
      ],
    });
    expect(conflict).toBeNull();
  });

  it('blocks active leave requests covering the date, including pending ones', () => {
    for (const status of ['Disetujui', 'Menunggu']) {
      const conflict = findLateApprovalConflict({
        request: REQUEST,
        requests: [
          {
            id: 'req-1',
            employeeId: 'emp-1',
            type: 'Cuti',
            status,
            startDate: '2026-11-26',
            endDate: '2026-11-28',
          },
        ],
      });
      expect(conflict).toMatchObject({
        kind: 'leave',
        request: { id: 'req-1', type: 'Cuti', status },
      });
    }
  });

  it('ignores rejected or non-overlapping leave requests', () => {
    const conflict = findLateApprovalConflict({
      request: REQUEST,
      requests: [
        {
          employeeId: 'emp-1',
          type: 'Cuti',
          status: 'Ditolak',
          startDate: '2026-11-27',
          endDate: '2026-11-27',
        },
        {
          employeeId: 'emp-1',
          type: 'Izin Sakit',
          status: 'Disetujui',
          startDate: '2026-11-28',
          endDate: '2026-11-28',
        },
        {
          employeeId: 'emp-2',
          type: 'Cuti',
          status: 'Disetujui',
          startDate: '2026-11-27',
          endDate: '2026-11-27',
        },
      ],
    });
    expect(conflict).toBeNull();
  });
});
