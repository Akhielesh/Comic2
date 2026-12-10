// Page designs (LAY-4; docs/features/page-compositions.md § Page designs): the stored design's bounds, how a comic's
// design resolves, the page_design op and its exact inverse, the Panel borders trait, and the plate drawn around a page
// (geometry, band routing and growth, furniture, RTL, SVG and canvas drawing the same nodes). Synthetic docs only.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, DEFAULT_BOOK, DEFAULT_FRAME_STYLE, emptyRender, frameStyleOf, normalizeDoc, normalizePageDesign, PAPER_IDS, type ComicDoc, type Page, type PageDesign, type StyleTrait } from '../doc';
import { applyOp, CLIENT_PATCHABLE_OPS } from '../ops';
import { inverseOps } from '../undo';
import { composePage } from '../panelize/compose';
import { needMeter } from '../density';
import { bordersTrait } from '../style/traits';
import { contrastRatio, SPEAKER_TONES, speakerTone } from '../lettering/speakers';
import {
  bandWordBudget,
  bordersLook,
  defaultDesignFor,
  designEntry,
  designFrameLook,
  designOf,
  designWith,
  DESIGNS,
  KIDS_DESIGN_IDS,
  PAPER_TONES,
  PLATE_INK,
  PLATE_INK_SOFT,
  publicPageDesign,
  TYPE_PRESET
} from './designs';
import { bandLines, drawPlateNodes, platePage, plateSvgMarkup, PLATE_SHRINK_FLOOR, PLATE_W, svgAnchor, withoutBandLines, type PlateCanvas } from './plate';

const line = (id: string, kind: 'speech' | 'caption' | 'sfx' | 'thought', text: string, speakerId?: string) => ({ id, kind, text, ...(speakerId ? { speakerId } : {}) });

const docWith = (patch: (d: ComicDoc) => void = () => undefined): ComicDoc => {
  const doc = createEmptyDoc('doc_design', 'Synthetic Tale', 1);
  doc.cast = [
    { id: 'c_a', name: 'Ada', tier: 'lead', look: {} as never, refs: [] },
    { id: 'c_b', name: 'Bo', tier: 'support', look: {} as never, refs: [] }
  ] as unknown as ComicDoc['cast'];
  const page = (n: number, lines: ReturnType<typeof line>[][]): Page =>
    ({
      id: `pg_${n}`,
      n,
      summary: '',
      layout: '',
      render: emptyRender(),
      balloons: lines.flat().map((l, i) => ({ lineId: l.id, x: 0.1, y: 0.1 + i * 0.1, w: 0.3 })),
      panels: lines.map((ls, k) => ({ id: `pn_${n}_${k}`, n: k + 1, size: 'wide', shot: 'medium', action: 'a', castIds: [], lines: ls }))
    }) as unknown as Page;
  doc.pages = [
    page(1, [[line('l1', 'caption', 'Morning came slowly over the hills.'), line('l2', 'speech', 'Wake up!', 'c_a')], [line('l3', 'sfx', 'RING'), line('l4', 'speech', 'Five more minutes.', 'c_b')]]),
    { ...page(2, [[line('l5', 'caption', 'Later, at the market.')]]), chapterTitle: 'The Market' } as Page,
    page(3, [[line('l6', 'thought', 'Where did it go?', 'c_a')]])
  ];
  patch(doc);
  return doc;
};
const withDesign = (design: PageDesign, patch?: (d: ComicDoc) => void) => docWith((d) => {
  d.pageDesign = design;
  patch?.(d);
});

