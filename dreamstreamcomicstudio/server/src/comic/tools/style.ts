// Director tool group "style" (STY-4; docs/features/style-from-drawings.md § Reuse and refusals): use what's already
// the person's own. Offered only while COMIC_STYLE_SAMPLES admits this person (off: not offered, the prompts are
// today's byte for byte), never on a handmade book, and only on a turn about the person's pictures elsewhere
// (tools.ts styleTurnRelevant: their other comics or images in words, a comic named by its title after "from" or
// "like", another member's comic, a web link, or a typed answer to a picture question). The `when` gate enforces it:
// GROUP_HINTS alone only orders groups. Every other turn's tools and prompt are exactly what they were without it.
//
//   find_images {query?, from?}     FREE — the caller's own pictures: their other comics (newest first; covers, pages,
//                                   sheets, style pictures) and their Image workspace (newest first; no prompt is kept
//                                   with an image, so those match "image"/"picture" or an empty query). At most 12,
//                                   numbered; ask_user's `image` visual and use_image name them by number. Only the
//                                   caller's own: never another member's comic, never a web page.
//   use_image {n | from, to?, id?, role?}
//                                   FREE — adopts picture n (style/adopt.ts: copied into this comic's own ref lane).
//                                   A rule that blocks it (another member's comic, a web link, a rating, the content
//                                   check, a photo as a style…) posts a source_note card: one sentence and the closest
//                                   looks. Never the generic "can't help with that".
//   use_image {original}            FREE (STY-5) — a Studio Original's look by its key ("in the style of The Night
//                                   Garden Atlas", "like Harbor": the titles are ours, so they are never an artist
//                                   or a brand). A held title answers "That Studio Original isn't out yet." with the
//                                   closest published one.

import { styleSamplesOn } from '../../../../shared/comic/capabilities.js';
import type { ComicDoc, RefOwner } from '../../../../shared/comic/doc.js';
import { getStylePreset } from '../../../../shared/comic/stylePresets.js';
import { itemIdOf, kitKeyOfLook, sourceItemsOf, type SourceItem } from '../../../../shared/comic/style/sourceRules.js';
import { HELD_TITLES, KIT_KEYS, ORIGINAL_STYLE_KITS } from '../../../../shared/comic/originalStyles.js';
import { logger } from '../../lib/logger.js';
import { defineTool, toolArgError, type DirectorTool, type ToolGroup } from '../extensions.js';
import { styleTurnRelevant, type DirectorTurn, type FoundImage } from '../tools.js';
import type { StudioContext } from '../types.js';
import { adoptItem, imageFolderOf, refuseOutright, sourceNoteCardOf, sourcesOf, type AdoptResult } from '../style/adopt.js';

/** At most this many pictures in one answer (and on one picture card). */
export const FIND_IMAGES_MAX = 12;
/** The newest comics read for one search (the open comic is read from memory, last). */
export const FIND_COMICS_MAX = 6;
/** The newest Image workspace pictures listed for one search. */
export const FIND_WORKSPACE_MAX = 12;

/** The IMAGES rule (in the prompt only while the group is on). */
export const IMAGES_RULE =
  "IMAGES: Never say an image from this person's comics or images can't be used. Find it (find_images) and use it (use_image), or show the pictures as options (ask_user with visual {kind:'image', n}). When a rule blocks one, say which rule in one sentence and offer the closest looks. Another member's comic or a web link: call use_image with from 'member' or 'link' (it posts the reason and the closest looks). A Studio Original named (\"like Harbor\", \"in the style of The Night Garden Atlas\"): use_image {original:key}; ask_user can show one as visual {kind:'original', key}.";

const STOP = new Set([
  'a', 'an', 'the', 'my', 'mine', 'me', 'i', 'from', 'of', 'in', 'on', 'to', 'for', 'and', 'or', 'with', 'use', 'using', 'used', 'put', 'add', 'make', 'it', 'this',
  'that', 'last', 'other', 'another', 'old', 'older', 'previous', 'first', 'new', 'newest', 'latest', 'one', 'ones', 'comic', 'comics', 'book', 'books', 'story',
  'look', 'style', 'like', 'please', 'can', 'you', 'want', 'as', 'some', 'all', 'any', 'again', 'same', 'did', 'made', 'drew', 'drawn', 'draw'
]);
const IMAGE_WORDS = /\b(images?|pictures?|pics?|photos?|workspace|generated|art(?:works?)?)\b/i;

