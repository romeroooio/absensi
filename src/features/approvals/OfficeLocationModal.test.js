import { describe, expect, it } from 'vitest';
import { shouldSyncOfficeSnapshot } from './OfficeLocationModal.jsx';

describe('shouldSyncOfficeSnapshot', () => {
  it('syncs from props when the row is clean', () => {
    expect(shouldSyncOfficeSnapshot(false)).toBe(true);
  });

  it('preserves unsaved manual edits when the row is dirty', () => {
    expect(shouldSyncOfficeSnapshot(true)).toBe(false);
  });
});
