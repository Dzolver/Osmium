/**
 * Cleans up what a speech model heard (0.32): numbers as digits, no "uh" or repeated words, and
 * sentences that start and end properly. Only English is touched: "um" and "er" are real words in
 * German and Portuguese.
 */
import { digitsForSpokenNumbers } from './spokenNumbers';

export interface DictationCleanup {
  /** Write spoken numbers with digits. */
  numbers: boolean;
  /** Leave out "uh", "um" and words said twice by accident. */
  fillers: boolean;
}
export const DEFAULT_CLEANUP: DictationCleanup = { numbers: true, fillers: true };
export const cleanupOf = (v: unknown): DictationCleanup => {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { numbers: o.numbers !== false, fillers: o.fillers !== false };
};

const ENGLISH = new Set(
  ('the and of to a is that it was he she they you we with for his her had have not are this but from which there were been their one would what will when who him ' +
    'could my then than your some them these its into two about like just only other now our out up if because how did do does so i’m i\'m it\'s don\'t can as by at be said go').split(' ')
);
/** Without "um" and "er", which are also what we are looking for. */
const OTHERS = new Set(
  ('der die das und ist nicht ein eine ich wir sie mit für auf den dem zu im es le la les des et est une un que qui dans pour pas sur avec je nous vous el los las y en de del por para ' +
    'con una se lo il che di per non sono gli o os as uma não em do da com het een van ik je dat niet op te zijn w z na nie jest to się и в не на что он я с').split(' ')
);