describe('stored page design', () => {
  it('keeps catalog ids and known words only, and is idempotent', () => {
    expect(normalizePageDesign(undefined)).toBeUndefined();
    expect(normalizePageDesign({ id: 'nope' })).toBeUndefined();
    expect(normalizePageDesign('studio')).toBeUndefined();
    const raw = { id: 'editorial', paper: 'kraft', grain: true, words: 'prose_under', type: 'book', frames: 'brush', folio: 'center', head: 'title_chapter', extra: 'x', note: '<b>hi</b>' };
    const out = normalizePageDesign(raw)!;
    expect(out).toEqual({ id: 'editorial', paper: 'kraft', grain: true, words: 'prose_under', type: 'book', frames: 'brush', folio: 'center', head: 'title_chapter' });
    expect(normalizePageDesign(out)).toEqual(out);
    expect(normalizePageDesign({ id: 'studio', paper: '#ff0000', words: 'shout', frames: 7, grain: 'yes' })).toEqual({ id: 'studio' });
    // The lettering look Classic puts back: a known base look only.
    expect(normalizePageDesign({ id: 'studio', letteringBefore: 'manga' })).toEqual({ id: 'studio', letteringBefore: 'manga' });
    expect(normalizePageDesign({ id: 'studio', letteringBefore: 'Comic Sans' })).toEqual({ id: 'studio' });
    // Never larger than a few hundred bytes (ids and words only).
    expect(JSON.stringify(out).length).toBeLessThan(2048);
  });

  it('rides through normalizeDoc only when well formed; a legacy doc has none', () => {
    const legacy = normalizeDoc({ ...docWith() });
    expect(legacy.pageDesign).toBeUndefined();
    expect('pageDesign' in legacy).toBe(false);
    expect(normalizeDoc({ ...docWith(), pageDesign: { id: 'poster', paper: 'mist' } as PageDesign }).pageDesign).toEqual({ id: 'poster', paper: 'mist' });
    expect(normalizeDoc({ ...docWith(), pageDesign: { id: 'bad' } as unknown as PageDesign }).pageDesign).toBeUndefined();
  });
});

describe('designOf', () => {
  it('is null for no design, Classic, a handmade book and a webtoon', () => {
    expect(designOf(docWith())).toBeNull();
    expect(designOf(withDesign({ id: 'classic' }))).toBeNull();
    expect(designOf(withDesign({ id: 'studio' }, (d) => (d.handmade = {} as never)))).toBeNull();
    expect(designOf(withDesign({ id: 'studio' }, (d) => (d.format.kind = 'webtoon')))).toBeNull();
  });

  it('applies tweaks over the entry', () => {
    const d = designOf(withDesign({ id: 'picturebook', paper: 'mist', words: 'captions_under', frames: 'rough' }))!;
    expect(d.id).toBe('picturebook');
    expect(d.paper).toBe('mist');
    expect(d.words).toBe('captions_under');
    expect(d.frames).toBe('rough');
    expect(d.type).toBe('book');
  });

  it('keeps words drawn into the picture in the picture (no band, nothing routed)', () => {
    const inArt = withDesign({ id: 'picturebook' }, (d) => (d.format.lettering = 'in_art'));
    expect(designOf(inArt)!.words).toBe('balloons');
    const plate = platePage(inArt, inArt.pages[0], 2 / 3)!;
    expect(plate.routed).toEqual([]);
    expect(plate.band).toBeUndefined();
    expect(plate.nodes.some((n) => n.part === 'words')).toBe(false);
    // Paper, margins and the page number still apply.
    expect(plate.live.x).toBeGreaterThan(0);
  });

  it('follows the Panel borders trait while the drawings lead and no frame look was picked', () => {
    const trait = (value: string, off?: true): StyleTrait => ({ id: 't1', axis: 'borders', value, alts: [], conf: 0.9, ...(off ? { off } : {}) }) as StyleTrait;
    const led = (traits: StyleTrait[], frames?: PageDesign['frames']) =>
      withDesign({ id: 'studio', ...(frames ? { frames } : {}) }, (d) => {
        d.style = { ...d.style, lead: 'samples', profile: { traits } as never };
      });
    expect(designOf(led([trait('loose hand-drawn borders')]))!.frames).toBe('rough');
    expect(designOf(led([trait('no panel borders at all')]))!.frames).toBe('none');
    expect(designOf(led([trait('thick brush outlines')]))!.frames).toBe('brush');
    expect(designOf(led([trait('brush', true)]))!.frames).toBe('clean'); // struck: the design's own
    expect(designOf(led([trait('brush')], 'shadow'))!.frames).toBe('shadow'); // the person's pick wins
    // Not led: the trait is not followed.
    expect(designOf(withDesign({ id: 'studio' }, (d) => (d.style = { ...d.style, profile: { traits: [trait('brush')] } as never })))!.frames).toBe('clean');
    expect(bordersTrait({ traits: [trait('rounded soft corners')] })).toBe('soft');
    expect(bordersLook('')).toBeUndefined();
    // The public copy writes the followed look down (a public doc has no style read).
    expect(publicPageDesign(led([trait('rough borders')]))).toEqual({ id: 'studio', frames: 'rough' });
    // The lettering look Classic puts back is the studio's own: never published.
    expect(publicPageDesign({ ...docWith(), pageDesign: { id: 'picturebook', letteringBefore: 'manga' } })).toEqual({ id: 'picturebook', frames: 'soft' });
  });

  it('designWith stores only the tweaks that differ from the entry', () => {
    expect(designWith('studio', { paper: 'white', words: 'balloons' })).toEqual({ id: 'studio' });
    expect(designWith('studio', { paper: 'cream', grain: true })).toEqual({ id: 'studio', paper: 'cream', grain: true });
  });

  it('new comics: Picture book for storybooks and young voices, Studio otherwise, none without composed pages', () => {
    const doc = docWith();
    expect(defaultDesignFor(doc, { composed: false, kids: false })).toBeUndefined();
    expect(defaultDesignFor(doc, { composed: true, kids: false })).toEqual({ id: 'studio' });
    expect(defaultDesignFor(doc, { composed: true, kids: true })).toEqual({ id: 'picturebook' });
    expect(defaultDesignFor(docWith((d) => (d.format.kind = 'storybook')), { composed: true, kids: false })).toEqual({ id: 'picturebook' });
    expect(defaultDesignFor(docWith((d) => (d.handmade = {} as never)), { composed: true, kids: true })).toBeUndefined();
    expect(defaultDesignFor(docWith((d) => (d.format.kind = 'webtoon')), { composed: true, kids: false })).toBeUndefined();
    expect(KIDS_DESIGN_IDS[0]).toBe('picturebook');
    expect(KIDS_DESIGN_IDS).toHaveLength(4);
  });

  it('pairs every Type with a lettering preset from the one list', () => {
    expect(Object.values(TYPE_PRESET).sort()).toEqual(['classic', 'handwritten', 'minimal', 'storybook']);
  });
});

