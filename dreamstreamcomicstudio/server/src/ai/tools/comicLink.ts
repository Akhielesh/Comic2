// Chat and Comic Studio as one (dr-chatlink): two free chat tools.
//
//   start_comic_idea  "Make this a comic": the model writes the idea as the arguments (inside the chat turn the route
//                     already metered); the tool clips it into a comic_idea card. No network, no model call, nothing
//                     created. The card's Open in Comic Studio seeds New comic in the person's browser
//                     (components/comicstudio/comicIdeaDraft.ts, never the URL); the comic is made only when they send.
//   comic_status      "How's my comic going?": one of the person's OWN comics (never a series or a collection: they
//                     have no stages), from the private status mirror on their projects row (shared/comic/chatLink.ts;
//                     owner-scoped read of a few JSON-path columns). Only while
//                     the chat's DreamStream switch is on (ToolContext.dreamstream): otherwise it reads nothing and says
//                     how to share. The model hears the title and the studio's status words, never prices, scripts,
//                     the conversation or asset paths.
//
// Chat never spends, publishes or shares a comic: neither tool can, and each says so to the model.

import type { ChatTool, ToolContext, ToolExecResult } from './types.js';
import type { ComicIdeaArtifact, ComicStatusArtifact } from '../../../../apiTypes.js';
import { comicStatusWords, readComicStatus } from '../../../../shared/comic/chatLink.js';
import { getSupabaseAdmin } from '../../services/supabase.js';
import { logger } from '../../lib/logger.js';

const NO_SPEND = 'Chat never spends, publishes or shares a comic: those happen in Comic Studio, where the person approves them.';

const line = (value: unknown, max: number): string => {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
};

export const IDEA_LIMITS = { title: 80, logline: 280, format: 40, look: 120, cast: 8, name: 40, role: 60, pagesMax: 60, beats: 6, beat: 160, feel: 24 } as const;

/** The idea card from the model's arguments, clipped; null without a title and a logline. */
export function comicIdeaFromArgs(args: Record<string, unknown> | undefined): ComicIdeaArtifact | null {
  const title = line(args?.title, IDEA_LIMITS.title);
  const logline = line(args?.logline, IDEA_LIMITS.logline);
  if (!title || !logline) return null;
  const format = line(args?.format, IDEA_LIMITS.format);
  const look = line(args?.look, IDEA_LIMITS.look);
  const pages = typeof args?.pages === 'number' && Number.isInteger(args.pages) && args.pages >= 1 && args.pages <= IDEA_LIMITS.pagesMax ? args.pages : undefined;
  const cast = (Array.isArray(args?.cast) ? args.cast : [])
    .map((c) => (c && typeof c === 'object' ? (c as Record<string, unknown>) : {}))
    .map((c) => ({ name: line(c.name, IDEA_LIMITS.name), role: line(c.role, IDEA_LIMITS.role) }))
    .filter((c) => c.name)
    .slice(0, IDEA_LIMITS.cast)
    .map((c) => (c.role ? c : { name: c.name }));
  const beats = (Array.isArray(args?.beats) ? args.beats : []).map((b) => line(b, IDEA_LIMITS.beat)).filter(Boolean).slice(0, IDEA_LIMITS.beats);
  const feel = line(args?.feel, IDEA_LIMITS.feel);
  return {
    title, logline, ...(format ? { format } : {}), ...(look ? { look } : {}), ...(pages ? { pages } : {}), ...(cast.length ? { cast } : {}),
    // One part is the logline again: a story has at least a start and an end.
    ...(beats.length > 1 ? { beats } : {}), ...(feel ? { feel } : {})
  };
}

export const startComicIdeaTool: ChatTool = {
  name: 'start_comic_idea',
  description:
    "Turn what the person wants into a comic idea card (\"make this a comic\", \"turn our chat into a comic\"): a title, a one-line logline, the format and look in a few words, the cast, and what happens in three to six short parts. FREE: it creates, plans and draws nothing. The card's Open in Comic Studio fills in New comic in Comic Studio, where the person sends it. Never say the comic was made.",
  parameters: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'A short working title.' },
      logline: { type: 'string', description: 'One sentence: who wants what, and what stands in the way.' },
      format: { type: 'string', description: 'Comic book, Storybook, Webtoon, Manga or Comic strip.' },
      look: { type: 'string', description: 'The art style in a few words.' },
      pages: { type: 'integer', description: 'Only when the person said how long.' },
      feel: { type: 'string', description: 'Funny, Cozy, Exciting, Mysterious, Spooky, Romantic, Dramatic or Quiet, when it is clear.' },
      beats: { type: 'array', items: { type: 'string' }, description: 'What happens, in 3 to 6 parts of one short sentence each, start to end. Concrete moments that can be drawn.' },
      cast: {
        type: 'array',
        items: { type: 'object', properties: { name: { type: 'string' }, role: { type: 'string' } }, required: ['name'] },
        description: 'Up to 8 main characters.'
      }
    },
    required: ['title', 'logline']
  },
  execute: async (args): Promise<ToolExecResult> => {
    const idea = comicIdeaFromArgs(args);
    if (!idea) return { content: 'Pass a title and a one-line logline for the comic idea.' };
    return {
      content: `Showed the idea card for "${idea.title}". Nothing was created, planned or drawn: Open in Comic Studio fills in New comic with this idea, and the comic is made only when the person sends it there. ${NO_SPEND}`,
      artifacts: [{ type: 'comic_idea', data: idea }]
    };
  }
};

