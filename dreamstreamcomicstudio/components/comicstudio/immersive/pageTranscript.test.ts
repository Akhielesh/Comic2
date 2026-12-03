// Screen-reader transcript (reader.md §8): speaker names, captions and sound effects; panels in visual
// reading order (RTL too); a localized doc passes straight through; in-art pages are included.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ComicDoc, type Page } from '../../../shared/comic/doc';
import { localizeDoc } from '../../../shared/comic/i18n';
import type { ReaderItem } from '../reader/readerModel';
import { lineTranscript, pageTranscript, pageTranscriptRuns, panelOrder, panelTranscript, runsText } from './pageTranscript';

const page = (): Page => ({
  id: 'pg_1',
  n: 4,
  summary: 'Maya reaches the lake',
  layout: 'Row 1: two equal panels.',
  chapterTitle: 'The Lake',
  panels: [
    { id: 'pn_1', n: 1, size: 'medium', shot: 'wide', action: 'Maya runs to the shore', castIds: ['c_maya'], lines: [{ id: 'l1', kind: 'speech', speakerId: 'c_maya', text: 'Wait for me!' }] },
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
        { id: 'l5', kind: 'whisper', speakerId: 'c_none', text: 'psst' },
        { id: 'l6', kind: 'shout', speakerId: 'c_maya', text: 'HEY' }
      ]
    }
  ],
  render: { status: 'ready', history: [], asset: { path: 'u/p.webp', source: 'generated', at: 0 } },
  balloons: []
});

const docOf = (rtl = false): ComicDoc => {
  const d = createEmptyDoc('d1', 'Pond Days', 0);
  d.cast = [
    { id: 'c_maya', name: 'Maya', tier: 'lead', look: { summary: '' }, refs: [], sheet: { status: 'none', history: [] } },
    { id: 'c_frog', name: 'Fred', tier: 'support', look: { summary: '' }, refs: [], sheet: { status: 'none', history: [] } }
  ];
  d.format = { ...d.format, readingDirection: rtl ? 'rtl' : 'ltr', lettering: 'in_art' };
  d.pages = [page()];
  d.cover = { ...d.cover, title: 'Pond Days', tagline: 'A splashy summer' };
  return d;
};
const itemOf = (d: ComicDoc): ReaderItem => ({ key: 'pg_1', kind: 'page', label: 'Page 4', asset: d.pages[0].render.asset!, page: d.pages[0] });

describe('pageTranscript', () => {
  it('reads the page heading, then each panel with who says what', () => {
    const d = docOf();
    const t = pageTranscript(d, itemOf(d));
    expect(t[0]).toBe('Page 4. The Lake. Maya reaches the lake.');
    expect(t[1]).toBe('Panel 1. Maya runs to the shore. Maya says: “Wait for me!”');
    expect(t[2]).toBe('Panel 2. A frog leaps. Caption: Meanwhile. Sound effect: SPLASH. Fred thinks: “Too slow” Someone whispers: “psst” Maya shouts: “HEY”');
  });

  it('follows the visual order for right-to-left books', () => {
    const d = docOf(true);
    // The blueprint estimate already puts panel 1 on the right in a manga.
    expect(panelOrder(d, d.pages[0])).toEqual([0, 1]);
    // Measured boxes drawn left-to-right are read right-to-left.
    d.pages[0].render = { ...d.pages[0].render, qc: { score: 1, issues: [], checkedAt: 1, panelBoxes: [{ x: 0.02, y: 0.02, w: 0.46, h: 0.96 }, { x: 0.52, y: 0.02, w: 0.46, h: 0.96 }] } };
    expect(panelOrder(d, d.pages[0])).toEqual([1, 0]);
    expect(pageTranscript(d, itemOf(d))[1]).toMatch(/^Panel 1\. A frog leaps/);
  });

  it('a localized doc passes straight through (the transcript is in the reading language)', () => {
    const d = docOf();
    d.i18n = {
      editions: { hi: { lang: 'hi', lines: { l1: { text: 'मेरा इंतज़ार करो!', status: 'reviewed', sourceHash: 'x', at: 1 } }, balloons: {} } },
      glossary: []
    } as unknown as ComicDoc['i18n'];
    const hi = localizeDoc(d, 'hi');
    expect(pageTranscript(hi, itemOf(hi))[1]).toContain('Maya says: “मेरा इंतज़ार करो!”');
  });

  it('the cover reads its title and tagline; empty lines are skipped', () => {
    const d = docOf();
    const cover: ReaderItem = { key: 'cover', kind: 'cover', label: 'Cover', asset: { path: 'u/c.webp', source: 'generated', at: 0 } };
    expect(pageTranscript(d, cover)).toEqual(['Cover. Pond Days. A splashy summer.']);
    expect(lineTranscript(d, { id: 'x', kind: 'speech', text: '   ' })).toBeNull();
    expect(panelTranscript(d, d.pages[0], 9)).toBe('');
    expect(pageTranscript(d, undefined)).toEqual([]);
  });
});

