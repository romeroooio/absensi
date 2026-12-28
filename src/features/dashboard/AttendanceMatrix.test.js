import { describe, expect, it } from 'vitest';
import {
  MATRIX_QUICK_STATUS_OPTIONS,
  resolveMobileSelectedIso,
  resolveQuickShiftSelection,
} from './AttendanceMatrix.jsx';

const days = [{ iso: '2026-12-01' }, { iso: '2026-12-02' }, { iso: '2026-12-03' }];

describe('resolveMobileSelectedIso', () => {
  it('falls back to todayIso when days is empty or invalid', () => {
    expect(resolveMobileSelectedIso([], '2026-12-02')).toBe('2026-12-02');
    expect(resolveMobileSelectedIso(undefined, '2026-12-02')).toBe('2026-12-02');
    expect(resolveMobileSelectedIso(null, '2026-12-02')).toBe('2026-12-02');
  });

  it('selects today when it is inside the period', () => {
    expect(resolveMobileSelectedIso(days, '2026-12-02')).toBe('2026-12-02');
  });

  it('selects the first day when today is outside the period', () => {
    expect(resolveMobileSelectedIso(days, '2026-12-20')).toBe('2026-12-01');
  });
});

describe('quick-menu shift selection', () => {
  it('every Hadir/Terlambat quick option carries shift metadata', () => {
    const presenceOptions = MATRIX_QUICK_STATUS_OPTIONS.filter(
      (option) => option.status === 'Hadir' || option.status === 'Terlambat'
    );
    expect(presenceOptions.length).toBeGreaterThan(0);
    for (const option of presenceOptions) {
      expect(option.shiftId, option.id).toBeTruthy();
      expect(option.shiftLabel, option.id).toBeTruthy();
    }
    const lateShifts = presenceOptions
      .filter((option) => option.status === 'Terlambat')
      .map((option) => option.shiftId)
      .sort();
    expect(lateShifts).toEqual(['pagi', 'pagi-sore', 'sore']);
  });

  it('Terlambat quick picks resolve to the chosen shift metadata', () => {
    const latePagi = MATRIX_QUICK_STATUS_OPTIONS.find((option) => option.id === 'terlambat-pagi');
    expect(resolveQuickShiftSelection(latePagi, null)).toEqual({
      shiftId: 'pagi',
      shiftLabel: 'Pagi',
    });
    const lateSore = MATRIX_QUICK_STATUS_OPTIONS.find((option) => option.id === 'terlambat-sore');
    expect(resolveQuickShiftSelection(lateSore, { shiftId: 'pagi', shiftLabel: 'Pagi' })).toEqual({
      shiftId: 'sore',
      shiftLabel: 'Sore',
    });
  });

  it('falls back to the existing record shift for legacy null-shift options', () => {
    const legacyLate = { status: 'Terlambat', shiftId: null, shiftLabel: null };
    expect(resolveQuickShiftSelection(legacyLate, { shiftId: 'mid', shiftLabel: 'Mid' })).toEqual({
      shiftId: 'mid',
      shiftLabel: 'Mid',
    });
  });

  it('non-working options never carry shift metadata', () => {
    const off = MATRIX_QUICK_STATUS_OPTIONS.find((option) => option.id === 'off');
    expect(resolveQuickShiftSelection(off, { shiftId: 'pagi', shiftLabel: 'Pagi' })).toEqual({
      shiftId: null,
      shiftLabel: '',
    });
  });
});
