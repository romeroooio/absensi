import { describe, it, expect } from 'vitest';
import {
  CHECKIN_CLOSE_AFTER_MINUTES,
  CHECKIN_OPEN_BEFORE_MINUTES,
  CHECKOUT_EARLY_TOLERANCE_MINUTES,
  OFFICE_LIST,
  getCheckInAvailability,
  getCheckoutAvailability,
  getShiftsForOffice,
} from './shiftConfig.js';

const MONDAY = { year: 2026, month: 12, day: 21 };
const SATURDAY = { year: 2026, month: 12, day: 19 };
const SUNDAY = { year: 2026, month: 12, day: 20 };

function witaDate({ year, month, day }, hour, minute) {
  return new Date(Date.UTC(year, month - 1, day, hour - 8, minute));
}

function toMinutes(hhmm) {
  const [hour, minute] = hhmm.split(':').map(Number);
  return hour * 60 + minute;
}

function roundTripMinutes(total) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, total));
  return { hour: Math.floor(clamped / 60), minute: clamped % 60 };
}

describe('jendela check-in & check-out untuk seluruh shift resmi 6 kantor', () => {
  for (const office of OFFICE_LIST) {
    const shifts = getShiftsForOffice(office.id, []);

    for (const shift of shifts) {
      it(`${office.id}/${shift.code}: buka -30, tutup +30, check-out sesuai jadwal (Senin)`, () => {
        const start = toMinutes(shift.startTime);
        const open = start - CHECKIN_OPEN_BEFORE_MINUTES;
        const close = start + CHECKIN_CLOSE_AFTER_MINUTES;
        const unlock =
          toMinutes(shift.effectiveCheckoutOpenTime || shift.checkoutTime) -
          CHECKOUT_EARLY_TOLERANCE_MINUTES;

        const beforeOpen = witaDate(MONDAY, ...Object.values(roundTripMinutes(open - 1)));
        const atOpen = witaDate(MONDAY, ...Object.values(roundTripMinutes(open)));
        const atClose = witaDate(MONDAY, ...Object.values(roundTripMinutes(close)));
        const afterClose = witaDate(MONDAY, ...Object.values(roundTripMinutes(close + 1)));

        expect(getCheckInAvailability(shift, beforeOpen, office.id, []).canCheckIn).toBe(false);
        expect(getCheckInAvailability(shift, beforeOpen, office.id, []).reason).toBe('too_early');
        expect(getCheckInAvailability(shift, atOpen, office.id, []).canCheckIn).toBe(true);
        expect(getCheckInAvailability(shift, atClose, office.id, []).canCheckIn).toBe(true);
        expect(getCheckInAvailability(shift, afterClose, office.id, []).canCheckIn).toBe(false);
        expect(getCheckInAvailability(shift, afterClose, office.id, []).reason).toBe('closed');

        const beforeUnlock = witaDate(MONDAY, ...Object.values(roundTripMinutes(unlock - 1)));
        const atUnlock = witaDate(MONDAY, ...Object.values(roundTripMinutes(unlock)));
        const lastMinute = witaDate(MONDAY, 23, 59);

        expect(getCheckoutAvailability(shift, beforeUnlock, office.id, []).canCheckout).toBe(false);
        expect(getCheckoutAvailability(shift, beforeUnlock, office.id, []).reason).toBe(
          'locked_until_time'
        );
        expect(getCheckoutAvailability(shift, atUnlock, office.id, []).canCheckout).toBe(true);
        expect(getCheckoutAvailability(shift, lastMinute, office.id, []).canCheckout).toBe(true);
      });
    }
  }
});

