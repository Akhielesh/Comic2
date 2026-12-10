// Measures where the frames sit on every story page of the publishable Studio Originals and writes the boxes as test
// fixtures (shared/comic/composition/__fixtures__/originals.json): numbers only, no pixels and no words. $0: local sharp;
// server/assets/originals is only read. The composition catalog's editorial generators are checked against these boxes
// (composition/originals.parity.test.ts).
//
//   npx tsx scripts/ops/measureOriginalLayouts.ts          write the fixture
//   npx tsx scripts/ops/measureOriginalLayouts.ts check    exit 1 when the fixture differs from a fresh measure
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

const HEADER = 'GENERATED by scripts/ops/measureOriginalLayouts.ts from server/assets/originals (read only): frame boxes in page units, numbers only.';

async function main() {
  const fresh = JSON.stringify({ note: HEADER, books: await measureAll() }, null, 1) + '\n';
  if (process.argv[2] === 'check') {
    const current = await readFile(OUT, 'utf8').catch(() => '');
    if (current !== fresh) {
      console.error('originals.json is out of date: run npx tsx scripts/ops/measureOriginalLayouts.ts');
      process.exit(1);
    }
    return;
  }
  await writeFile(OUT, fresh);
  console.log(`wrote ${OUT}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) void main();
