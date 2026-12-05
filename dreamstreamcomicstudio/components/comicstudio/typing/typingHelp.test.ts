// @vitest-environment node
// Typing help's rules (docs/features/voice-dictation.md § Typing help), against the real shipped word list
// (public/lexicon/en-50.txt.gz, SCOWL size 50). Synthetic sentences only.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseLexicon, type Lexicon } from './lexicon';
import { applyFixes, editCost, protectedWordsOf, suggestFixes, type Fix } from './typingHelp';

const LEX: Lexicon = parseLexicon(gunzipSync(readFileSync(new URL('../../../public/lexicon/en-50.txt.gz', import.meta.url))).toString('utf8'));
const NONE = new Set<string>();

/** The fixes with the caret at the end (after a trailing space, every word is finished). */
const fixesOf = (text: string, opts: { protect?: Set<string>; lang?: string; caret?: number } = {}): Fix[] =>
  suggestFixes(text, opts.caret ?? text.length, { lexicon: LEX, protect: opts.protect ?? NONE, lang: opts.lang ?? 'en' });
const pairs = (text: string, opts?: Parameters<typeof fixesOf>[1]) => fixesOf(text, opts).map((f) => `${f.from}→${f.to}`);

describe('suggestFixes: misspellings are fixed', () => {
  it.each([
    ['a dragun flew over teh castle ', ['dragun→dragon', 'teh→the']],
    ['my freind and i wnet to the park ', ['freind→friend', 'wnet→went']],
    ['becuase the monstr was hungry ', ['becuase→because', 'monstr→monster']],
    ['i dont like the dark ', ["dont→don't"]],
    ['the knight saw a castel ', ['castel→castle']],
    ['she was realy happy ', ['realy→really']],
    ['the wizzard flew away ', ['wizzard→wizard']],
    ['once apon a time ', ['apon→upon']],
    ['the dinasaur roared ', ['dinasaur→dinosaur']],
    ['a hapy dog ', ['hapy→happy']]
  ])('%s', (text, want) => {
    expect(pairs(text)).toEqual(want);
  });

  it('keeps the shape of a capitalised first word, and a curly apostrophe when the box uses them', () => {
    expect(pairs('Teh dragon was big ')).toEqual(['Teh→The']);
    expect(pairs('it’s late and i dont care ')).toEqual(['dont→don’t']);
  });

  it('reads a possessive as its stem, and puts the apostrophe back in everyday contractions', () => {
    expect(pairs("the dragon's cave was big ")).toEqual([]);
    expect(pairs('thats my dog ')).toEqual(["thats→that's"]);
    expect(pairs('its tail was long ')).toEqual([]);
  });

  it('a key next to the one meant, a swapped pair and a doubled letter cost less than a plain slip', () => {
    expect(editCost('teh', 'the')).toBeLessThan(editCost('tex', 'the'));
    expect(editCost('runing', 'running')).toBeLessThan(1);
    expect(editCost('ths', 'tha')).toBeLessThan(1); // s and a touch
    expect(editCost('dragun', 'dragon')).toBeLessThan(1); // a vowel for a vowel
  });

  it('applyFixes makes every fix and the spans never overlap', () => {
    const text = 'teh dragun saw teh freind at the park and the castle ';
    const fixes = fixesOf('the dragun saw a freind wnet by and a castel ');
    for (let i = 1; i < fixes.length; i += 1) expect(fixes[i].start).toBeGreaterThanOrEqual(fixes[i - 1].end);
    expect(applyFixes('the dragun saw a freind wnet by and a castel ', fixes)).toBe('the dragon saw a friend went by and a castle ');
    // An unknown word typed twice is the person's own word: never fixed.
    expect(pairs(text)).toEqual(['dragun→dragon', 'freind→friend']);
  });
});

describe('suggestFixes: what it never touches', () => {
  it('the word at the caret, and words after it', () => {
    expect(pairs('a dragun')).toEqual([]);
    const text = 'a dragun flew over teh castle';
    expect(pairs(text, { caret: 'a dragun flew'.length })).toEqual(['dragun→dragon']);
    expect(pairs(text, { caret: 'a drag'.length })).toEqual([]);
  });

  it('cast and place names from the comic', () => {
    const protect = protectedWordsOf(['Captain Dragun', 'Castel Rock']);
    expect(pairs('then dragun flew to castel rock ', { protect })).toEqual([]);
  });

  it('capitalised words in mid sentence, ALL CAPS and mixed case', () => {
    expect(fixesOf('we met Tibby at teh park ').map((f) => f.from)).toEqual(['teh']);
    expect(fixesOf('we met Dragun at the park ').map((f) => f.from)).not.toContain('Dragun');
    expect(pairs('then Dragun said hi and dragun left ')).toEqual([]);
    expect(pairs('the DRAGUN roared ')).toEqual([]);
    expect(pairs('my DrAgun roared ')).toEqual([]);
  });

  it('numbers, URLs, emails, handles, hashtags and emoji', () => {
    expect(pairs('i have 3dragun and 2 cats ')).toEqual([]);
    expect(pairs('go to www.dragun.com now ')).toEqual([]);
    expect(pairs('see https://example.org/dragun now ')).toEqual([]);
    expect(pairs('mail me at dragun@example.com now ')).toEqual([]);
    expect(pairs('ask @dragun about it ')).toEqual([]);
    expect(pairs('#dragun is cool ')).toEqual([]);
    expect(pairs('a dragun🐉 flew ')).toEqual([]);
  });

  it('anything in quotes, closed or still open', () => {
    expect(pairs('he said "teh end" and left ')).toEqual([]);
    expect(pairs('he said “teh dragun” to me ')).toEqual([]);
    expect(pairs("she called it 'dragun' then ")).toEqual([]);
    expect(pairs('he said "teh dragun ')).toEqual([]);
  });

  it('a comic that is not in English, non-Latin text, and text that does not read as English', () => {
    expect(pairs('a dragun flew over teh castle ', { lang: 'es' })).toEqual([]);
    expect(pairs('a dragun flew over teh castle ', { lang: 'en-GB' })).toEqual(['dragun→dragon', 'teh→the']);
    expect(pairs('teh дракон flew ')).toEqual([]);
    expect(pairs('la casa es muy bonita y grande ')).toEqual([]);
  });

  it('short words, and words already in the list (names in it too)', () => {
    expect(pairs('i saw a ox ')).toEqual([]);
    expect(pairs('the dragon flew over the castle ')).toEqual([]);
  });
});

describe('the word list', () => {
  it('is SCOWL size 50: common words are rank 0, names are known but never offered', () => {
    expect(LEX.rank.get('the')).toBe(0);
    expect(LEX.rank.get('dragon')).toBeDefined();
    expect(LEX.rank.size).toBeGreaterThan(50_000);
    expect(LEX.known.has('london')).toBe(true);
    expect(LEX.rank.has('london')).toBe(false);
  });
});
