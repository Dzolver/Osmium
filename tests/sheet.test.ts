import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { strToU8 } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SheetFiles } from '../src/main/services/sheetFiles';
import { VaultService } from '../src/main/services/vaultService';
import { fromR1C1 } from '../src/renderer/sheet/pasteTable';
import { sortN, splitText } from '../src/renderer/sheet/googleFunctions';
import { decodeSheetPeer, encodeSheetPeer } from '../src/renderer/sheet/sheetPeers';
import { forDark, onPaper } from '../src/renderer/sheet/sheetColors';
import { readCsv, writeCsv } from '../src/shared/sheet/csv';
import { checkEdits, readPart } from '../src/shared/sheet/edits';
import { autoHeights, CfTester, gridSizes, indexAt, linesOf, searchBook, shownText, todaySerial } from '../src/shared/sheet/grid';
import { sheetLines, sheetLink } from '../src/shared/sheet/links';
import { cellKey, emptyBook, newTab, type SheetBook } from '../src/shared/sheet/model';
import { colIndex, colName, fromFileFormula, isGoogleOnly, parseRange, parseSheetTarget, quoteSheet, rangeName, shiftFormula, toFileFormula } from '../src/shared/sheet/refs';
import { fromUniver, toUniver, type UniverBook } from '../src/shared/sheet/univer';
import { readXlsx, unzipParts } from '../src/shared/sheet/xlsxRead';
import { createXlsx, packParts, writeXlsx } from '../src/shared/sheet/xlsxWrite';

const at = (ref: string) => {
  const g = parseRange(ref)!;
  return cellKey(g.r1, g.c1);
};

/** A small invented workbook with a bit of everything. */
function sample(): SheetBook {
  const book = emptyBook('Tides');
  book.looks.push({ name: 'Arial', size: 14, bold: true, fill: '#D9EAD3', align: 'center' }, { name: 'Arial', size: 10, format: '"$"#,##0.00' }, { name: 'Arial', size: 10, wrap: true, border: { top: { style: 'thin', color: '#FF0000' } } });
  const [t] = book.tabs;
  const set = (ref: string, v: string | number | boolean | null, more: object = {}) => t.cells.set(at(ref), { v, s: 0, ...more });
  set('A1', 'Lantern Coast', { s: 1 });
  set('A2', 'Lamp oil & "rope" <new>');
  set('B2', 4.5, { s: 2 });
  set('C2', 9, { f: 'B2*2', s: 2 });
  set('A3', 'one\ntwo', { s: 3 });
  set('B3', true);
  set('C3', '#DIV/0!', { f: '1/0', error: true });
  set('A4', 'parle', { rich: [{ text: 'parl' }, { text: 'e', underline: true, color: '#CC0000' }] });
  set('D2', 'a', { f: 'SPLIT("a,b",",")', wrapped: true, ref: 'D2:E2' });
  set('E2', 'b', { spill: true });
  t.merges.push(parseRange('A1:C1')!);
  t.rowCount = 4;
  t.colCount = 5;
  t.cols.set(0, { w: 180 });
  t.rows.set(0, { h: 40 });
  t.rows.set(2, { hidden: true });
  t.freeze = { rows: 1, cols: 0 };
  t.filter = { ...parseRange('A2:C4')!, columns: [{ col: 1, values: ['4.5'] }] };
  t.cf.push(
    { ranges: [parseRange('B2:B9')!], type: 'cellIs', operator: 'greaterThan', formulas: ['3'], look: { fill: '#FFCC00' }, priority: 1 },
    { ranges: [parseRange('C2:C9')!], type: 'iconSet', formulas: [], priority: 2, icons: { set: '3Arrows', showValue: true, stops: [{ type: 'percent', value: '0' }, { type: 'percent', value: '33' }, { type: 'percent', value: '67' }] } }
  );
  t.dv.push({ ranges: [parseRange('D3:D9')!], type: 'list', formula1: '"Open,Paid"', allowBlank: true, arrow: true, strict: true });
  book.tabs.push(newTab('Second & third'));
  book.names.push({ name: 'Price', ref: 'Tides!$B$2' });
  return book;
}

