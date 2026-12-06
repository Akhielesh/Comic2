// Read to me (fn-readaloud): the spoken script follows the reading order (right to left for a manga), captions and
// titles are the narrator's, sound effects can be skipped, untranslated lines keep their language, and each speaker's
// voice is seeded by their id: stable, different from the narrator, softer for a whisper, quicker for a shout.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ComicDoc, type Page } from '../../../shared/comic/doc';
import { localizeDoc } from '../../../shared/comic/i18n';
import type { ReaderItem } from '../reader/readerModel';
import { firstLineOf, lastLineOf, lineVoice, narrationScript, narratorVoice, voicesForLang, type NarrationLine, type NarrationVoice } from './narration';

const page = (): Page => ({
  id: 'pg_1',
  n: 1,
  summary: 'Maya reaches the lake',
  layout: 'Row 1: two equal panels.',
  panels: [
    { id: 'pn_1', n: 1, size: 'medium', shot: 'wide', action: 'Maya runs', castIds: ['c_maya'], lines: [{ id: 'l1', kind: 'speech', speakerId: 'c_maya', text: 'Wait for me!' }] },
    {
      id: 'pn_2',
      n: 2,
      size: 'medium',
      shot: 'close_up',
      action: 'A frog leaps',
      castIds: [],
      lines: [
        { id: 'l2', kind: 'caption', text: 'Meanwhile' },
        { id: 'l3', kind: 'sfx', text: 'SPLASH' },
        { id: 'l4', kind: 'thought', speakerId: 'c_frog', text: 'Too slow' },
        { id: 'l5', kind: 'whisper', speakerId: 'c_frog', text: '  ' },
        { id: 'l6', kind: 'shout', speakerId: 'c_maya', text: 'HEY' }
      ]
    }
  ],
  render: { status: 'ready', history: [], asset: { path: 'u/p.webp', source: 'generated', at: 0 } },
  balloons: []
});

const docOf = (rtl = false): ComicDoc => {
  const d = createEmptyDoc('d1', 'Pond Days', 0);
  d.format = { ...d.format, readingDirection: rtl ? 'rtl' : 'ltr' };
  d.pages = [page()];
  d.cover = { ...d.cover, title: 'Pond Days', tagline: 'A splashy summer' };
  return d;
};
const itemsOf = (d: ComicDoc): ReaderItem[] => [
  { key: 'cover', kind: 'cover', label: 'Cover' },
  { key: 'pg_1', kind: 'page', label: 'Page 1', asset: d.pages[0].render.asset!, page: d.pages[0] }
];
const texts = (s: NarrationLine[]) => s.map((l) => l.text);

describe('narrationScript', () => {
  it('reads the cover title and tagline, then each panel in order, words only', () => {
    const d = docOf();
    const s = narrationScript(d, itemsOf(d));
    expect(texts(s)).toEqual(['Pond Days', 'A splashy summer', 'Wait for me!', 'Meanwhile', 'SPLASH', 'Too slow', 'HEY']);
    expect(s.map((l) => l.kind)).toEqual(['title', 'tagline', 'speech', 'caption', 'sfx', 'thought', 'shout']);
    expect(s[2]).toMatchObject({ itemIndex: 1, pageId: 'pg_1', panelIndex: 0, lineId: 'l1', speakerId: 'c_maya', id: '1:l1' });
    // Captions and sound effects belong to the narrator.
    expect(s.find((l) => l.kind === 'caption')?.speakerId).toBeUndefined();
  });

  it('skips sound effects when asked', () => {
    const d = docOf();
    expect(texts(narrationScript(d, itemsOf(d), { skipSfx: true }))).not.toContain('SPLASH');
  });

  it('follows the visual order of a right-to-left book', () => {
    const d = docOf(true);
    // Boxes drawn left to right: the right-hand panel (index 1) is read first in a manga.
    d.pages[0].render = { ...d.pages[0].render, qc: { score: 1, issues: [], checkedAt: 1, panelBoxes: [{ x: 0.02, y: 0.02, w: 0.46, h: 0.96 }, { x: 0.52, y: 0.02, w: 0.46, h: 0.96 }] } };
    const s = narrationScript(d, itemsOf(d));
    expect(texts(s).slice(2)).toEqual(['Meanwhile', 'SPLASH', 'Too slow', 'HEY', 'Wait for me!']);
    expect(s[2].panelIndex).toBe(1);
  });

  it('withheld and wordless pages add nothing; an untranslated line keeps its language', () => {
    const d = docOf();
    d.i18n = {
      editions: { es: { lang: 'es', lines: { l1: { text: '¡Espérame!', status: 'reviewed', sourceHash: 'x', at: 1 } }, balloons: {} } },
      glossary: []
    } as unknown as ComicDoc['i18n'];
    const es = localizeDoc(d, 'es');
    const s = narrationScript(es, itemsOf(es), { source: d });
    expect(s.find((l) => l.lineId === 'l1')).toMatchObject({ text: '¡Espérame!' });
    expect(s.find((l) => l.lineId === 'l1')?.lang).toBeUndefined();
    // Not translated: read in the source language's voice.
    expect(s.find((l) => l.lineId === 'l6')?.lang).toBe('en');
    // The title is not translated either.
    expect(s[0]).toMatchObject({ kind: 'title', lang: 'en' });
    const items = itemsOf(d);
    expect(narrationScript(d, [items[0], { ...items[1], withheld: true }]).map((l) => l.kind)).toEqual(['title', 'tagline']);
  });

  it('finds the first and last line of a view', () => {
    const d = docOf();
    const s = narrationScript(d, itemsOf(d));
    expect(firstLineOf(s, [1])).toBe(2);
    expect(lastLineOf(s, [1])).toBe(s.length - 1);
    expect(firstLineOf(s, [0])).toBe(0);
    expect(firstLineOf(s, [7])).toBe(-1);
  });
});

