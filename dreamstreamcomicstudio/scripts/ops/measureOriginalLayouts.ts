// Measures where the frames sit on every story page of the publishable Studio Originals and writes the boxes as test
// fixtures (shared/comic/composition/__fixtures__/originals.json): numbers only, no pixels and no words. $0: local sharp;
// server/assets/originals is only read. The composition catalog's editorial generators are checked against these boxes
// (composition/originals.parity.test.ts).
//
// LAY-5 adds each page's design (shared/comic/composition/__fixtures__/originalDesigns.json, numbers only): the paper
// tone (median colour of the margin pixels), the outer margins (the frames' extent), the text zones (rows of glyphs
// outside every frame), the furniture bands (glyph rows above the first frame and below the last) and the page number's
// position. The Originals' page designs (composition/originalDesigns.ts) are checked against these numbers
// (composition/originalDesigns.parity.test.ts).
//
//   npx tsx scripts/ops/measureOriginalLayouts.ts          write both fixtures
//   npx tsx scripts/ops/measureOriginalLayouts.ts check    exit 1 when a fixture differs from a fresh measure
//
// How: each page is shrunk to 360 px wide and greyscaled; the paper tone is the median of its outer ring; a pixel is art
// when it differs from the paper by more than PAPER_DELTA and is not near-white (word strips). Art is closed by a small radius (so a picture's own pale
// patches and a hairline border stay one piece), and every connected piece larger than MIN_AREA of the page is a frame,
// kept as its bounding box in page units (x, y, w, h in 0–1, rounded to 3 places). Text bands are thin and split into
// letters, so they fall under MIN_AREA or MIN_SIDE.

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { PUBLISHABLE_ORIGINAL_KEYS, originalStoryPages } from '../../shared/comic/originals.js';

const APP = join(dirname(fileURLToPath(import.meta.url)), '../..');
const ROOT = join(APP, 'server/assets/originals');
const OUT = join(APP, 'shared/comic/composition/__fixtures__/originals.json');
const DESIGN_OUT = join(APP, 'shared/comic/composition/__fixtures__/originalDesigns.json');

const WIDTH = 360;
const PAPER_DELTA = 28;
/** Near-white is paper too: the white strips that carry words, so their letters stay apart. */
const WHITE = 236;
const CLOSE_RADIUS = 1;
const MIN_AREA = 0.04;
const MIN_SIDE = 0.12;

export interface MeasuredBox { x: number; y: number; w: number; h: number }
export interface MeasuredPage { page: number; aspect: number; frames: MeasuredBox[] }

const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** One page's design, measured (LAY-5): every box in page units (0–1 of the page's width and height). */
export interface MeasuredDesignPage {
  page: number;
  /** The paper: the median colour of the margin pixels (outside the frames' extent), as #rrggbb. */
  tone: string;
  /** The outer margins: from the page's edges to the frames' extent. */
  margin: { left: number; top: number; right: number; bottom: number };
  /** Text set outside the frames between the first frame's top and the page's foot (story text, name-tagged lines). */
  zones: MeasuredBox[];
  /** Glyph rows above the first frame (a running head), if any. */
  head?: MeasuredBox;
  /** The page number: a short glyph cluster in the top or bottom furniture, if any. */
  folio?: MeasuredBox;
}

/** Ink: a pixel this much darker than the paper is a glyph (letters are dark on every Original's paper). */
const INK_DELTA = 70;
/** A text row needs this many glyph pixels outside the frames. */
const ROW_INK = 2;
/** Rows of text closer than this (px at WIDTH) are one zone (line spacing). */
const LINE_GAP = 5;
/** Glyph clusters on one row further apart than this share of the width are separate things (head title vs number). */
const CLUSTER_GAP = 0.06;
/** A page number is at most this wide and this tall (page units). */
const FOLIO_W = 0.07;
const FOLIO_H = 0.035;
/** Thinner than this share of the page's height is a rule or an edge, not a line of text. */
const HAIRLINE = 0.003;
/** Lines of one block of text sit closer than this share of the page's height. */
const BLOCK_GAP = 0.016;