/** Whether this phrase is English; `before` answers for phrases too short to tell ("Um, okay"). */
export function looksEnglish(text: string, before = true): boolean {
  if (/[\u0370-\u1fff\u3040-\u9fff\uac00-\ud7af]/.test(text)) return false;
  let en = 0;
  let other = 0;
  for (const w of text.toLowerCase().match(/[\p{L}'’]+/gu) ?? []) {
    if (ENGLISH.has(w)) en++;
    if (OTHERS.has(w)) other++;
  }
  if (en === other) return before;
  return en > other;
}

const FILLER = /^(?:u+h+m*|u+m+|uhm+|e+r+m*|a+h+m*|h+m+|m{2,}|mhm|u|ehm?)$/i;
/** Replies in which "oh" belongs: "Oh no", "Oh, yes". */
const OH_KEEPS = /^(?:no|yes|yeah|my|well|god|dear|boy|man|come|please|how|what|really|wow|good|great)$/i;
/** Words people do say twice. */
const TWICE = new Set('very really so no yes had that ha ho bye now there knock far long many more never please wait well again'.split(' '));

interface Bit {
  word: string;
  /** Punctuation and spaces after the word. */
  after: string;
}

/** "Uh, so the, the captain walked, um, into" → "So the captain walked into" */
export function withoutFillers(text: string): string {
  const lead = /^[^\p{L}\p{N}]*/u.exec(text)![0];
  let bits: Bit[] = [...text.slice(lead.length).matchAll(/([\p{L}\p{N}]+(?:['’.:,%-][\p{L}\p{N}]+)*%?)([^\p{L}\p{N}]*)/gu)].map((m) => ({ word: m[1], after: m[2] }));
  if (!bits.length) return text;
  let capital = false;

  const kept: Bit[] = [];
  bits.forEach((b, i) => {
    const prev = kept[kept.length - 1];
    const next = bits[i + 1];
    const starts = !prev || /[.!?]/.test(prev.after);
    let filler = FILLER.test(b.word) && !/^(?:ER|UM|U)$/.test(b.word);
    if (/^oh+$/i.test(b.word)) filler = !(next && OH_KEEPS.test(next.word)) && !/[!?]/.test(b.after) && Boolean(next || prev);
    // The start of "Hmm" is often heard as a lone M.
    if (b.word === 'M' && starts && next) filler = true;
    if (!filler) return void kept.push(capital && starts ? { ...b, word: upper(b.word) } : b), void (capital = false);
    if (starts) capital = true;
    if (prev) {
      const end = /[.!?…]+["'”’)\]]*/.exec(b.after)?.[0];
      // "walked, um, into" loses both commas, "however, uh, she" keeps none either: the pause was the filler's.
      if (end && !/[.!?…]/.test(prev.after)) prev.after = `${prev.after.replace(/[,\s]+$/, '')}${end} `;
      else if (/^,\s*$/.test(prev.after) && /^,/.test(b.after)) prev.after = ' ';
    }
  });
  bits = kept;

  // Words and short phrases said twice in a row, and words broken off at the start ("th the").
  const same = (a: number, b: number, n: number) => {
    for (let k = 0; k < n; k++) if (bits[a + k].word.toLowerCase() !== bits[b + k].word.toLowerCase()) return false;
    return true;
  };
  const gapOk = (from: number, to: number) => bits.slice(from, to).every((b) => /^[\s,–—-]*$/.test(b.after));
  for (let i = 0; i < bits.length; ) {
    let cut = 0;
    for (let n = Math.min(4, (bits.length - i) >> 1); n >= 1 && !cut; n--) {
      if (!same(i, i + n, n)) continue;
      const w = bits[i].word;
      // "She. She was born": one word taken for a sentence of its own
      const restart = n === 1 && /^\.\s*$/.test(bits[i].after) && (i === 0 || /[.!?]/.test(bits[i - 1].after)) && /^(?:i|he|she|it|we|you|they|the|a|and|but|so)$/i.test(w);
      if (!restart && !gapOk(i, i + n)) continue;
      if (n === 1) {
        if (TWICE.has(w.toLowerCase()) || /^\p{N}/u.test(w)) continue;
        // Names: "Bora Bora"
        if (/^\p{Lu}\p{Ll}/u.test(w) && /^\p{Lu}/u.test(bits[i + 1].word) && w.length > 3) continue;
      } else if (/^(?:and|or|by|after|to|for|in)$/i.test(bits[i + n - 1].word) || (n === 2 && /^(?:and|by|after)$/i.test(w) && !/^(?:the|a|an|he|she|it|they|we|you|i|his|her)$/i.test(bits[i + 1].word)) || bits.slice(i, i + n).some((b) => /^\p{N}/u.test(b.word)) || bits.slice(i, i + n).every((b) => TWICE.has(b.word.toLowerCase()))) continue;
      cut = n;
    }
    if (!cut && i + 1 < bits.length && /^(?:th|wh|sh|w|b|s|t|d|f|h|k|l|m|n|p|r|st|tr|pr)$/i.test(bits[i].word) && bits[i + 1].word.toLowerCase().startsWith(bits[i].word.toLowerCase()) && bits[i + 1].word.length > bits[i].word.length && gapOk(i, i + 1))
      cut = 1;
    if (!cut) {
      i++;
      continue;
    }
    // The second time counts; it takes over the capital of the first.
    if (/^\p{Lu}/u.test(bits[i].word) && bits[i].word !== 'I') bits[i + cut].word = upper(bits[i + cut].word);
    bits.splice(i, cut);
  }
  let out = lead + bits.map((b) => b.word + b.after).join('');
  // "a, uh, old tower" → "an old tower"
  out = out.replace(/\b(a) (?=[aeiou](?!ne\b|nce\b|u|ni[^nm]|s[eu]|sual|topi))/gi, (_m, a: string) => `${a}n `);
  return out.replace(/ {2,}/g, ' ').trim();
}

const upper = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const NO_STOP = /(?:^|[\s(])(?:[\p{L}]\.)+[\p{L}]?\.$|\b(?:Mr|Mrs|Ms|Dr|St|vs|etc|No|Prof|Sr|Jr)\.$/iu;

/** Capitals after full stops, "i" as "I", and tidy spaces and commas. */
export function tidySentences(text: string): string {
  let t = text
    .replace(/\s+/g, ' ')
    .replace(/ +([,.!?;:])(?=\s|$)/g, '$1')
    .replace(/,(?:\s*,)+/g, ',')
    .replace(/,\s*([.!?])/g, '$1')
    .replace(/([.!?])\s*,/g, '$1')
    .replace(/^[,;:.\s]+/, '')
    .replace(/(\d) ?p\.? ?m\b(?!\.)/g, '$1 PM')
    .replace(/(\d) ?a\.? ?m\b(?!\.)(?=[\s,.!?]|$)/g, '$1 AM')
    .replace(/(\d) ([AP])m\b/g, '$1 $2M')
    .replace(/\bi(?=(?:['’](?:m|ve|ll|d))?(?:[\s,.!?]|$))/g, 'I');
  t = t.replace(/\.\s+(\p{Ll})/gu, (m, c: string, at: number) => (NO_STOP.test(t.slice(Math.max(0, at - 12), at + 1)) || t[at - 1] === '.' ? m : m.slice(0, -1) + c.toUpperCase()));
  return t.trim();
}

export function cleanDictation(text: string, how: DictationCleanup, english: boolean): string {
  if (!english || !text.trim()) return text;
  let t = text;
  // Numbers first: the "oh" in "four oh two" is a zero. Then again, for ones a filler split.
  if (how.numbers) t = digitsForSpokenNumbers(t);
  if (how.fillers) {
    t = withoutFillers(t);
    if (how.numbers) t = digitsForSpokenNumbers(t);
  }
  return tidySentences(t);
}
