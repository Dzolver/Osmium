/**
 * Writes English numbers that were spoken as words with digits (0.32): "two thousand and sixteen"
 * → 2016, "nineteen eighty four" → 1984, "three point five million" → 3.5 million, "five thirty pm"
 * → 5:30 pm. Small counts stay words, as in books: "one man and two women".
 */
const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TEENS = ['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SMALL = new Map<string, number>([
  ...UNITS.map((w, i) => [w, i] as const),
  ...TEENS.map((w, i) => [w, i + 10] as const),
  ...TENS.map((w, i) => [w, (i + 2) * 10] as const),
  ['fourty', 40],
]);
const SCALES = new Map([['thousand', 1e3], ['million', 1e6], ['billion', 1e9], ['trillion', 1e12]]);
const ORDINALS = new Map<string, number>([
  ...['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth'].map((w, i) => [w, i + 1] as const),
  ...['tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth'].map((w, i) => [w, i + 10] as const),
  ...['twentieth', 'thirtieth', 'fortieth', 'fiftieth', 'sixtieth', 'seventieth', 'eightieth', 'ninetieth'].map((w, i) => [w, (i + 2) * 10] as const),
]);
const DECADES = new Map(TENS.map((w, i) => [w.replace(/y$/, 'ies'), (i + 2) * 10]));
const MONTHS = new Map(
  'January February March April May June July August September October November December'.split(' ').map((m) => [m.toLowerCase(), m])
);
/** Words after which even a small number is a label or a measure, so it gets digits. */
const LABELS = new Set('chapter page number room section level volume figure step act scene version part episode season highway route apartment flat'.split(' '));
const MEASURES = new Set(
  ('percent degrees kilometers kilometres kilometer kilometre meters metres centimeters centimetres millimeters millimetres kilograms kilos grams tons tonnes liters litres ' +
    'milliliters millilitres miles inches acres hectares megabytes gigabytes terabytes kilobytes megahertz gigahertz hertz volts watts kilowatts pixels').split(' ')
);
const DATE_BEFORE = new Set('on of since until till by before after from to in this last next'.split(' '));
const DIGITS_BEFORE = new Set('number room code pin extension page version highway route flight bus'.split(' '));
const YEAR_BEFORE = new Set('in year since of until till by before after from around circa to and between'.split(' '));

interface Word {
  /** Lowercase, without apostrophe endings. */
  w: string;
  raw: string;
  from: number;
  to: number;
  /** What stands between this word and the next. */
  gap: string;
}

const isUnit = (n: number | undefined): n is number => n !== undefined && n > 0 && n < 10;