describe('frame look', () => {
  it('frameStyleOf is unchanged without a design and reads the design otherwise (a page style still wins)', () => {
    const plain = docWith();
    expect(frameStyleOf(plain.pages[0], plain)).toBe(DEFAULT_FRAME_STYLE);
    expect(frameStyleOf(plain.pages[0])).toBe(DEFAULT_FRAME_STYLE);
    const doc = withDesign({ id: 'picturebook' });
    const style = frameStyleOf(doc.pages[0], doc);
    expect(style.bg).toBe(PAPER_TONES.cream);
    expect(style.radius).toBeGreaterThan(0);
    expect(style.gutter).toBe(DEFAULT_FRAME_STYLE.gutter);
    expect(style.margin).toBe(DEFAULT_FRAME_STYLE.margin);
    const own = { ...doc.pages[0], frameStyle: { border: 0.01 } } as Page;
    expect(frameStyleOf(own, doc)).toEqual({ ...DEFAULT_FRAME_STYLE, border: 0.01 });
    expect(designFrameLook({ frames: 'shadow', paper: 'white' }).shadow).toBeDefined();
    expect(designFrameLook({ frames: 'none', paper: 'white' }).style.border).toBe(0);
  });

  it('a panels-mode page takes the design paper and border look in the composer', () => {
    const frames = (d: ComicDoc) => {
      const p = d.pages[0] as Page & { artMode?: string };
      p.artMode = 'panels';
      p.panels = p.panels.map((pn, i) => ({ ...pn, frame: { box: { x: 0.02, y: 0.02 + i * 0.49, w: 0.96, h: 0.47 }, src: { path: `art/p${i}.png` } } })) as Page['panels'];
    };
    const legacy = composePage(docWith(frames), docWith(frames).pages[0]);
    expect(legacy.paper).toBe('#ffffff');
    expect(legacy.pieces.every((p) => p.border?.style === 'clean')).toBe(true);
    const designed = withDesign({ id: 'studio', paper: 'kraft', frames: 'brush' }, frames);
    const c = composePage(designed, designed.pages[0]);
    expect(c.paper).toBe(PAPER_TONES.kraft);
    expect(c.pieces.every((p) => p.border?.style === 'brush')).toBe(true);
  });
});

