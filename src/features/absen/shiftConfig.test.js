import { describe, it, expect } from 'vitest';
import {
  CHECKIN_OPEN_BEFORE_MINUTES,
  CHECKIN_CLOSE_AFTER_MINUTES,
  LATE_GRACE_MINUTES,
  CHECKOUT_EARLY_TOLERANCE_MINUTES,
  OFFICE_LIST,
  OFFICE_SHIFTS_BY_OFFICE,
  SHIFT_CODE_META,
  buildShiftLabel,
  formatCountdownDuration,
  formatTimeHHMM,
  getShiftByCode,
  getShiftsForOffice,
  getCheckInAvailability,
  getCheckoutAvailability,
  resolveOfficeFromLocation,
  isWitaWeekend,
} from './shiftConfig.js';

describe('shift window constants', () => {
  it('exposes the agreed check-in/check-out tolerances', () => {
    expect(CHECKIN_OPEN_BEFORE_MINUTES).toBe(30);
    expect(CHECKIN_CLOSE_AFTER_MINUTES).toBe(30);
    expect(LATE_GRACE_MINUTES).toBe(30);
    expect(CHECKOUT_EARLY_TOLERANCE_MINUTES).toBe(0);
    expect(Object.keys(SHIFT_CODE_META)).toEqual(['pagi', 'mid', 'sore', 'pagi-sore']);
  });
});

describe('buildShiftLabel', () => {
  it('formats canonical shift labels cleanly', () => {
    expect(buildShiftLabel('pagi', '08:00', '16:00')).toBe('Pagi (08.00–16.00)');
    expect(buildShiftLabel('pagi-sore', '08:00:00', '22:00:00')).toBe(
      'Pagi dan Sore (08.00–22.00)'
    );
    expect(buildShiftLabel('mid', '', '')).toBe('Mid');
  });
});

