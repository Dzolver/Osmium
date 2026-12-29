import { describe, expect, it } from 'vitest';
import { joinDictationEdit } from '../src/shared/dictationText';
import { cleanDictation, cleanupOf, looksEnglish, withoutFillers } from '../src/shared/speechCleanup';
import { digitsForSpokenNumbers as d } from '../src/shared/spokenNumbers';

describe('spoken numbers as digits (0.32)', () => {
  it.each([
    ['two thousand and sixteen', '2016'],
    ['two thousand sixteen', '2016'],
    ['in twenty sixteen', 'in 2016'],
    ['in twenty twenty six', 'in 2026'],
    ['in nineteen eighty-four', 'in 1984'],
    ['the year thirteen fifty', 'the year 1350'],
    ['the year one forty', 'the year 140'],
    ['in thirteen oh five', 'in 1305'],
    ['in nineteen hundred and five', 'in 1905'],
    ['the nineteen twenties and the eighteen hundreds', 'the 1920s and the 1800s'],
  ])('years: %s', (a, b) => expect(d(a)).toBe(b));
  it.each([
    ['thirty five ships', '35 ships'],
    ['one hundred and twenty three people', '123 people'],
    ['one thousand five hundred soldiers', '1500 soldiers'],
    ['twelve thousand soldiers', '12,000 soldiers'],
    ['four million two hundred thousand', '4,200,000'],
    ['three million people', '3 million people'],
    ['three point one four', '3.14'],
    ['three point five million coins', '3.5 million coins'],
    ['twenty five percent', '25%'],
    ['five per cent', '5%'],
    ['fifty dollars', '$50'],
    ['two million dollars', '$2 million'],
    ['a hundred and twenty miles', '120 miles'],
    ['between one hundred and two hundred men', 'between 100 and 200 men'],
    ['two thousand and three hundred thousand', '2000 and 300,000'],
    ['ten or twenty', '10 or 20'],
    ['ten eleven twelve', '10 11 12'],
    ['chapter seven', 'chapter 7'],
    ['room four oh two', 'room 402'],
    ['five kilometers', '5 kilometers'],
  ])('amounts: %s', (a, b) => expect(d(a)).toBe(b));
  it.each([
    ['at five thirty', 'at 5:30'],
    ['at five thirty pm', 'at 5:30 pm'],
    ['ten oh five a.m.', '10:05 a.m.'],
    ['at 5.30 p.m.', 'at 5:30 p.m.'],
    ['on March third, two thousand and twenty six', 'on March 3, 2026'],
    ['on july twenty first nineteen sixty nine', 'on July 21, 1969'],
    ['the third of march', 'the 3rd of March'],
    ['the twenty first king', 'the 21st king'],
    ['the twelfth night', 'the 12th night'],
    ['a thirty second break', 'a 30-second break'],
  ])('times, dates and ranks: %s', (a, b) => expect(d(a)).toBe(b));
  it('keeps words that are not amounts', () => {
    for (const s of [
      'one man and two women', 'one of the best', 'no one came', 'the third queen', 'a second chance', 'a hundred ships', 'they may first go', 'we march two by two',
      'two or three days', 'one by one', 'thousands of stars', 'seven o’clock', 'It is 1984 and 12 ships', 'the one ring', 'wait a second', 'one third of them',
    ]) expect(d(s)).toBe(s);
  });
});

describe('fillers and stutters (0.32)', () => {
  it.each([
    ['Uh, so the, the captain walked, um, into the harbor.', 'So the captain walked into the harbor.'],
    ['I think I think we should go to the uh the old tower.', 'I think we should go to the old tower.'],
    ['Okay, so, oh, the dragon wakes.', 'Okay, so the dragon wakes.'],
    ['You know th the river is like uh five miles away.', 'You know the river is like five miles away.'],
    ['He left, um. Then he came back.', 'He left. Then he came back.'],
    ['It was a, uh, old tower.', 'It was an old tower.'],
    ['She. She was born here.', 'She was born here.'],
  ])('%s', (a, b) => expect(withoutFillers(a)).toBe(b));
  it('keeps words that belong there', () => {
    for (const s of ['Oh no, he said.', 'Oh! Look at that.', 'He had had enough.', 'very very old', 'Bora Bora is far.', 'over and over and over', 'one by one', 'He said that that was it.', 'a university and a one-way road', 'the ER doctor', 'I know, I do.', 'He ran. He hid.', '20 20 vision'])
      expect(withoutFillers(s)).toBe(s);
  });
});

describe('cleaning up a phrase (0.32)', () => {
  const all = cleanupOf(undefined);
  it('does both, and starts sentences with capitals', () => {
    expect(cleanDictation('um, in uh two thousand and sixteen i left. then i came back.', all, true)).toBe('In 2016 I left. Then I came back.');
    expect(cleanDictation('The meeting is at 5.30 p.m. on Friday.', all, true)).toBe('The meeting is at 5:30 p.m. on Friday.');
    expect(cleanDictation('Uh.', all, true)).toBe('');
  });
  it('can be switched off, and leaves other languages alone', () => {
    expect(cleanDictation('uh two thousand', { numbers: false, fillers: false }, true)).toBe('uh two thousand');
    const german = 'Er geht um acht Uhr um die Ecke.';
    expect(looksEnglish(german)).toBe(false);
    expect(cleanDictation(german, all, looksEnglish(german))).toBe(german);
    expect(looksEnglish('Um homem e uma mulher não estão em casa.')).toBe(false);
    expect(looksEnglish('今日は晴れです')).toBe(false);
    expect(looksEnglish('Um, okay', true)).toBe(true);
    expect(looksEnglish('Um, okay', false)).toBe(false);
  });
});

describe('sentences across pauses (0.32)', () => {
  const j = (before: string, text: string, pause: number | null) => {
    const { back, insert } = joinDictationEdit({ before, text, pause });
    return before.slice(0, before.length - back) + insert;
  };
  it('continues a sentence that a short pause cut in two', () => {
    expect(j('He left the city.', 'And never came back.', 1.4)).toBe('He left the city and never came back.');
    expect(j('He left the city.', 'And never came back.', 2.5)).toBe('He left the city. And never came back.');
    expect(j('He left the city.', 'And never came back.', null)).toBe('He left the city. And never came back.');
    expect(j('He left the city.', 'Who saw him?', 1.4)).toBe('He left the city. Who saw him?');
    expect(j('He met Dr. A.', 'And left.', 1.4)).toBe('He met Dr. A. And left.');
  });
  it('ends spoken questions with a question mark', () => {
    expect(j('He left. Where did he go', '', Infinity)).toBe('He left. Where did he go?');
    expect(j('What he did was wrong', '', Infinity)).toBe('What he did was wrong.');
  });
});
