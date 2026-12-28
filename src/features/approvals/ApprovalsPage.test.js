import { describe, expect, it } from 'vitest';
import { requestMatchesSearch } from './ApprovalsPage.jsx';

describe('requestMatchesSearch', () => {
  it('matches everything for an empty query', () => {
    expect(requestMatchesSearch({}, '')).toBe(true);
    expect(requestMatchesSearch(null, '   ')).toBe(true);
  });

  it('is null-safe for request fields', () => {
    const req = {
      employeeName: null,
      type: undefined,
      division: null,
      requestedDeviceLabel: undefined,
      conflictEmployeeName: null,
      officeName: undefined,
      shiftLabel: null,
    };
    expect(() => requestMatchesSearch(req, 'sari')).not.toThrow();
    expect(requestMatchesSearch(req, 'sari')).toBe(false);
  });

  it('matches employee name, type, and office case-insensitively', () => {
    const req = { employeeName: 'Sari Dewi', type: 'Cuti', officeName: 'Sanur' };
    expect(requestMatchesSearch(req, 'sari')).toBe(true);
    expect(requestMatchesSearch(req, 'CUTI')).toBe(true);
    expect(requestMatchesSearch(req, 'sanur')).toBe(true);
    expect(requestMatchesSearch(req, 'budi')).toBe(false);
  });
});