describe('cell references', () => {
  it('names and reads columns and ranges', () => {
    expect([0, 25, 26, 701, 702, 16383].map(colName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA', 'XFD']);
    expect(colIndex('XFD')).toBe(16383);
    for (const r of ['B7', 'A1:C3', 'B:D', '2:5']) expect(rangeName(parseRange(r)!)).toBe(r);
    expect(rangeName(parseRange('$C$3:A1')!)).toBe('A1:C3');
    for (const bad of ['', 'A0', 'XFE1', 'A1:', 'hello', 'A1048577']) expect(parseRange(bad)).toBeNull();
  });
  it('reads the part of a link after the #', () => {
    expect(parseSheetTarget("'My ''own'' Sheet'!A1:B2")).toEqual({ sheet: "My 'own' Sheet", range: parseRange('A1:B2') });
    expect(parseSheetTarget('Budget')).toEqual({ sheet: 'Budget', range: null });
    expect(parseSheetTarget('B2')).toEqual({ sheet: null, range: parseRange('B2') });
    expect(quoteSheet('Tides')).toBe('Tides');
    expect(quoteSheet("It's")).toBe("'It''s'");
  });
  it('moves formulas and leaves text alone', () => {
    expect(shiftFormula('A1+$B$2&"A1"', 1, 1)).toBe('B2+$B$2&"A1"');
    expect(shiftFormula('A1', -1, 0)).toBe('#REF!');
    expect(toFileFormula('XLOOKUP(1,A:A,B:B)&"IFS("')).toBe('_xlfn.XLOOKUP(1,A:A,B:B)&"IFS("');
    expect(fromFileFormula('_xlfn._xlws.SORT(A1:A3)')).toBe('SORT(A1:A3)');
    expect(isGoogleOnly('SPLIT(A1,",")')).toBe(true);
    expect(isGoogleOnly('"SPLIT("&A1')).toBe(false);
    expect(fromR1C1('=R[-1]C[0]*R1C3&"R1C1"', 4, 1)).toBe('B4*$C$1&"R1C1"');
    expect(fromR1C1('=R[-9]C[0]', 4, 1)).toBeNull();
  });
});

describe('sheet links in notes', () => {
  it('finds links alone on their line, outside code', () => {
    const text = 'See [[a.xlsx]] here\n[[a.xlsx]]\n  ![[b/c.csv#Sheet!A1:B2|Mine]]  \n```\n[[a.xlsx]]\n```\n[[note]]\r\n[[d.TSV]]\r\n';
    const found = sheetLines(text);
    expect(found.map((l) => [l.file, l.target, l.embed])).toEqual([['a.xlsx', '', false], ['b/c.csv', 'Sheet!A1:B2', true], ['d.TSV', '', false]]);
    for (const l of found) expect(text.slice(l.from, l.to)).toBe(sheetLink(l, l.target));
    expect(sheetLink(found[1], 'Other!C3')).toBe('![[b/c.csv#Other!C3|Mine]]');
  });
});

describe('csv', () => {
  it('keeps the file as it was, apart from what changed', () => {
    const bytes = strToU8('\ufeffname;code\r\n"a;b";007\r\nx;12\r\n');
    const { book, shape } = readCsv(bytes, 'p.csv');
    expect(book.tabs[0].cells.get(at('B2'))!.v).toBe('007');
    expect(book.tabs[0].cells.get(at('B3'))!.v).toBe(12);
    expect(writeCsv(book.tabs[0].cells, shape)).toEqual(bytes);
  });
});

describe('xlsx files', () => {
  it('reads back what it writes', () => {
    const made = sample();
    const { book } = readXlsx(createXlsx(made));
    const [t] = book.tabs;
    const cell = (ref: string) => t.cells.get(at(ref))!;
    expect(book.tabs.map((x) => x.name)).toEqual(['Tides', 'Second & third']);
    expect(cell('A2').v).toBe('Lamp oil & "rope" <new>');
    expect(cell('C2')).toMatchObject({ v: 9, f: 'B2*2' });
    expect(cell('C3')).toMatchObject({ v: '#DIV/0!', error: true });
    expect(cell('A3').v).toBe('one\ntwo');
    expect(cell('A4').rich?.[1]).toMatchObject({ text: 'e', underline: true, color: '#CC0000' });
    expect(cell('D2')).toMatchObject({ f: 'SPLIT("a,b",",")', wrapped: true, ref: 'D2:E2', v: 'a' });
    expect(cell('E2')).toMatchObject({ v: 'b', spill: true });
    expect(book.looks[cell('A1').s]).toMatchObject({ bold: true, fill: '#D9EAD3', align: 'center', size: 14 });
    expect(book.looks[cell('B2').s].format).toBe('"$"#,##0.00');
    expect(t.merges.map(rangeName)).toEqual(['A1:C1']);
    expect(t.filter).toEqual(made.tabs[0].filter);
    expect(t.rows.get(2)?.hidden).toBe(true);
    expect(t.freeze).toEqual({ rows: 1, cols: 0 });
    expect(t.cf[0]).toMatchObject({ operator: 'greaterThan', look: { fill: '#FFCC00' } });
    expect(t.cf[1].icons).toEqual(made.tabs[0].cf[1].icons);
    expect(t.dv[0]).toMatchObject({ formula1: '"Open,Paid"', strict: true });
    expect(book.names).toEqual([{ name: 'Price', ref: 'Tides!$B$2' }]);
  });

  it('changes only the parts that were edited', () => {
    const bytes = createXlsx(sample());
    // Something Nebulore doesn't show, as other programs add it.
    const parts = unzipParts(bytes);
    parts['xl/other/thing.bin'] = new Uint8Array([1, 2, 3]);
    const { book, parts: opened } = readXlsx(packParts(parts));
    const same = unzipParts(writeXlsx(opened, book, book));
    for (const [name, data] of Object.entries(parts)) expect(same[name], name).toEqual(data);
    const tab = { ...book.tabs[0], cells: new Map(book.tabs[0].cells) };
    tab.cells.set(at('B2'), { v: 5, s: tab.cells.get(at('B2'))!.s });
    const next = unzipParts(writeXlsx(opened, book, { ...book, tabs: [tab, book.tabs[1]] }));
    expect(next['xl/other/thing.bin']).toEqual(parts['xl/other/thing.bin']);
    expect(next['xl/worksheets/sheet2.xml']).toEqual(parts['xl/worksheets/sheet2.xml']);
    expect(readXlsx(packParts(next)).book.tabs[0].cells.get(at('B2'))!.v).toBe(5);
  });

  it('says so when a file is not a spreadsheet', () => {
    expect(() => readXlsx(strToU8('hello'))).toThrow();
    expect(() => readXlsx(packParts({ 'a.txt': strToU8('x') }))).toThrow(/damaged|isn’t/);
  });
});

describe('between the file and the editor', () => {
  const open = () => {
    const { book } = readXlsx(createXlsx(sample()));
    const opened = toUniver(book, 'x', () => new Map());
    // What the editor works out itself isn't in what it saves: array results are kept apart.
    const data = structuredClone(opened) as UniverBook;
    const spills = { s0: { ranges: { 1: { 3: { startRow: 1, endRow: 1, startColumn: 3, endColumn: 4 } } }, cells: { 1: { 3: { v: 'a', t: 1 }, 4: { v: 'b', t: 1 } } } } };
    data.sheets.s0.cellData![1]![3]!.v = 'a';
    data.sheets.s0.cellData![1]![3]!.t = 1;
    return { book, opened, data, spills };
  };
  it('gives back the same objects when nothing changed', () => {
    const { book, opened, data, spills } = open();
    const after = fromUniver(data, book, opened, spills);
    after.tabs.forEach((t, i) => {
      expect(t.cells).toBe(book.tabs[i].cells);
      expect(t.cf).toBe(book.tabs[i].cf);
      expect(t.dv).toBe(book.tabs[i].dv);
      expect(t.merges).toBe(book.tabs[i].merges);
      expect(t.filter).toEqual(book.tabs[i].filter);
      expect([...t.rows]).toEqual([...book.tabs[i].rows]);
      expect([...t.cols]).toEqual([...book.tabs[i].cols]);
    });
    expect(after.names).toBe(book.names);
    expect(after.looks).toEqual(book.looks);
  });
  it('takes over changes', () => {
    const { book, opened, data, spills } = open();
    data.sheets.s0.cellData![5] = { 0: { v: 'new', t: 1, s: { bl: 1, bg: { rgb: 'rgb(1, 2, 3)' } } } };
    data.sheets.s0.mergeData = [];
    const t = fromUniver(data, book, opened, spills);
    const cell = t.tabs[0].cells.get(at('A6'))!;
    expect(cell.v).toBe('new');
    expect(t.looks[cell.s]).toMatchObject({ bold: true, fill: '#010203' });
    expect(t.tabs[0].merges).toEqual([]);
    expect(t.tabs[0].cells.get(at('A2'))).toBe(book.tabs[0].cells.get(at('A2')));
  });
});

describe('the sheet in a note', () => {
  const measure = (s: string) => s.length * 6;
  it('breaks lines, fits rows and finds cells by position', () => {
    expect(linesOf('one two three', 48, measure)).toEqual(['one two', 'three']);
    expect(linesOf('abcdefghij', 24, measure)).toEqual(['abcd', 'efgh', 'ij']);
    const book = sample();
    const auto = autoHeights(book, book.tabs[0], measure);
    expect(auto.has(0)).toBe(false);
    const g = gridSizes(book.tabs[0], auto, { rows: 10, cols: 5 });
    expect(g.rows.at[1]).toBe(40);
    expect(indexAt(g.rows, 39)).toBe(0);
    expect(indexAt(g.rows, 40)).toBe(1);
    expect(indexAt(g.cols, 1e9)).toBe(g.cols.count - 1);
  });
  it('shows numbers and dates as formatted', () => {
    expect(shownText({ v: 1234.5, s: 0 }, { format: '#,##0.00' }).text).toBe('1,234.50');
    expect(shownText({ v: 46000, s: 0 }, { format: 'yyyy-mm-dd' }).text).toBe('2025-12-09');
    expect(shownText({ v: 0.1 + 0.2, s: 0 }, {}).text).toBe('0.3');
    expect(shownText({ v: true, s: 0 }, {}).text).toBe('TRUE');
  });
  it('colors by rule, first rule first', () => {
    const tab = newTab('x');
    for (const [r, v] of [[0, 1], [1, 5], [2, 9]]) tab.cells.set(cellKey(r, 0), { v, s: 0 });
    tab.cells.set(cellKey(3, 0), { v: todaySerial(), s: 0 });
    const ranges = [parseRange('A1:A3')!];
    tab.cf = [
      { ranges, type: 'cellIs', operator: 'greaterThan', formulas: ['8'], look: { fill: '#111111' }, priority: 1 },
      { ranges, type: 'colorScale', formulas: [], scale: [{ type: 'min', color: '#000000' }, { type: 'max', color: '#FFFFFF' }], priority: 2 },
      { ranges: [parseRange('A4')!], type: 'timePeriod', period: 'today', formulas: [], look: { bold: true }, priority: 3 },
    ];
    const t = new CfTester(tab);
    const look = (r: number) => t.at(r, 0, tab.cells.get(cellKey(r, 0)))?.look;
    expect(look(0)?.fill).toBe('#000000');
    expect(look(1)?.fill).toBe('#808080');
    expect(look(2)?.fill).toBe('#111111');
    expect(look(3)?.bold).toBe(true);
  });
  it('searches all sheets that are shown', () => {
    const book = sample();
    book.tabs[1].cells.set(0, { v: 'LAMP', s: 0 });
    expect(searchBook(book, 'lamp').map((h) => [h.tab, h.r, h.c])).toEqual([[0, 1, 0], [1, 0, 0]]);
    expect(searchBook(book, '$4.50').length).toBe(1);
    book.tabs[1].hidden = true;
    expect(searchBook(book, 'lamp').length).toBe(1);
    expect(searchBook(book, '  ')).toEqual([]);
  });
  it('turns colors for dark and paper pages', () => {
    expect(forDark([255, 255, 255], [23, 23, 23])).toEqual([23, 23, 23]);
    expect(forDark([0, 0, 0], [23, 23, 23])).toEqual([255, 255, 255]);
    const [r, g, b] = forDark([255, 200, 200], [0, 0, 0]);
    expect(r).toBeGreaterThan(g);
    expect(g).toBe(b);
    expect(onPaper([255, 0, 0], [255, 255, 255], true)).toEqual([76, 76, 76]);
  });
});

describe('Google functions', () => {
  it('split and sort like Google Sheets', () => {
    expect(splitText('a, 2,,b', ', ')).toEqual(['a', 2, 'b']);
    expect(splitText('a, 2,,b', ', ', false)).toEqual(['a', '2,,b']);
    expect(splitText('a,,b', ',', true, false)).toEqual(['a', '', 'b']);
    const rows = [['x', 3], ['y', 9], ['z', 9], ['w', 1]];
    expect(sortN(rows, 2, 0, [1, false])).toEqual([['y', 9], ['z', 9]]);
    expect(sortN(rows, 1, 1, [1, false])).toEqual([['y', 9], ['z', 9]]);
    expect(sortN(rows, 2, 2, [1, false])).toEqual([['y', 9], ['x', 3]]);
  });
});

describe('Claude and other people', () => {
  it('reads parts and checks changes', () => {
    const book = sample();
    expect(readPart(book, undefined, 'A2:C2', 'formulas').rows).toEqual([['Lamp oil & "rope" <new>', 4.5, '=B2*2']]);
    expect(readPart(book, 'tides', 'B2', 'text').rows).toEqual([['$4.50']]);
    expect(() => readPart(book, 'Nope', undefined, 'values')).toThrow(/Tides/);
    expect(() => checkEdits({ cells: [{ at: '2B', values: [[1]] }] }, false)).toThrow(/2B/);
    expect(() => checkEdits({ cells: [{ at: 'B2', values: [['=A1']] }] }, true)).toThrow(/\.csv/);
    expect(() => checkEdits({ cells: [{ at: 'B2', values: [['ok']] }] }, true)).not.toThrow();
  });
  it('takes presence only in the right form', () => {
    const p = { id: 'x', name: 'Ada', editing: true };
    expect(decodeSheetPeer(encodeSheetPeer(p))).toEqual(p);
    expect(decodeSheetPeer(btoa('{"board":1,"id":"x"}'))).toBeNull();
    expect(decodeSheetPeer('%%%')).toBeNull();
    expect(decodeSheetPeer(encodeSheetPeer({ ...p, name: 'n'.repeat(3000) }))).toBeNull();
  });
});

describe('saving', () => {
  const dirs: string[] = [];
  afterEach(async () => {
    vi.restoreAllMocks();
    for (const d of dirs.splice(0)) await fs.rm(d, { recursive: true, force: true });
  });
  const setup = async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'osm-sheet-'));
    dirs.push(dir);
    const vault = new VaultService({ enableWatcher: false });
    await vault.openVault(dir);
    const file = path.join(dir, 'A.csv');
    await fs.writeFile(file, 'one');
    return { dir, file, files: new SheetFiles(vault) };
  };
  it('backs up once and never overwrites someone else’s change', async () => {
    const { dir, file, files } = await setup();
    const { stamp } = await files.read('A.csv');
    const first = await files.save('A.csv', strToU8('two'), stamp);
    expect(first).toMatchObject({ ok: true });
    const second = await files.save('A.csv', strToU8('three'), first.ok && first.stamp);
    expect(second.ok).toBe(true);
    const kept = await fs.readdir(path.join(dir, '.osmium/backups/sheets/A.csv'));
    expect(kept.length).toBe(1);
    expect(await fs.readFile(path.join(dir, '.osmium/backups/sheets/A.csv', kept[0]), 'utf8')).toBe('one');
    expect(await fs.readdir(path.join(dir, '.osmium/tmp'))).toEqual([]);
    await fs.writeFile(file, 'theirs');
    expect(await files.save('A.csv', strToU8('mine'), second.ok && second.stamp)).toEqual({ ok: false, reason: 'changed' });
    expect(await fs.readFile(file, 'utf8')).toBe('theirs');
    await fs.rm(file);
    expect(await files.save('A.csv', strToU8('mine'), 'x')).toEqual({ ok: false, reason: 'gone' });
  });
  it('leaves a file alone that another app holds', async () => {
    const { dir, file, files } = await setup();
    const { stamp } = await files.read('A.csv');
    vi.spyOn(fs, 'rename').mockRejectedValueOnce(Object.assign(new Error('busy'), { code: 'EPERM' }));
    expect(await files.save('A.csv', strToU8('two'), stamp)).toEqual({ ok: false, reason: 'locked' });
    expect(await fs.readFile(file, 'utf8')).toBe('one');
    expect(await fs.readdir(path.join(dir, '.osmium/tmp'))).toEqual([]);
  });
  it('writes only sheets, only inside the vault', async () => {
    const { files } = await setup();
    await expect(files.save('note.md', strToU8('x'), '')).rejects.toThrow();
    await expect(files.save('.osmium/x.csv', strToU8('x'), '')).rejects.toThrow();
    await expect(files.save('A.xlsx', strToU8('x'), '')).rejects.toThrow(/spreadsheet/);
    await expect(files.read('../x.csv')).rejects.toThrow();
  });
});