/** Dilate then erode a boolean mask by a square of radius r (a closing): joins art split by thin pale gaps. */
function close(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const pass = (src: Uint8Array, on: number): Uint8Array => {
    const out = new Uint8Array(src.length);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let hit = on ? 0 : 1;
        for (let dy = -r; dy <= r && (on ? !hit : hit); dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) { if (!on) hit = 0; continue; }
          for (let dx = -r; dx <= r; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) { if (!on) { hit = 0; break; } continue; }
            const v = src[yy * w + xx];
            if (on && v) { hit = 1; break; }
            if (!on && !v) { hit = 0; break; }
          }
        }
        out[y * w + x] = hit;
      }
    }
    return out;
  };
  return pass(pass(mask, 1), 0);
}

/** A piece this share of the page or larger is cut along its gutters. */
const BIG_PIECE = 0.45;
/** A gutter line: at most this share of its length is art. */
const GUTTER_ART = 0.06;

interface Rect { x0: number; y0: number; x1: number; y1: number }

/** Recursive XY-cut: split a rectangle at its widest inner gutter (rows or columns with almost no art), else keep it. */
function xyCut(art: Uint8Array, w: number, h: number, r: Rect, depth: number): MeasuredBox[] {
  const box = (q: Rect): MeasuredBox => ({ x: r3(q.x0 / w), y: r3(q.y0 / h), w: r3((q.x1 - q.x0) / w), h: r3((q.y1 - q.y0) / h) });
  if (depth > 4) return [box(r)];
  const best = (horizontal: boolean): { at: number; run: number } | null => {
    const [a0, a1, b0, b1] = horizontal ? [r.y0, r.y1, r.x0, r.x1] : [r.x0, r.x1, r.y0, r.y1];
    const len = b1 - b0;
    const margin = Math.round((a1 - a0) * 0.12);
    let found: { at: number; run: number } | null = null;
    let runStart = -1;
    for (let a = a0 + margin; a <= a1 - margin; a++) {
      let ink = 0;
      if (a < a1 - margin) for (let b = b0; b < b1; b++) ink += horizontal ? art[a * w + b] : art[b * w + a];
      const gutter = a < a1 - margin && ink / Math.max(1, len) <= GUTTER_ART;
      if (gutter && runStart < 0) runStart = a;
      if (!gutter && runStart >= 0) {
        const run = a - runStart;
        if (run >= 2 && (!found || run > found.run)) found = { at: runStart + Math.floor(run / 2), run };
        runStart = -1;
      }
    }
    return found;
  };
  const rows = best(true);
  const cols = best(false);
  const pick = rows && (!cols || rows.run >= cols.run) ? { horizontal: true, ...rows } : cols ? { horizontal: false, ...cols } : null;
  if (!pick) return [box(r)];
  const half = Math.floor(pick.run / 2);
  const [a, b]: [Rect, Rect] = pick.horizontal
    ? [{ ...r, y1: pick.at - half }, { ...r, y0: pick.at + half + 1 }]
    : [{ ...r, x1: pick.at - half }, { ...r, x0: pick.at + half + 1 }];
  return [...xyCut(art, w, h, trim(art, w, a), depth + 1), ...xyCut(art, w, h, trim(art, w, b), depth + 1)];
}

/** A rectangle shrunk to the art inside it. */
function trim(art: Uint8Array, w: number, r: Rect): Rect {
  let { x0, y0, x1, y1 } = r;
  const rowInk = (y: number) => { let n = 0; for (let x = x0; x < x1; x++) n += art[y * w + x]; return n / Math.max(1, x1 - x0); };
  const colInk = (x: number) => { let n = 0; for (let y = y0; y < y1; y++) n += art[y * w + x]; return n / Math.max(1, y1 - y0); };
  while (y0 < y1 - 1 && rowInk(y0) <= GUTTER_ART) y0++;
  while (y1 > y0 + 1 && rowInk(y1 - 1) <= GUTTER_ART) y1--;
  while (x0 < x1 - 1 && colInk(x0) <= GUTTER_ART) x0++;
  while (x1 > x0 + 1 && colInk(x1 - 1) <= GUTTER_ART) x1--;
  return { x0, y0, x1, y1 };
}