export function plainDigits(n: number): string {
  return n >= 10_000 ? String(n).replace(/\B(?=(\d{3})+$)/g, ',') : String(n);
}
const ordinal = (n: number) => `${plainDigits(n)}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

export function digitsForSpokenNumbers(text: string): string {
  const words: Word[] = [];
  for (const m of text.matchAll(/[\p{L}\p{N}]+(?:['’.][\p{L}\p{N}]+)*/gu)) {
    const prev = words[words.length - 1];
    if (prev) prev.gap = text.slice(prev.to, m.index);
    words.push({ w: m[0].toLowerCase(), raw: m[0], from: m.index, to: m.index + m[0].length, gap: text.slice(m.index + m[0].length) });
  }
  const joined = (i: number) => i < words.length - 1 && /^(?: |-| - )$/.test(words[i].gap);
  const word = (i: number) => (i > 0 && !joined(i - 1) ? '' : words[i]?.w ?? '');
  const small = (i: number) => SMALL.get(word(i));

  /** 1–99, one word or two ("eighty four"). */
  const tens = (i: number): { n: number; end: number } | null => {
    const a = SMALL.get(words[i]?.w ?? '');
    if (a === undefined) return null;
    const b = a >= 20 ? small(i + 1) : undefined;
    return isUnit(b) ? { n: a + b, end: i + 2 } : { n: a, end: i + 1 };
  };
  /** 1–9999 with "hundred" ("nineteen hundred and five"). */
  const hundreds = (i: number): { n: number; end: number; whole: boolean } | null => {
    const a = tens(i);
    if (!a) return null;
    if (a.n === 0 || word(a.end) !== 'hundred') return { ...a, whole: false };
    let end = a.end + 1;
    let n = a.n * 100;
    const next = word(end) === 'and' ? end + 1 : end;
    const rest = next < words.length && (next === end || joined(end)) && small(next) !== undefined ? tens(next) : null;
    if (rest && rest.n > 0 && !(word(rest.end) === 'hundred') && !(next > end && SCALES.has(word(rest.end)) && a.n >= 10)) {
      n += rest.n;
      end = rest.end;
    }
    return { n, end, whole: true };
  };
  /** A whole number of any size. `parts` tells how many scales it was built from. */
  const cardinal = (i: number): { n: number; end: number; big: string | null; lone: boolean } | null => {
    const first = hundreds(i);
    if (!first) return null;
    let { n, end } = first;
    let total = 0;
    let limit = Infinity;
    let big: string | null = null;
    let parts = 0;
    for (;;) {
      const scale = SCALES.get(word(end));
      if (scale && scale < limit) {
        total += n * scale;
        limit = scale;
        big = word(end);
        parts++;
        end++;
      } else {
        // A number after the last scale: "two thousand (and) sixteen"
        total += n;
        parts++;
        break;
      }
      const next = word(end) === 'and' ? end + 1 : end;
      if (small(next) === undefined || (next > end && !joined(end))) break;
      const more = hundreds(next);
      if (!more || more.n === 0) break;
      const after = SCALES.get(word(more.end));
      // "two thousand and three hundred thousand" are two numbers.
      if ((after ?? 1) >= limit || more.n >= limit || (next > end && (after || more.whole))) break;
      n = more.n;
      end = more.end;
      big = null;
    }
    return { n: total, end, big: parts === 1 ? big : null, lone: end === i + 1 };
  };

  const out: string[] = [];
  let at = 0;
  const put = (i: number, end: number, by: string) => {
    out.push(text.slice(at, words[i].from), by);
    at = words[end - 1].to;
  };
  /** The year that starts here: "nineteen eighty four", "twenty sixteen", "thirteen oh five". */
  const pair = (i: number, before: string): { n: number; end: number } | null => {
    const a = tens(i);
    if (!a || a.n < 10 || a.n > 29) return null;
    if (a.end === i + 2 && a.n > 20) return null; // "twenty one" isn't a century here
    const oh = word(a.end);
    if ((oh === 'oh' || oh === 'o') && isUnit(small(a.end + 1))) return { n: a.n * 100 + small(a.end + 1)!, end: a.end + 2 };
    if (small(a.end) === undefined) return null;
    const b = tens(a.end)!;
    if (b.n < 10 || word(b.end) === 'hundred' || SCALES.has(word(b.end))) return null;
    // "ten eleven twelve" is counting.
    if (b.n < 20 && b.n === a.n + 1 && !YEAR_BEFORE.has(before)) return null;
    return { n: a.n * 100 + b.n, end: b.end };
  };

  let i = 0;
  while (i < words.length) {
    const before = i > 0 && joined(i - 1) ? words[i - 1].w : '';
    const here = words[i];

    // Dates: "March third (twenty twenty six)", "the third of March"
    const month = MONTHS.get(here.w);
    if (month && joined(i) && (!/^(march|may)$/.test(here.w) || /^\p{Lu}/u.test(here.raw) || DATE_BEFORE.has(before))) {
      const t = SMALL.get(word(i + 1));
      let day: number | undefined = ORDINALS.get(word(i + 1));
      let end = i + 2;
      if (t === 20 || t === 30) {
        const o = ORDINALS.get(word(i + 2)) ?? small(i + 2);
        if (isUnit(o)) (day = t + o), (end = i + 3);
        else day = t;
      } else if (day === undefined && t && !SMALL.has(word(i + 2)) && word(i + 2) !== 'hundred' && !SCALES.has(word(i + 2)) && (t > 9 || !joined(i + 1))) day = t;
      if (day && day <= 31) {
        put(i, end, `${month} ${day}`);
        const y = joined(end - 1) || /^, ?$/.test(words[end - 1].gap) ? yearAt(end) : null;
        if (y) {
          at = words[end].from;
          out.push(', ');
          put(end, y.end, String(y.n));
          end = y.end;
        }
        i = end;
        continue;
      }
    }

    const decade = pairDecade(i);
    if (decade) {
      put(i, i + 2, decade);
      i += 2;
      continue;
    }

    // "a hundred and twenty" is a number; "a hundred" stays as it is.
    if (here.w === 'a' && /^(hundred|thousand)$/.test(word(i + 1)) && (word(i + 2) === 'and' ? small(i + 3) : small(i + 2)) !== undefined) {
      const rest = word(i + 2) === 'and' ? cardinal(i + 3) : cardinal(i + 2);
      const base = word(i + 1) === 'hundred' ? 100 : 1000;
      if (rest && rest.n > 0 && rest.n < base) {
        put(i, rest.end, plainDigits(base + rest.n));
        i = rest.end;
        continue;
      }
    }

    if (!SMALL.has(here.w)) {
      const o = ORDINALS.get(here.w);
      const ofMonth = o && word(i + 1) === 'of' ? MONTHS.get(word(i + 2)) : undefined;
      if (o && (o >= 10 || ofMonth)) {
        put(i, i + 1, ordinal(o));
        if (ofMonth) {
          put(i + 2, i + 3, ofMonth);
          i += 3;
          continue;
        }
      }
      i++;
      continue;
    }

    // Digits one by one: "four oh two", "one two three four"
    let end = i;
    let run = '';
    let ohs = false;
    while (end < words.length && (end === i || joined(end - 1))) {
      const d = SMALL.get(words[end].w);
      if (d !== undefined && d < 10) (run += d), (ohs ||= d === 0);
      else if (run && /^(oh|o)$/.test(words[end].w)) (run += '0'), (ohs = true);
      else break;
      end++;
    }
    if (run.length >= 2 && /^(oh|o)$/.test(words[end - 1].w)) (run = run.slice(0, -1)), end--;
    const stops = !/^(hundred|point)$/.test(word(end)) && !SCALES.has(word(end));
    if (stops && ((run.length >= 3 && ohs) || run.length >= 4 || (run.length >= 2 && DIGITS_BEFORE.has(before)))) {
      put(i, end, run);
      i = end;
      continue;
    }

    // Times: "five thirty pm", "at ten fifteen"
    const h = tens(i)!;
    if (h.n >= 1 && h.n <= 12) {
      let min: { n: number; end: number } | null = null;
      if (/^(oh|o)$/.test(word(h.end)) && isUnit(small(h.end + 1))) min = { n: small(h.end + 1)!, end: h.end + 2 };
      else if (small(h.end) !== undefined && small(h.end)! >= 10) min = tens(h.end);
      const stop = min?.end ?? h.end;
      const half = /^([ap])\.?m\b\.?/i.exec(words[stop] && joined(stop - 1) ? words[stop].raw : '') ?? (/^[ap]$/.test(word(stop)) && word(stop + 1) === 'm' ? [words[stop].raw] : null);
      if ((min && min.n < 60 && (half || (before === 'at' && !SCALES.has(word(min.end)) && word(min.end) !== 'hundred' && !MEASURES.has(word(min.end))))) || (half && !min)) {
        put(i, stop, min ? `${h.n}:${String(min.n).padStart(2, '0')}` : String(h.n));
        if (half && /^[ap]$/.test(word(stop))) {
          put(stop, stop + 2, `${words[stop].raw}m`);
          i = stop + 2;
        } else i = stop;
        continue;
      }
    }

    // "one forty", "two fifty": a year only after "in" or "year"; otherwise left as spoken
    if (h.n < 10 && h.end === i + 1 && (small(h.end) ?? 0) >= 10) {
      const b = tens(h.end)!;
      if (word(b.end) !== 'hundred' && !SCALES.has(word(b.end))) {
        if (before === 'year') put(i, b.end, String(h.n * 100 + b.n));
        i = b.end;
        continue;
      }
    }

    const year = pair(i, before);
    if (year) {
      put(i, year.end, String(year.n));
      i = year.end;
      continue;
    }

    const c = cardinal(i)!;
    const next = word(c.end);

    // Ordinals: "twenty first", "one hundred and fifth"
    const o = ORDINALS.get(next === 'and' ? word(c.end + 1) : next);
    const oEnd = c.end + (next === 'and' ? 2 : 1);
    if (o && c.n >= 20 && (o < 10 ? c.n % 10 === 0 : c.n % 100 === 0) && !(next === 'and' && c.n < 100)) {
      const count = o === 2 && before === 'a';
      put(i, oEnd, count ? `${c.n}-second` : ordinal(c.n + o));
      i = oEnd;
      continue;
    }
    if (/^(hundredth|thousandth|millionth)$/.test(next) && c.n > 1) {
      put(i, c.end + 1, ordinal(c.n * (next === 'hundredth' ? 100 : next === 'thousandth' ? 1000 : 1e6)));
      i = c.end + 1;
      continue;
    }

    // Decimals: "three point one four", "three point five million"
    if (next === 'point' && small(c.end + 1) !== undefined) {
      let e = c.end + 1;
      let digits = '';
      while (e < words.length && joined(e - 1)) {
        const d = SMALL.get(words[e].w) ?? (digits && /^(oh|o)$/.test(words[e].w) ? 0 : undefined);
        if (d === undefined || (d >= 10 && digits)) break;
        if (d >= 10) {
          const two = tens(e)!;
          digits = String(two.n);
          e = two.end;
          break;
        }
        digits += d;
        e++;
      }
      finish(i, e, `${plainDigits(c.n)}.${digits}`);
      continue;
    }

    const label = LABELS.has(before);
    const unit = (MEASURES.has(next) && c.n !== 1) || (next === 'per' && word(c.end + 1) === 'cent');
    const money = /^(dollars?|euros?)$/.test(next);
    if (c.big && c.big !== 'thousand') {
      finish(i, c.end, `${plainDigits(c.n / SCALES.get(c.big)!)} ${c.big}`);
      continue;
    }
    if (c.n >= 10 || label || unit || money || (next === 'percent' && c.n >= 0)) {
      if (c.n === 24 && word(c.end) === 'seven') {
        put(i, c.end + 1, '24/7');
        i = c.end + 1;
        continue;
      }
      finish(i, c.end, plainDigits(c.n));
      continue;
    }
    i = c.end;
  }
  out.push(text.slice(at));
  return tidyDigits(out.join(''));

  /** Writes a number together with the percent sign or the currency that follows it. */
  function finish(from: number, end: number, digits: string): void {
    // "3.5" + "million"
    if (!/ /.test(digits) && /\./.test(digits) && SCALES.has(word(end))) (digits += ` ${word(end)}`), end++;
    const next = word(end);
    if (next === 'percent' || (next === 'per' && word(end + 1) === 'cent')) {
      put(from, end + (next === 'per' ? 2 : 1), `${digits}%`);
      i = end + (next === 'per' ? 2 : 1);
    } else if (/^(dollars?|euros?)$/.test(next)) {
      put(from, end + 1, `${next[0] === 'd' ? '$' : '€'}${digits}`);
      i = end + 1;
    } else {
      put(from, end, digits);
      i = end;
    }
  }
  function yearAt(k: number): { n: number; end: number } | null {
    const p = pair(k, 'in');
    if (p) return p;
    if (!SMALL.has(words[k]?.w ?? '')) return null;
    const c = cardinal(k);
    return c && c.n >= 1000 && c.n < 3000 && !c.big ? c : null;
  }
  /** "nineteen twenties" → 1920s, "eighteen hundreds" → 1800s */
  function pairDecade(k: number): string | null {
    const a = SMALL.get(words[k].w);
    if (a === undefined || a < 10 || a > 20) return null;
    const d = DECADES.get(word(k + 1));
    if (d) return `${a * 100 + d}s`;
    return word(k + 1) === 'hundreds' ? `${a * 100}s` : null;
  }
}

/** Digits that a model wrote itself, in the usual form: 5.30 p.m. → 5:30 p.m., 25 percent → 25%. */
function tidyDigits(text: string): string {
  return text
    .replace(/\b(1[0-2]|[1-9])\.([0-5]\d)(?=\s*[ap]\.?m\b)/gi, '$1:$2')
    .replace(/\b(at|until|till) (1[0-2]|[1-9])\.([0-5]\d)\b(?![\d%]|\.\d| (?:percent|million|billion|\p{L}*met))/giu, '$1 $2:$3')
    .replace(/(\d) (?:percent|per cent)\b/gi, '$1%')
    .replace(/\b(\d[\d,.]*(?: (?:million|billion|trillion))?) dollars\b/gi, '$$$1');
}
