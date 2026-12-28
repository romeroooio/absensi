import { describe, expect, it } from 'vitest';
import {
  buildManualAttendancePayload,
  resolveManualOfficeId,
  resolveManualShiftId,
} from './AttendanceRecordModal.jsx';

const offices = [
  { id: 'sanur', name: 'Sanur' },
  { id: 'tanjung-benoa', name: 'Tanjung Benoa' },
];

const officeShifts = [
  { id: 's1', officeId: 'sanur', shiftCode: 'pagi', label: 'Pagi (07.00–15.00)', startTime: '07:00:00', endTime: '15:00:00', weekendEndTime: null },
  { id: 's2', officeId: 'tanjung-benoa', shiftCode: 'sore', label: 'Sore (15.00–23.00)', startTime: '15:00:00', endTime: '23:00:00', weekendEndTime: '22:00:00' },
  { id: 's3', officeId: 'tanjung-benoa', shiftCode: 'pagi-sore', label: 'Pagi dan Sore (08.00–23.00)', startTime: '08:00:00', endTime: '23:00:00', weekendEndTime: '22:00:00' },
];

describe('resolveManualOfficeId / resolveManualShiftId', () => {
  it('prefers existing record, then employee office, then first office', () => {
    expect(
      resolveManualOfficeId({
        offices,
        existingRecord: { officeId: 'tanjung-benoa' },
        employee: { officeId: 'sanur' },
      })
    ).toBe('tanjung-benoa');
    expect(resolveManualOfficeId({ offices, employee: { officeId: 'sanur' } })).toBe('sanur');
    expect(resolveManualOfficeId({ offices })).toBe('sanur');
  });

  it('mengabaikan kantor existing/karyawan yang sudah tidak ada di katalog aktif', () => {
    expect(
      resolveManualOfficeId({
        offices,
        existingRecord: { officeId: 'kantor-dihapus' },
        employee: { officeId: 'kantor-lama' },
      })
    ).toBe('sanur');
    expect(
      resolveManualOfficeId({
        offices,
        existingRecord: { officeId: 'kantor-dihapus' },
        employee: { officeId: 'tanjung-benoa' },
      })
    ).toBe('tanjung-benoa');
  });

  it('keeps a valid existing shift and otherwise falls back to the first shift', () => {
    expect(
      resolveManualShiftId({ officeShifts, officeId: 'tanjung-benoa', existingRecord: { shiftId: 'sore' } })
    ).toBe('sore');
    expect(
      resolveManualShiftId({ officeShifts, officeId: 'tanjung-benoa', existingRecord: { shiftId: 'pagi' } })
    ).toBe('sore');
    expect(resolveManualShiftId({ officeShifts, officeId: 'sanur' })).toBe('pagi');
  });
});

describe('buildManualAttendancePayload', () => {
  const base = {
    employeeId: 'emp-1',
    employeeName: 'Sari Dewi',
    date: '2026-12-22',
    time: '08:05',
    note: '  via HR  ',
    offices,
    officeShifts,
  };

  it('populates office/shift metadata and check-out for Hadir', () => {
    const payload = buildManualAttendancePayload({
      ...base,
      status: 'Hadir',
      officeId: 'tanjung-benoa',
      shiftId: 'sore',
      checkOutTime: '22:10',
    });
    expect(payload).toMatchObject({
      id: 'att-emp-1-2026-12-22',
      status: 'Hadir',
      time: '08:05',
      checkOutTime: '22:10',
      officeId: 'tanjung-benoa',
      office: 'Tanjung Benoa',
      shiftId: 'sore',
      source: 'manual',
    });
    expect(payload.shiftLabel).toContain('Sore');
    expect(payload.note).toBe('via HR');
  });

  it('maps a cleared check-out time back to null for Hadir', () => {
    const payload = buildManualAttendancePayload({
      ...base,
      status: 'Hadir',
      officeId: 'sanur',
      shiftId: 'pagi',
      checkOutTime: '',
    });
    expect(payload.checkOutTime).toBeNull();
    expect(payload.officeId).toBe('sanur');
    expect(payload.shiftId).toBe('pagi');
  });

  it('populates office/shift metadata for Terlambat', () => {
    const payload = buildManualAttendancePayload({
      ...base,
      status: 'Terlambat',
      time: '08:45',
      officeId: 'sanur',
      shiftId: 'pagi',
      checkOutTime: '15:05',
    });
    expect(payload.status).toBe('Terlambat');
    expect(payload.officeId).toBe('sanur');
    expect(payload.shiftId).toBe('pagi');
    expect(payload.checkOutTime).toBe('15:05');
  });

  it('clears office/shift/check-out for non-working statuses', () => {
    const payload = buildManualAttendancePayload({
      ...base,
      status: 'Cuti',
      officeId: 'sanur',
      shiftId: 'pagi',
      checkOutTime: '15:05',
      existingRecord: { officeId: 'sanur', office: 'Sanur', shiftId: 'pagi', shiftLabel: 'Pagi' },
    });
    expect(payload).toMatchObject({
      time: '',
      checkOutTime: null,
      officeId: null,
      office: '',
      shiftId: null,
      shiftLabel: '',
    });
  });
});
