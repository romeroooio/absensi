import { describe, it, expect } from 'vitest';
import {
  getWitaParts,
  parseIsoDate,
  getRecapPeriodRange,
  getRecapPeriodStartIso,
  getTodayIso,
} from './attendanceService.js';

describe('getWitaParts', () => {
  it('converts 2026-12-19T16:05:00Z to WITA day 20 hour 0 minute 5', () => {
    const parts = getWitaParts(new Date('2026-12-19T16:05:00Z'));
    expect(parts.year).toBe(2026);
    expect(parts.month).toBe(12);
    expect(parts.day).toBe(20);
    expect(parts.hour).toBe(0);
    expect(parts.minute).toBe(5);
  });

  it('converts 2026-12-19T17:30:00Z to WITA day 20 hour 1 minute 30', () => {
    const parts = getWitaParts(new Date('2026-12-19T17:30:00Z'));
    expect(parts.year).toBe(2026);
    expect(parts.month).toBe(12);
    expect(parts.day).toBe(20);
    expect(parts.hour).toBe(1);
    expect(parts.minute).toBe(30);
  });
});

describe('parseIsoDate', () => {
  it('parses a plain ISO date using local calendar getters', () => {
    const date = parseIsoDate('2026-12-19');
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(11);
    expect(date.getDate()).toBe(19);
  });

  it('slices a full ISO timestamp down to the same calendar date', () => {
    const date = parseIsoDate('2026-12-19T10:24:00.000Z');
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(11);
    expect(date.getDate()).toBe(19);
  });
});

describe('recap period helpers', () => {
  it('getRecapPeriodRange returns 2026-11-28 through 2026-12-27 for 2026-12-19', () => {
    expect(getRecapPeriodRange('2026-12-19')).toEqual({
      startIso: '2026-11-28',
      endIso: '2026-12-27',
    });
  });

  it('getRecapPeriodStartIso maps the 27th to the previous 28th', () => {
    expect(getRecapPeriodStartIso('2026-12-27')).toBe('2026-11-28');
  });

  it('getRecapPeriodStartIso maps the 28th to itself', () => {
    expect(getRecapPeriodStartIso('2026-12-28')).toBe('2026-12-28');
  });
});

describe('getTodayIso', () => {
  it('matches YYYY-MM-DD and equals the current WITA calendar date', () => {
    const witaIso = (date) => {
      const parts = getWitaParts(date);
      return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
    };
    const before = witaIso(new Date());
    const iso = getTodayIso();
    const after = witaIso(new Date());

    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Tolerate a midnight rollover between the two surrounding reads.
    expect([before, after]).toContain(iso);
  });
});