/** The frames of one page, in reading order (top to bottom, then left to right; right to left for an RTL book). */
export async function measurePage(file: string, rtl: boolean): Promise<MeasuredPage> {
  const img = sharp(await readFile(file)).greyscale().resize({ width: WIDTH });
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const ring: number[] = [];
  const band = Math.max(2, Math.round(w * 0.01));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < band || y < band || x >= w - band || y >= h - band) ring.push(data[y * w + x]);
  ring.sort((a, b) => a - b);
  const paper = ring[Math.floor(ring.length / 2)];
  const art = new Uint8Array(w * h);
  for (let i = 0; i < art.length; i++) art[i] = Math.abs(data[i] - paper) > PAPER_DELTA && data[i] < WHITE ? 1 : 0;
  const mask = close(art, w, h, CLOSE_RADIUS);
  const seen = new Uint8Array(w * h);
  const frames: MeasuredBox[] = [];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    let minX = w, minY = h, maxX = 0, maxY = 0, count = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      count++;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        if (j < 0 || j >= mask.length || seen[j] || !mask[j]) continue;
        if ((j === i - 1 && x === 0) || (j === i + 1 && x === w - 1)) continue;
        seen[j] = 1;
        stack.push(j);
      }
    }
    const box = { x: minX / w, y: minY / h, w: (maxX - minX + 1) / w, h: (maxY - minY + 1) / h };
    if (box.w * box.h < MIN_AREA || box.w < MIN_SIDE || box.h < MIN_SIDE) continue;
    if (count / ((maxX - minX + 1) * (maxY - minY + 1)) < 0.35) continue; // a scatter of letters, not a picture
    frames.push({ x: r3(box.x), y: r3(box.y), w: r3(box.w), h: r3(box.h) });
  }
  // A piece that covers most of the page is cut along its gutters (XY-cut on the raw art): bordered panels whose borders
  // nearly touch, or tiers framed by one page border, stay separate frames.
  const cut: MeasuredBox[] = [];
  for (const b of frames) {
    if (b.w * b.h < BIG_PIECE) cut.push(b);
    else cut.push(...xyCut(art, w, h, { x0: Math.round(b.x * w), y0: Math.round(b.y * h), x1: Math.round((b.x + b.w) * w), y1: Math.round((b.y + b.h) * h) }, 0));
  }
  frames.length = 0;
  frames.push(...cut.filter((b) => b.w * b.h >= MIN_AREA && b.w >= MIN_SIDE && b.h >= MIN_SIDE));
  // A box inside another (a picture's own detail measured twice) is dropped.
  const kept = frames.filter((b, i) => !frames.some((o, k) => k !== i && o.w * o.h > b.w * b.h && b.x >= o.x - 0.01 && b.y >= o.y - 0.01 && b.x + b.w <= o.x + o.w + 0.01 && b.y + b.h <= o.y + o.h + 0.01));
  kept.sort((a, b) => (Math.abs(a.y - b.y) > 0.08 ? a.y - b.y : rtl ? b.x - a.x : a.x - b.x));
  return { page: 0, aspect: r3(w / h), frames: kept };
}

const hex2 = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');