describe('getShiftsForOffice', () => {
  it('returns sore 11:00-19:00 with checkoutOpenTime 18:40 for tanah-lot-2 without DB shifts', () => {
    const shifts = getShiftsForOffice('tanah-lot-2', []);
    expect(shifts).toHaveLength(1);
    expect(shifts[0]).toMatchObject({
      id: 'sore',
      code: 'sore',
      startTime: '11:00',
      checkoutTime: '19:00',
      checkoutOpenTime: '18:40',
      effectiveCheckoutOpenTime: '18:40',
    });
    expect(
      getCheckInAvailability('sore', new Date('2026-12-21T02:29:00Z'), 'tanah-lot-2', []).reason
    ).toBe('too_early');
    expect(
      getCheckInAvailability('sore', new Date('2026-12-21T02:30:00Z'), 'tanah-lot-2', []).canCheckIn
    ).toBe(true);
    expect(
      getCheckInAvailability('sore', new Date('2026-12-21T03:30:00Z'), 'tanah-lot-2', []).canCheckIn
    ).toBe(true);
    expect(
      getCheckInAvailability('sore', new Date('2026-12-21T03:31:00Z'), 'tanah-lot-2', []).reason
    ).toBe('closed');
    expect(
      getCheckoutAvailability('sore', new Date('2026-12-21T10:39:00Z'), 'tanah-lot-2', []).canCheckout
    ).toBe(false);
    expect(
      getCheckoutAvailability('sore', new Date('2026-12-21T10:40:00Z'), 'tanah-lot-2', []).canCheckout
    ).toBe(true);
  });

  it('matches official updated schedules for ks-square, semat, and sanur', () => {
    expect(getShiftByCode('ks-square', 'sore', [])).toMatchObject({
      startTime: '14:30',
      checkoutTime: '22:00',
    });
    expect(getShiftByCode('semat', 'sore', [])).toMatchObject({
      startTime: '15:30',
      checkoutTime: '23:00',
    });
    expect(getShiftByCode('semat', 'mid', [])).toMatchObject({
      startTime: '10:00',
      checkoutTime: '18:00',
    });
    expect(getShiftByCode('sanur', 'pagi', [])).toMatchObject({
      startTime: '07:00',
      checkoutTime: '15:00',
    });
  });

  it('covers all six official offices', () => {
    expect(OFFICE_LIST.map((office) => office.id)).toEqual([
      'tanah-lot-1',
      'tanah-lot-2',
      'sanur',
      'tanjung-benoa',
      'ks-square',
      'semat',
    ]);
    expect(Object.keys(OFFICE_SHIFTS_BY_OFFICE)).toEqual(OFFICE_LIST.map((o) => o.id));
  });

  it('prefers DB shifts when available and trims time strings to HH:MM', () => {
    const shifts = getShiftsForOffice('sanur', [
      {
        officeId: 'sanur',
        shiftCode: 'pagi',
        label: 'Pagi Baru',
        startTime: '07:30:00',
        endTime: '15:30:00',
      },
      { officeId: 'semat', shiftCode: 'mid', label: 'Mid', startTime: '10:00', endTime: '18:00' },
    ]);
    expect(shifts).toEqual([
      {
        id: 'pagi',
        code: 'pagi',
        label: 'Pagi Baru',
        startTime: '07:30',
        checkoutTime: '15:30',
        isActive: true,
        checkinOpenTime: null,
        checkinCloseTime: null,
        checkoutOpenTime: null,
        weekendCheckoutOpenTime: null,
        checkoutCloseTime: null,
        effectiveCheckoutOpenTime: '15:30',
      },
    ]);
  });

  it('excludes inactive DB shifts by default without falling back to local shifts', () => {
    const dbShifts = [
      {
        officeId: 'sanur',
        shiftCode: 'pagi',
        label: 'Pagi (07.00–15.00)',
        startTime: '07:00:00',
        endTime: '15:00:00',
        isActive: false,
      },
    ];
    expect(getShiftsForOffice('sanur', dbShifts)).toEqual([]);
    expect(getShiftsForOffice('sanur', dbShifts, new Date(), { includeInactive: true })).toHaveLength(
      1
    );
    expect(getShiftByCode('sanur', 'pagi', dbShifts)?.isActive).toBe(false);
  });

  it('returns an empty array for an unknown office', () => {
    expect(getShiftsForOffice('tidak-ada', [])).toEqual([]);
    expect(getShiftsForOffice('', [])).toEqual([]);
    expect(getShiftsForOffice(null, null)).toEqual([]);
  });
});

describe('getShiftByCode', () => {
  it('finds a shift by id or code', () => {
    expect(getShiftByCode('semat', 'mid', [])).toMatchObject({
      label: 'Mid (10.00–18.00)',
      startTime: '10:00',
      checkoutTime: '18:00',
    });
    expect(getShiftByCode('tanah-lot-1', 'pagi-sore', [])).toMatchObject({
      startTime: '08:00',
      checkoutTime: '19:00',
    });
    expect(getShiftByCode('sanur', 'sore', [])).toBeNull();
    expect(getShiftByCode('', 'pagi', [])).toBeNull();
  });
});

