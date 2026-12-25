import { describe, expect, it } from 'vitest';
import { joinDictation } from '../src/shared/dictationText';
import { findSpeechModel, isSpeechModelId, SPEECH_MODELS } from '../src/shared/speechModels';

const j = (before: string, text: string, pause: number | null = 0.6) => before + joinDictation({ before, text, pause });

describe('joining dictated phrases (0.15)', () => {
  it('continues a sentence after a short pause and ends it after a long one', () => {
    expect(j('We walked to the harbor', 'And the lamps were lit')).toBe('We walked to the harbor and the lamps were lit');
    expect(j('We walked to the harbor', 'The lamps were lit', 2)).toBe('We walked to the harbor. The lamps were lit');
    expect(j('We met', 'Aria at noon')).toBe('We met Aria at noon');
    expect(j('Is it late?', 'yes it is')).toBe('Is it late? Yes it is');
  });
  it('fits typed text without adding a full stop to it', () => {
    expect(j('Typed words', 'and spoken ones', null)).toBe('Typed words and spoken ones');
    expect(j('Typed ', 'more', null)).toBe('Typed more');
    expect(j('', 'hello', null)).toBe('Hello');
    expect(j('- [ ] ', 'buy milk', null)).toBe('- [ ] buy milk');
  });
  it('finishes the last sentence when dictation stops', () => {
    expect(j('It is done', '', Infinity)).toBe('It is done.');
    expect(j('It is done.', '', Infinity)).toBe('It is done.');
    expect(j('1. ', '', Infinity)).toBe('1. ');
  });
  it('knows spoken line breaks, and ignores noise', () => {
    expect(j('First part', 'New line.')).toBe('First part\n');
    expect(j('First part', 'new paragraph', 2)).toBe('First part.\n\n');
    expect(j('A', ' . ')).toBe('A');
  });
  it('adds no spaces in Japanese and Chinese, but does in Korean', () => {
    expect(j('今日は', '晴れです')).toBe('今日は晴れです');
    expect(j('今日は晴れです', '明日は雨', 2)).toBe('今日は晴れです。明日は雨');
    expect(j('조금만 생각을', '하면서')).toBe('조금만 생각을 하면서');
  });
});

describe('speech models', () => {
  it('are pinned by size and hash, and one ships with the app', () => {
    expect(SPEECH_MODELS.filter((m) => m.bundled).map((m) => m.id)).toEqual(['english']);
    for (const m of SPEECH_MODELS) for (const f of m.files) {
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(f.bytes).toBeGreaterThan(1000);
      expect(f.name).toMatch(/^[\w.-]+$/);
    }
    expect(isSpeechModelId('../x')).toBe(false);
    expect(findSpeechModel('gone').id).toBe('english');
  });
});
