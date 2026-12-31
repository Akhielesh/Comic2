/**
 * The layout engine: a story and a look in, finished slides (`Scene`) out.
 *
 * Every slide stands on one grid (margins of 48 points, a title at the top left, a foot for sources) and one type
 * scale. Words that are too long are set smaller down to a size that still reads from the back of a room; what still
 * does not fit goes on to a second slide with the same title. Nothing is ever placed on top of something else, so a
 * deck can always be shown and downloaded.
 */
import type { Look, Paper } from './looks.js';
import { LOOKS, mixInk } from './looks.js';
import { ACROSS_MAX, chartPlan, numberShape, runsAcross, shareParts, writeNumber } from './chart.js';
import type { FaceId, TextStyle } from './measure.js';
import { cutsAWord, readsRtl, textWidth, wrapText } from './measure.js';
import { motifShapes } from './motif.js';
import type { Box, DeckScenes, Scene, SceneCell, SceneItem, SceneText } from './scene.js';
import type { DeckStory, SlideKind, StoryPoint, StorySide, StorySlide, StoryStep, StoryTable } from './story.js';
import { kindOf } from './story.js';

export const SLIDE_WIDTH = 720;
export const slideHeight = (size: DeckStory['size']): number => (size === '4:3' ? 540 : 405);

const M = 48;
/** The foot: sources, credits and the number of the slide. */
const FOOT = 34;
const FOOT_SIZE = 11;

interface Page {
  W: number;
  H: number;
  look: Look;
  paper: Paper;
  items: SceneItem[];
  id: string;
  n: number;
  rtl: boolean;
}

/** A run of words with one style; blocks are set one under the other. */
interface Block {
  text: string;
  size: number;
  /** The smallest it may be set. */
  min: number;
  face: FaceId;
  bold: boolean;
  ink: string;
  /** Line height as a part of the size. */
  lead: number;
  /** Space above it (not above the first). */
  gap: number;
  field?: string;
  role?: SceneText['role'];
  align?: 'start' | 'center' | 'end';
  /** Set with lines of about the same length, so a title never ends in one word on a line of its own. */
  even?: boolean;
}

interface Fitted {
  block: Block;
  size: number;
  line: number;
  lines: string[];
  height: number;
  gap: number;
}
interface Fit {
  parts: Fitted[];
  height: number;
  fits: boolean;
  /** How far it was set down: 1 is the size asked for. */
  scale: number;
}

const half = (n: number): number => Math.round(n * 2) / 2;
const SCALES = [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5, 0.45, 0.4];

/** Below the smallest size asked for, for the few words that have nowhere else to go. */
const FLOORS = [0.9, 0.8, 0.7, 0.6, 0.5, 0.42, 0.35];

/** A program without the font of a large text sets it in another that may run wider: this much is left for it. */
const SPARE = 1.1;

const setAt = (blocks: Block[], width: number, k: number, floor = 1): { parts: Fitted[]; height: number; cut: boolean } => {
  let height = 0;
  let cut = false;
  const parts = blocks.map((block, i) => {
    const size = Math.max(half(Math.min(block.min, block.size) * floor), half(block.size * k * floor));
    const style: TextStyle = { face: block.face, bold: block.bold, size };
    const lines = wrapText(block.text, width, style);
    // A last word that only just wraps may not wrap in another program: a size at which both agree is taken instead.
    if (size > block.min && (cutsAWord(block.text, width, style) || (lines.length > 1 && lines.length < 5 && wrapText(block.text, width * 1.025, style).length < lines.length))) cut = true;
    if (size > Math.max(block.min, 22) && block.even && lines.length < 5 && wrapText(block.text, width / SPARE, style).length > lines.length) cut = true;
    const line = half(size * block.lead);
    const gap = i ? half(block.gap * Math.max(0.6, k)) : 0;
    height += gap + lines.length * line;
    return { block, size, line, lines, height: lines.length * line, gap };
  });
  return { parts, height, cut };
};

/** The largest setting of the blocks that stands in the box; `fits` is false when even the smallest does not. */
const fit = (blocks: Block[], width: number, height: number, least = 0): Fit => {
  let last: Fit | undefined;
  for (const k of SCALES) {
    if (k < least) break;
    const s = setAt(blocks, width, k);
    last = { parts: s.parts, height: s.height, fits: s.height <= height + 0.01, scale: k };
    if (last.fits && !s.cut) return last;
  }
  return last as Fit;
};

/** As `fit`, for words that cannot move on to another slide: set as small as it takes. */
const fitted = (blocks: Block[], width: number, height: number): Fit => {
  let f = fit(blocks, width, height);
  const k = SCALES[SCALES.length - 1];
  for (let i = 0; !f.fits && i < FLOORS.length; i++) {
    const s = setAt(blocks, width, k, FLOORS[i]);
    f = { parts: s.parts, height: s.height, fits: s.height <= height + 0.01, scale: k };
  }
  return f;
};

const put = (page: Page, item: SceneItem): void => {
  page.items.push(item);
};
const nextId = (page: Page, name: string): string => `${name}-${++page.n}`;

const rect = (page: Page, box: Box, fill: string, shape: 'rect' | 'round' | 'ellipse' = 'rect', radius?: number): void => {
  put(page, { kind: 'shape', id: nextId(page, 'shape'), box, layer: 'back', shape, fill, ...(radius ? { radius } : {}) });
};

const ALIGN = { start: 'left', center: 'center', end: 'right' } as const;

const text = (page: Page, block: Block, box: Box, set: { size: number; line: number }, more: Partial<SceneText> = {}): void => {
  if (!block.text) return;
  put(page, {
    kind: 'text', id: nextId(page, block.role === 'title' ? 'title' : 'words'), box, layer: 'front', text: block.text, face: block.face, bold: block.bold, size: set.size, line: set.line, ink: block.ink,
    align: ALIGN[block.align || 'start'], valign: 'top', rtl: readsRtl(block.text) || (page.rtl && !/[A-Za-z]/.test(block.text)), role: block.role || 'words',
    ...(block.field ? { field: block.field } : {}), ...more,
  });
};

/**
 * The narrowest width a text of a few lines can have without taking one more line, and a little to spare. The box gets
 * this width, so the lines come out about even wherever the slide is drawn.
 */
const evenWidth = (p: Fitted, width: number): number => {
  const n = p.lines.length;
  if (n < 2 || n > 4 || p.block.text.indexOf('\n') !== -1) return width;
  const style: TextStyle = { face: p.block.face, bold: p.block.bold, size: p.size };
  const same = (w: number): boolean => !cutsAWord(p.block.text, w / SPARE, style) && wrapText(p.block.text, w / SPARE, style).length <= n;
  if (!same(width)) return width;
  let no = width / n / 1.5;
  let yes = width;
  while (yes - no > 2) {
    const mid = (no + yes) / 2;
    if (same(mid)) yes = mid;
    else no = mid;
  }
  return Math.ceil(yes);
};

