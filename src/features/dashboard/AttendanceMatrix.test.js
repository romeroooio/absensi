import { describe, expect, it } from 'vitest';
import { resolveMobileSelectedIso } from './AttendanceMatrix.jsx';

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
