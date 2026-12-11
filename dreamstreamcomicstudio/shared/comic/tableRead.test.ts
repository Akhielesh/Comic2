// The cast Table read, pure (TR-1; owner decision 23): the script in reading order, a cast that stays and never shares a
// voice, what is current or changed, the one price, and the state on the doc.
import { describe, expect, it } from 'vitest';
import { collectAssetPaths, createEmptyDoc, emptyRender, normalizeDoc, type ComicDoc, type Page } from './doc';
import { applyOp } from './ops';
import { estimateTableRead, TTS_LIST_PRICE_FROM, ttsRatesPerM } from './priceBook';
import { castHints, lengthWords, lineHash, NARRATOR, pendingWork, scriptLinesOfPage, tableReadCast, tableReadOffered, tableReadScript, tableReadStatus, TABLE_READ_VOICES, voiceChoices } from './tableRead';

const page = (n: number, lines: { id: string; kind?: 'speech' | 'whisper' | 'shout' | 'caption' | 'sfx' | 'thought'; who?: string; text: string; panel?: number; mood?: string }[]): Page =>
  ({
    id: `pg_${n}`,
    n,
    summary: `Page ${n}`,
    layout: '',
    panels: [0, 1].map((k) => ({
      id: `pn_${n}_${k}`,
      n: k + 1,
      size: 'medium',
      shot: 'medium',
      action: '',
      castIds: [],
      ...(lines.find((l) => (l.panel ?? 0) === k)?.mood ? { mood: lines.find((l) => (l.panel ?? 0) === k)!.mood } : {}),
      lines: lines.filter((l) => (l.panel ?? 0) === k).map((l) => ({ id: l.id, kind: l.kind ?? 'speech', ...(l.who ? { speakerId: l.who } : {}), text: l.text }))
    })),
    render: emptyRender(),
    balloons: []
  }) as unknown as Page;

const book = (): ComicDoc => {
  const doc = createEmptyDoc('tr-1', 'Pond Days');
  doc.brief.logline = 'Two ducklings race the rain.';
  doc.cast = [
    { id: 'ch_mira', name: 'Mira', tier: 'lead', look: { summary: 'A little girl duckling', age: '6' }, refs: [], sheet: emptyRender(), voice: 'quick and bright' },
    { id: 'ch_gus', name: 'Gus', tier: 'support', look: { summary: 'An old grandpa heron', gender: 'male' }, refs: [], sheet: emptyRender() }
  ];
  doc.pages = [
    page(1, [
      { id: 'l1', who: 'ch_mira', text: 'Wait for me!', mood: 'giddy' },
      { id: 'l2', kind: 'caption', text: 'The sky darkened.', panel: 1 }
    ]),
    page(2, [
      { id: 'l3', kind: 'whisper', who: 'ch_gus', text: 'Hush, little one.' },
      { id: 'l4', kind: 'sfx', text: 'SPLASH', panel: 1 }
    ])
  ];
  doc.planStatus = 'approved';
  return doc;
};

describe('the script', () => {
  it('reads the title, the tagline, then every page in order, narrator for captions and sound effects', () => {
    const s = tableReadScript(book());
    expect(s.map((l) => l.key)).toEqual(['title', 'tagline', 'l1', 'l2', 'l3', 'l4']);
    expect(s.find((l) => l.key === 'l2')?.reader).toBe(NARRATOR);
    expect(s.find((l) => l.key === 'l4')?.reader).toBe(NARRATOR);
    expect(s.find((l) => l.key === 'l1')?.reader).toBe('ch_mira');
  });

  it('acts each line: a whisper is whispered, the mood and the way someone talks go in', () => {
    const s = tableReadScript(book());
    expect(s.find((l) => l.key === 'l3')?.direction).toMatch(/^Whisper/);
    const l1 = s.find((l) => l.key === 'l1')!.direction;
    expect(l1).toMatch(/giddy/);
    expect(l1).toMatch(/quick and bright/);
    expect(s.find((l) => l.key === 'l4')?.direction).toMatch(/sound effect/);
  });

  it('walks a right-to-left page right to left (the one walk Read to me uses too)', () => {
    const doc = book();
    doc.format = { ...doc.format, readingDirection: 'rtl' };
    const lines = scriptLinesOfPage(doc, doc.pages[0]);
    expect(lines.map((l) => l.line.id).length).toBe(2);
    expect(scriptLinesOfPage(doc, doc.pages[1], { skipSfx: true }).map((l) => l.line.id)).toEqual(['l3']);
  });

  it('is offered once the story is settled: the plan approved or a page drawn', () => {
    const doc = book();
    expect(tableReadOffered(doc)).toBe(true);
    expect(tableReadOffered({ ...doc, planStatus: 'draft' })).toBe(false);
  });
});