/** Set fitted blocks from `y` down; answers where they end. */
const stack = (page: Page, f: Fit, x: number, y: number, width: number): number => {
  let at = y;
  f.parts.forEach((p) => {
    at += p.gap;
    text(page, p.block, [x, at, p.block.even ? evenWidth(p, width) : width, p.height], p);
    at += p.height;
  });
  return at;
};

// ── The words of a slide as blocks ──────────────────────────────────────────────────────────────────────────────

const display = (page: Page, value: string, size: number, min: number, field?: string, ink?: string): Block => ({
  text: value, size: half(size * page.look.displayScale), min: half(min * Math.min(1, page.look.displayScale + 0.08)), face: page.look.display.face, bold: page.look.display.bold, ink: ink || page.paper.ink,
  lead: page.look.display.face === 'dela' || page.look.display.face === 'ultra' ? 1.22 : 1.12, gap: 0, field, role: 'title', even: true,
});
const words = (page: Page, value: string, size: number, min: number, field?: string, more: Partial<Block> = {}): Block => ({
  text: value, size, min, face: page.look.body, bold: false, ink: page.paper.ink, lead: 1.36, gap: 10, field, ...more,
});

/** The field of a slide's supporting words, unless only a part of them stands here. */
const sayField = (slide: StorySlide): string | undefined => ((slide as { sayCut?: boolean }).sayCut ? undefined : 'say');