describe('page_design op', () => {
  it('is client-patchable, sets and clears the design, and undoes exactly', () => {
    expect(CLIENT_PATCHABLE_OPS).toContain('page_design');
    const before = docWith();
    const set = applyOp(before, { op: 'page_design', design: { id: 'editorial', paper: 'cream' } });
    expect(set.pageDesign).toEqual({ id: 'editorial', paper: 'cream' });
    const undo = inverseOps(before, [{ op: 'page_design', design: { id: 'editorial', paper: 'cream' } }]);
    expect(undo).toEqual([{ op: 'page_design', design: null }]);
    const back = undo.reduce(applyOp, set);
    expect(back.pageDesign).toBeUndefined();
    expect(back).toEqual(before);
    const switched = applyOp(set, { op: 'page_design', design: { id: 'poster' } });
    const undo2 = inverseOps(set, [{ op: 'page_design', design: { id: 'poster' } }]);
    expect(undo2.reduce(applyOp, switched).pageDesign).toEqual({ id: 'editorial', paper: 'cream' });
  });

  it('refuses a malformed design and never gives a handmade book one; design and letter style undo together', () => {
    const doc = docWith();
    expect(applyOp(doc, { op: 'page_design', design: { id: 'zzz' } as unknown as PageDesign })).toBe(doc);
    const hand = docWith((d) => (d.handmade = {} as never));
    expect(applyOp(hand, { op: 'page_design', design: { id: 'studio' } }).pageDesign).toBeUndefined();
    const batch = [
      { op: 'page_design' as const, design: { id: 'story_under' as const } },
      { op: 'letter_style' as const, patch: { presetId: TYPE_PRESET.book } }
    ];
    const after = batch.reduce(applyOp, doc);
    expect(after.pageDesign).toEqual({ id: 'story_under' });
    expect(after.letterStyle?.presetId).toBe('storybook');
    const back = inverseOps(doc, batch).reduce(applyOp, after);
    expect(back.pageDesign).toBeUndefined();
    expect(back.letterStyle?.presetId).toBe(doc.letterStyle?.presetId);
  });
});

describe('speaker tones', () => {
  it('every tone and the plate inks read at 4.5:1 or more on every paper', () => {
    for (const paper of PAPER_IDS) {
      for (const tone of [...SPEAKER_TONES, PLATE_INK, PLATE_INK_SOFT]) expect(contrastRatio(tone, PAPER_TONES[paper])).toBeGreaterThanOrEqual(4.5);
    }
  });
  it('comes from cast order', () => {
    const doc = docWith();
    expect(speakerTone(doc, 'c_a')).toBe(SPEAKER_TONES[0]);
    expect(speakerTone(doc, 'c_b')).toBe(SPEAKER_TONES[1]);
    expect(speakerTone(doc, 'c_zz')).not.toBe(SPEAKER_TONES[0]);
  });
});

