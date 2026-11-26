// Synthetic handmade books for tests: invented stories only (never a real child's book), as read pages with their
// lines, in any photo order. Deterministic.

import type { AssetRef, RefAsset } from '../../doc.js';
import { defaultRecipe, recipeHashOf } from '../recipe.js';
import { readKeyOf } from '../reading.js';
import { isBreakText, isTheEnd } from '../source.js';
import type { HandmadeBook, HandmadePhoto, PageRead, ReadLine } from '../types.js';

export const SYNTH_MODEL = 'google/gemini-3.8-flash';

/** An invented story of seven pages (sentences run across pages 1→2, 3→4 and 5→6). */
export const SYNTH_STORY: string[][] = [
  ['The Moon Picnic', 'Once there was a fox called Pip who', 'wanted to have a picnic on'],
  ['the moon. "Can we go?" asked Pip.', '"Yes," said Tam, "but bring a', 'blanket."'],
  ['They built a rocket out of boxes', 'and glue and', 'lots of string and'],
  ['tape. It went up and up.', '* * *', 'On the moon it was very quiet.'],
  ['Tam put the blanket down and', 'they ate cheese and'],
  ['jam sandwiches. "I love the moon," said Pip.', 'Then they flew home for tea.'],
  ['The End']
];

export interface SynthOptions {
  /** Line texts per story page (default SYNTH_STORY). */
  pages?: string[][];
  /** Photo capture order as story page indexes (default 0..n-1); e.g. reversed for "last page first". */
  captureOrder?: number[];
  /** Include a cover photo (default true), read with this title. */
  cover?: string | false;
  /** Leave these page indexes unread (status failed). */
  failed?: number[];
  /** Read with page numbers ("1", "2", …) per page. */
  pageNumbers?: boolean;
  docId?: string;
}

const refOf = (docId: string, id: string, n: number): RefAsset => ({ path: `u/u1/p/${docId}/ref/${id}.webp`, source: 'upload', at: n, w: 3072, h: 4096, hash: `${id}`.padEnd(16, '0').slice(0, 16) });
const flatOf = (docId: string, id: string, n: number): AssetRef => ({ path: `u/u1/p/${docId}/ref/${id}-flat.webp`, source: 'derived', at: n, w: 1536, h: 2048, derivedFrom: `u/u1/p/${docId}/ref/${id}.webp` });

const endsMid = (text: string) => !/[.!?]["”’]?\s*$/.test(text.trim());
const startsMid = (text: string) => /^[a-z]/.test(text.trim());

/** A read line (boxes stacked down the page). */
export const synthLine = (id: string, text: string, i: number, extra: Partial<ReadLine> = {}): ReadLine => ({
  id,
  text,
  box: [80, 100 + i * 90, 840, 70],
  conf: 0.95,
  // As the server stores a reading: a line of marks is a page turn, "The End" is recognized.
  kind: isBreakText(text) ? 'break' : isTheEnd(text) ? 'the_end' : 'text',
  ...extra
});

export const synthRead = (photo: Pick<HandmadePhoto, 'ref' | 'recipeHash'>, lines: string[], n?: number): PageRead => {
  const all = lines.join(' ');
  return {
    key: readKeyOf(photo, SYNTH_MODEL),
    status: 'ready',
    model: SYNTH_MODEL,
    kind: 'story',
    startsMid: startsMid(lines[0] ?? ''),
    endsMid: endsMid(all),
    ...(n !== undefined ? { pageNumberSeen: String(n) } : {}),
    lines: lines.map((t, i) => synthLine(`l${i + 1}`, t, i))
  };
};

/** A book whose photos were taken in `captureOrder`, every page read (the order not solved yet: capture order). */
export function synthBook(opts: SynthOptions = {}): HandmadeBook {
  const pages = opts.pages ?? SYNTH_STORY;
  const docId = opts.docId ?? 'c1';
  const capture = opts.captureOrder ?? pages.map((_, i) => i);
  const photos: HandmadePhoto[] = [];
  let rank = 0;
  if (opts.cover !== false) {
    const recipe = defaultRecipe('art');
    const cover: HandmadePhoto = { id: 'cover', ref: refOf(docId, 'cover', 0), role: 'cover', captureRank: rank++, recipe, recipeHash: recipeHashOf(recipe), flat: flatOf(docId, 'cover', 0), flatHash: recipeHashOf(recipe), cleanup: { confidence: 0.9, flags: [] } };
    photos.push(cover);
  }
  for (const i of capture) {
    const id = `page${i + 1}`;
    const recipe = defaultRecipe('text');
    const hash = recipeHashOf(recipe);
    const photo: HandmadePhoto = { id, ref: refOf(docId, id, i + 1), role: 'page', captureRank: rank++, recipe, recipeHash: hash, flat: flatOf(docId, id, i + 1), flatHash: hash, cleanup: { confidence: 0.9, flags: [] } };
    photo.read = opts.failed?.includes(i)
      ? { key: readKeyOf(photo, SYNTH_MODEL), status: 'failed', model: SYNTH_MODEL, kind: 'story', startsMid: false, endsMid: false, lines: [], why: 'blurry' }
      : synthRead(photo, pages[i], opts.pageNumbers ? i + 1 : undefined);
    photos.push(photo);
  }
  const book: HandmadeBook = {
    v: 1,
    status: 'review',
    photos,
    order: photos.map((p) => ({ photoId: p.id })),
    ...(opts.cover !== false ? { coverPhotoId: 'cover' } : {}),
    share: { hideByline: true }
  };
  if (opts.cover !== false && typeof opts.cover === 'string') {
    const c = photos[0];
    book.cover = { key: readKeyOf(c, SYNTH_MODEL), model: SYNTH_MODEL, photoId: 'cover', title: { box: [100, 80, 800, 160], text: opts.cover }, figures: [], objects: [], alt: 'A drawing of a fox and a rocket' };
  }
  return book;
}

/** The story page index a photo id stands for. */
export const pageIndexOf = (photoId: string): number => Number(photoId.replace('page', '')) - 1;
