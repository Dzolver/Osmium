import { describe, expect, it } from 'vitest';
import { getReleaseNoteForVersion } from '../src/shared/changelog';
import {
  addTableColumn,
  addTableRow,
  createMarkdownTable,
  deleteTableColumn,
  deleteTableRow,
  moveTableColumn,
  moveTableRow,
  parseMarkdownTable,
  serializeMarkdownTable,
  updateTableCell,
} from '../src/shared/parser/tableUtils';
import { fixGrammar, summarizeText } from '../src/shared/text/textTransforms';

describe('fixGrammar & summarizeText', () => {
  it('fixes capitalization, contractions, typos, duplicate words, and preserves wikilinks', () => {
    const raw = `i cant beleive teh the guild met a elder near [[Ashen Bastion]]`;
    const fixed = fixGrammar(raw);
    expect(fixed).toBe(
      `I can't believe the guild met an elder near [[Ashen Bastion]].`
    );
  });

  it('summarizes multi-sentence notes into concise highlights', () => {
    const passage = `The Iron Lantern Guild guards the western passes of the Northern Reach. During the Glass Eclipse, Lyra Vance discovered Aether Quartz inside the Rift of Cinders. Meanwhile, Archivist Corvus catalogs ancient celestial charts in Virelia Spire. Both factions now contest excavation rights around the rift. Secret letters continue to pass between the two leaders every winter.`;
    const summary = summarizeText(passage, 2);
    expect(summary.length).toBeLessThan(passage.length);
    expect(summary).toContain('- ');
  });
});

describe('Markdown Table parsing & drag-reorder operations', () => {
  it('parses, reorders columns and rows, edits cells, and serializes back to GFM', () => {
    const md = createMarkdownTable(2, 3);
    const parsed = parseMarkdownTable(md)!;
    expect(parsed).not.toBeNull();
    expect(parsed.headers).toEqual(['Column 1', 'Column 2', 'Column 3']);
    expect(parsed.rows).toHaveLength(2);

    let updated = updateTableCell(parsed, 0, 0, 'Lyra');
    updated = updateTableCell(updated, 1, 0, 'Corvus');
    updated = updateTableCell(updated, 0, 2, 'Bastion');

    // Drag column 0 -> column 2
    const colMoved = moveTableColumn(updated, 0, 2);
    expect(colMoved.headers).toEqual(['Column 2', 'Column 3', 'Column 1']);
    expect(colMoved.rows[0]).toEqual(['', 'Bastion', 'Lyra']);

    // Drag row 0 -> row 1
    const rowMoved = moveTableRow(colMoved, 0, 1);
    expect(rowMoved.rows[0][2]).toBe('Corvus');
    expect(rowMoved.rows[1][2]).toBe('Lyra');

    const withExtra = deleteTableColumn(deleteTableRow(addTableColumn(addTableRow(rowMoved)), 2), 3);
    const roundTrip = parseMarkdownTable(serializeMarkdownTable(withExtra))!;
    expect(roundTrip.headers).toEqual(withExtra.headers);
    expect(roundTrip.rows).toEqual(withExtra.rows);
  });

  it('provides changelog release notes for v0.1.2', () => {
    const rel = getReleaseNoteForVersion('0.1.2');
    expect(rel.version).toBe('0.1.2');
    expect(rel.highlights.length).toBeGreaterThanOrEqual(4);
  });
});