describe('the cast', () => {
  it('casts distinct voices, stable from run to run, and the person’s pick wins', () => {
    const doc = book();
    const script = tableReadScript(doc);
    const a = tableReadCast(doc, script);
    const b = tableReadCast(doc, script);
    expect(a).toEqual(b);
    expect(new Set(a.map((m) => m.voice)).size).toBe(a.length);
    expect(a[0]).toMatchObject({ id: NARRATOR, voice: 'Sulafat' });
    const picked = TABLE_READ_VOICES.find((v) => !a.some((m) => m.voice === v.id))!.id;
    const withPick = { ...doc, tableRead: { cast: { ch_gus: picked }, editions: {} } };
    expect(tableReadCast(withPick, script).find((m) => m.id === 'ch_gus')).toMatchObject({ voice: picked, chosen: true });
  });

  it('listens to the character’s own words for range and age', () => {
    expect(castHints({ look: { summary: 'A little girl duckling', age: '6' } })).toEqual({ range: 'higher', age: 'young' });
    expect(castHints({ look: { summary: 'An old grandpa heron', gender: 'male' } })).toMatchObject({ range: 'lower', age: 'older' });
    expect(castHints({ look: { summary: 'A teapot' } })).toEqual({});
    const doc = book();
    const cast = tableReadCast(doc, tableReadScript(doc));
    const mira = cast.find((m) => m.id === 'ch_mira')!;
    expect(TABLE_READ_VOICES.find((v) => v.id === mira.voice)).toMatchObject({ range: 'higher', age: 'young' });
    const choices = voiceChoices(mira, cast, castHints(doc.cast[0]));
    expect(choices[0].id).toBe(mira.voice);
    expect(choices.some((v) => cast.some((m) => m.id !== mira.id && m.voice === v.id))).toBe(false);
  });
});

describe('current, changed, missing', () => {
  it('a recorded line stays current until its words or its voice change', () => {
    const doc = book();
    const first = tableReadStatus(doc);
    expect(first.missing).toHaveLength(6);
    const clips = Object.fromEntries(first.script.map((l) => [l.key, { hash: first.hashes[l.key], path: `u/u1/p/tr-1/audio/${l.key}.wav`, ms: 1000, at: 1 }]));
    const recorded = applyOp(doc, { op: 'table_read', patch: { cast: Object.fromEntries(first.cast.map((m) => [m.id, m.voice])), lang: 'en', clips } });
    expect(tableReadStatus(recorded).current).toHaveLength(6);
    const edited = applyOp(recorded, { op: 'line', pageId: 'pg_1', panelId: 'pn_1_0', id: 'l1', patch: { text: 'Wait!' } } as never);
    expect(tableReadStatus(edited).changed).toEqual(['l1']);
    const mira = tableReadStatus(recorded).cast.find((m) => m.id === 'ch_mira')!;
    const other = TABLE_READ_VOICES.find((v) => !tableReadStatus(recorded).cast.some((m) => m.voice === v.id))!.id;
    const recast = applyOp(recorded, { op: 'table_read', patch: { cast: { [mira.id]: other } } });
    expect(tableReadStatus(recast).changed).toEqual(['l1']);
    // Paths are kept by GC and signed for the owner.
    expect(collectAssetPaths(recorded)).toContain('u/u1/p/tr-1/audio/l1.wav');
  });

  it('a hash covers words, kind, voice, direction and language', () => {
    const line = tableReadScript(book())[2];
    const h = lineHash(line, 'Kore', 'en');
    expect(lineHash({ ...line, text: 'other' }, 'Kore', 'en')).not.toBe(h);
    expect(lineHash(line, 'Puck', 'en')).not.toBe(h);
    expect(lineHash(line, 'Kore', 'es')).not.toBe(h);
    expect(lineHash(line, 'Kore', 'en')).toBe(h);
  });
});

describe('the state on the doc', () => {
  it('older comics are unchanged, malformed state is dropped, a bad path never lands', () => {
    const old = normalizeDoc({ ...book(), id: 'tr-1' });
    expect(old.tableRead).toBeUndefined();
    expect(normalizeDoc({ ...book(), tableRead: { cast: { narrator: 'NotAVoice' }, editions: { en: { clips: { l1: { hash: 'zz', path: '../x', ms: 1, at: 1 } } } } } } as never).tableRead).toBeUndefined();
    const doc = applyOp(book(), { op: 'table_read', patch: { lang: 'en', clips: { l1: { hash: 'abcdef12', path: 'pub/x/l1.wav', ms: 900, at: 1 } } } });
    expect(doc.tableRead).toBeUndefined();
  });
});

describe('the price', () => {
  it('nothing costs nothing; more lines cost more; own keys carry no markup', () => {
    expect(estimateTableRead([]).usd).toBe(0);
    const status = tableReadStatus(book());
    const work = pendingWork(status);
    const all = estimateTableRead(work, { at: TTS_LIST_PRICE_FROM });
    const one = estimateTableRead(work.slice(0, 1), { at: TTS_LIST_PRICE_FROM });
    expect(all.usd).toBeGreaterThan(one.usd);
    expect(estimateTableRead(work, { byok: true, at: TTS_LIST_PRICE_FROM }).usd).toBeLessThan(all.usd);
    expect(all.lines[0]).toMatchObject({ label: 'Record 6 lines', count: 6 });
    expect(estimateTableRead(work.slice(0, 2), { redo: true }).lines[0].label).toBe('Record 2 lines again');
  });

  it('uses the provider’s launch price until 2027, then its list price', () => {
    expect(ttsRatesPerM('gemini-3.8-flash-tts', TTS_LIST_PRICE_FROM - 1)).toEqual({ input: 0.5, output: 9 });
    expect(ttsRatesPerM('gemini-3.8-flash-tts', TTS_LIST_PRICE_FROM)).toEqual({ input: 1, output: 18 });
    expect(ttsRatesPerM('some-new-model')).toEqual({ input: 1, output: 20 });
  });

  it('says the length in plain words', () => {
    expect(lengthWords(30)).toBe('under a minute');
    expect(lengthWords(359)).toBe('about 6 minutes');
  });
});