describe('plate', () => {
  const ASPECTS = [2 / 3, 1, 3 / 2];

  it('is null without a design, so legacy pages draw exactly as before', () => {
    const doc = docWith();
    expect(platePage(doc, doc.pages[0], 2 / 3)).toBeNull();
    expect(platePage(withDesign({ id: 'classic' }), doc.pages[0], 2 / 3)).toBeNull();
  });

  it.each(['studio', 'picturebook', 'editorial'] as const)('%s: the live rect keeps the page aspect inside the margins, at every page shape', (id) => {
    for (const aspect of ASPECTS) {
      const doc = withDesign({ id });
      const plate = platePage(doc, doc.pages[0], aspect)!;
      const e = designEntry(id);
      expect(plate.w).toBe(PLATE_W);
      // The page as drawn keeps its own shape.
      expect((plate.live.w * plate.w) / (plate.live.h * plate.h)).toBeCloseTo(aspect, 2);
      expect(plate.live.x).toBeCloseTo(e.margin.side, 5);
      expect(plate.live.x + plate.live.w).toBeCloseTo(1 - e.margin.side, 5);
      expect(plate.live.y * plate.h).toBeCloseTo(e.margin.top * PLATE_W, 5);
      expect(plate.aspect).toBeCloseTo(plate.w / plate.h, 6);
      // Paper first, under everything.
      expect(plate.nodes[0]).toMatchObject({ kind: 'rect', part: 'paper', fill: PAPER_TONES[e.paper] });
    }
  });

  it('routes captions (and, name-tagged, dialogue) to the band; SFX stay in the art', () => {
    const doc = docWith();
    const p = doc.pages[0];
    expect(bandLines({ words: 'balloons' }, p)).toEqual([]);
    expect(bandLines({ words: 'prose_under' }, p).map((l) => l.lineId)).toEqual(['l1']);
    expect(bandLines({ words: 'tagged_strips' }, p).map((l) => l.lineId)).toEqual(['l1', 'l2', 'l4']);
    const rest = withoutBandLines(p, ['l1', 'l2']);
    expect(rest.panels.flatMap((pn) => pn.lines.map((l) => l.id))).toEqual(['l3', 'l4']);
    expect(rest.balloons.map((b) => b.lineId)).toEqual(['l3', 'l4']);
    expect(withoutBandLines(p, [])).toBe(p);
  });

  it('sets band words with the speaker named from speakerId in its tone', () => {
    const doc = withDesign({ id: 'editorial' });
    const plate = platePage(doc, doc.pages[0], 2 / 3)!;
    expect(plate.routed).toEqual(['l1', 'l2', 'l4']);
    const words = plate.nodes.filter((n) => n.kind === 'text' && n.part === 'words');
    const tags = words.filter((n) => n.kind === 'text' && n.fill !== PLATE_INK);
    expect(tags.map((n) => (n.kind === 'text' ? [n.text, n.fill] : []))).toEqual([
      ['ADA', SPEAKER_TONES[0]],
      ['BO', SPEAKER_TONES[1]]
    ]);
    // Every routed line appears in the band; nothing in the band is outside it.
    const band = plate.band!;
    for (const id of plate.routed) expect(words.some((n) => n.kind === 'text' && n.lineId === id)).toBe(true);
    for (const n of words) if (n.kind === 'text') expect(n.y).toBeLessThanOrEqual(band.y + band.h + 1);
  });

  it('a long speaker name is shortened to its column, never running into the line it tags (both directions)', () => {
    const longName = (d: ComicDoc) => ((d.cast[0] as { name: string }).name = 'Bartholomew Maximilian Featherstonehaugh the Third of Ravenscroft');
    const measure = (text: string, font: string) => text.length * (parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? '16') * 0.6);
    for (const rtl of [false, true]) {
      const doc = withDesign({ id: 'editorial' }, (d) => {
        longName(d);
        if (rtl) d.format = { ...d.format, language: 'ar' };
      });
      const plate = platePage(doc, doc.pages[0], 2 / 3, { measure })!;
      const words = plate.nodes.filter((n) => n.kind === 'text' && n.part === 'words');
      const tag = words.find((n) => n.kind === 'text' && n.lineId === 'l2' && n.fill !== PLATE_INK);
      const said = words.find((n) => n.kind === 'text' && n.lineId === 'l2' && n.fill === PLATE_INK);
      if (tag?.kind !== 'text' || said?.kind !== 'text') throw new Error('tag and line expected');
      expect(tag.text.endsWith('…')).toBe(true);
      const tagW = measure(tag.text, tag.font);
      if (!rtl) expect(tag.x + tagW).toBeLessThanOrEqual(said.x);
      else expect(tag.x - tagW).toBeGreaterThanOrEqual(said.x);
    }
  });

  it('sets each band line in its own language (script, direction, lang) inside the book\'s column', () => {
    const doc = withDesign({ id: 'picturebook' }, (d) => {
      d.pages[0].panels[0].lines = [line('l1', 'caption', 'Morning came slowly.'), { ...line('lx', 'caption', 'صباح الخير يا صديقي'), lang: 'ar' } as never];
    });
    const plate = platePage(doc, doc.pages[0], 2 / 3)!;
    const own = plate.nodes.find((n) => n.kind === 'text' && n.lineId === 'l1');
    const foreign = plate.nodes.find((n) => n.kind === 'text' && n.lineId === 'lx');
    expect(own).toMatchObject({ lang: 'en', dir: 'ltr' });
    expect(foreign).toMatchObject({ lang: 'ar', dir: 'rtl', align: own?.kind === 'text' ? own.align : 'left' });
    expect(bandLines(designOf(doc)!, doc.pages[0]).find((l) => l.lineId === 'lx')?.lang).toBe('ar');
  });

  it('keeps the band at its minimum on a quiet page, grows it to fit, shrinks type to the floor, then says crowded', () => {
    const quiet = withDesign({ id: 'picturebook' });
    const q = platePage(quiet, quiet.pages[2], 1)!;
    expect(q.band!.h).toBeCloseTo(designEntry('picturebook').band.min * PLATE_W, 5);
    expect(q.band!.crowded).toBe(false);
    const long = 'The little fox walked all the way through the tall grass and over the river and past the old mill. ';
    const busy = withDesign({ id: 'picturebook' }, (d) => {
      d.pages[2].panels[0].lines = [{ id: 'cx', kind: 'caption', text: long.repeat(6) } as never];
    });
    const b = platePage(busy, busy.pages[2], 1)!;
    expect(b.band!.h).toBeGreaterThan(q.band!.h);
    expect(b.h).toBeGreaterThan(q.h);
    const huge = withDesign({ id: 'picturebook' }, (d) => {
      d.pages[2].panels[0].lines = [{ id: 'cx', kind: 'caption', text: long.repeat(14) } as never];
    });
    const h = platePage(huge, huge.pages[2], 1)!;
    expect(h.band!.scale).toBe(PLATE_SHRINK_FLOOR);
    expect(h.band!.crowded).toBe(true);
    // No word is lost: the band grows past its maximum.
    const texts = h.nodes.filter((n) => n.kind === 'text' && n.part === 'words').map((n) => (n.kind === 'text' ? n.text : '')).join(' ');
    expect(texts.split(/\s+/).filter(Boolean).length).toBe(long.repeat(14).trim().split(/\s+/).length);
  });

  it('puts the page number on the outer corner (mirrored for right-to-left books) and the running head on top', () => {
    const folio = (doc: ComicDoc, i: number) => {
      const p = platePage(doc, doc.pages[i], 2 / 3)!;
      return p.nodes.find((n) => n.kind === 'text' && n.part === 'furniture' && /^\d+$/.test(n.text));
    };
    const covered = (d: ComicDoc) => (d.cover = { ...d.cover, render: { ...emptyRender(), status: 'ready', asset: { path: 'cover.png', source: 'generated', at: 1 } } });
    const ltr = withDesign({ id: 'studio' }, covered);
    expect(folio(ltr, 0)).toMatchObject({ text: '1', align: 'right' });
    expect(folio(ltr, 1)).toMatchObject({ text: '2', align: 'left' });
    const rtl = withDesign({ id: 'studio' }, (d) => {
      covered(d);
      d.format.readingDirection = 'rtl';
    });
    expect(folio(rtl, 0)).toMatchObject({ text: '1', align: 'left' });
    // The side the readers' spreads show: "Page 1 on the right" off, or no cover yet, puts page 1 on the left.
    const leftStart = withDesign({ id: 'studio' }, (d) => {
      covered(d);
      d.book = { ...DEFAULT_BOOK, firstPageRight: false };
    });
    expect(folio(leftStart, 0)).toMatchObject({ text: '1', align: 'left' });
    expect(folio(leftStart, 1)).toMatchObject({ text: '2', align: 'right' });
    expect(folio(withDesign({ id: 'studio' }), 0)).toMatchObject({ text: '1', align: 'left' });
    const story = withDesign({ id: 'story_under' });
    const head = (i: number) => platePage(story, story.pages[i], 2 / 3)!.nodes.find((n) => n.kind === 'text' && n.part === 'furniture' && !/^\d+$/.test(n.text));
    expect(head(0)).toMatchObject({ align: 'center' });
    const words = (n: ReturnType<typeof head>) => (n && n.kind === 'text' ? n.text : '');
    expect(words(head(1))).toContain('THE MARKET');
    expect(words(head(2))).toContain('THE MARKET'); // carried forward
    expect(folio(withDesign({ id: 'studio', folio: 'none' }), 0)).toBeUndefined();
  });

  it('marks paper and furniture hidden from assistive tech and keeps the words readable', () => {
    const doc = withDesign({ id: 'editorial' });
    const svg = plateSvgMarkup(platePage(doc, doc.pages[0], 2 / 3)!, '<g id="inner"/>');
    const [paper, rest] = svg.split('<g id="inner"/>');
    expect(paper.startsWith('<g aria-hidden="true">')).toBe(true);
    expect(rest).toMatch(/^<g aria-hidden="true">/);
    expect(rest).toMatch(/<\/g><g><text /);
    expect(svg).not.toMatch(/<script|on\w+=/);
    expect(svgAnchor('right', 'rtl')).toBe('start');
    expect(svgAnchor('left', 'ltr')).toBe('start');
    expect(svgAnchor('center', 'rtl')).toBe('middle');
  });

  it('draws the same nodes on a canvas as in SVG (one draw call per node, same text, same fills)', () => {
    const doc = withDesign({ id: 'poster' });
    const plate = platePage(doc, doc.pages[0], 3 / 2)!;
    const calls: string[] = [];
    const ctx: PlateCanvas = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      font: '',
      textAlign: 'left',
      save: () => undefined,
      restore: () => undefined,
      fillRect: (x, y, w, h) => calls.push(`rect ${ctx.fillStyle} ${Math.round(w)}x${Math.round(h)}`),
      fillText: (t) => calls.push(`text ${ctx.fillStyle} ${t}`),
      fill: () => calls.push(`fill ${ctx.fillStyle}`),
      stroke: () => calls.push(`stroke ${ctx.strokeStyle}`)
    };
    drawPlateNodes(ctx, plate, ['paper', 'furniture', 'words'], 0.5, (d) => d);
    const svg = plateSvgMarkup(plate);
    const svgTexts = [...svg.matchAll(/<text [^>]*fill="([^"]+)"[^>]*>([^<]*)<\/text>/g)].map((m) => `text ${m[1]} ${m[2].replace(/&amp;/g, '&')}`);
    expect(calls.filter((c) => c.startsWith('text '))).toEqual(svgTexts);
    expect(calls[0]).toBe(`rect ${PAPER_TONES.newsprint} ${PLATE_W / 2}x${Math.round(plate.h / 2)}`);
    expect(calls.filter((c) => c.startsWith('fill ')).length).toBe(1); // the grain
  });

  it('is deterministic (same page, same plate, grain included)', () => {
    const doc = withDesign({ id: 'picturebook' });
    expect(platePage(doc, doc.pages[0], 2 / 3)).toEqual(platePage(doc, doc.pages[0], 2 / 3));
  });

  it.each(['en', 'es', 'de', 'hi', 'ar', 'ja'])('sets every band line in %s without losing words or running off the band', (lang) => {
    const doc = withDesign({ id: 'story_under' }, (d) => {
      d.format.language = lang;
      d.pages[0].panels[0].lines = [{ id: 'cx', kind: 'caption', text: SAMPLE[lang] } as never];
    });
    const plate = platePage(doc, doc.pages[0], 2 / 3)!;
    const rows = plate.nodes.filter((n) => n.kind === 'text' && n.part === 'words');
    expect(rows.length).toBeGreaterThan(0);
    for (const n of rows) if (n.kind === 'text') expect(n.lang).toBe(lang);
    expect(rows.map((n) => (n.kind === 'text' ? n.text : '')).join('').replace(/\s/g, '')).toBe(SAMPLE[lang].replace(/\s/g, ''));
    if (lang === 'ar') expect(rows.every((n) => n.kind === 'text' && n.dir === 'rtl' && n.align === 'right')).toBe(true);
    for (const n of rows) if (n.kind === 'text') expect(n.y).toBeLessThanOrEqual(plate.band!.y + plate.band!.h + 1);
  });
});

