import { describe, it, expect } from 'vitest';
import {
  CHECKIN_OPEN_BEFORE_MINUTES,
  CHECKIN_CLOSE_AFTER_MINUTES,
  LATE_GRACE_MINUTES,
  CHECKOUT_EARLY_TOLERANCE_MINUTES,
  formatCountdownDuration,
  getShiftsForOffice,
  getCheckInAvailability,
  getCheckoutAvailability,
} from './shiftConfig.js';

describe('shift window constants', () => {
  it('exposes the agreed check-in/check-out tolerances', () => {
    expect(CHECKIN_OPEN_BEFORE_MINUTES).toBe(10);
    expect(CHECKIN_CLOSE_AFTER_MINUTES).toBe(60);
    expect(LATE_GRACE_MINUTES).toBe(30);
    expect(CHECKOUT_EARLY_TOLERANCE_MINUTES).toBe(20);
  });
});

describe('getShiftsForOffice', () => {
  it('returns exactly the sore 11:00-19:00 shift for tanah-lot-2 without DB shifts', () => {
    const shifts = getShiftsForOffice('tanah-lot-2', []);
    expect(shifts).toHaveLength(1);
    expect(shifts[0]).toMatchObject({
      id: 'sore',
      code: 'sore',
      startTime: '11:00',
      checkoutTime: '19:00',
    });
  });
});

describe('getCheckInAvailability for tanah-lot-1 pagi', () => {
  it('is too early at 07:49 WITA (2026-12-18T23:49Z)', () => {
    const result = getCheckInAvailability('pagi', new Date('2026-12-18T23:49:00Z'), 'tanah-lot-1', []);
    expect(result.canCheckIn).toBe(false);
    expect(result.reason).toBe('too_early');
  });

  it('opens at 07:50 WITA (2026-12-18T23:50Z), ten minutes before start', () => {
    const result = getCheckInAvailability('pagi', new Date('2026-12-18T23:50:00Z'), 'tanah-lot-1', []);
    expect(result.canCheckIn).toBe(true);
    expect(result.reason).toBe('ready');
  });

  it('is still open at 09:00 WITA (2026-12-19T01:00Z), sixty minutes after start', () => {
    const result = getCheckInAvailability('pagi', new Date('2026-12-19T01:00:00Z'), 'tanah-lot-1', []);
    expect(result.canCheckIn).toBe(true);
    expect(result.reason).toBe('ready');
  });

  it('is closed at 09:01 WITA (2026-12-19T01:01Z)', () => {
    const result = getCheckInAvailability('pagi', new Date('2026-12-19T01:01:00Z'), 'tanah-lot-1', []);
    expect(result.canCheckIn).toBe(false);
    expect(result.reason).toBe('closed');
  });
});

describe('getCheckoutAvailability for tanah-lot-1 pagi', () => {
  it('stays locked at 15:39 WITA (2026-12-19T07:39Z)', () => {
    const result = getCheckoutAvailability('pagi', new Date('2026-12-19T07:39:00Z'), 'tanah-lot-1', []);
    expect(result.canCheckout).toBe(false);
    expect(result.reason).toBe('locked_until_time');
  });

  it('unlocks at 15:40 WITA (2026-12-19T07:40Z), twenty minutes before 16:00', () => {
    const result = getCheckoutAvailability('pagi', new Date('2026-12-19T07:40:00Z'), 'tanah-lot-1', []);
    expect(result.canCheckout).toBe(true);
    expect(result.reason).toBe('ready');
  });
});

describe('formatCountdownDuration', () => {
  it('formats minutes into hours and minutes in Indonesian', () => {
    expect(formatCountdownDuration(375)).toBe('6 jam 15 menit');
    expect(formatCountdownDuration(61)).toBe('1 jam 1 menit');
    expect(formatCountdownDuration(120)).toBe('2 jam');
    expect(formatCountdownDuration(60)).toBe('1 jam');
    expect(formatCountdownDuration(45)).toBe('45 menit');
    expect(formatCountdownDuration(1)).toBe('1 menit');
  });

  it('returns empty string for zero, negative, or invalid values', () => {
    expect(formatCountdownDuration(0)).toBe('');
    expect(formatCountdownDuration(-10)).toBe('');
    expect(formatCountdownDuration(null)).toBe('');
    expect(formatCountdownDuration(undefined)).toBe('');
    expect(formatCountdownDuration(Number.NaN)).toBe('');
  });
});
