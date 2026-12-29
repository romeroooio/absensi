import { describe, expect, it } from 'vitest';
import {
  buildShiftPayload,
  shouldSyncShiftDraft,
  toShiftDraft,
  validateShiftConfig,
} from './ShiftSettingsModal.jsx';

describe('shouldSyncShiftDraft', () => {
  it('syncs from props when clean and preserves edits when dirty', () => {
    expect(shouldSyncShiftDraft(false)).toBe(true);
    expect(shouldSyncShiftDraft(true)).toBe(false);
  });
});

describe('toShiftDraft', () => {
  it('maps a DB shift row and normalizes time values to HH:MM', () => {
    const draft = toShiftDraft('tanjung-benoa', 'sore', {
      isActive: true,
      startTime: '15:00:00',
      endTime: '23:00:00',
      weekendEndTime: '22:00:00',
      checkinOpenTime: '14:45:00',
      checkinCloseTime: '15:30:00',
      checkoutOpenTime: '22:50:00',
      weekendCheckoutOpenTime: '21:50:00',
      checkoutCloseTime: '23:55:00',
      sortOrder: 3,
    });
    expect(draft).toEqual({
      existsInDb: true,
      isActive: true,
      startTime: '15:00',
      endTime: '23:00',
      weekendEndTime: '22:00',
      checkinOpenTime: '14:45',
      checkinCloseTime: '15:30',
      checkoutOpenTime: '22:50',
      weekendCheckoutOpenTime: '21:50',
      checkoutCloseTime: '23:55',
      sortOrder: 3,
    });
  });

  it('defaults unused shifts to inactive with canonical times', () => {
    const draft = toShiftDraft('sanur', 'mid', null, null);
    expect(draft.existsInDb).toBe(false);
    expect(draft.isActive).toBe(false);
    expect(draft.startTime).toBe('10:00');
    expect(draft.endTime).toBe('18:00');
    expect(draft.checkinOpenTime).toBe('');
  });
});

describe('validateShiftConfig', () => {
  const baseDraft = {
    isActive: true,
    startTime: '08:00',
    endTime: '16:00',
    weekendEndTime: '',
    checkinOpenTime: '',
    checkinCloseTime: '',
    checkoutOpenTime: '',
    weekendCheckoutOpenTime: '',
    checkoutCloseTime: '',
  };

  it('accepts valid defaults and valid optional overrides', () => {
    expect(validateShiftConfig(baseDraft)).toBe('');
    expect(
      validateShiftConfig({
        ...baseDraft,
        weekendEndTime: '15:00',
        checkinOpenTime: '07:45',
        checkinCloseTime: '08:30',
        checkoutOpenTime: '16:00',
        weekendCheckoutOpenTime: '15:00',
        checkoutCloseTime: '20:00',
      })
    ).toBe('');
  });

  it('rejects reversed shift, check-in, and check-out windows', () => {
    expect(validateShiftConfig({ ...baseDraft, endTime: '08:00' })).toContain('lebih besar');
    expect(validateShiftConfig({ ...baseDraft, weekendEndTime: '07:00' })).toContain('Sab–Min');
    expect(
      validateShiftConfig({ ...baseDraft, checkinOpenTime: '09:00', checkinCloseTime: '08:30' })
    ).toContain('check-in');
    expect(
      validateShiftConfig({
        ...baseDraft,
        checkoutOpenTime: '19:00',
        checkoutCloseTime: '18:00',
      })
    ).toContain('check-out');
    expect(
      validateShiftConfig({
        ...baseDraft,
        weekendCheckoutOpenTime: '21:00',
        checkoutCloseTime: '20:00',
      })
    ).toContain('Sab–Min');
  });
});

describe('buildShiftPayload', () => {
  it('builds a normalized payload with null for blank optional fields', () => {
    const payload = buildShiftPayload('tanah-lot-2', 'pagi', {
      isActive: true,
      startTime: '08:00',
      endTime: '16:00',
      weekendEndTime: '',
      checkinOpenTime: '07:50',
      checkinCloseTime: '',
      checkoutOpenTime: '',
      weekendCheckoutOpenTime: '',
      checkoutCloseTime: '21:00',
      sortOrder: 1,
    });
    expect(payload).toEqual({
      officeId: 'tanah-lot-2',
      shiftCode: 'pagi',
      label: 'Pagi (08.00–16.00)',
      startTime: '08:00',
      endTime: '16:00',
      weekendEndTime: null,
      isActive: true,
      checkinOpenTime: '07:50',
      checkinCloseTime: null,
      checkoutOpenTime: null,
      weekendCheckoutOpenTime: null,
      checkoutCloseTime: '21:00',
      sortOrder: 1,
    });
  });
});
