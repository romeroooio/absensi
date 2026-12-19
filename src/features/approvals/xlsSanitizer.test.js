import { describe, it, expect } from 'vitest';
import { sanitizeSpreadsheetText } from './ApprovalsPage.jsx';

describe('sanitizeSpreadsheetText', () => {
  it("leaves a single '-' placeholder unchanged", () => {
    expect(sanitizeSpreadsheetText('-')).toBe('-');
  });

  it("prefixes '=' formula text with a single quote", () => {
    expect(sanitizeSpreadsheetText('=SUM(A1)')).toBe("'=SUM(A1)");
  });

  it("prefixes '+' leading text with a single quote", () => {
    expect(sanitizeSpreadsheetText('+62')).toBe("'+62");
  });

  it("prefixes '-' leading text with a single quote", () => {
    expect(sanitizeSpreadsheetText('-Budi')).toBe("'-Budi");
  });

  it("prefixes '@' leading text with a single quote", () => {
    expect(sanitizeSpreadsheetText('@handle')).toBe("'@handle");
  });

  it("prefixes tab-leading text with a single quote", () => {
    expect(sanitizeSpreadsheetText('\t=1')).toBe("'\t=1");
  });

  it("prefixes carriage-return-leading text with a single quote", () => {
    expect(sanitizeSpreadsheetText('\r=1')).toBe("'\r=1");
  });

  it("prefixes newline-leading text with a single quote", () => {
    expect(sanitizeSpreadsheetText('\n=1')).toBe("'\n=1");
  });

  it('leaves plain text unchanged', () => {
    expect(sanitizeSpreadsheetText('Budi')).toBe('Budi');
  });

  it('leaves an empty string unchanged', () => {
    expect(sanitizeSpreadsheetText('')).toBe('');
  });

  it('leaves a leading-digit time unchanged', () => {
    expect(sanitizeSpreadsheetText('08.00')).toBe('08.00');
  });
});
