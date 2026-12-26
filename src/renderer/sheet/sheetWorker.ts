/** Reads and writes spreadsheet files away from the window, so typing never waits for a big file. */
import { readCsv, writeCsv, type CsvShape } from '../../shared/sheet/csv';
import { isTextSheet, type SheetBook } from '../../shared/sheet/model';
import { readXlsx } from '../../shared/sheet/xlsxRead';
import { createXlsx, writeXlsx } from '../../shared/sheet/xlsxWrite';

export type SheetTask =
  | { do: 'read'; path: string; bytes: Uint8Array }
  /** `before` is what the file holds now; parts of `after` that are the same object stay as they are. */
  | { do: 'write'; path: string; bytes: Uint8Array; before: SheetBook; after: SheetBook }
  | { do: 'create'; book: SheetBook };

const nameOf = (path: string) => path.split('/').pop()!.replace(/\.[^.]+$/, '');

function run(t: SheetTask): SheetBook | Uint8Array {
  if (t.do === 'create') return createXlsx(t.book);
  const tsv = /\.tsv$/i.test(t.path);
  if (t.do === 'read') return isTextSheet(t.path) ? readCsv(t.bytes, nameOf(t.path), tsv).book : readXlsx(t.bytes).book;
  if (isTextSheet(t.path)) {
    const shape: CsvShape = readCsv(t.bytes, nameOf(t.path), tsv).shape;
    return writeCsv(t.after.tabs[0].cells, shape);
  }
  return writeXlsx(readXlsx(t.bytes).parts, t.before, t.after);
}

self.onmessage = (e: MessageEvent<{ id: number; task: SheetTask }>) => {
  const { id, task } = e.data;
  try {
    self.postMessage({ id, result: run(task) });
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : 'This file can’t be read.' });
  }
};
