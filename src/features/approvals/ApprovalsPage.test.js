import { describe, expect, it } from 'vitest';
import { buildExcelHtml, requestMatchesSearch, toExcelDateSerial } from './ApprovalsPage.jsx';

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

describe('toExcelDateSerial', () => {
  it('converts calendar dates to Excel 1900 date serial numbers', () => {
    expect(toExcelDateSerial('1900-01-01')).toBe(1);
    expect(toExcelDateSerial('1900-02-28')).toBe(59);
    expect(toExcelDateSerial('1900-03-01')).toBe(61);
    expect(toExcelDateSerial('2020-01-01')).toBe(43831);
    expect(toExcelDateSerial('2024-05-15')).toBe(45427);
    expect(toExcelDateSerial('2026-12-27')).toBe(46383);
  });

  it('returns null for empty or invalid dates', () => {
    expect(toExcelDateSerial('')).toBeNull();
    expect(toExcelDateSerial(null)).toBeNull();
    expect(toExcelDateSerial('invalid-date')).toBeNull();
  });
});

describe('buildExcelHtml date serials & MASA KERJA', () => {
  it('emits x:num serials on $B$3, daily DATE cells, and Mulai Kerja cells so Excel parses May/Aug/Oct/Dec', () => {
    const days = [
      { iso: '2026-12-26', dayNum: 26, weekdayShort: 'Sab', weekdayIndex: 6 },
      { iso: '2026-12-27', dayNum: 27, weekdayShort: 'Min', weekdayIndex: 0 },
    ];
    const employees = [
      { id: 'e-may', nip: '1', name: 'Mei Employee', joinDate: '2024-05-15', offWeekdays: [] },
      { id: 'e-aug', nip: '2', name: 'Agu Employee', joinDate: '2023-08-10T00:00:00Z', offWeekdays: [] },
      { id: 'e-oct', nip: '3', name: 'Okt Employee', joinDate: '2022-10-05', offWeekdays: [] },
      { id: 'e-dec', nip: '4', name: 'Des Employee', joinDate: '2024-12-12', offWeekdays: [] },
      { id: 'e-empty', nip: '5', name: 'No Join Date', joinDate: null, offWeekdays: [] },
    ];

    const html = buildExcelHtml(days, employees, [], []);

    // $B$3 period end date (2026-12-27)
    expect(html).toContain('x:num="46383">27-Dec-2026</td>');

    // Daily DATE cells
    expect(html).toContain('x:num="46382">26-Dec-2026</td>');

    // Mulai Kerja row with serials for May, Aug (ISO timestamp), Oct, Dec
    const joinRowMatch = html.match(/<tr>[\s\S]*?Mulai Kerja<\/td>([\s\S]*?)<td style="border:none;/);
    expect(joinRowMatch).toBeTruthy();
    const joinRowCells = [...joinRowMatch[1].matchAll(/<td([^>]*)>([^<]*)<\/td>/g)];
    expect(joinRowCells).toHaveLength(5);
    expect(joinRowCells[0][1]).toContain('x:num="45427"');
    expect(joinRowCells[0][2]).toBe('15-May-2024');
    expect(joinRowCells[1][1]).toContain(`x:num="${toExcelDateSerial('2023-08-10')}"`);
    expect(joinRowCells[1][2]).toBe('10-Aug-2023');
    expect(joinRowCells[2][1]).toContain(`x:num="${toExcelDateSerial('2022-10-05')}"`);
    expect(joinRowCells[2][2]).toBe('05-Oct-2022');
    expect(joinRowCells[3][1]).toContain(`x:num="${toExcelDateSerial('2024-12-12')}"`);
    expect(joinRowCells[3][2]).toBe('12-Dec-2024');
    expect(joinRowCells[4][1]).not.toContain('x:num=');
    expect(joinRowCells[4][2]).toBe('');

    // MASA KERJA row keeps DATEDIF formula and non-empty Indonesian fallback text
    const tenureRowMatch = html.match(/<tr>[\s\S]*?MASA KERJA<\/td>([\s\S]*?)<td style="border:none;/);
    expect(tenureRowMatch).toBeTruthy();
    const tenureCells = [...tenureRowMatch[1].matchAll(/<td([^>]*)>([^<]*)<\/td>/g)];
    expect(tenureCells).toHaveLength(5);
    for (let i = 0; i < 4; i += 1) {
      expect(tenureCells[i][1]).toContain('DATEDIF(');
      expect(tenureCells[i][2]).toContain('Tahun');
      expect(tenureCells[i][2]).toContain('Bulan');
      expect(tenureCells[i][2]).toContain('Hari');
    }
    expect(tenureCells[4][2]).toBe('');
  });
});
