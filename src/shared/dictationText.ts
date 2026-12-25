/** Fits a recognized phrase onto what was dictated just before it (0.15). */

/** Words that models capitalize only because a phrase starts there. */
const SMALL = new Set(
  'a an and as at but by for from he her his if in into is it its my of on or our she so than that the their them then there these they this those to was we were when where which while who will with you your because about after before not also just'.split(' ')
);
const ENDS = /[.!?…。！？:;,،、\n]["'”’)\]]*$/;
const NO_SPACES = /[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef]/;
/** A pause this long ends a sentence. */
export const SENTENCE_PAUSE = 1.8;

export interface JoinInput {
  /** The text before the cursor (its last characters are enough). */
  before: string;
  /** The new phrase; '' to finish the last sentence when dictation stops. */
  text: string;
  /** Seconds of silence before it, or null when it doesn't follow dictated text. */
  pause: number | null;
}

export function joinDictation({ before, text, pause }: JoinInput): string {
  const line = before.slice(before.lastIndexOf('\n') + 1);
  const last = before.slice(-1);
  const open = pause !== null && line.trim() !== '' && !ENDS.test(before.trimEnd()) && /[\p{L}\p{N}"'”’)\]]$/u.test(before.trimEnd());
  const cjk = NO_SPACES.test(last);
  const stop = open && pause! >= SENTENCE_PAUSE ? (cjk ? '。' : '.') : '';
  let t = text.replace(/\s+/g, ' ').trim();
  if (!/[\p{L}\p{N}]/u.test(t)) t = '';

  const command = /^(new line|next line|new paragraph)[.!,]?$/i.exec(t)?.[1].toLowerCase();
  if (command) return stop + (command === 'new paragraph' ? '\n\n' : '\n');
  if (!t) return stop;

  const first = /^[\p{L}\p{N}'’]+/u.exec(t)?.[0] ?? '';
  if (open && !stop && SMALL.has(first.toLowerCase())) t = t[0].toLowerCase() + t.slice(1);
  else if ((stop || line.trim() === '' || /[.!?…]\s*$/.test(before)) && /^\p{Ll}/u.test(t)) t = t[0].toUpperCase() + t.slice(1);
  const space = stop ? !cjk : last !== '' && !/\s/.test(last) && !/[([{“‘]/.test(last) && !cjk && !NO_SPACES.test(t[0]);
  return stop + (space ? ' ' : '') + t;
}