// ── comic_status ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The columns read: JSON paths only, so a classic project's large state is never loaded. */
export const COMIC_STATUS_SELECT = 'id, name, updated_at, is_public, status:state->studioStatus, overview:state->>overview, setKind:state->>setKind';
const ROWS_MAX = 50;

interface StatusRow {
  id?: unknown;
  name?: unknown;
  updated_at?: unknown;
  is_public?: unknown;
  status?: unknown;
  overview?: unknown;
  /** 'series' | 'collection' on a set's row (server/src/comic/store.ts): not a comic with stages, so never picked. */
  setKind?: unknown;
}

type Db = ReturnType<typeof getSupabaseAdmin>;

const words = (s: string): string[] => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);

/** The comic the person named (exact title, then containing, then most shared words), else the most recently edited. */
export function pickComic<T extends { title: string }>(rows: T[], wanted: string): T | undefined {
  const q = wanted.trim().toLowerCase();
  if (!q) return rows[0];
  const exact = rows.find((r) => r.title.toLowerCase() === q);
  if (exact) return exact;
  const containing = rows.find((r) => r.title.toLowerCase().includes(q) || q.includes(r.title.toLowerCase()));
  if (containing) return containing;
  const want = new Set(words(q));
  let best: T | undefined;
  let score = 0;
  for (const r of rows) {
    const s = words(r.title).filter((w) => want.has(w)).length;
    if (s > score) (best = r), (score = s);
  }
  return best ?? rows[0];
}

/** True when no title was asked for, or the picked one shares a word with it. */
const titleMatched = (title: string, wanted: string): boolean => {
  if (!wanted.trim()) return true;
  const want = new Set(words(wanted));
  return title.toLowerCase().includes(wanted.trim().toLowerCase()) || words(title).some((w) => want.has(w));
};

const OFF =
  "The person's DreamStream switch is off in this chat, so their comics are not shared with you and nothing was read. Tell them to turn on DreamStream (the switch under the message box) and ask again.";

export function buildComicStatusTool(ctx: ToolContext | undefined, deps: { db?: () => Db } = {}): ChatTool {
  return {
    name: 'comic_status',
    description:
      "How one of the person's own Comic Studio comics is going (\"how's my comic going?\"): where it stands, pages drawn, what it waits on, as a card with Open. FREE and read-only. Pass the title when they named one; leave it out for the comic they worked on last.",
    parameters: { type: 'object', properties: { title: { type: 'string', description: 'The comic the person named, if any.' } } },
    execute: async (args): Promise<ToolExecResult> => {
      const userId = ctx?.userId;
      if (!userId) return { content: 'The person is not signed in, so there are no comics to look at. Ask them to sign in.' };
      if (!ctx?.dreamstream) return { content: OFF };
      let rows: StatusRow[];
      try {
        const { data, error } = await (deps.db ?? getSupabaseAdmin)()
          .from('projects')
          .select(COMIC_STATUS_SELECT)
          .eq('user_id', userId)
          .eq('state->>studioVersion', '4')
          .order('updated_at', { ascending: false })
          .limit(ROWS_MAX);
        if (error) throw new Error(error.message);
        rows = Array.isArray(data) ? (data as StatusRow[]) : [];
      } catch (err) {
        logger.warn('comic_status_read_failed', { message: (err as Error)?.message });
        return { content: "Couldn't read the person's comics right now. Say so plainly and suggest opening Comic Studio.", notice: { level: 'warn', message: "Couldn't read your comics right now." } };
      }
      const comics = rows
        .filter((r) => typeof r.id === 'string' && r.id && r.setKind !== 'series' && r.setKind !== 'collection')
        .map((r) => ({
          id: r.id as string,
          title: line(r.name, 120) || 'Untitled comic',
          logline: line(r.overview, 280),
          published: r.is_public === true,
          status: r.is_public === true ? null : readComicStatus(r.status),
          updatedAt: Date.parse(typeof r.updated_at === 'string' ? r.updated_at : '')
        }));
      if (!comics.length) return { content: `The person has no Comic Studio comics yet. Offer to turn their idea into one with start_comic_idea. ${NO_SPEND}` };
      const wanted = typeof args?.title === 'string' ? args.title : '';
      const comic = pickComic(comics, wanted)!;
      const said = comic.status ? comicStatusWords(comic.status) : null;
      const where = comic.published ? 'Published.' : said ? `${said.line}.${said.waiting ? ` ${said.waiting}.` : ''}` : 'Its stage shows once it is opened in Comic Studio again.';
      const data: ComicStatusArtifact = {
        projectId: comic.id,
        title: comic.title,
        ...(comic.logline ? { logline: comic.logline } : {}),
        ...(comic.status ? { status: comic.status } : {}),
        ...(comic.published ? { published: true } : {}),
        ...(Number.isFinite(comic.updatedAt) ? { updatedAt: comic.updatedAt } : {}),
        ...(comics.length > 1 ? { others: comics.length - 1 } : {})
      };
      return {
        content: `"${comic.title}": ${where} The card shows it with Open, which opens it in Comic Studio.${titleMatched(comic.title, wanted) ? '' : ' No comic matched that title; this is the one edited last.'} ${NO_SPEND}`,
        artifacts: [{ type: 'comic_status', data }]
      };
    }
  };
}