const SAMPLE: Record<string, string> = {
  en: 'The rain stopped at noon, and the whole street came out to look at the sky.',
  es: 'La lluvia paró al mediodía y toda la calle salió a mirar el cielo.',
  de: 'Der Regen hörte mittags auf, und die ganze Straße kam heraus, um den Himmel anzusehen.',
  hi: 'दोपहर को बारिश रुक गई और पूरी गली आसमान देखने बाहर आ गई।',
  ar: 'توقف المطر عند الظهر وخرج الشارع كله لينظر إلى السماء.',
  ja: '正午に雨がやみ、通りのみんなが空を見に外へ出てきた。'
};

describe('writer room', () => {
  it('lines set in the band take no panel area; the band has its own word budget', () => {
    const doc = docWith();
    const caption = doc.pages[0].panels[0].lines[0];
    const speech = doc.pages[0].panels[0].lines[1];
    expect(needMeter(doc).line(caption)).toBeGreaterThan(0);
    const under = withDesign({ id: 'picturebook' });
    expect(needMeter(under).line(caption)).toBe(0);
    expect(needMeter(under).line(speech)).toBeGreaterThan(0);
    const tagged = withDesign({ id: 'editorial' });
    expect(needMeter(tagged).line(speech)).toBe(0);
    expect(bandWordBudget(designEntry('picturebook'))).toBeGreaterThan(20);
    expect(bandWordBudget(designEntry('studio'))).toBe(0);
    for (const d of DESIGNS) expect(bandWordBudget(d)).toBeLessThan(200);
  });
});
