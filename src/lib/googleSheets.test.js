import { describe, it, expect } from 'vitest';
import { planUpload, planSync, ticketFromRow, quoteTab, ticketRow, headerRow } from './googleSheets.js';

const tk = (id, extra = {}) => ({ id, flight: 'VN 213', flightDate: '2026-11-22', name: 'NGUYEN/AN', seat: '12A', raw: 'M1X', note: '', savedAt: 1, ...extra });
const group = (tickets, flight = 'VN 213') => ({ flight, flightDate: '2026-11-22', tickets });

describe('planUpload', () => {
  it('writes a header and appends rows to an empty tab', () => {
    const { data, added, updated } = planUpload([group([tk('a', { savedAt: 2 }), tk('b', { savedAt: 1 })])]);
    expect(added).toBe(2);
    expect(updated).toBe(0);
    expect(data.map((d) => d.range)).toEqual(["'VN213 22-11'!A1:J1", "'VN213 22-11'!A2:J2", "'VN213 22-11'!A3:J3"]);
    expect(data[0].values[0]).toEqual(headerRow());
    expect(data[1].values[0][9]).toBe('b'); // oldest first
  });

  it('updates rows already in the sheet and appends new ones after the last row', () => {
    const existing = new Map([['VN213 22-11', [headerRow(), ['', '', '', '', '', '', '', '', '', 'a'], [], ['', '', '', '', '', '', '', '', '', 'c']]]]);
    const { data, added, updated } = planUpload([group([tk('a', { note: 'late' }), tk('b')])], existing);
    expect(updated).toBe(1);
    expect(added).toBe(1);
    expect(data.map((d) => d.range)).toEqual(["'VN213 22-11'!A2:J2", "'VN213 22-11'!A5:J5"]);
    expect(data[0].values[0][8]).toBe('late');
  });

  it('keeps flights in separate tabs', () => {
    const { data } = planUpload([group([tk('a')]), group([tk('b', { flight: 'VJ 1' })], 'VJ 1')]);
    expect(data.map((d) => d.range)).toContain("'VJ1 22-11'!A2:J2");
  });
});

const RAW = 'M1DOE/JOHN MR         EABC123 SGNKULMH 0759 322Y026D0010 100';
const row = (id, extra = {}) =>
  ticketRow({ id, flight: 'MH 0759', flightDate: '2026-11-18', from: 'SGN', to: 'KUL', name: 'DOE/JOHN', seat: '30F', raw: RAW, note: 'wheelchair', savedAt: new Date(2026, 10, 18, 8, 5, 9).getTime(), ...extra });

describe('ticketFromRow', () => {
  it('rebuilds a ticket, letting the sheet columns win over the barcode', () => {
    expect(ticketFromRow(row('a'))).toMatchObject({ id: 'a', pnr: 'ABC123', seat: '30F', note: 'wheelchair', flightDate: '2026-11-18', savedAt: new Date(2026, 10, 18, 8, 5, 9).getTime() });
  });

  it('rejects rows without an id or a readable barcode', () => {
    expect(ticketFromRow(row(''))).toBeNull();
    expect(ticketFromRow(row('a', { raw: 'hello' }))).toBeNull();
  });
});

describe('planSync', () => {
  const tabs = new Map([
    ['MH0759 18-11', [headerRow(), row('a'), row('b'), [], row('', { name: 'TYPED' }), row('b')]],
    ['My notes', [['anything'], ['else']]],
  ]);

  it('downloads what is only in the sheet and uploads what is only here', () => {
    const { toDownload, toUpload, skipped } = planSync([tk('a'), tk('c')], tabs);
    expect(toDownload.map((x) => x.id)).toEqual(['b']);
    expect(toUpload.map((x) => x.id)).toEqual(['c']);
    expect(skipped).toBe(1);
  });

  it('does nothing the second time', () => {
    const first = planSync([tk('a')], new Map([['x', [headerRow(), row('a')]]]));
    expect(first).toEqual({ toDownload: [], toUpload: [], skipped: 0 });
  });
});

describe('helpers', () => {
  it('quotes tab names for A1 ranges', () => {
    expect(quoteTab("O'Hare")).toBe("'O''Hare'");
  });

  it('builds a row with the id last', () => {
    const row = ticketRow(tk('x', { from: 'SGN', to: 'HAN' }));
    expect(row).toHaveLength(10);
    expect(row[3]).toBe('SGN');
    expect(row[9]).toBe('x');
  });
});