/** One page's design: tone, margins, text zones, furniture and page number (see MeasuredDesignPage). */
export async function measureDesignPage(file: string, frames: readonly MeasuredBox[]): Promise<Omit<MeasuredDesignPage, 'page'>> {
  const src = await readFile(file);
  const { data: grey, info } = await sharp(src).greyscale().resize({ width: WIDTH }).raw().toBuffer({ resolveWithObject: true });
  const { data: rgb, info: ci } = await sharp(src).removeAlpha().resize({ width: WIDTH }).raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const ch = ci.channels;
  const x0 = Math.min(...frames.map((b) => b.x)), y0 = Math.min(...frames.map((b) => b.y));
  const x1 = Math.max(...frames.map((b) => b.x + b.w)), y1 = Math.max(...frames.map((b) => b.y + b.h));
  const inFrame = (x: number, y: number) => frames.some((b) => x >= b.x * w - 1 && x <= (b.x + b.w) * w + 1 && y >= b.y * h - 1 && y <= (b.y + b.h) * h + 1);
  // Paper: the median of each channel over the margin pixels (outside the frames' extent).
  const rs: number[] = [], gs: number[] = [], bs: number[] = [], gr: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (x >= x0 * w && x < x1 * w && y >= y0 * h && y < y1 * h) continue;
      const i = (y * w + x) * ch;
      rs.push(rgb[i]); gs.push(rgb[i + 1]); bs.push(rgb[i + 2]); gr.push(grey[y * w + x]);
    }
  const median = (a: number[]) => (a.sort((p, q) => p - q), a[Math.floor(a.length / 2)] ?? 255);
  const tone = `#${hex2(median(rs))}${hex2(median(gs))}${hex2(median(bs))}`;
  const paper = median(gr);
  // Glyphs outside every frame, row by row.
  const ink = (x: number, y: number) => grey[y * w + x] < paper - INK_DELTA && !inFrame(x, y);
  const rows: { y0: number; y1: number }[] = [];
  let open: { y0: number; y1: number } | null = null;
  for (let y = 0; y < h; y++) {
    let n = 0;
    for (let x = 0; x < w && n < ROW_INK; x++) if (ink(x, y)) n++;
    if (n >= ROW_INK) {
      if (open && y - open.y1 <= LINE_GAP) open.y1 = y;
      else { if (open) rows.push(open); open = { y0: y, y1: y }; }
    }
  }
  if (open) rows.push(open);
  // Each run of rows split into clusters along x (a head's title and its page number are two things).
  const boxes: MeasuredBox[] = [];
  for (const r of rows) {
    const cols: boolean[] = [];
    for (let x = 0; x < w; x++) { let hit = false; for (let y = r.y0; y <= r.y1 && !hit; y++) hit = ink(x, y); cols.push(hit); }
    let start = -1, last = -1;
    const flush = () => { if (start >= 0) boxes.push({ x: r3(start / w), y: r3(r.y0 / h), w: r3((last - start + 1) / w), h: r3((r.y1 - r.y0 + 1) / h) }); };
    for (let x = 0; x < w; x++) {
      if (!cols[x]) continue;
      if (start >= 0 && x - last > CLUSTER_GAP * w) { flush(); start = -1; }
      if (start < 0) start = x;
      last = x;
    }
    flush();
  }
  // A hairline (a rule, the page's own edge) is not text.
  const glyphs = boxes.filter((b) => b.h > HAIRLINE);
  const below = (b: MeasuredBox) => b.y >= y1 - 0.005;
  const aboveAll = (b: MeasuredBox) => b.y + b.h <= y0 + 0.005;
  const small = (b: MeasuredBox) => b.w <= FOLIO_W && b.h <= FOLIO_H;
  // The page number: a small cluster in the top furniture, or the lowest small cluster under everything else.
  const lowest = Math.max(y1, ...glyphs.filter((b) => !small(b)).map((b) => b.y + b.h));
  const folios = glyphs.filter((b) => small(b) && (aboveAll(b) || (below(b) && b.y >= lowest - 0.005)));
  const folio = folios.length ? folios.reduce((a, b) => (Math.abs(b.y + b.h / 2 - 0.5) > Math.abs(a.y + a.h / 2 - 0.5) ? b : a)) : undefined;
  const rest = glyphs.filter((b) => b !== folio);
  const union = (list: MeasuredBox[]): MeasuredBox | undefined => {
    if (!list.length) return undefined;
    const ax = Math.min(...list.map((b) => b.x)), ay = Math.min(...list.map((b) => b.y));
    const bx = Math.max(...list.map((b) => b.x + b.w)), by = Math.max(...list.map((b) => b.y + b.h));
    return { x: r3(ax), y: r3(ay), w: r3(bx - ax), h: r3(by - ay) };
  };
  const head = union(rest.filter(aboveAll));
  // Text zones: the glyph clusters of one block of text (a name tag and its lines, a paragraph) joined into one box.
  const zones: MeasuredBox[] = [];
  for (const b of rest.filter((g) => !aboveAll(g)).sort((a, c) => a.y - c.y || a.x - c.x)) {
    const prev = zones[zones.length - 1];
    if (prev && b.y <= prev.y + prev.h + BLOCK_GAP) zones[zones.length - 1] = union([prev, b])!;
    else zones.push(b);
  }
  return {
    tone,
    margin: { left: r3(x0), top: r3(y0), right: r3(1 - x1), bottom: r3(1 - y1) },
    zones,
    ...(head ? { head } : {}),
    ...(folio ? { folio } : {})
  };
}