describe('resolveOfficeFromLocation', () => {
  it('resolves by id and name through kantor or office query params', () => {
    expect(resolveOfficeFromLocation('?kantor=tanah-lot-1', OFFICE_LIST)?.name).toBe('Tanah Lot 1');
    expect(resolveOfficeFromLocation('?office=sanur', OFFICE_LIST)?.id).toBe('sanur');
    expect(resolveOfficeFromLocation('?kantor=Tanjung%20Benoa', OFFICE_LIST)?.id).toBe(
      'tanjung-benoa'
    );
    expect(resolveOfficeFromLocation('?office=KS%20SQUARE', OFFICE_LIST)?.id).toBe('ks-square');
  });

  it('normalizes whitespace, underscores, and case', () => {
    expect(resolveOfficeFromLocation('?kantor=TANAH_LOT_2', OFFICE_LIST)?.id).toBe('tanah-lot-2');
    expect(resolveOfficeFromLocation('?office=%20tanah%20lot%201%20', OFFICE_LIST)?.id).toBe(
      'tanah-lot-1'
    );
  });

  it('prefers kantor when both kantor and office are present', () => {
    expect(resolveOfficeFromLocation('?kantor=sanur&office=semat', OFFICE_LIST)?.id).toBe('sanur');
  });

  it('returns null for empty, unknown, or malformed payloads without throwing', () => {
    expect(resolveOfficeFromLocation('', OFFICE_LIST)).toBeNull();
    expect(resolveOfficeFromLocation('?kantor=', OFFICE_LIST)).toBeNull();
    expect(resolveOfficeFromLocation('?office=tidak-ada', OFFICE_LIST)).toBeNull();
    expect(resolveOfficeFromLocation('?kantor=%E0%A4%A', OFFICE_LIST)).toBeNull();
    expect(resolveOfficeFromLocation('?foo=bar', OFFICE_LIST)).toBeNull();
    expect(resolveOfficeFromLocation('?kantor=tanah-lot-1', [])).not.toBeNull();
    expect(resolveOfficeFromLocation('not a query string', undefined)).toBeNull();
  });
});

describe('getCheckInAvailability for tanah-lot-1 pagi', () => {
  it('is too early at 07:29 WITA (2026-12-18T23:29Z)', () => {
    const result = getCheckInAvailability('pagi', new Date('2026-12-18T23:29:00Z'), 'tanah-lot-1', []);
    expect(result.canCheckIn).toBe(false);
    expect(result.reason).toBe('too_early');
    expect(result.openTime).toBe('07:30');
    expect(result.closeTime).toBe('08:30');
  });

  it('opens at 07:30 WITA (2026-12-18T23:30Z), thirty minutes before start', () => {
    const result = getCheckInAvailability('pagi', new Date('2026-12-18T23:30:00Z'), 'tanah-lot-1', []);
    expect(result.canCheckIn).toBe(true);
    expect(result.reason).toBe('ready');
  });

  it('is still open exactly at 08:30 WITA (2026-12-19T00:30Z), thirty minutes after start', () => {
    const result = getCheckInAvailability('pagi', new Date('2026-12-19T00:30:00Z'), 'tanah-lot-1', []);
    expect(result.canCheckIn).toBe(true);
    expect(result.reason).toBe('ready');
  });

  it('is closed at 08:31 WITA (2026-12-19T00:31Z)', () => {
    const result = getCheckInAvailability('pagi', new Date('2026-12-19T00:31:00Z'), 'tanah-lot-1', []);
    expect(result.canCheckIn).toBe(false);
    expect(result.reason).toBe('closed');
    expect(result.message).toContain('Izin Terlambat');
  });

  it('handles a shift object directly and a missing schedule gracefully', () => {
    const result = getCheckInAvailability(
      { startTime: '10:00', label: 'Mid' },
      new Date('2026-12-19T02:00:00Z')
    );
    expect(result.canCheckIn).toBe(true);
    expect(result.openTime).toBe('09:30');
    expect(result.closeTime).toBe('10:30');

    const missing = getCheckInAvailability('tidak-ada', new Date(), 'semat', []);
    expect(missing.canCheckIn).toBe(false);
    expect(missing.reason).toBe('schedule_pending');
  });
});