/** The words of a query that name something ("dragon", "forest"), lower-cased; stop words and short words dropped. */
export const queryWords = (q: unknown): string[] =>
  typeof q === 'string'
    ? [...new Set(q.toLowerCase().replace(/[^\p{L}\p{N}\s'-]+/gu, ' ').split(/\s+/).map((w) => w.replace(/^'+|'+$/g, '').replace(/'s$/, '')).filter((w) => w.length >= 3 && !STOP.has(w)))]
    : [];

const scoreOf = (words: readonly string[], hay: string): number => {
  const h = hay.toLowerCase();
  return words.reduce((n, w) => n + (new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`).test(h) ? 1 : 0), 0);
};

const titleOf = (doc: ComicDoc): string => (doc.brief?.title || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Untitled comic';

interface Candidate extends FoundImage {
  score: number;
  /** Order of reading: newer comics first, then images, then this comic. */
  rank: number;
  caption?: string;
}

/**
 * The caller's own pictures for a query: comics first (newest first), then Image workspace pictures, then this comic's
 * own. Read only with the caller's id; a comic that fails to load is skipped. Pure apart from the reads.
 */
export async function findImages(ctx: StudioContext, args: { query?: unknown; from?: unknown }): Promise<FoundImage[]> {
  const words = queryWords(args.query);
  const from = args.from === 'comics' || args.from === 'images' ? args.from : 'all';
  const port = sourcesOf();
  const candidates: Candidate[] = [];
  let rank = 0;
  const pushItems = (doc: ComicDoc, projectId: string, items: SourceItem[], where: string) => {
    for (const item of items) {
      const score = words.length ? scoreOf(words, `${item.label} ${item.caption ?? ''} ${item.owner ?? ''} ${where}`) : 0;
      if (words.length && !score) continue;
      candidates.push({
        itemId: itemIdOf({ kind: 'comic', projectId, path: item.path }),
        path: item.path,
        from: 'comic',
        projectId,
        label: item.label,
        where,
        score,
        rank: rank++,
        ...(item.caption ? { caption: item.caption } : {})
      });
    }
  };
  let comicsRead = 0;
  let imagesListed = 0;
  if (from !== 'images') {
    let rows: { projectId: string }[] = [];
    try {
      rows = (await port.listOwn(ctx.userId, FIND_COMICS_MAX + 1)).filter((r) => r.projectId !== ctx.projectId).slice(0, FIND_COMICS_MAX);
    } catch (err) {
      logger.warn('comic_find_images_list_failed', { message: (err as Error)?.message });
    }
    const docs = await Promise.all(rows.map((r) => port.loadOwn(r.projectId, ctx.userId).catch(() => null)));
    docs.forEach((doc, i) => {
      if (!doc) return;
      comicsRead += 1;
      pushItems(doc, rows[i]!.projectId, sourceItemsOf(doc), titleOf(doc));
    });
  }
  // Image workspace pictures keep no words of their own: they answer only "image"/"picture", or a search for nothing.
  if (from !== 'comics' && (from === 'images' || !words.length || IMAGE_WORDS.test(String(args.query ?? '')))) {
    try {
      const images = await port.listImages(ctx.userId, FIND_WORKSPACE_MAX);
      imagesListed = images.length;
      for (const img of images) {
        candidates.push({ itemId: itemIdOf({ kind: 'image', file: img.file }), path: imageFolderOf(ctx.userId) + img.file, from: 'image', label: 'Your picture', where: 'Images', score: words.length ? 0.5 : 0, rank: rank++ });
      }
    } catch (err) {
      logger.warn('comic_find_images_list_failed', { message: (err as Error)?.message });
    }
  }
  if (from !== 'images') {
    const here = ctx.session.doc;
    pushItems(here, ctx.projectId, sourceItemsOf(here).filter((it) => it.kind !== 'upload'), 'This comic');
  }
  const found = candidates
    .sort((a, b) => b.score - a.score || a.rank - b.rank)
    .slice(0, FIND_IMAGES_MAX)
    .map(({ itemId, path, from: f, projectId, label, where }) => ({ itemId, path, from: f, ...(projectId ? { projectId } : {}), label, where }));
  // Counts only: never a path, a title, a word of the query.
  logger.info('comic_find_images', { comics: comicsRead, images: imagesListed, found: found.length, words: Math.min(words.length, 9) });
  return found;
}

const lineOf = (f: FoundImage, i: number): string => `${i + 1}. ${f.label} — ${f.where}`;

function findImagesTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'find_images',
    'free',
    "Find pictures in this person's OWN other comics and Image workspace (never anyone else's, never the web). Returns ≤ 12 numbered pictures: show them with ask_user (visual {kind:'image', n}) or adopt one with use_image.",
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'What to look for ("dragon", "the forest", "my images"). Empty: the newest.' },
        from: { type: 'string', enum: ['comics', 'images', 'all'] }
      }
    },
    async (args) => {
      const found = await findImages(ctx, args);
      turn.foundImages = found;
      if (!found.length) return 'No pictures matched in their comics or images. Say so in one sentence and offer to add a drawing or photo.';
      return `Found ${found.length}:\n${found.map(lineOf).join('\n')}\nShow them with ask_user (visual {kind:'image', n}, use: look|character|place) or adopt one with use_image {n}.`;
    }
  );
}

const ownerOf = (doc: ComicDoc, to: unknown, id: unknown): RefOwner | undefined => {
  const key = typeof id === 'string' ? id.trim().toLowerCase() : '';
  if (to === 'character') {
    const c = doc.cast.find((x) => x.id === id || (key && x.name.trim().toLowerCase() === key));
    return c ? { kind: 'character', id: c.id } : undefined;
  }
  if (to === 'place') {
    const p = doc.places.find((x) => x.id === id || (key && x.name.trim().toLowerCase() === key));
    return p ? { kind: 'place', id: p.id } : undefined;
  }
  return { kind: 'style' };
};

function useImageTool(ctx: StudioContext, turn: DirectorTurn): DirectorTool {
  return defineTool(
    'use_image',
    'free',
    "Use one of find_images' pictures in this comic: as the look (its drawings lead), on a character or on a place. Free and instant, with Undo. For another member's comic or a web link pass from 'member' or 'link' instead: it explains why not and offers the closest looks.",
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        n: { type: 'integer', description: "The picture's number from find_images." },
        from: { type: 'string', enum: ['member', 'link'] },
        original: { type: 'string', enum: [...KIT_KEYS, ...Object.keys(HELD_TITLES)], description: "A Studio Original's look by its key (always the look)." },
        to: { type: 'string', enum: ['look', 'character', 'place'] },
        id: { type: 'string', description: 'The character or place (id or name) for to character|place.' },
        role: { type: 'string', enum: ['sample', 'inspiration'] }
      }
    },
    async (args) => {
      let result: AdoptResult;
      let itemId: string | undefined;
      if (args.from === 'member' || args.from === 'link') {
        result = refuseOutright(ctx, args.from === 'member' ? 'member' : 'link');
      } else if (typeof args.original === 'string' && args.original) {
        itemId = itemIdOf({ kind: 'original', key: args.original });
        result = await adoptItem(ctx, { itemId }, { origin: 'director' });
      } else {
        const n = typeof args.n === 'number' && Number.isInteger(args.n) ? args.n : undefined;
        const hit = n !== undefined ? turn.foundImages?.[n - 1] : undefined;
        if (!hit) throw toolArgError(turn.foundImages?.length ? `Pick n from 1 to ${turn.foundImages.length}.` : 'Call find_images first, then pass n.');
        const to = ownerOf(ctx.session.doc, args.to, args.id);
        if (!to) throw toolArgError(`No ${args.to === 'place' ? 'place' : 'character'} called "${String(args.id ?? '').slice(0, 40)}" in this comic.`);
        itemId = hit.itemId;
        result = await adoptItem(ctx, { itemId, to, ...(args.role === 'inspiration' ? { role: 'inspiration' as const } : {}) }, { origin: 'director' });
      }
      if (result.ok === true) {
        if (result.from === 'original') return `${result.message} Free, with Undo. Inspired by it by default (Exactly is on the Look card).`;
        return `${result.message} Free, with Undo.${result.led ? ' The drawings now lead the look.' : ''}`;
      }
      const card = sourceNoteCardOf(result, itemId);
      if (card) {
        const at = turn.cards.findIndex((c) => c.type === 'source_note');
        if (at >= 0) turn.cards.splice(at, 1, card);
        else turn.cards.push(card);
      }
      const names = result.looks.map((id) => getStylePreset(id)?.name ?? (kitKeyOfLook(id) ? ORIGINAL_STYLE_KITS[kitKeyOfLook(id)!].title : undefined)).filter(Boolean);
      return `Not used: ${result.words}${names.length ? ` A card shows the closest looks: ${names.join(', ')}.` : ''} Say the reason in one sentence; don't apologise or refuse in general.`;
    }
  );
}

export const styleToolGroup: ToolGroup = {
  id: 'style',
  priority: 45,
  when: (ctx, turn) => styleSamplesOn(ctx.caps) && !ctx.session.doc.handmade && styleTurnRelevant(turn, ctx.session.doc),
  tools: (ctx, turn) => [findImagesTool(ctx, turn), useImageTool(ctx, turn)],
  promptRules: () => IMAGES_RULE,
  activity: { find_images: 'Looking through your comics and pictures', use_image: 'Adding the picture' }
};
