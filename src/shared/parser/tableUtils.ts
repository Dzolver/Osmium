export type TableAlignment = 'left' | 'center' | 'right' | 'none';

export interface ParsedTable {
  headers: string[];
  alignments: TableAlignment[];
  rows: string[][];
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);

  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i++;
    } else if (trimmed[i] === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += trimmed[i];
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseAlignmentCell(cell: string): TableAlignment | null {
  const t = cell.trim();
  if (!/^:?-{2,}:?$/.test(t)) return null;
  const left = t.startsWith(':');
  const right = t.endsWith(':');
  if (left && right) return 'center';
  if (left) return 'left';
  if (right) return 'right';
  return 'none';
}

export function parseMarkdownTable(blockText: string): ParsedTable | null {
  const lines = blockText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return null;
  if (!lines[0].includes('|') || !lines[1].includes('|')) return null;

  const headers = splitTableRow(lines[0]);
  const sepCells = splitTableRow(lines[1]);
  if (headers.length === 0 || sepCells.length !== headers.length) return null;

  const alignments: TableAlignment[] = [];
  for (const sc of sepCells) {
    const a = parseAlignmentCell(sc);
    if (!a) return null;
    alignments.push(a);
  }

  const rows: string[][] = [];
  for (let i = 2; i < lines.length; i++) {
    if (!lines[i].includes('|')) return null;
    const rawCells = splitTableRow(lines[i]);
    const padded = Array.from({ length: headers.length }, (_, idx) => rawCells[idx] ?? '');
    rows.push(padded);
  }

  return { headers, alignments, rows };
}

export function serializeMarkdownTable(table: ParsedTable): string {
  const colCount = table.headers.length;
  const widths = Array.from({ length: colCount }, (_, colIdx) => {
    let max = Math.max(3, (table.headers[colIdx] ?? '').length);
    for (const row of table.rows) {
      max = Math.max(max, (row[colIdx] ?? '').length);
    }
    return max;
  });

  const escapeCell = (val: string) => val.replace(/\|/g, '\\|');

  const formatRow = (cells: string[]) =>
    `| ${cells
      .map((c, idx) => escapeCell(c ?? '').padEnd(widths[idx], ' '))
      .join(' | ')} |`;

  const alignRow = `| ${table.alignments
    .map((align, idx) => {
      const w = widths[idx];
      if (align === 'center') return `:${'-'.repeat(Math.max(1, w - 2))}:`;
      if (align === 'left') return `:${'-'.repeat(Math.max(2, w - 1))}`;
      if (align === 'right') return `${'-'.repeat(Math.max(2, w - 1))}:`;
      return '-'.repeat(w);
    })
    .join(' | ')} |`;

  const out = [formatRow(table.headers), alignRow];
  for (const row of table.rows) {
    out.push(formatRow(row));
  }
  return out.join('\n');
}

export function createMarkdownTable(rows = 2, cols = 3): string {
  const safeCols = Math.max(1, Math.min(8, cols));
  const safeRows = Math.max(1, Math.min(20, rows));
  const headers = Array.from({ length: safeCols }, (_, i) => `Column ${i + 1}`);
  const alignments: TableAlignment[] = Array.from({ length: safeCols }, () => 'none');
  const bodyRows = Array.from({ length: safeRows }, () =>
    Array.from({ length: safeCols }, () => '')
  );
  return serializeMarkdownTable({ headers, alignments, rows: bodyRows });
}

function reorderArray<T>(arr: T[], fromIdx: number, toIdx: number): T[] {
  if (
    fromIdx === toIdx ||
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= arr.length ||
    toIdx >= arr.length
  ) {
    return arr;
  }
  const copy = [...arr];
  const [moved] = copy.splice(fromIdx, 1);
  copy.splice(toIdx, 0, moved);
  return copy;
}

export function moveTableColumn(
  table: ParsedTable,
  fromCol: number,
  toCol: number
): ParsedTable {
  return {
    headers: reorderArray(table.headers, fromCol, toCol),
    alignments: reorderArray(table.alignments, fromCol, toCol),
    rows: table.rows.map((r) => reorderArray(r, fromCol, toCol)),
  };
}

export function moveTableRow(
  table: ParsedTable,
  fromRow: number,
  toRow: number
): ParsedTable {
  return {
    ...table,
    rows: reorderArray(table.rows, fromRow, toRow),
  };
}

export function addTableRow(table: ParsedTable, atIndex?: number): ParsedTable {
  const newRow = Array.from({ length: table.headers.length }, () => '');
  const nextRows = [...table.rows];
  const idx = atIndex === undefined ? nextRows.length : Math.max(0, Math.min(nextRows.length, atIndex));
  nextRows.splice(idx, 0, newRow);
  return { ...table, rows: nextRows };
}

export function deleteTableRow(table: ParsedTable, rowIndex: number): ParsedTable {
  if (table.rows.length <= 1) return table;
  return {
    ...table,
    rows: table.rows.filter((_, idx) => idx !== rowIndex),
  };
}

export function addTableColumn(table: ParsedTable, atIndex?: number): ParsedTable {
  const idx =
    atIndex === undefined
      ? table.headers.length
      : Math.max(0, Math.min(table.headers.length, atIndex));
  const headers = [...table.headers];
  headers.splice(idx, 0, `Column ${headers.length + 1}`);
  const alignments = [...table.alignments];
  alignments.splice(idx, 0, 'none');
  const rows = table.rows.map((r) => {
    const copy = [...r];
    copy.splice(idx, 0, '');
    return copy;
  });
  return { headers, alignments, rows };
}

export function deleteTableColumn(table: ParsedTable, colIndex: number): ParsedTable {
  if (table.headers.length <= 1) return table;
  return {
    headers: table.headers.filter((_, idx) => idx !== colIndex),
    alignments: table.alignments.filter((_, idx) => idx !== colIndex),
    rows: table.rows.map((r) => r.filter((_, idx) => idx !== colIndex)),
  };
}

export function updateTableCell(
  table: ParsedTable,
  rowIndex: number,
  colIndex: number,
  value: string
): ParsedTable {
  if (rowIndex === -1) {
    const headers = table.headers.map((h, i) => (i === colIndex ? value : h));
    return { ...table, headers };
  }
  const rows = table.rows.map((r, rIdx) =>
    rIdx === rowIndex ? r.map((c, cIdx) => (cIdx === colIndex ? value : c)) : r
  );
  return { ...table, rows };
}