describe('getCheckoutAvailability', () => {
  it('stays locked at 15:29 WITA (2026-12-19T07:29Z)', () => {
    const result = getCheckoutAvailability('pagi', new Date('2026-12-19T07:29:00Z'), 'tanah-lot-1', []);
    expect(result.canCheckout).toBe(false);
    expect(result.reason).toBe('locked_until_time');
    expect(result.unlockTime).toBe('15:30');
  });

  it('unlocks exactly at 15:30 WITA (2026-12-19T07:30Z) with no early tolerance', () => {
    const result = getCheckoutAvailability('pagi', new Date('2026-12-19T07:30:00Z'), 'tanah-lot-1', []);
    expect(result.canCheckout).toBe(true);
    expect(result.reason).toBe('ready');
  });

  it('handles the weekday 23:00 Tanjung Benoa sore shift and stays open at 23:59 WITA', () => {
    const locked = getCheckoutAvailability(
      'sore',
      new Date('2026-12-18T14:59:00Z'),
      'tanjung-benoa',
      []
    );
    expect(locked.canCheckout).toBe(false);
    expect(locked.unlockTime).toBe('23:00');

    const open = getCheckoutAvailability(
      'sore',
      new Date('2026-12-18T15:00:00Z'),
      'tanjung-benoa',
      []
    );
    expect(open.canCheckout).toBe(true);

    const late = getCheckoutAvailability(
      'sore',
      new Date('2026-12-18T15:59:00Z'),
      'tanjung-benoa',
      []
    );
    expect(late.canCheckout).toBe(true);
  });

  it('supports custom check-in/check-out window overrides and inactive status', () => {
    const customShifts = [
      {
        officeId: 'sanur',
        shiftCode: 'pagi',
        label: 'Pagi Kustom',
        startTime: '08:00:00',
        endTime: '16:00:00',
        weekendEndTime: '15:00:00',
        isActive: true,
        checkinOpenTime: '07:30:00',
        checkinCloseTime: '08:45:00',
        checkoutOpenTime: '15:30:00',
        weekendCheckoutOpenTime: '14:30:00',
        checkoutCloseTime: '18:00:00',
      },
      {
        officeId: 'sanur',
        shiftCode: 'sore',
        label: 'Sore Tutup',
        startTime: '15:00:00',
        endTime: '22:00:00',
        isActive: false,
      },
    ];

    expect(
      getCheckInAvailability('pagi', new Date('2026-12-21T00:45:00Z'), 'sanur', customShifts)
        .canCheckIn
    ).toBe(true);
    expect(
      getCheckInAvailability('pagi', new Date('2026-12-21T00:46:00Z'), 'sanur', customShifts)
        .reason
    ).toBe('closed');
    expect(
      getCheckInAvailability('sore', new Date('2026-12-21T07:00:00Z'), 'sanur', customShifts)
        .reason
    ).toBe('inactive');

    expect(
      getCheckoutAvailability('pagi', new Date('2026-12-21T07:29:00Z'), 'sanur', customShifts)
        .canCheckout
    ).toBe(false);
    expect(
      getCheckoutAvailability('pagi', new Date('2026-12-21T07:30:00Z'), 'sanur', customShifts)
        .canCheckout
    ).toBe(true);
    expect(
      getCheckoutAvailability('pagi', new Date('2026-12-21T10:01:00Z'), 'sanur', customShifts)
        .reason
    ).toBe('closed');
    // Saturday WITA uses weekendCheckoutOpenTime (14:30)
    expect(
      getCheckoutAvailability('pagi', new Date('2026-12-19T06:29:00Z'), 'sanur', customShifts)
        .canCheckout
    ).toBe(false);
    expect(
      getCheckoutAvailability('pagi', new Date('2026-12-19T06:30:00Z'), 'sanur', customShifts)
        .canCheckout
    ).toBe(true);
  });

  it('returns schedule_pending when the shift is unknown', () => {
    const result = getCheckoutAvailability('sore', new Date(), 'sanur', []);
    expect(result.canCheckout).toBe(false);
    expect(result.reason).toBe('schedule_pending');
  });
});

describe('formatTimeHHMM', () => {
  it('formats WITA time and handles the midnight rollover', () => {
    expect(formatTimeHHMM(new Date('2026-12-19T00:05:00Z'))).toBe('08:05');
    expect(formatTimeHHMM(new Date('2026-12-19T16:05:00Z'))).toBe('00:05');
    expect(formatTimeHHMM(new Date('2026-12-19T15:59:00Z'))).toBe('23:59');
  });
});