async function measureAll(): Promise<Record<string, MeasuredPage[]>> {
  const out: Record<string, MeasuredPage[]> = {};
  for (const key of PUBLISHABLE_ORIGINAL_KEYS) {
    const book = JSON.parse(await readFile(join(ROOT, key, 'book.json'), 'utf8')) as { readingDirection?: string };
    const rtl = book.readingDirection === 'rtl';
    const pages: MeasuredPage[] = [];
    for (let n = 1; n <= originalStoryPages(key); n++) {
      const file = join(ROOT, key, `p${String(n).padStart(2, '0')}.webp`);
      try {
        pages.push({ ...(await measurePage(file, rtl)), page: n });
      } catch {
        break; // no more story pages
      }
    }
    out[key] = pages;
  }
  return out;
}

async function measureDesigns(books: Record<string, MeasuredPage[]>): Promise<Record<string, MeasuredDesignPage[]>> {
  const out: Record<string, MeasuredDesignPage[]> = {};
  for (const key of PUBLISHABLE_ORIGINAL_KEYS) {
    const pages: MeasuredDesignPage[] = [];
    for (const p of books[key] ?? []) {
      if (!p.frames.length) continue;
      const file = join(ROOT, key, `p${String(p.page).padStart(2, '0')}.webp`);
      pages.push({ page: p.page, ...(await measureDesignPage(file, p.frames)) });
    }
    out[key] = pages;
  }
  return out;
}

const HEADER = 'GENERATED by scripts/ops/measureOriginalLayouts.ts from server/assets/originals (read only): frame boxes in page units, numbers only.';
const DESIGN_HEADER =
  'GENERATED by scripts/ops/measureOriginalLayouts.ts from server/assets/originals (read only): each page\'s paper tone, margins, text zones, furniture and page number in page units, numbers only.';

async function main() {
  const books = await measureAll();
  const outputs: [string, string][] = [
    [OUT, JSON.stringify({ note: HEADER, books }, null, 1) + '\n'],
    [DESIGN_OUT, JSON.stringify({ note: DESIGN_HEADER, books: await measureDesigns(books) }, null, 1) + '\n']
  ];
  if (process.argv[2] === 'check') {
    for (const [file, fresh] of outputs) {
      const current = await readFile(file, 'utf8').catch(() => '');
      if (current !== fresh) {
        console.error(`${file} is out of date: run npx tsx scripts/ops/measureOriginalLayouts.ts`);
        process.exit(1);
      }
    }
    return;
  }
  for (const [file, fresh] of outputs) {
    await writeFile(file, fresh);
    console.log(`wrote ${file}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) void main();
