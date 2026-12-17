const CONTRACTION_MAP: Record<string, string> = {
  im: "I'm",
  ive: "I've",
  id: "I'd",
  dont: "don't",
  cant: "can't",
  wont: "won't",
  didnt: "didn't",
  doesnt: "doesn't",
  isnt: "isn't",
  arent: "aren't",
  wasnt: "wasn't",
  werent: "weren't",
  couldnt: "couldn't",
  wouldnt: "wouldn't",
  shouldnt: "shouldn't",
  havent: "haven't",
  hasnt: "hasn't",
  hadnt: "hadn't",
  theyre: "they're",
  youre: "you're",
  theres: "there's",
  thats: "that's",
  whats: "what's",
  heres: "here's",
  wheres: "where's",
  lets: "let's",
};

const TYPO_MAP: Record<string, string> = {
  teh: 'the',
  recieve: 'receive',
  seperate: 'separate',
  definately: 'definitely',
  occured: 'occurred',
  untill: 'until',
  wich: 'which',
  becuase: 'because',
  thier: 'their',
  wierd: 'weird',
  freind: 'friend',
  beleive: 'believe',
  acheive: 'achieve',
  tommorrow: 'tomorrow',
  accomodate: 'accommodate',
  goverment: 'government',
  enviroment: 'environment',
};

const CONSONANT_SOUND_VOWELS = /^(uni|use|user|euro|one|once|utensil|ukulele)/i;

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with',
  'by', 'from', 'up', 'about', 'into', 'over', 'after', 'is', 'are', 'was', 'were',
  'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would',
  'could', 'should', 'may', 'might', 'must', 'can', 'this', 'that', 'these', 'those',
  'it', 'its', 'they', 'them', 'their', 'we', 'our', 'you', 'your', 'he', 'she', 'his',
  'her', 'as', 'if', 'so', 'than', 'then', 'there', 'here', 'when', 'where', 'which',
  'who', 'whom', 'what', 'not', 'no', 'yes', 'very', 'just', 'more', 'most', 'some',
]);

function matchCase(replacement: string, original: string): string {
  if (original === original.toUpperCase() && original.length > 1) {
    return replacement.toUpperCase();
  }
  if (original[0] === original[0].toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

/**
 * Local deterministic grammar, spelling, capitalization, and punctuation fixer.
 * Preserves Markdown wikilinks [[...]] and inline code `...`.
 */
export function fixGrammar(input: string): string {
  if (!input.trim()) return input;

  // Preserve [[wikilinks]] and `code` spans as placeholders
  const preserved: string[] = [];
  let text = input.replace(/(`[^`\n]+`|\[\[[^\]\r\n]+\]\])/g, (m) => {
    const idx = preserved.length;
    preserved.push(m);
    return `__OSMIUM_KEEP_${idx}__`;
  });

  // Process line by line so Markdown structure / lists / headings stay intact
  const lines = text.split('\n').map((rawLine) => {
    const leadingMatch = /^(\s*(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+|#{1,6}\s+|>\s*)?)(.*)$/.exec(rawLine);
    const prefix = leadingMatch ? leadingMatch[1] : '';
    let body = leadingMatch ? leadingMatch[2] : rawLine;
    if (!body.trim()) return rawLine;

    // Collapse multiple internal spaces
    body = body.replace(/[ \t]{2,}/g, ' ').trim();

    // Fix contractions & common typos
    body = body.replace(/\b([A-Za-z]+)\b/g, (word) => {
      const lower = word.toLowerCase();
      if (lower === 'i') return 'I';
      if (CONTRACTION_MAP[lower]) {
        const rep = CONTRACTION_MAP[lower];
        return rep.startsWith('I') ? rep : matchCase(rep, word);
      }
      if (TYPO_MAP[lower]) {
        return matchCase(TYPO_MAP[lower], word);
      }
      return word;
    });

    // Remove consecutive duplicate words (case-insensitive)
    body = body.replace(/\b([A-Za-z]+)\s+\1\b/gi, '$1');

    // Fix a / an article usage before vowel-initial words
    body = body.replace(/\b(a)\s+([AEIOUaeiou][A-Za-z]*)/g, (_m, art: string, nextWord: string) => {
      if (CONSONANT_SOUND_VOWELS.test(nextWord)) return `${art} ${nextWord}`;
      return `${art === 'A' ? 'An' : 'an'} ${nextWord}`;
    });

    // Remove space before punctuation, ensure space after punctuation
    body = body.replace(/\s+([,.;:!?])/g, '$1');
    body = body.replace(/([,;:])([A-Za-z0-9])/g, '$1 $2');
    body = body.replace(/([.!?])([A-Za-z])/g, '$1 $2');

    // Capitalize first letter of sentence
    body = body.replace(/^([a-z])/, (ch) => ch.toUpperCase());
    body = body.replace(/([.!?]\s+)([a-z])/g, (_m, sep: string, ch: string) => sep + ch.toUpperCase());

    // Add terminal period on prose sentences >= 3 words lacking punctuation
    if (
      !prefix.startsWith('#') &&
      body.split(/\s+/).length >= 3 &&
      !/[.!?:;,\])"'`]$/.test(body)
    ) {
      body += '.';
    }

    return `${prefix}${body}`;
  });

  text = lines.join('\n');

  // Restore preserved tokens
  text = text.replace(/__OSMIUM_KEEP_(\d+)__/g, (_m, idxStr: string) => preserved[Number(idxStr)] ?? '');
  return text;
}

/**
 * Local extractive summarizer using sentence keyword density + position weighting.
 */
export function summarizeText(input: string, maxBullets = 3): string {
  const cleaned = input
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[\[[^\]]*\]\]/g, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/<[^>]+>/g, '')
    .replace(/[*_`~>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const sentences = cleaned
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);

  if (sentences.length <= 1) {
    return cleaned.length > 220 ? `${cleaned.slice(0, 217).trimEnd()}...` : cleaned;
  }

  // Word frequency table
  const freq = new Map<string, number>();
  for (const s of sentences) {
    for (const w of s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []) {
      if (!STOPWORDS.has(w)) {
        freq.set(w, (freq.get(w) ?? 0) + 1);
      }
    }
  }

  const scored = sentences.map((sentence, idx) => {
    const words = sentence.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
    let score = 0;
    for (const w of words) {
      score += freq.get(w) ?? 0;
    }
    const normScore = words.length > 0 ? score / Math.sqrt(words.length) : 0;
    const positionBoost = idx === 0 ? 1.25 : idx === sentences.length - 1 ? 1.05 : 1;
    return { sentence, idx, score: normScore * positionBoost };
  });

  const targetCount = Math.min(maxBullets, Math.max(1, Math.ceil(sentences.length * 0.4)));
  const top = scored
    .sort((a, b) => b.score - a.score)
    .slice(0, targetCount)
    .sort((a, b) => a.idx - b.idx);

  if (top.length === 1) return top[0].sentence;
  return top.map((item) => `- ${item.sentence}`).join('\n');
}
