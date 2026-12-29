/** Links to sheets and maps that stand alone on their line: notes show the file there. Pure. */
import { parseWikiLinkContent } from '../parser/markdownParser';
import { isMapPath } from '../map/mapTypes';
import { isSheetPath } from './model';

/** Files that a note shows in place of a link to them. */
export const isShownPath = (p: string): boolean => isSheetPath(p) || isMapPath(p);

export interface SheetLine {
  /** Of the link itself, without spaces around it. */
  from: number;
  to: number;
  /** File name or path, as written. */
  file: string;
  /** After the #: "Sheet1!A7:H15", or empty. */
  target: string;
  alias?: string;
  embed: boolean;
}

const MAYBE = /\.(?:xlsx|xlsm|csv|tsv|osmap)\b/i;
const LINE = /^( {0,3})(!?)\[\[([^[\]\r\n]+)\]\][ \t]*$/;

export function sheetLines(text: string): SheetLine[] {
  if (!MAYBE.test(text)) return [];
  const out: SheetLine[] = [];
  let at = 0;
  let fence = '';
  for (const raw of text.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (f) {
      if (!fence) fence = f;
      else if (f[0] === fence[0] && f.length >= fence.length) fence = '';
    } else if (!fence) {
      const m = LINE.exec(line);
      if (m) {
        const link = parseWikiLinkContent(m[3]);
        if (isShownPath(link.target)) {
          const from = at + m[1].length;
          out.push({ from, to: from + m[2].length + m[3].length + 4, file: link.target, target: link.heading ?? '', alias: link.alias, embed: m[2] === '!' });
        }
      }
    }
    at += raw.length + 1;
  }
  return out;
}

export const sheetLink = (l: SheetLine, target: string) => `${l.embed ? '!' : ''}[[${l.file}${target ? `#${target}` : ''}${l.alias ? `|${l.alias}` : ''}]]`;
