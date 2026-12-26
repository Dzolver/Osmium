/** Code languages: finding, loading and coloring them. Large ones load when a note uses them. */
import { LanguageDescription, type Language } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { highlightTree } from '@lezer/highlight';
import { COMMON_LANGUAGES, languageOf, type CodeLanguageChoice } from '../../shared/code/languageNames';
import { codeHighlighter } from './codeTags';
import { cppLanguage, shaderLanguage } from './cppLanguage';

/** Longer code is shown without colors, so that a note with a huge log stays fast. */
export const MAX_COLORED = 300_000;

const described = new Map<string, LanguageDescription | null>();
function describe(key: string): LanguageDescription | null {
  let d = described.get(key);
  if (d === undefined) {
    d = languages.find((l) => l.alias.includes(key) || l.name.toLowerCase() === key) ?? languages.find((l) => l.extensions.includes(key)) ?? null;
    if (described.size > 500) described.clear();
    described.set(key, d);
  }
  return d;
}

/** For the editor: a language, or how to load it. */
export function findLanguage(info: string): Language | LanguageDescription | null {
  const l = languageOf(info);
  if (l.kind === 'cpp') return cppLanguage;
  if (l.kind === 'shader') return shaderLanguage;
  return l.kind === 'other' ? describe(l.key) : null;
}

/** The name shown on a block; the first word itself for a language nobody knows. */
export function languageLabel(info: string, unreal = false): string {
  const l = languageOf(info, unreal);
  if (l.kind !== 'other') return l.name;
  return describe(l.key)?.name ?? info.split(/\s+/)[0].slice(0, 30);
}

/** Every language for the menu, the usual ones first. */
export function languageChoices(): CodeLanguageChoice[] {
  const known = new Set(COMMON_LANGUAGES.map((c) => c.name.toLowerCase()).concat('properties files', 'c'));
  return [...COMMON_LANGUAGES, ...languages.filter((l) => !known.has(l.name.toLowerCase())).map((l) => ({ name: l.name, info: (l.alias.find((a) => !/\s/.test(a)) ?? l.extensions[0] ?? l.name.toLowerCase()).toLowerCase(), words: l.alias.join(' ') })).sort((a, b) => a.name.localeCompare(b.name))];
}

export interface CodePiece {
  text: string;
  cls: string;
}

function lineParts(code: string, lang: Language): CodePiece[][] {
  const lines: CodePiece[][] = [[]];
  const add = (text: string, cls: string) => {
    const parts = text.split('\n');
    parts.forEach((p, i) => {
      if (i) lines.push([]);
      if (p) lines[lines.length - 1].push({ text: p, cls });
    });
  };
  let at = 0;
  highlightTree(lang.parser.parse(code), codeHighlighter, (from, to, cls) => {
    if (from > at) add(code.slice(at, from), '');
    add(code.slice(from, to), cls);
    at = to;
  });
  add(code.slice(at), '');
  return lines;
}

const kept = new Map<string, CodePiece[][]>();
const KEEP = 200;

/** The colored lines, or a promise while the language is loading, or null where there is nothing to color. */
export function colorCode(code: string, info: string): CodePiece[][] | Promise<CodePiece[][] | null> | null {
  if (code.length > MAX_COLORED) return null;
  const found = findLanguage(info);
  if (!found) return null;
  const key = `${info}\n${code}`;
  const old = kept.get(key);
  if (old) return old;
  const color = (lang: Language) => {
    const lines = lineParts(code, lang);
    if (kept.size >= KEEP) kept.delete(kept.keys().next().value!);
    kept.set(key, lines);
    return lines;
  };
  if (!(found instanceof LanguageDescription)) return color(found);
  if (found.support) return color(found.support.language);
  return found.load().then((s) => color(s.language), () => null);
}