const V = (name: string, lang: string, extra: Partial<NarrationVoice> = {}): NarrationVoice => ({ name, lang, localService: true, ...extra });
const VOICES = [V('Ava', 'en-US', { default: true }), V('Ben', 'en-GB'), V('Cleo', 'en-US'), V('Dan', 'en-AU'), V('Lina', 'ar-SA'), { name: 'Cloud', lang: 'en-US', localService: false }];
const line = (over: Partial<NarrationLine>): NarrationLine => ({ id: 'x', itemIndex: 1, kind: 'speech', text: 'Hi', ...over });

describe('voice seeding', () => {
  it('uses local voices of the language only; the narrator is the default one', () => {
    expect(voicesForLang(VOICES, 'en-US').map((v) => v.name)).toEqual(['Ava', 'Cleo', 'Ben', 'Dan']);
    expect(narratorVoice(VOICES, 'en')?.name).toBe('Ava');
    expect(narratorVoice(VOICES, 'ar')?.name).toBe('Lina');
    expect(narratorVoice(VOICES, 'fr')).toBeNull();
  });

  it('captions and titles get the narrator; a speaker gets another voice, the same one every time', () => {
    const caption = lineVoice(line({ kind: 'caption' }), VOICES, 'en');
    expect(caption.voice?.name).toBe('Ava');
    expect(caption).toMatchObject({ pitch: 1, rate: 1, volume: 1 });
    const maya = lineVoice(line({ speakerId: 'c_maya' }), VOICES, 'en');
    expect(maya.voice?.name).not.toBe('Ava');
    expect(lineVoice(line({ speakerId: 'c_maya', id: 'other' }), VOICES, 'en')).toEqual(maya);
    // Shuffled device lists change nothing.
    expect(lineVoice(line({ speakerId: 'c_maya' }), [...VOICES].reverse(), 'en')).toEqual(maya);
    expect(maya.pitch).toBeGreaterThanOrEqual(0.85);
    expect(maya.pitch).toBeLessThanOrEqual(1.2);
    expect(maya.rate).toBeGreaterThanOrEqual(0.94);
    expect(maya.rate).toBeLessThanOrEqual(1.06);
  });

  it('never gives a character a novelty voice (Bubbles, Zarvox …); a device with nothing else still reads', () => {
    const NOVELTY = ['Bubbles', 'Zarvox', 'Bad News', 'Whisper', 'Good News (Enhanced)'].map((n) => V(n, 'en-US'));
    const withJoke = [...VOICES, ...NOVELTY];
    expect(voicesForLang(withJoke, 'en-US').map((v) => v.name)).toEqual(['Ava', 'Cleo', 'Ben', 'Dan']);
    for (const id of ['c_maya', 'c_frog', 'c_owl', 'c_dad', 'c_mum', 'c_cat', 'c_fox', 'c_bee']) {
      expect(['Cleo', 'Ben', 'Dan']).toContain(lineVoice(line({ speakerId: id }), withJoke, 'en').voice?.name);
    }
    // Only novelty voices for the language: better a silly voice than silence.
    expect(narratorVoice(NOVELTY, 'en')?.name).toBe('Bad News');
  });

  it('different characters sound different', () => {
    const ids = ['c_maya', 'c_frog', 'c_owl', 'c_dad', 'c_mum'];
    const sounds = new Set(ids.map((id) => JSON.stringify(lineVoice(line({ speakerId: id }), VOICES, 'en'))));
    expect(sounds.size).toBe(ids.length);
  });

  it('whispers are softer and slower, shouts quicker; the speed multiplies and is clamped', () => {
    const plain = lineVoice(line({ speakerId: 'c_maya' }), VOICES, 'en');
    const whisper = lineVoice(line({ speakerId: 'c_maya', kind: 'whisper' }), VOICES, 'en');
    const shout = lineVoice(line({ speakerId: 'c_maya', kind: 'shout' }), VOICES, 'en');
    expect(whisper.volume).toBeLessThan(plain.volume);
    expect(whisper.rate).toBeLessThan(plain.rate);
    expect(shout.rate).toBeGreaterThan(plain.rate);
    expect(lineVoice(line({ kind: 'caption' }), VOICES, 'en', 1.25).rate).toBe(1.25);
    expect(lineVoice(line({ kind: 'caption' }), VOICES, 'en', 0.75).rate).toBe(0.75);
    expect(lineVoice(line({ kind: 'shout' }), VOICES, 'en', 9).rate).toBe(2);
  });

  it('an untranslated line uses a voice of its own language; Arabic lines get an Arabic voice', () => {
    expect(lineVoice(line({ kind: 'caption', lang: 'ar' }), VOICES, 'en').voice?.name).toBe('Lina');
    const ar = lineVoice(line({ speakerId: 'c_maya' }), VOICES, 'ar');
    expect(ar.voice?.name).toBe('Lina');
    expect(ar.lang).toBe('ar-SA');
  });
});