// fx-readerchrome: every part of the transcript says which language it is in, so a screen reader switches voice.
describe('pageTranscriptRuns', () => {
  const hindi = () => {
    const d = docOf();
    d.i18n = {
      editions: {
        hi: {
          lang: 'hi',
          lines: { l1: { text: 'मेरा इंतज़ार करो!', status: 'reviewed', sourceHash: 'x', at: 1 }, l2: { text: 'इसी बीच।', status: 'reviewed', sourceHash: 'x', at: 1 } },
          balloons: {},
          cover: { title: { text: 'तालाब के दिन', status: 'reviewed', sourceHash: 'x', at: 1 } }
        }
      },
      glossary: []
    } as unknown as ComicDoc['i18n'];
    return { source: d, hi: localizeDoc(d, 'hi') };
  };

  it('joins to exactly the plain transcript', () => {
    const { source, hi } = hindi();
    expect(pageTranscriptRuns(hi, itemOf(hi), source).map(runsText)).toEqual(pageTranscript(hi, itemOf(hi)));
  });

  it('framing words are English, a translated line is the reading language, an untranslated one and the never-localized words keep the source', () => {
    const { source, hi } = hindi();
    const [head, p1, p2] = pageTranscriptRuns(hi, itemOf(hi), source);
    expect(head).toEqual([
      { text: 'Page 4.', lang: 'en' },
      { text: ' ' },
      { text: 'The Lake.', lang: 'en' },
      { text: ' ' },
      { text: 'Maya reaches the lake.', lang: 'en' }
    ]);
    // "Maya" is the comic's own name (no override); the translated line has none either.
    expect(p1).toEqual([
      { text: 'Panel 1.', lang: 'en' },
      { text: ' ' },
      { text: 'Maya runs to the shore.', lang: 'en' },
      { text: ' ' },
      { text: 'Maya' },
      { text: ' says: “', lang: 'en' },
      { text: 'मेरा इंतज़ार करो!' },
      { text: '”', lang: 'en' }
    ]);
    // The Hindi caption keeps its own stop (never "।."); "SPLASH" was not translated: it keeps the source language.
    expect(p2).toEqual(expect.arrayContaining([{ text: 'इसी बीच।' }, { text: 'SPLASH.', lang: 'en' }, { text: 'Someone', lang: 'en' }]));
  });

  it('the cover: a translated title in the edition, an untranslated tagline in the source', () => {
    const { source, hi } = hindi();
    const cover: ReaderItem = { key: 'cover', kind: 'cover', label: 'Cover', asset: { path: 'u/c.webp', source: 'generated', at: 0 } };
    expect(pageTranscriptRuns(hi, cover, source)).toEqual([[
      { text: 'Cover.', lang: 'en' },
      { text: ' ' },
      { text: 'तालाब के दिन.', lang: 'hi' },
      { text: ' ' },
      { text: 'A splashy summer.', lang: 'en' }
    ]]);
  });

  it('the cover\'s own description is English in every edition and in a book written in another language', () => {
    const { source } = hindi();
    source.cover.readerAlt = 'The original hand-drawn cover: two people, a car and a flag.';
    const cover: ReaderItem = { key: 'cover', kind: 'cover', label: 'Cover', asset: { path: 'u/c.webp', source: 'generated', at: 0 } };
    const edition = localizeDoc(source, 'hi');
    expect(pageTranscriptRuns(edition, cover, source)[0]).toContainEqual({ text: 'The original hand-drawn cover: two people, a car and a flag.', lang: 'en' });
    // A handmade book written in Hindi, read in Hindi: the description is still English, and says so.
    const hindiBook = { ...source, format: { ...source.format, language: 'hi' }, i18n: { editions: {}, glossary: [] } };
    expect(pageTranscriptRuns(hindiBook, cover, hindiBook)[0]).toContainEqual({ text: 'The original hand-drawn cover: two people, a car and a flag.', lang: 'en' });
  });

  it('reading the source itself: only the framing words carry a language', () => {
    const d = docOf();
    const runs = pageTranscriptRuns(d, itemOf(d), d).flat();
    expect(runs.filter((r) => r.lang).every((r) => r.lang === 'en' && /^(Page 4\.|Panel \d\.| \w+: “|”|Caption: |Sound effect: |Someone)$/.test(r.text))).toBe(true);
  });
});
