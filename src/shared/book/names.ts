/** Finds the names of notes in running text (0.33), quickly even with tens of thousands of notes. Pure. */
import type { ParsedNote } from '../types';

export interface NameHit {
  from: number;
  to: number;
  path: string;
}
interface Entry {
  path: string;
  /** The word that must have a capital letter, or -1: a note "Rose" isn't meant by "she rose". */
  capital: number;
}
const WORD = /[\p{L}\p{N}]+/gu;
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;

function longestFirst(m: Map<string, number[]>, key: string, n: number): void {
  const l = m.get(key);
  if (!l) m.set(key, [n]);
  else if (!l.includes(n)) l.push(n), l.sort((a, b) => b - a);
}

export class NameIndex {
  /** By the lowercase words of the name, joined by spaces. */
  private readonly byName = new Map<string, Entry[]>();
  /** How many words the names that begin with a word have, most first. So no list of names is ever walked through. */
  private readonly lengths = new Map<string, number[]>();
  /** Names in scripts without spaces between words, or with endings joined to them. */
  private readonly joined = new Map<string, string>();
  private readonly joinedLengths = new Map<string, number[]>();
  readonly size: number = 0;

  constructor(notes: Record<string, ParsedNote>, leaveOut: (n: ParsedNote) => boolean = () => false) {
    for (const n of Object.values(notes)) {
      if (leaveOut(n)) continue;
      for (const name of new Set([n.title, n.path.split('/').pop()!.replace(/\.md$/i, ''), ...n.aliases])) this.add(name.trim(), n.path);
    }
  }

  private add(name: string, path: string): void {
    if (CJK.test(name)) {
      if (name.length < 2) return;
      if (this.joined.has(name)) return;
      this.joined.set(name, path);
      longestFirst(this.joinedLengths, name[0], name.length);
      (this as { size: number }).size++;
      return;
    }
    const words = (name.match(WORD) ?? []).map((w) => w.toLowerCase());
    // Numbers and very short words are never meant as a name.
    if (!words.length || words.length > 8 || name.length < 3 || words.every((w) => /^\p{N}+$/u.test(w))) return;
    const raw = name.match(WORD)!;
    const caps = raw.map((w, i) => (/^\p{Lu}/u.test(w) ? i : -1)).filter((i) => i >= 0);
    // "the Lamplighter" in a sentence is the note "The Lamplighter".
    const e: Entry = { path, capital: caps.find((i) => !/^(?:the|an?)$/.test(words[i])) ?? caps[0] ?? -1 };
    const key = words.join(' ');
    const list = this.byName.get(key);
    if (list) list.push(e);
    else this.byName.set(key, [e]);
    longestFirst(this.lengths, words[0], words.length);
    (this as { size: number }).size++;
  }

  /** Names in `text`, from left to right; the longest one wins where they overlap. */
  find(text: string): NameHit[] {
    const out: NameHit[] = [];
    if (!this.size) return out;
    const words = [...text.matchAll(WORD)].map((m) => ({ raw: m[0], w: m[0].toLowerCase(), from: m.index, to: m.index + m[0].length }));
    for (let i = 0; i < words.length; ) {
      const hit = this.at(text, words, i);
      if (hit) {
        out.push({ from: words[i].from, to: words[hit.last].to, path: hit.path });
        i = hit.last + 1;
      } else i++;
    }
    if (this.joined.size) {
      const words = out.length;
      let next = 0;
      for (let i = 0; i < text.length; i++) {
        while (next < words && out[next].to <= i) next++;
        const n = this.joinedLengths.get(text[i])?.find((l) => this.joined.has(text.slice(i, i + l)));
        if (!n || (next < words && out[next].from < i + n)) continue;
        out.push({ from: i, to: i + n, path: this.joined.get(text.slice(i, i + n))! });
        i += n - 1;
      }
    }
    return this.joined.size ? out.sort((a, b) => a.from - b.from) : out;
  }

  private at(text: string, words: Array<{ raw: string; w: string; from: number; to: number }>, i: number): { last: number; path: string } | null {
    const lengths = this.lengths.get(words[i].w);
    if (!lengths) return null;
    // What the text says from here on, as far as the words belong together
    const said = [words[i].w];
    while (said.length < lengths[0]) {
      const k = i + said.length;
      if (!words[k] || !/^[\s'’.,-]{1,3}$/.test(text.slice(words[k - 1].to, words[k].from))) break;
      said.push(`${said[said.length - 1]} ${words[k].w}`);
    }
    for (const n of lengths) {
      const e = this.byName.get(said[n - 1] ?? '')?.find((q) => q.capital < 0 || /^\p{Lu}/u.test(words[i + q.capital].raw));
      if (e) return { last: i + n - 1, path: e.path };
    }
    return null;
  }

  /** The name at a position: around it, or just before it while typing. */
  nameAt(text: string, at: number): NameHit | null {
    return this.find(text).find((h) => at >= h.from && at <= h.to + 1) ?? null;
  }
}
