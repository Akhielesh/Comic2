// The Director's collection card (PUB-3; docs/features/series-and-collections.md): "make a magazine of my three dragon
// comics" shows ONE free card with the stories in reading order (oldest first), the wrapper, and three masthead ideas
// that each name a story (release/collection.ts mastheadIdeas, through copyCheck). The Director never makes the
// collection itself: the person's tap does (POST /api/comic/sets). Only the person's OWN comics are read (owner-scoped
// loads through the style module's source port), never anyone else's.

import { newId, type ComicDoc } from '../../../../shared/comic/doc.js';
import { mastheadIdeas, storiesWord, type CollectionCard } from '../../../../shared/comic/release/collection.js';
import { isSetDoc, SET_LIMITS, SET_WRAPPERS, type SetWrapper } from '../../../../shared/comic/release/set.js';
import { defineTool, type DirectorTool } from '../extensions.js';
import { logger } from '../../lib/logger.js';
import { sourcesOf } from '../style/adopt.js';
import type { DirectorTurn } from '../tools.js';
import type { StudioContext } from '../types.js';

/** How many of the person's newest comics are read to find the stories (each one an owner-scoped doc load). */
const READ_MAX = 24;

const words = (s: string): string[] => s.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}']+/gu) ?? [];
const STOP = new Set(['my', 'the', 'a', 'an', 'of', 'and', 'all', 'comics', 'comic', 'stories', 'story', 'books', 'book', 'ones', 'make', 'magazine', 'collection']);

/** Whether a comic has something to show in a collection (a drawn page or a cover). */
const hasArt = (doc: ComicDoc): boolean => doc.pages.some((p) => p.render?.status === 'ready' && !!p.render.asset) || !!doc.cover?.render?.asset;

/** The words a comic answers to: its title, line, cast and places. */
const haystack = (doc: ComicDoc): string => [doc.brief.title, doc.brief.logline, doc.cover?.title, ...doc.cast.map((c) => c.name), ...doc.places.map((p) => p.name)].filter(Boolean).join(' ');

/** The stories a request names: the person's own drawn comics matching every query word, oldest first, at most 12. */
export async function findStories(ctx: Pick<StudioContext, 'userId' | 'projectId' | 'session'>, query: string): Promise<{ projectId: string; doc: ComicDoc }[]> {
  const want = words(query).filter((w) => !STOP.has(w) && w.length >= 3);
  const port = sourcesOf();
  let rows: { projectId: string }[] = [];
  try {
    rows = await port.listOwn(ctx.userId, READ_MAX);
  } catch (err) {
    logger.warn('comic_collection_list_failed', { message: (err as Error)?.message });
  }
  const docs = await Promise.all(
    rows.map(async (r) => ({ projectId: r.projectId, doc: r.projectId === ctx.projectId ? ctx.session.doc : await port.loadOwn(r.projectId, ctx.userId).catch(() => null) }))
  );
  const found = docs
    .filter((d): d is { projectId: string; doc: ComicDoc } => !!d.doc && !isSetDoc(d.doc) && hasArt(d.doc))
    .filter((d) => !want.length || want.every((w) => words(haystack(d.doc)).some((h) => h === w || h.startsWith(w) || (w.endsWith('s') && h === w.slice(0, -1)))))
    .sort((a, b) => (a.doc.createdAt || 0) - (b.doc.createdAt || 0));
  return found.slice(0, SET_LIMITS.stories);
}

export function makeCollectionTool(ctx: StudioContext, turn: DirectorTurn, kids: () => boolean): DirectorTool {
  return defineTool(
    'make_collection',
    'free',
    "Offer to make a collection of this person's OWN comics (\"make a magazine of my three dragon comics\", \"put my stories in a book\", \"a family shelf for grandma\"): one free card with the stories in order and three masthead ideas, each naming a story. Nothing happens until they tap. kind: magazine (default), anthology, treasury (kids), zine, or family (a family shelf: link only, never the Library).",
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'Words that pick the stories ("dragon"). Empty: their newest comics.' },
        kind: { type: 'string', enum: [...SET_WRAPPERS, 'family'] }
      }
    },
    async (args) => {
      const query = typeof args.query === 'string' ? args.query.slice(0, 120) : '';
      const family = args.kind === 'family';
      const young = kids();
      const wrapper: SetWrapper = (SET_WRAPPERS as readonly unknown[]).includes(args.kind) ? (args.kind as SetWrapper) : young || family ? 'treasury' : 'magazine';
      const stories = await findStories(ctx, query);
      if (!stories.length) return query ? `None of their comics with pictures matched “${query}”. Say so in one line and ask which comics they mean.` : 'They have no comics with pictures yet. Say a collection needs a few finished comics.';
      const facts = stories.map((s) => ({
        title: s.doc.brief.title || s.doc.cover?.title || 'Untitled comic',
        leads: s.doc.cast.filter((c) => c.tier === 'lead').map((c) => c.name),
        places: s.doc.places.map((p) => p.name)
      }));
      const card: CollectionCard = {
        type: 'collection',
        id: newId('card'),
        stories: stories.map((s, i) => ({ projectId: s.projectId, title: facts[i].title.slice(0, 120) })),
        wrapper,
        mastheads: mastheadIdeas(facts, { kids: young, wrapper }),
        ...(family ? { family: true as const } : {}),
        ...(young ? { kids: true as const } : {})
      };
      turn.cards.push(card);
      return `Card shown (free): ${storiesWord(card.stories.length)} in this order: ${card.stories.map((s) => `“${s.title}”`).join(', ')}${card.mastheads.length ? `; masthead ideas: ${card.mastheads.join(' / ')}` : ''}. Say that in one short line; nothing is made until they tap.`;
    }
  );
}