/** Parts of a long text that each take at most `most` letters, broken at a sentence or a space. */
export const breakText = (value: string, most: number): string[] => {
  const out: string[] = [];
  let rest = value.trim();
  while (rest.length > most) {
    const head = rest.slice(0, most);
    const stop = Math.max(head.lastIndexOf('. '), head.lastIndexOf('? '), head.lastIndexOf('! '), head.lastIndexOf('\n'), head.lastIndexOf('\u3002'));
    const space = head.lastIndexOf(' ');
    const at = stop > most * 0.4 ? stop + 1 : space > most * 0.4 ? space : most;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
};

const newPage = (story: DeckStory, slide: StorySlide, rtl: boolean, cover: boolean): Page => {
  const look = LOOKS[story.look] || LOOKS.studio;
  return { W: SLIDE_WIDTH, H: slideHeight(story.size), look, paper: cover ? look.cover : look.page, items: [], id: slide.id, n: 0, rtl };
};

/** The title of an ordinary slide and, under it, what supports it; answers where the body may start. */
const head = (page: Page, slide: StorySlide, opts: { width?: number; say?: boolean; room?: number } = {}): number => {
  const width = opts.width || page.W - 2 * M;
  let y = 36;
  if (page.look.mark === 'bar') {
    rect(page, [M, 30, 32, 4], page.paper.accent);
    y = 44;
  } else if (page.look.mark === 'edge') rect(page, [0, 0, 12, page.H], page.paper.accent === page.paper.ink ? page.look.cover.bg : page.paper.accent);
  const blocks = [display(page, slide.title, 29, 17, 'title')];
  if (opts.say !== false && slide.say) blocks.push(words(page, slide.say, 15.5, 12, sayField(slide), { ink: page.paper.soft, gap: 8, lead: 1.4 }));
  const f = fitted(blocks, width, opts.room || (slide.say && opts.say !== false ? 128 : 92));
  return stack(page, f, M, y, width) + 20;
};

/** Sources and credits at the left of the foot. The number is set last, by `number`. */
const foot = (page: Page, slide: StorySlide, width = page.W - 2 * M - 100, credit?: string): void => {
  const names = (slide.sources || []).map((s) => s.name).filter(Boolean);
  const all = names.concat(credit ? [credit] : []);
  if (!all.length) return;
  const block = words(page, all.join('  \u00b7  '), FOOT_SIZE, 7, undefined, { ink: page.paper.soft, lead: 1.25 });
  const f = fitted([block], width, 30);
  const one = (slide.sources || [])[0];
  const p = f.parts[0];
  const h = p.height;
  text(page, block, [M, page.H - 14 - h, width, h], p, { role: 'small', valign: 'bottom', ...(one && one.url && (slide.sources || []).length === 1 && !credit ? { href: one.url } : {}) });
};

const bottom = (page: Page, slide: StorySlide, credit?: string): number => page.H - ((slide.sources || []).length || credit ? FOOT + 16 : FOOT);

const creditOf = (slide: StorySlide): string | undefined => (slide.picture && slide.picture.url ? slide.picture.credit : undefined);

const picture = (page: Page, slide: StorySlide, box: Box): void => {
  const p = slide.picture;
  if (!p || !p.url) return;
  put(page, { kind: 'picture', id: nextId(page, 'picture'), box, layer: 'back', url: p.url, ...(p.thumb ? { thumb: p.thumb } : {}), alt: p.alt, ...(p.width && p.height ? { width: p.width, height: p.height } : {}) });
};

const drawn = (slide: StorySlide): boolean => !!slide.picture && !!slide.picture.url;

/**
 * Where an entry of a list stands in the story, so that its words can be changed where they stand. A slide that goes on
 * to a second one keeps the places of the story; a text that was broken in two has none (-1) and is not edited there.
 */
const placeOf = (entry: object, i: number): number => {
  const at = (entry as { at?: number }).at;
  return at === undefined ? i : at;
};
const fieldOf = (list: 'points' | 'steps', entry: object, i: number, key: string): string | undefined => {
  const at = placeOf(entry, i);
  return at < 0 ? undefined : `${list}.${at}.${key}`;
};
const fromOf = (entry: object): number => (entry as { from?: number }).from || 0;

// ── The covers: opening, section, statement, closing ────────────────────────────────────────────────────────────

/** A slide with its title and only these parts of what it holds. */
const only = (slide: StorySlide, keys: (keyof StorySlide)[], kind: SlideKind): StorySlide => {
  const out: StorySlide = { id: slide.id, title: slide.title, kind, ...(slide.hidden ? { hidden: true } : {}) };
  keys.forEach((k) => {
    if (slide[k] !== undefined) (out as unknown as Record<string, unknown>)[k] = slide[k];
  });
  if ((slide as { sayCut?: boolean }).sayCut) (out as { sayCut?: boolean }).sayCut = true;
  return out;
};

const covers = (page: Page, slide: StorySlide, kind: 'opening' | 'section' | 'closing' | 'statement', seed: string): StorySlide | null => {
  const { W, H, look } = page;
  const pic = drawn(slide);
  const opening = kind === 'opening';
  const plan = pic && look.opening !== 'under' ? 'beside' : look.opening;
  const big = opening ? 46 : kind === 'statement' ? 44 : 38;
  const blocks: Block[] = [display(page, slide.title, big, 20, 'title')];
  if (slide.say) blocks.push(words(page, slide.say, opening ? 18 : 17, 13, sayField(slide), { ink: page.paper.soft, gap: 14, lead: 1.4 }));
  let rest: StorySlide | null = null;
  const list = slide.points || [];
  const listed = kind === 'closing' || kind === 'statement' ? list : [];
  const listBlocks = listed.map((p, i) => words(page, p.detail ? `${p.text}: ${p.detail}` : p.text, 16, 12.5, p.detail ? undefined : fieldOf('points', p, i, 'text'), { gap: i ? 8 : 16, lead: 1.35 }));
  const credit = creditOf(slide);

  const region: Box = kind === 'statement' && !pic ? [0, 0, 0, 0]
    : plan === 'beside' ? (opening || pic ? [W * 0.6, 0, W * 0.4, H] : [W * 0.74, 0, W * 0.26, H])
    : plan === 'under' ? (opening || pic ? [0, H * 0.6, W, H * 0.4] : [0, H * 0.8, W, H * 0.2])
    : opening ? [W * 0.52, 0, W * 0.48, H * 0.46] : [W * 0.72, 0, W * 0.28, H * 0.34];
  if (pic) picture(page, slide, region);
  else if (region[2]) motifShapes(look, region, seed, `motif-${++page.n}`).forEach((s) => put(page, s));

  const hasFoot = !!credit || (slide.sources || []).length > 0;
  const left = M;
  const width = kind === 'statement' && !pic ? W - 2 * M - 40 : plan === 'beside' ? region[0] - M - 28 : W - 2 * M - (opening ? 60 : 40);
  const top = plan === 'corner' && region[2] ? region[3] + 10 : 44;
  const end = plan === 'under' && region[2] ? region[1] - (hasFoot ? 40 : 22) : H - (hasFoot ? 58 : 44);
  const room = end - top;
  let all = blocks.concat(listBlocks);
  let f = fit(all, width, room, 0.55);
  if (!f.fits && listBlocks.length) {
    all = blocks;
    f = fit(all, width, room);
    rest = only(slide, ['points'], 'points');
  } else if (!f.fits) f = fit(all, width, room);
  if (!f.fits && slide.say && kind !== 'statement') {
    // A long passage gets a slide of its own, where it has the whole width.
    all = blocks.slice(0, 1);
    f = fitted(all, width, room);
    rest = only(slide, ['say', 'points'], 'statement');
  } else if (!f.fits) f = fitted(all, width, room);
  if (!rest && listed.length === 0 && list.length) rest = only(slide, ['points'], 'points');
  const y = plan === 'under' ? Math.max(top, opening ? top : (top + end - f.height) / 2) : kind === 'statement' && !pic ? (H - f.height) / 2 : Math.max(top, end - f.height);
  if (kind === 'statement') rect(page, [left, Math.max(14, y - 22), 44, 6], page.paper.accent);
  stack(page, f, left, y, width);
  if (hasFoot) {
    if (plan === 'under' && region[2]) {
      const names = (slide.sources || []).map((s) => s.name).concat(credit ? [credit] : []);
      const block = words(page, names.join('  \u00b7  '), FOOT_SIZE, 7, undefined, { ink: page.paper.soft, lead: 1.25 });
      const g = fitted([block], W - 2 * M, 28).parts[0];
      text(page, block, [M, region[1] - 8 - g.height, W - 2 * M, g.height], g, { role: 'small' });
    } else foot(page, slide, plan === 'beside' && region[2] ? width : undefined, credit);
  }
  return rest;
};

// ── Lists ───────────────────────────────────────────────────────────────────────────────────────────────────────

interface Row {
  lead: Block;
  detail?: Block;
  mark?: string;
}

/** Rows with their lead at the left and their detail beside it, a hairline between; answers how many were set. */
const rows = (page: Page, list: Row[], x: number, y: number, width: number, end: number, opts: { lead: number; marks?: 'number' | 'square' }): number => {
  const beside = list.some((r) => r.detail);
  const markW = opts.marks === 'number' ? 40 : opts.marks === 'square' ? 22 : 0;
  const inner = width - markW;
  const leadW = beside ? inner * opts.lead - 14 : inner;
  const detailW = inner - leadW - 28;
  const pad = 11;
  const measure = (k: number, count: number, floor = 1): { heights: number[]; sets: { a: Fitted; b?: Fitted }[]; total: number; cut: boolean } => {
    let total = 0;
    let cut = false;
    const sets = list.slice(0, count).map((r) => {
      const a = setAt([r.lead], leadW, k, floor);
      const b = r.detail ? setAt([r.detail], detailW, k, floor) : undefined;
      cut = cut || a.cut || (!!b && b.cut);
      return { a: a.parts[0], b: b && b.parts[0] };
    });
    const heights = sets.map((s) => Math.max(s.a.height, s.b ? s.b.height : 0) + pad * 2 * Math.max(0.55, k));
    heights.forEach((h) => (total += h));
    return { heights, sets, total, cut };
  };
  const room = end - y;
  let count = list.length;
  let best: ReturnType<typeof measure> | undefined;
  const search = (): boolean => {
    for (const k of SCALES) {
      if (k < 0.7) break;
      best = measure(k, count);
      if (best.total <= room && !best.cut) return true;
    }
    return !!best && best.total <= room;
  };
  while (!search() && count > 1) count--;
  if (!best) return 0;
  if (best.total > room) {
    // One row that is too long for a slide: set it as small as it takes.
    for (const k of SCALES) {
      best = measure(k, count);
      if (best.total <= room) break;
    }
    for (let i = 0; best.total > room && i < FLOORS.length; i++) best = measure(SCALES[SCALES.length - 1], count, FLOORS[i]);
  }
  // Room left over goes between the rows, up to a point, so a short list does not huddle under its title.
  const spare = Math.max(0, Math.min((room - best.total) / count, 22));
  let at = y;
  best.sets.forEach((s, i) => {
    const h = (best as { heights: number[] }).heights[i] + spare;
    if (beside || opts.marks === 'number') rect(page, [x, at, width, 0.75], page.paper.line);
    const inset = (h - Math.max(s.a.height, s.b ? s.b.height : 0)) / 2;
    if (opts.marks === 'number') {
      const m = words(page, list[i].mark || String(i + 1), s.a.size, s.a.size, undefined, { face: page.look.display.face, bold: page.look.display.bold, ink: page.paper.accentInk });
      text(page, m, [x, at + inset, markW - 4, s.a.line], { size: half(s.a.size * page.look.displayScale), line: s.a.line }, { role: 'mark' });
    } else if (opts.marks === 'square') {
      const d = 7;
      rect(page, [x, at + inset + s.a.line / 2 - d / 2, d, d], page.paper.accent);
    }
    const b = s.b;
    // The first lines of the lead and its detail stand on one line.
    text(page, s.a.block, [x + markW, at + inset, leadW, s.a.height], s.a);
    if (b) text(page, b.block, [x + markW + leadW + 28, at + inset + Math.max(0, (s.a.line - b.line) / 2), detailW, b.height], b);
    at += h;
  });
  return count;
};

const pointRows = (page: Page, list: StoryPoint[], size: number): Row[] =>
  list.map((p, i) => ({
    lead: words(page, p.text, size, 13, fieldOf('points', p, i, 'text'), { bold: !!p.detail, lead: 1.32 }),
    ...(p.detail ? { detail: words(page, p.detail, size - 3.5, 12, fieldOf('points', p, i, 'detail'), { ink: page.paper.soft, lead: 1.4 }) } : {}),
  }));

// ── One slide, over as many pages as it needs ───────────────────────────────────────────────────────────────────

interface Made {
  page: Page;
  kind: SlideKind;
}

const columnsOf = (page: Page, count: number, gap = 28, width = page.W - 2 * M): { w: number; at: (i: number) => number } => {
  const w = (width - gap * (count - 1)) / count;
  return { w, at: (i) => M + i * (w + gap) };
};

/** `size` under which columns give way to rows. */
const COLUMN_LEAST = 0.72;

const makeSlide = (story: DeckStory, slide: StorySlide, kind: SlideKind, rtl: boolean, other: string, depth = 0): Made[] => {
  const cover = kind === 'opening' || kind === 'section' || kind === 'closing' || kind === 'statement' || (kind === 'quote' && !drawn(slide));
  const page = newPage(story, slide, rtl, cover);
  const { W, H, look } = page;
  const made: Made[] = [{ page, kind }];
  if (depth > 60) return made;
  /** What did not find a place goes on to another slide with the same title. */
  const more = (left: StorySlide | null, as?: SlideKind): Made[] => {
    if (!left) return made;
    const next = { ...left, kind: as || left.kind };
    return made.concat(makeSlide(story, next, as || kindOf(next), rtl, other, depth + 1));
  };
  const without = (keys: (keyof StorySlide)[]): StorySlide | null => {
    const left: StorySlide = { ...slide, kind: undefined, sources: slide.sources, notes: undefined };
    keys.forEach((k) => delete left[k]);
    const any = left.say || (left.quote && left.quote.text) || (left.chart && left.chart.labels.length && left.chart.series.length) || (left.table && (left.table.rows.length || left.table.head.length)) || drawn(left) || [left.points, left.figures, left.sides, left.steps].some((l) => !!l && l.length > 0);
    return any ? left : null;
  };
  const isText = (s: StorySlide | null): StorySlide | null => (s && !s.quote && !s.chart && !s.table && !drawn(s) && !(s.points || []).length && !(s.figures || []).length && !(s.sides || []).length && !(s.steps || []).length ? { ...s, kind: 'statement' } : s);

  switch (kind) {
    case 'opening': case 'section': case 'closing': case 'statement': {
      const rest = covers(page, slide, kind, `${story.title}${kind === 'opening' ? '' : slide.title}`);
      const other1 = without(['say', 'picture', 'points']);
      const out = more(rest, rest && rest.kind === 'statement' ? 'statement' : 'points');
      return other1 ? out.concat(makeSlide(story, other1, kindOf(other1), rtl, other, depth + 1)) : out;
    }

    case 'figures': {
      const list = slide.figures || [];
      const pic = drawn(slide);
      const right = pic ? W * 0.38 : 0;
      const width = W - 2 * M - (pic ? right - 20 : 0);
      if (pic) picture(page, slide, [W - right, 0, right, H]);
      const credit = creditOf(slide);
      const end0 = bottom(page, slide, credit);
      if (list.length === 1) {
        const f0 = list[0];
        let y = head(page, slide, { width, say: false });
        // A part of a hundred is also drawn as one, across the foot of the slide.
        const share = /^\s*(\d{1,2}(?:[.,]\d+)?|100)\s*%\s*$/.exec(f0.value) ? parseFloat(f0.value.replace(',', '.')) : undefined;
        const end = end0 - (share === undefined ? 0 : 34);
        const texts = [slide.say ? words(page, slide.say, 17, 12.5, sayField(slide), { gap: 0 }) : null].concat((slide.points || []).map((p, i) => words(page, p.detail ? `${p.text}: ${p.detail}` : p.text, 15.5, 12, p.detail ? undefined : fieldOf('points', p, i, 'text'), { gap: 10 }))).filter((b): b is Block => !!b);
        const sideBySide = texts.length > 0 && !pic;
        const w1 = sideBySide ? width * 0.52 : width;
        const under = !sideBySide ? texts : [];
        const value: Block = { ...display(page, f0.value, share === undefined ? 124 : 112, 34, 'figures.0.value', page.paper.accentInk), lead: 1.05, role: 'words' };
        const label = [words(page, f0.label, 19, 13, 'figures.0.label', { bold: true, even: true, gap: 6, lead: 1.28 })].concat(f0.note ? [words(page, f0.note, 15, 12, 'figures.0.note', { ink: page.paper.soft, gap: 6 })] : []).concat(under);
        const f = fitted([value].concat(label), w1, end - y);
        y += Math.max(0, (end - y - f.height) * 0.35);
        stack(page, f, M, y, w1);
        if (sideBySide) {
          const x = M + w1 + 32;
          const g = fit(texts, width - w1 - 32, end - y);
          rect(page, [x - 18, y + 8, 3, Math.min(end - y - 8, Math.max(g.height, 60))], page.paper.accent);
          if (g.fits) stack(page, g, x, y + 6, width - w1 - 32);
          else {
            foot(page, slide, undefined, credit);
            return more({ ...slide, figures: undefined, picture: undefined, notes: undefined }, (slide.points || []).length ? 'points' : 'statement');
          }
        }
        if (share !== undefined) {
          rect(page, [M, end + 14, width, 14], look.dark ? page.paper.line : mixInk(page.paper.line, page.paper.bg, 0.25));
          if (share > 0) rect(page, [M, end + 14, (width * share) / 100, 14], page.paper.accent);
        }
        foot(page, slide, pic ? width - 30 : undefined, credit);
        return more(without(['say', 'points', 'figures', 'picture']));
      }
      const end = end0;
      const y = head(page, slide, { width });
      const wrapInRows = pic || list.length > 3 && W - 2 * M < 500;
      const cols = wrapInRows ? { w: width, at: () => M } : columnsOf(page, list.length);
      const sets = list.map((x, i) => [
        { ...display(page, x.value, wrapInRows ? 40 : list.length > 3 ? 44 : 56, 20, `figures.${i}.value`, page.paper.accentInk), role: 'words' as const },
        words(page, x.label, 16, 12, `figures.${i}.label`, { bold: true, even: true, gap: 4, lead: 1.28 }),
      ].concat(x.note ? [words(page, x.note, 13.5, 11.5, `figures.${i}.note`, { ink: page.paper.soft, gap: 4 })] : []));
      const each = (end - y) / list.length;
      const vw = width * 0.42;
      const crowded = wrapInRows ? sets.some((b) => !fit([b[0]], vw, each - 12).fits || !fit(b.slice(1), width - vw - 16, each - 12).fits) : sets.some((b) => !fit(b, cols.w, end - y - 14).fits);
      if (crowded && list.length > 1) {
        // Figures with long names stand on two slides rather than in small print.
        const first = Math.ceil(list.length / 2);
        const one = makeSlide(story, { ...slide, figures: list.slice(0, first), points: undefined, sides: undefined, steps: undefined, chart: undefined, table: undefined, quote: undefined }, 'figures', rtl, other, depth + 1);
        const { at: _at, ...rest } = { ...slide, figures: list.slice(first), say: undefined, notes: undefined, picture: undefined } as StorySlide & { at?: number };
        return one.concat(makeSlide(story, rest, 'figures', rtl, other, depth + 1));
      }
      if (wrapInRows) {
        sets.forEach((b, i) => {
          const at = y + i * each;
          rect(page, [M, at, width, 0.75], page.paper.line);
          const v = fitted([b[0]], vw, each - 12);
          const t = fitted(b.slice(1), width - vw - 16, each - 12);
          text(page, b[0], [M, at + (each - v.height) / 2, vw, v.height], v.parts[0]);
          stack(page, t, M + vw + 16, at + (each - t.height) / 2, width - vw - 16);
        });
      } else {
        const room = end - y - 14;
        const scale = Math.min.apply(null, sets.map((b) => fit(b, cols.w, room).scale));
        let settled = sets.map((b) => withScale(b, cols.w, scale));
        if (settled.some((s) => s.height > room)) settled = sets.map((b) => fitted(b, cols.w, room));
        const tall = Math.max.apply(null, settled.map((s) => s.height));
        const at = y + Math.max(0, (room - tall) * 0.3);
        settled.forEach((f, i) => {
          rect(page, [cols.at(i), at, cols.w, 3], i === 0 ? page.paper.accent : page.paper.line);
          stack(page, f, cols.at(i), at + 14, cols.w);
        });
      }
      foot(page, slide, pic ? width - 30 : undefined, credit);
      return more(without(['say', 'figures', 'picture']));
    }

    case 'comparison': case 'columns': {
      const sides = slide.sides || [];
      const y = head(page, slide);
      const end = bottom(page, slide);
      const cols = columnsOf(page, sides.length, sides.length === 2 ? 20 : 16);
      const pad = sides.length > 3 ? 14 : 20;
      const inner = cols.w - 2 * pad;
      const few = Math.max.apply(null, sides.map((s) => s.points.length)) <= 4;
      const size = sides.length === 2 && few ? 18 : 16;
      const blocks = (count: number[]): Block[][] => sides.map((s, i) => [words(page, s.name, size + 4, 13, `sides.${i}.name`, { bold: true, even: true, lead: 1.25 })]
        .concat(s.points.slice(0, count[i]).map((p, j) => words(page, p, size, 12, `sides.${i}.points.${fromOf(s) + j}`, { gap: 12, lead: 1.34 }))));
      let count = sides.map((s) => s.points.length);
      const room = end - y - pad - 24;
      const set = (least: number): Fit[] => blocks(count).map((b) => fit(b, inner, room, least));
      let sets = set(COLUMN_LEAST);
      while (sets.some((s) => !s.fits) && Math.max.apply(null, count) > 1) {
        const most = Math.max.apply(null, count);
        count = count.map((c) => Math.min(c, most - 1));
        sets = set(COLUMN_LEAST);
      }
      if (sets.some((s) => !s.fits)) sets = set(0);
      if (sets.some((s) => !s.fits) && sides.length > 2) {
        // Columns too narrow for their words stand two to a slide.
        const pair = (part: StorySide[], more1: Partial<StorySlide>): Made[] => makeSlide(story, { ...slide, ...more1, sides: part }, 'columns', rtl, other, depth + 1);
        return pair(sides.slice(0, 2), { points: undefined, figures: undefined, steps: undefined, chart: undefined, table: undefined, quote: undefined, picture: undefined }).concat(pair(sides.slice(2), { say: undefined, notes: undefined }));
      }
      const scale = Math.min.apply(null, sets.map((s) => s.scale));
      sets = sets.every((s) => s.fits) ? blocks(count).map((b) => withScale(b, inner, scale)) : blocks(count).map((b) => fitted(b, inner, room));
      if (sets.some((s) => s.height > room + 0.01)) sets = blocks(count).map((b) => fitted(b, inner, room));
      const tall = Math.min(end - y, Math.max((end - y) * 0.72, Math.max.apply(null, sets.map((s) => s.height)) + pad + 24));
      sets.forEach((f, i) => {
        rect(page, [cols.at(i), y, cols.w, tall], page.paper.panel);
        rect(page, [cols.at(i), y, cols.w, 5], look.series[i % look.series.length]);
        stack(page, f, cols.at(i) + pad, y + 24, inner);
      });
      foot(page, slide);
      const left = sides.map((s, i) => ({ name: s.name, points: s.points.slice(count[i]), from: fromOf(s) + count[i] }));
      if (left.some((s) => s.points.length)) return more({ ...slide, say: undefined, notes: undefined, sides: left });
      return more(without(['say', 'sides']));
    }

    case 'timeline': case 'process': {
      const list = slide.steps || [];
      const y = head(page, slide);
      const end = bottom(page, slide);
      const dated = kind === 'timeline';
      const n = list.length;
      if (n > 1 && n <= 5) {
        const cols = columnsOf(page, n, 20);
        const make = (st: StoryStep, i: number): Block[] => [words(page, st.name, n <= 3 ? 20 : 17.5, 12.5, fieldOf('steps', st, i, 'name'), { bold: true, even: true, lead: 1.26, gap: 0 })].concat(st.detail ? [words(page, st.detail, n <= 3 ? 16 : 14.5, 12, fieldOf('steps', st, i, 'detail'), { ink: page.paper.soft, gap: 6, lead: 1.38 })] : []);
        const whens = dated ? list.map((st, i) => fitted([words(page, st.when || '', n <= 3 ? 24 : 21, 12, fieldOf('steps', st, i, 'when'), { bold: true, ink: page.paper.accentInk, lead: 1.25 })], cols.w, 40)) : [];
        const whenH = dated ? Math.max.apply(null, whens.map((w) => w.height)) : 0;
        const d = dated ? 13 : 34;
        const upper = dated ? whenH + 10 : 0;
        const room = end - y - upper - d - 14;
        const sets = list.map((st, i) => fit(make(st, i), cols.w, room, COLUMN_LEAST));
        if (sets.every((s) => s.fits)) {
          const scale = Math.min.apply(null, sets.map((s) => s.scale));
          const settled = list.map((st, i) => withScale(make(st, i), cols.w, scale));
          const tall = Math.max.apply(null, settled.map((s) => s.height));
          const at = y + Math.max(0, (room - tall) * 0.4);
          const mid = at + upper + d / 2;
          rect(page, [M, mid - 1, W - 2 * M - (dated ? 0 : cols.w - d), 2], page.paper.line);
          list.forEach((_, i) => {
            const x = cols.at(i);
            if (dated) stack(page, whens[i], x, at + whenH - whens[i].height, cols.w);
            rect(page, [x, at + upper, d, d], page.paper.accent, 'ellipse');
            if (!dated) text(page, words(page, String(i + 1), 16, 16, undefined, { bold: true, ink: page.paper.onAccent, align: 'center', lead: 1 }), [x, at + upper + (d - 20) / 2, d, 20], { size: 15, line: 20 }, { role: 'mark' });
            stack(page, settled[i], x, at + upper + d + 14, cols.w);
          });
          foot(page, slide);
          return more(without(['say', 'steps']));
        }
      }
      const used = rows(page, list.map((st, i) => ({
        lead: words(page, dated && st.when ? st.when : st.name, 17, 12.5, dated && st.when ? fieldOf('steps', st, i, 'when') : fieldOf('steps', st, i, 'name'), { bold: true, lead: 1.3, ...(dated && st.when ? { ink: page.paper.accentInk } : {}) }),
        ...(dated && st.when ? { detail: words(page, st.detail ? `${st.name}. ${st.detail}` : st.name, 14.5, 12, st.detail ? undefined : fieldOf('steps', st, i, 'name'), { lead: 1.4 }) } : st.detail ? { detail: words(page, st.detail, 14.5, 12, fieldOf('steps', st, i, 'detail'), { ink: page.paper.soft, lead: 1.4 }) } : {}),
      })), M, y, W - 2 * M, end, { lead: dated ? 0.24 : 0.36, ...(dated ? {} : { marks: 'number' as const }) });
      foot(page, slide);
      if (used < n) return more({ ...slide, say: undefined, notes: undefined, steps: list.slice(used) }, kind);
      return more(without(['say', 'steps']));
    }

    case 'chart': {
      const chart0 = slide.chart;
      if (!chart0) break;
      const y = head(page, slide, { say: false });
      const end = bottom(page, slide);
      // Sideways bars have a limit to how many stand on one slide; the rest follow on the next.
      const across = runsAcross(chart0, W - 2 * M, look.body, 12);
      const most = Math.min(ACROSS_MAX, Math.floor((end - y) / 19));
      const over = across && chart0.labels.length > most;
      const chart = over ? { ...chart0, labels: chart0.labels.slice(0, most), series: chart0.series.map((s) => ({ ...s, values: s.values.slice(0, most) })) } : chart0;
      const texts: Block[] = [];
      if (chart.reading) texts.push(words(page, chart.reading, 18, 13, 'chart.reading', { bold: true, even: true, lead: 1.34 }));
      if (slide.say) texts.push(words(page, slide.say, 14.5, 12, sayField(slide), { ink: page.paper.soft, gap: 12, lead: 1.42 }));
      const points = slide.points || [];
      const pointBlocks = points.map((p, i) => words(page, p.detail ? `${p.text}: ${p.detail}` : p.text, 14.5, 12, p.detail ? undefined : fieldOf('points', p, i, 'text'), { gap: 10, lead: 1.4 }));
      const share = chart.type === 'share';
      const sideW = texts.length || pointBlocks.length ? 190 : 0;
      const gap = sideW ? 34 : 0;
      const area: Box = [M, y, W - 2 * M - sideW - gap, end - y];
      let pointsSet = true;
      if (sideW) {
        const x = M + area[2] + gap;
        let g = fit(texts.concat(pointBlocks), sideW, area[3], 0.7);
        if (!g.fits && pointBlocks.length) {
          pointsSet = false;
          g = fitted(texts.length ? texts : pointBlocks.slice(0, 1), sideW, area[3]);
        } else if (!g.fits) g = fitted(texts, sideW, area[3]);
        if (texts.length || pointsSet) {
          rect(page, [x - 17, y + 2, 3, Math.max(24, Math.min(area[3], g.height))], page.paper.accent);
          stack(page, g, x, y, sideW);
        }
      }
      if (share) {
        const parts = shareParts(chart, other);
        const total = parts.values.reduce((a, b) => a + b, 0);
        const ring = Math.min(area[3], area[2] * 0.5, 250);
        const plan = chartPlan(chart, [M, y + (area[3] - ring) / 2, ring, ring], look, nextId(page, 'chart'), other);
        put(page, plan);
        const lx = M + ring + 26;
        const lw = area[2] - ring - 26;
        const shape = numberShape(parts.values, chart.before, chart.after);
        const valueText = (v: number): string => (chart.after || chart.before ? writeNumber(v, shape) : `${Math.round((v / (total || 1)) * 100)}%`);
        const vw = Math.max.apply(null, parts.values.map((v) => textWidth(valueText(v), { face: look.body, bold: true, size: 15 }))) + 4;
        const each = Math.min(34, area[3] / Math.max(1, parts.labels.length));
        const y0 = y + (area[3] - each * parts.labels.length) / 2;
        parts.labels.forEach((l, i) => {
          const at = y0 + i * each;
          rect(page, [lx, at + each / 2 - 5, 10, 10], (plan.inks || look.series)[i]);
          const block = words(page, l, 14, 9, undefined, { lead: 1.15 });
          const f = fitted([block], lw - 18 - vw - 6, each - 2);
          text(page, block, [lx + 18, at + (each - f.height) / 2, lw - 18 - vw - 6, f.height], f.parts[0]);
          text(page, words(page, valueText(parts.values[i]), 15, 15, undefined, { bold: true, align: 'end' }), [lx + lw - vw, at + (each - 19) / 2, vw, 19], { size: 15, line: 19 });
        });
      } else {
        let top = y;
        if (chart.series.length > 1) {
          // The names of the series stand over the chart in their colours, and break into rows when they are many.
          const plan = chartPlan(chart, [M, y, area[2], 100], look, 'x', other);
          let x = M;
          const size = 13;
          const line = 18;
          chart.series.forEach((s, i) => {
            const style = { face: look.body, bold: true, size };
            const w = Math.min(textWidth(s.name, style) + 3, area[2] - 16);
            if (x > M && x + 16 + w > M + area[2]) {
              x = M;
              top += line + 2;
            }
            rect(page, [x, top + line / 2 - 5, 10, 10], plan.series[i].ink, chart.type === 'line' ? 'ellipse' : 'rect');
            const f = fitted([words(page, s.name, size, 8, undefined, { bold: true, lead: 1.35 })], w, line);
            text(page, f.parts[0].block, [x + 15, top, w, Math.min(line, f.height)], f.parts[0]);
            x += 16 + w + 18;
          });
          top += line + 8;
        }
        put(page, chartPlan(chart, [M, top, area[2], Math.max(60, end - top)], look, nextId(page, 'chart'), other));
      }
      foot(page, slide);
      const out = over ? more({ ...only(slide, ['sources'], 'chart'), chart: { ...chart0, reading: undefined, labels: chart0.labels.slice(most), series: chart0.series.map((s) => ({ ...s, values: s.values.slice(most) })) } }, 'chart') : made;
      const left = without(pointsSet ? ['say', 'chart', 'points'] : ['say', 'chart']);
      return left ? out.concat(makeSlide(story, left, kindOf(left), rtl, other, depth + 1)) : out;
    }

    case 'table': {
      const t = slide.table;
      if (!t) break;
      const y = head(page, slide);
      const end = bottom(page, slide);
      const all = (t.head.length ? [t.head] : []).concat(t.rows);
      const cols = Math.max(1, Math.max.apply(null, all.map((r) => r.length)));
      const width = W - 2 * M;
      const numeric: boolean[] = [];
      for (let c = 0; c < cols; c++) {
        const cells = t.rows.map((r) => (r[c] || '').trim()).filter(Boolean);
        numeric.push(c > 0 && cells.length > 0 && cells.filter((v) => /^[^A-Za-z\u00c0-\uffff]{0,3}-?[\d.,\s]+(\s?[^\d\s]{0,5})?$/.test(v)).length >= cells.length * 0.7);
      }
      const pad: [number, number] = [7, 8];
      const at = (size: number): { widths: number[]; heights: number[]; line: number } => {
        const line = half(size * 1.3);
        const want: number[] = [];
        const need: number[] = [];
        for (let c = 0; c < cols; c++) {
          let w = 24;
          let l = 24;
          all.forEach((r, ri) => {
            const style = { face: look.body, bold: ri === 0 || c === 0, size };
            w = Math.max(w, textWidth(r[c] || '', style));
            (r[c] || '').split(/\s+/).forEach((x) => (l = Math.max(l, textWidth(x, style))));
          });
          want.push(Math.min(w, 300) + 2 * pad[1]);
          need.push(Math.min(l + 2 * pad[1] + 1, width / cols * 1.6));
        }
        const sumNeed = need.reduce((a, b) => a + b, 0);
        const sumWant = want.reduce((a, b) => a + b, 0);
        let widths: number[];
        if (sumWant <= width) widths = want.map((w) => w + ((width - sumWant) * (cols > 2 ? 1 / cols : w / sumWant)));
        else if (sumNeed >= width) widths = need.map((w) => (w * width) / sumNeed);
        else widths = need.map((w, i) => w + ((width - sumNeed) * Math.max(0, want[i] - need[i])) / Math.max(1, want.reduce((a, b, k) => a + Math.max(0, b - need[k]), 0)));
        const heights = all.map((r, ri) => Math.max.apply(null, widths.map((w, c) => wrapText(r[c] || '', w - 2 * pad[1], { face: look.body, bold: ri === 0 || c === 0, size }).length)) * line + 2 * pad[0]);
        return { widths, heights, line };
      };
      const headRows = t.head.length ? 1 : 0;
      let size = 15;
      let set = at(size);
      const total = (h: number[]): number => h.reduce((a, b) => a + b, 0);
      while (total(set.heights) > end - y && size > 12) {
        size -= 0.5;
        set = at(size);
      }
      let count = all.length;
      while (count > headRows + 1 && total(set.heights.slice(0, count)) > end - y) count--;
      while (total(set.heights.slice(0, count)) > end - y && size > 6) {
        size -= 0.5;
        set = at(size);
      }
      const taken = all.slice(0, count);
      // Rows breathe when there is room, up to half as tall again.
      const airy = Math.min(1.5, Math.max(1, (end - y) / total(set.heights.slice(0, count))));
      const heights = set.heights.slice(0, count).map((h) => h * airy);
      const cells = taken.map((r, ri): SceneCell[] => {
        const out: SceneCell[] = [];
        for (let c = 0; c < cols; c++) {
          const isHead = headRows === 1 && ri === 0;
          out.push({ text: r[c] || '', bold: isHead || c === 0, ink: isHead ? page.paper.soft : page.paper.ink, align: numeric[c] ? 'right' : 'left', rtl: readsRtl(r[c] || ''), field: isHead ? `table.head.${c}` : `table.rows.${fromOf(t) + ri - headRows}.${c}` });
        }
        return out;
      });
      put(page, { kind: 'table', id: nextId(page, 'table'), box: [M, y, width, total(heights)], layer: 'front', face: look.body, size, line: set.line, pad, cols: set.widths, heights, rows: cells, rule: page.paper.line, headRule: page.paper.accent });
      foot(page, slide);
      if (count < all.length) return more({ ...slide, say: undefined, notes: undefined, table: { head: t.head, rows: t.rows.slice(count - headRows), from: fromOf(t) + count - headRows } as StoryTable }, 'table');
      return more(without(['say', 'table']));
    }

    case 'quote': {
      const q = slide.quote;
      if (!q) break;
      const pic = drawn(slide);
      const right = pic ? W * 0.36 : 0;
      if (pic) picture(page, slide, [W - right, 0, right, H]);
      const width = W - 2 * M - (pic ? right - 16 : 40);
      const end = bottom(page, slide, creditOf(slide));
      const small = words(page, slide.title, 15, 12, 'title', { ink: page.paper.soft, bold: true, lead: 1.3, role: 'title' });
      const t = fitted([small], width, 44);
      stack(page, t, M, 40, width);
      const top = 40 + t.height + 14;
      const mark = display(page, '\u201c', 96, 96, undefined, page.paper.accentInk);
      const markH = 52;
      const quote: Block = { ...display(page, q.text, 34, 15, 'quote.text'), lead: 1.3, role: 'words' };
      const blocks = [quote].concat(q.who ? [words(page, q.who, 16, 12, 'quote.who', { bold: true, ink: page.paper.accentInk, gap: 16 })] : []).concat(slide.say ? [words(page, slide.say, 14.5, 12, sayField(slide), { ink: page.paper.soft, gap: 12 })] : []);
      const f = fitted(blocks, width, end - top - markH);
      const y = top + Math.max(0, (end - top - markH - f.height) * 0.35);
      text(page, { ...mark, role: 'mark' }, [M - 4, y, 90, markH], { size: mark.size, line: half(mark.size * 1.1) }, { role: 'mark' });
      stack(page, f, M, y + markH, width);
      foot(page, slide, pic ? width - 20 : undefined, creditOf(slide));
      return more(without(['say', 'quote', 'picture']));
    }

    case 'picture': {
      const credit = creditOf(slide);
      const p = slide.picture;
      const listed = slide.points || [];
      if (p && p.full && !listed.length) {
        picture(page, slide, [0, 0, W, H]);
        // The words stand on their own ground at the foot of the picture, so they read on any picture.
        const blocks = [display(page, slide.title, 28, 16, 'title')].concat(slide.say ? [words(page, slide.say, 15, 12, sayField(slide), { ink: page.paper.soft, gap: 8 })] : []);
        const w = W * 0.62;
        const f = fitted(blocks, w - 44 - 28, H * 0.5);
        const names = (slide.sources || []).map((s) => s.name).concat(credit ? [credit] : []);
        const small = names.length ? words(page, names.join('  \u00b7  '), FOOT_SIZE, 7, undefined, { ink: page.paper.soft, lead: 1.25 }) : null;
        const s = small ? fitted([small], w - 72, 30) : null;
        const h = 24 + f.height + (s ? s.height + 12 : 0) + 18;
        rect(page, [0, H - h, w, h], page.paper.bg);
        rect(page, [0, H - h, 6, h], page.paper.accent);
        const y = stack(page, f, M - 8, H - h + 24, w - 72);
        if (small && s) text(page, small, [M - 8, y + 12, w - 72, s.height], s.parts[0], { role: 'small' });
        return more(without(['say', 'picture']));
      }
      const right = W * 0.42;
      picture(page, slide, [W - right, 0, right, H]);
      const width = W - right - M - 28;
      const y = head(page, slide, { width, room: listed.length ? 150 : 250 });
      const end = bottom(page, slide, credit);
      foot(page, slide, width - 24, credit);
      if (listed.length) {
        const used = rows(page, listed.map((x, i) => ({ lead: words(page, x.detail ? `${x.text}: ${x.detail}` : x.text, 16, 12.5, x.detail ? undefined : fieldOf('points', x, i, 'text'), { lead: 1.34 }) })), M, y - 6, width, end, { lead: 1, marks: 'square' });
        if (used < listed.length) return more({ ...slide, say: undefined, notes: undefined, picture: undefined, points: listed.slice(used) }, 'points');
      }
      return more(without(['say', 'picture', 'points']));
    }

    default: break;
  }

  // Points, and anything a slide says without holding what its kind asks for.
  const list = slide.points || [];
  const y = head(page, slide);
  const end = bottom(page, slide);
  foot(page, slide);
  if (!list.length) return more(isText(without(['say', 'points'])));
  const detailed = list.some((p) => p.detail);
  if (!detailed && list.length > 6) {
    // Many short points stand in two columns.
    const cols = columnsOf(page, 2, 36);
    const half1 = Math.ceil(list.length / 2);
    const a = rows(page, pointRows(page, list.slice(0, half1), 17), cols.at(0), y, cols.w, end, { lead: 1, marks: 'square' });
    if (a === half1) {
      const b = rows(page, pointRows(page, list.slice(half1), 17), cols.at(1), y, cols.w, end, { lead: 1, marks: 'square' });
      if (a + b < list.length) return more({ ...slide, say: undefined, notes: undefined, points: list.slice(a + b) }, 'points');
    } else return more({ ...slide, say: undefined, notes: undefined, points: list.slice(a) }, 'points');
    return more(without(['say', 'points']));
  }
  const used = rows(page, pointRows(page, list, detailed ? (list.length <= 3 ? 20 : 17.5) : list.length <= 3 ? 25 : list.length <= 4 ? 22 : 19), M, y, W - 2 * M, end, { lead: 0.4, ...(detailed ? {} : { marks: 'square' as const }) });
  if (used < list.length) return more({ ...slide, say: undefined, notes: undefined, points: list.slice(used) }, 'points');
  return more(without(['say', 'points']));
};

const withScale = (blocks: Block[], width: number, k: number): Fit => {
  const s = setAt(blocks, width, k);
  return { parts: s.parts, height: s.height, fits: true, scale: k };
};

const FLIP = { tl: 'tr', tr: 'tl', bl: 'br', br: 'bl' } as const;

/** A slide that reads from right to left is the same slide in a mirror; a chart keeps its direction. */
const mirrored = (items: SceneItem[], W: number): SceneItem[] =>
  items.map((it): SceneItem => {
    const box: Box = [W - it.box[0] - it.box[2], it.box[1], it.box[2], it.box[3]];
    const turn = (a: 'left' | 'center' | 'right'): 'left' | 'center' | 'right' => (a === 'left' ? 'right' : a === 'right' ? 'left' : a);
    if (it.kind === 'text') return { ...it, box, align: turn(it.align) };
    if (it.kind === 'shape') return { ...it, box, ...(it.corner ? { corner: FLIP[it.corner] } : {}) };
    if (it.kind === 'table') return { ...it, box, cols: it.cols.slice().reverse(), rows: it.rows.map((r) => r.slice().reverse().map((c) => ({ ...c, align: turn(c.align) }))) };
    return { ...it, box };
  });

type Placed = StoryPoint & { at: number };

/** Long texts of an old deck, or of someone who typed a lot, are broken into parts the layout can place. */
const eased = (slide: StorySlide): StorySlide => {
  const out: StorySlide = { ...slide };
  let rest: Placed[] = [];
  if (out.say && out.say.length > 640) {
    const parts = breakText(out.say, 320);
    out.say = parts[0];
    (out as { sayCut?: boolean }).sayCut = true;
    rest = parts.slice(1).map((t) => ({ text: t, at: -1 }));
  }
  if (out.points || rest.length) {
    const list: Placed[] = rest;
    (out.points || []).forEach((p, i) => {
      const lead = breakText(p.text, 420);
      const detail = p.detail ? breakText(p.detail, 460) : [];
      const whole = lead.length <= 1 && detail.length <= 1;
      list.push({ text: lead[0] || '', at: whole ? i : -1, ...(lead.length === 1 && detail[0] ? { detail: detail[0] } : {}) });
      lead.slice(1).forEach((t) => list.push({ text: t, at: -1 }));
      (lead.length === 1 ? detail.slice(1) : detail).forEach((t) => list.push({ text: t, at: -1 }));
    });
    out.points = list.filter((p) => p.text);
  }
  if (out.steps) out.steps = out.steps.map((st, at) => ({ ...st, at }));
  return out;
};

const round = (n: number): number => Math.round(n * 100) / 100;

/** Words the layout itself puts on a slide. */
export interface LayoutWords {
  /** The parts of a ring that were added up. */
  other: string;
}

/** Every slide of a story, laid out. Slides left out of the show come too, marked `hidden`. */
export const layoutStory = (story: DeckStory, say: LayoutWords = { other: 'Other' }): DeckScenes => {
  const look = LOOKS[story.look] || LOOKS.studio;
  const W = SLIDE_WIDTH;
  const H = slideHeight(story.size);
  const rtl = readsRtl(story.slides.map((s) => `${s.title} ${s.say || ''}`).join(' '));
  let number = 0;
  let scenes: Scene[] = [];
  story.slides.forEach((slide0, index) => {
    const slide = eased(slide0);
    const kind = kindOf(slide, { index, count: story.slides.length });
    const made = makeSlide(story, slide, kind, rtl, say.other);
    scenes = scenes.concat(made.map((m, i): Scene => {
      number++;
      const page = m.page;
      if (!(index === 0 && i === 0 && kind === 'opening')) {
        // The number stands at the far end of the foot, unless a picture or shapes are there.
        const label = made.length > 1 ? `${number}  (${i + 1}/${made.length})` : String(number);
        const w = 90;
        const box: Box = [W - M - w, H - 14 - 14, w, 14];
        const busy = page.items.some((it) => (it.kind === 'picture' || (it.kind === 'shape' && it.id.indexOf('motif') === 0)) && it.box[0] + it.box[2] > box[0] && it.box[1] + it.box[3] > box[1]);
        if (!busy) put(page, { kind: 'text', id: 'number', box, layer: 'front', text: label, face: look.body, bold: false, size: FOOT_SIZE, line: 14, ink: page.paper.soft, align: 'right', valign: 'bottom', rtl: false, role: 'mark' });
      }
      const items = (rtl ? mirrored(page.items, W) : page.items).map((it): SceneItem => ({ ...it, box: [round(it.box[0]), round(it.box[1]), round(it.box[2]), round(it.box[3])] }));
      return { id: i ? `${slide.id}~${i + 1}` : slide.id, of: slide.id, kind: m.kind, part: i + 1, parts: made.length, number, title: slide.title, notes: i ? '' : slide.notes || '', hidden: !!slide.hidden, paper: page.paper.bg, items };
    }));
  });
  return { title: story.title, width: W, height: H, rtl, faces: { display: look.display.face, body: look.body }, inks: { paper: look.page.bg, ink: look.page.ink, soft: look.page.soft, panel: look.page.panel, accent: look.page.accent, series: look.series.slice() }, scenes };
};