describe('tanjung-benoa weekday vs weekend end time', () => {
  const fridayMorningWita = new Date('2026-12-18T02:00:00Z'); // Fri 10:00 WITA
  const saturdayMorningWita = new Date('2026-12-19T02:00:00Z'); // Sat 10:00 WITA
  const sundayMorningWita = new Date('2026-12-20T02:00:00Z'); // Sun 10:00 WITA

  const dbShifts = [
    {
      officeId: 'tanjung-benoa',
      shiftCode: 'pagi',
      label: 'Pagi (08.00–15.30)',
      startTime: '08:00:00',
      endTime: '15:30:00',
      weekendEndTime: null,
    },
    {
      officeId: 'tanjung-benoa',
      shiftCode: 'sore',
      label: 'Sore (15.30–23.00)',
      startTime: '15:30:00',
      endTime: '23:00:00',
      weekendEndTime: '22:00:00',
    },
    {
      officeId: 'tanjung-benoa',
      shiftCode: 'pagi-sore',
      label: 'Pagi dan Sore (08.00–23.00)',
      startTime: '08:00:00',
      endTime: '23:00:00',
      weekendEndTime: '22:00:00',
    },
  ];

  it('detects WITA weekend days correctly', () => {
    expect(isWitaWeekend(fridayMorningWita)).toBe(false);
    expect(isWitaWeekend(saturdayMorningWita)).toBe(true);
    expect(isWitaWeekend(sundayMorningWita)).toBe(true);
  });

  it('uses 23:00 end time on Mon-Fri and unlocks check-out at 23:00 WITA', () => {
    const shifts = getShiftsForOffice('tanjung-benoa', dbShifts, fridayMorningWita);
    expect(shifts.find((s) => s.code === 'sore')).toMatchObject({
      label: 'Sore (15.30–23.00)',
      checkoutTime: '23:00',
    });
    expect(shifts.find((s) => s.code === 'pagi-sore')).toMatchObject({
      label: 'Pagi dan Sore (08.00–23.00)',
      checkoutTime: '23:00',
    });
    expect(
      getCheckoutAvailability('sore', new Date('2026-12-18T14:59:00Z'), 'tanjung-benoa', dbShifts)
        .canCheckout
    ).toBe(false);
    expect(
      getCheckoutAvailability('sore', new Date('2026-12-18T15:00:00Z'), 'tanjung-benoa', dbShifts)
        .canCheckout
    ).toBe(true);
  });

  it('uses 22:00 end time on Sat-Sun and unlocks check-out at 22:00 WITA', () => {
    for (const dayDate of [saturdayMorningWita, sundayMorningWita]) {
      const shifts = getShiftsForOffice('tanjung-benoa', dbShifts, dayDate);
      expect(shifts.find((s) => s.code === 'sore')).toMatchObject({
        label: 'Sore (15.30–22.00)',
        checkoutTime: '22:00',
      });
      expect(shifts.find((s) => s.code === 'pagi-sore')).toMatchObject({
        label: 'Pagi dan Sore (08.00–22.00)',
        checkoutTime: '22:00',
      });
      expect(shifts.find((s) => s.code === 'pagi')).toMatchObject({
        label: 'Pagi (08.00–15.30)',
        checkoutTime: '15:30',
      });
    }

    expect(
      getCheckoutAvailability('sore', new Date('2026-12-19T13:59:00Z'), 'tanjung-benoa', dbShifts)
        .canCheckout
    ).toBe(false);
    expect(
      getCheckoutAvailability('sore', new Date('2026-12-19T14:00:00Z'), 'tanjung-benoa', dbShifts)
        .canCheckout
    ).toBe(true);
    expect(
      getCheckoutAvailability('pagi-sore', new Date('2026-12-20T14:00:00Z'), 'tanjung-benoa', dbShifts)
        .canCheckout
    ).toBe(true);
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