describe('akhir pekan Tanjung Benoa & override DB', () => {
  const dbShifts = [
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

  for (const day of [SATURDAY, SUNDAY]) {
    it(`Tanjung Benoa ${day.day} Des: check-out buka 22:00 & label 22.00`, () => {
      const shifts = getShiftsForOffice('tanjung-benoa', dbShifts, witaDate(day, 10, 0));
      for (const shift of shifts) {
        expect(shift.checkoutTime).toBe('22:00');
        expect(shift.label).toContain('22.00');
        expect(getCheckoutAvailability(shift, witaDate(day, 21, 59), 'tanjung-benoa', dbShifts).canCheckout).toBe(false);
        expect(getCheckoutAvailability(shift, witaDate(day, 22, 0), 'tanjung-benoa', dbShifts).canCheckout).toBe(true);
        expect(getCheckoutAvailability(shift, witaDate(day, 23, 59), 'tanjung-benoa', dbShifts).canCheckout).toBe(true);
      }
    });
  }

  it('hari kerja Tanjung Benoa memakai 23:00 dan buka 23:00', () => {
    const shifts = getShiftsForOffice('tanjung-benoa', dbShifts, witaDate(MONDAY, 10, 0));
    for (const shift of shifts) {
      expect(shift.checkoutTime).toBe('23:00');
      expect(getCheckoutAvailability(shift, witaDate(MONDAY, 22, 59), 'tanjung-benoa', dbShifts).canCheckout).toBe(false);
      expect(getCheckoutAvailability(shift, witaDate(MONDAY, 23, 0), 'tanjung-benoa', dbShifts).canCheckout).toBe(true);
    }
  });

  it('override DB mengubah jendela check-in sesuai jam DB, bukan konstanta lokal', () => {
    const shifted = [
      {
        officeId: 'sanur',
        shiftCode: 'pagi',
        label: 'Pagi khusus',
        startTime: '09:00:00',
        endTime: '17:00:00',
        weekendEndTime: null,
      },
    ];
    expect(getCheckInAvailability('pagi', witaDate(MONDAY, 8, 29), 'sanur', shifted).canCheckIn).toBe(false);
    expect(getCheckInAvailability('pagi', witaDate(MONDAY, 8, 30), 'sanur', shifted).canCheckIn).toBe(true);
    expect(getCheckInAvailability('pagi', witaDate(MONDAY, 9, 30), 'sanur', shifted).canCheckIn).toBe(true);
    expect(getCheckInAvailability('pagi', witaDate(MONDAY, 9, 31), 'sanur', shifted).canCheckIn).toBe(false);
    expect(getCheckoutAvailability('pagi', witaDate(MONDAY, 16, 59), 'sanur', shifted).canCheckout).toBe(false);
    expect(getCheckoutAvailability('pagi', witaDate(MONDAY, 17, 0), 'sanur', shifted).canCheckout).toBe(true);
  });

  it('shift nonaktif tetap bisa check-out bagi karyawan yang sudah check-in', () => {
    const closedShift = [
      {
        officeId: 'sanur',
        shiftCode: 'pagi',
        label: 'Pagi (07.00–15.00)',
        startTime: '07:00:00',
        endTime: '15:00:00',
        isActive: false,
      },
    ];
    expect(getCheckInAvailability('pagi', witaDate(MONDAY, 7, 0), 'sanur', closedShift).reason).toBe(
      'inactive'
    );
    expect(
      getCheckoutAvailability('pagi', witaDate(MONDAY, 15, 0), 'sanur', closedShift).canCheckout
    ).toBe(true);
  });

  it('office tanpa shift mengembalikan availability yang aman', () => {
    expect(getCheckInAvailability('sore', witaDate(MONDAY, 10, 0), 'sanur', []).reason).toBe(
      'schedule_pending'
    );
    expect(getCheckoutAvailability('mid', witaDate(MONDAY, 10, 0), 'tanah-lot-1', []).reason).toBe(
      'schedule_pending'
    );
  });

  it('tanggal WITA di sekitar tengah malam tetap memilih hari yang benar untuk jendela', () => {
    // 2026-12-21 23:59 WITA = 2026-12-21T15:59Z (Senin), 00:00 WITA = 16:00Z (Selasa).
    const justBeforeMidnight = new Date('2026-12-21T15:59:00Z');
    const justAfterMidnight = new Date('2026-12-21T16:00:00Z');
    expect(getCheckInAvailability('pagi', justBeforeMidnight, 'tanah-lot-1', []).reason).toBe(
      'closed'
    );
    expect(getCheckInAvailability('pagi', justAfterMidnight, 'tanah-lot-1', []).reason).toBe(
      'too_early'
    );
    expect(getCheckoutAvailability('pagi', justBeforeMidnight, 'tanah-lot-1', []).canCheckout).toBe(
      true
    );
  });
});
