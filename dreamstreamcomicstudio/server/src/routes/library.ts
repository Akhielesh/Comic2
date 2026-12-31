// The books and documents in Chat's library, kept with the account. Mounted at /api/library after requireAuth; every
// call is scoped to req.user.id. Shapes: shared/library/types.ts. How a file is saved: library/save.ts.
//
//   GET    /                          everything on the shelves, and what it takes up
//   GET    /usage                     what it takes up
//   POST   /save                      save what is at an address: the file, or its link and why
//   POST   /files                     save a file from the device: the file is the body, X-Library-File describes it
//   GET    /items/:id                 one item
//   PATCH  /items/:id                 title, author, tags, shelf, page count, language
//   DELETE /items/:id                 take it off the shelf, file and all
//   POST   /items/:id/link            a link to read the file, good for five minutes
//   POST   /items/:id/to-link         let the file go, keep where it came from
//   PUT    /items/:id/place           where the person stopped reading
//   PUT    /items/:id/cover           a picture for the cover (the reader draws a PDF's first page)
//   PUT    /items/:id/highlights/:h   add or change a highlight
//   DELETE /items/:id/highlights/:h   remove it
//
// Until server/sql/chat_library_files.sql is applied every route answers `reason: 'storage_disabled'` and the library
// stays on the device. Titles, notes, addresses and file names are the person's and are never logged.
import express, { Router, type Request, type Response } from 'express';
import { randomUUID } from 'node:crypto';
import { FILE_KINDS, isFileKind } from '../../../shared/library/fileKinds.js';
import { httpsAddress } from '../../../shared/library/licence.js';
import { LIBRARY_MAX_TAGS, LIBRARY_TEXT_LIMITS } from '../../../shared/library/limits.js';
import { storable } from '../../../shared/library/plain.js';
import type { HighlightAsk, LibraryAddedBy, LibraryHighlight, LibraryResource, LibraryShelf } from '../../../shared/library/types.js';
import { logger } from '../lib/logger.js';
import { smallCover } from '../library/cover.js';
import { NotKept } from '../library/fetchFile.js';
import { libraryMaxFileBytes } from '../library/limits.js';
import { saveFromAddress, saveUpload } from '../library/save.js';
import {
  folderOf,
  LibraryOffError,
  listLibrary,
  mark,
  patchItem,
  putCover,
  readItem,
  readUsage,
  removeFiles,
  removeItem,
  setPlace,
  signFile,
  turnIntoLink,
  unmark,
  type PatchRow
} from '../library/store.js';
import { createRateLimit } from '../middleware/rateLimit.js';

export const libraryRouter = Router();

const MAX_COVER_BYTES = 4 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const saveLimit = createRateLimit({ scope: 'library-save', windowMs: 60_000, maxRequests: 20 });
const saveDayLimit = createRateLimit({ scope: 'library-save-day', windowMs: 24 * 60 * 60_000, maxRequests: 200 });
/** A reading place and highlights are small and frequent; they have a lane of their own. */
const noteLimit = createRateLimit({ scope: 'library-notes', windowMs: 60_000, maxRequests: 120 });

/** A person's shelves, one answer at a time: a long one is several megabytes, and the server holds all of it to send it. */
const shelves = new Map<string, Promise<unknown>>();
const afterMyOther = async <T>(owner: string, work: () => Promise<T>): Promise<T> => {
  const mine = (shelves.get(owner) ?? Promise.resolve()).then(work, work);
  shelves.set(owner, mine);
  try {
    return await mine;
  } finally {
    if (shelves.get(owner) === mine) shelves.delete(owner);
  }
};

/** What Postgres answers when the words themselves cannot be stored. Asking again with the same ones changes nothing. */
const BAD_WORDS = new Set(['22P02', '22P05', '22021', '23514']);

const refuse = (res: Response, status: number, code: string, message: string, details?: Record<string, unknown>) =>
  res.status(status).json({ error: { message, code, ...(details ? { details } : {}) } });

type Handler = (req: Request, res: Response, owner: string) => Promise<unknown>;

/** Every route: signed in, and an honest answer when storage is off or something broke. */
const route =
  (work: Handler) =>
  async (req: Request, res: Response): Promise<void> => {
    const owner = req.user?.id;
    if (!owner) {
      refuse(res, 401, 'UNAUTHENTICATED', 'Sign in to use your library on every device.');
      return;
    }
    try {
      await work(req, res, owner);
    } catch (err) {
      if (res.headersSent) return;
      if (err instanceof LibraryOffError) {
        res.json({ ok: false, reason: 'storage_disabled' });
        return;
      }
      if (err instanceof NotKept) {
        const facts: Record<NotKept['why'], [number, string]> = {
          'too-big': [413, `One file can be up to ${Math.round(libraryMaxFileBytes() / 1024 / 1024)} MB.`],
          full: [409, 'Your library is full. Remove something to make room.'],
          'too-many': [409, 'Your library holds as many items as it can. Remove something to make room.'],
          unsupported: [415, 'This kind of file cannot be kept in the library.'],
          busy: [503, 'Too many files are being saved right now. Try again in a moment.'],
          'no-licence': [422, 'Nothing says a copy of this may be kept.'],
          refused: [422, 'The site does not let the app download this file.'],
          'not-a-file': [422, 'This address opens a web page, not a file.'],
          unreachable: [422, 'The file could not be reached.']
        };
        const [status, message] = facts[err.why];
        refuse(res, status, 'NOT_KEPT', message, { why: err.why });
        return;
      }
      const e = err as { message?: string; code?: string };
      if (BAD_WORDS.has(e.code ?? '')) {
        logger.warn('library_words_refused', { route: `${req.method} ${req.route?.path ?? ''}`, code: e.code });
        refuse(res, 400, 'BAD_WORDS', 'Something in this cannot be saved. Shorten the words or take out unusual characters, then try again.');
        return;
      }
      logger.warn('library_request_failed', { route: `${req.method} ${req.route?.path ?? ''}`, code: e.code, message: e.message });
      refuse(res, 503, 'UNAVAILABLE', 'Your library could not be reached right now. Nothing was lost.');
    }
  };

// ── Reading what was sent ────────────────────────────────────────────────────

const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const text = (v: unknown, max: number): string | undefined => {
  return (typeof v === 'string' && storable(v.trim(), max).trim()) || undefined;
};
/** Words with their line breaks (a highlight, a note), without control characters. */
// eslint-disable-next-line no-control-regex
const passage = (v: unknown, max: number): string => (typeof v === 'string' ? storable(v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''), max) : '');
const whole = (v: unknown, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.min(max, Math.round(v)) : undefined);
const when = (v: unknown): number => (typeof v === 'number' && v > 0 && v < 8.64e15 ? Math.min(v, Date.now()) : Date.now());
const shelfOf = (v: unknown): LibraryShelf | undefined => (v === 'book' || v === 'document' ? v : undefined);
const id = (v: unknown): string | undefined => text(v, 120);

const resourceOf = (body: Record<string, unknown>): LibraryResource | null => {
  const url = httpsAddress(body.url)?.toString();
  if (!url) return null;
  const pageUrl = httpsAddress(body.pageUrl)?.toString();
  const licence = record(body.licence);
  return {
    url,
    ...(pageUrl ? { pageUrl } : {}),
    title: text(body.title, LIBRARY_TEXT_LIMITS.title) ?? new URL(url).hostname.replace(/^www\./, ''),
    author: text(body.author, LIBRARY_TEXT_LIMITS.author),
    shelf: shelfOf(body.shelf),
    kind: isFileKind(body.kind) ? body.kind : undefined,
    language: text(body.language, LIBRARY_TEXT_LIMITS.language),
    sizeBytes: whole(body.sizeBytes, Number.MAX_SAFE_INTEGER),
    pageCount: whole(body.pageCount, 100_000),
    ...(licence.basis ? { licence: licence as unknown as LibraryResource['licence'] } : {})
  };
};

const originOf = (body: Record<string, unknown>, allowed: readonly LibraryAddedBy[]) => ({
  addedBy: allowed.find((a) => a === body.addedBy) ?? allowed[0],
  chatId: id(body.chatId),
  turnId: id(body.turnId),
  connected: body.connected === true
});

const tagsOf = (v: unknown): string[] | null => {
  if (!Array.isArray(v)) return null;
  const out: string[] = [];
  for (const raw of v) {
    const tag = text(typeof raw === 'string' ? raw.replace(/\s+/g, ' ') : raw, LIBRARY_TEXT_LIMITS.tag);
    if (tag && !out.some((t) => t.toLowerCase() === tag.toLowerCase())) out.push(tag);
  }
  return out.slice(0, LIBRARY_MAX_TAGS);
};

const patchOf = (body: Record<string, unknown>): PatchRow => {
  const out: PatchRow = {};
  const title = text(body.title, LIBRARY_TEXT_LIMITS.title);
  if (title) out.title = title;
  if (body.author !== undefined) out.author = text(body.author, LIBRARY_TEXT_LIMITS.author) ?? null;
  const tags = tagsOf(body.tags);
  if (tags) out.tags = tags;
  const shelf = shelfOf(body.shelf);
  if (shelf) out.shelf = shelf;
  const pages = whole(body.pageCount, 100_000);
  if (pages) out.page_count = pages;
  const language = text(body.language, LIBRARY_TEXT_LIMITS.language);
  if (language) out.language = language;
  return out;
};

const highlightOf = (hid: string, body: Record<string, unknown>): LibraryHighlight | null => {
  const at = text(body.at, LIBRARY_TEXT_LIMITS.at);
  const words = passage(body.text, LIBRARY_TEXT_LIMITS.highlight);
  if (!at || !words.trim()) return null;
  const note = passage(body.note, LIBRARY_TEXT_LIMITS.note).trim();
  const label = text(body.label, LIBRARY_TEXT_LIMITS.label);
  const asked: HighlightAsk[] = (Array.isArray(body.asked) ? body.asked : []).slice(-50).flatMap((a) => {
    const r = record(a);
    const chatId = id(r.chatId);
    const turnId = id(r.turnId);
    return chatId && turnId ? [{ chatId, turnId, when: when(r.when) }] : [];
  });
  const updatedAt = when(body.updatedAt);
  return {
    id: hid,
    at,
    text: words,
    ...(note ? { note } : {}),
    hue: Math.min(7, whole(body.hue, 7) ?? 1),
    ...(label ? { label } : {}),
    asked,
    createdAt: Math.min(when(body.createdAt), updatedAt),
    updatedAt
  };
};

/** What X-Library-File says: JSON as base64url, so a title in any script fits in a header. */
const fileHeader = (req: Request): Record<string, unknown> => {
  try {
    return record(JSON.parse(Buffer.from(String(req.headers['x-library-file'] ?? ''), 'base64url').toString('utf8')));
  } catch {
    return {};
  }
};

/** A signal that stops the work when the person goes away before the answer. */
const whileConnected = (res: Response): AbortSignal => {
  const stop = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) stop.abort();
  });
  return stop.signal;
};

const notFound = (res: Response) => refuse(res, 404, 'NOT_FOUND', 'This is not in your library any more.');

// ── Routes ───────────────────────────────────────────────────────────────────

libraryRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
libraryRouter.param('id', (_req, res, next, value) => (UUID.test(value) ? next() : void notFound(res)));
libraryRouter.param('h', (_req, res, next, value) => (UUID.test(value) ? next() : void refuse(res, 400, 'BAD_HIGHLIGHT', 'That highlight cannot be saved.')));

libraryRouter.get(
  '/',
  route((_req, res, owner) => afterMyOther(owner, async () => res.json({ ok: true, ...(await listLibrary(owner)) })))
);

libraryRouter.get(
  '/usage',
  route(async (_req, res, owner) => res.json({ ok: true, usage: await readUsage(owner) }))
);

libraryRouter.post(
  '/save',
  saveLimit,
  saveDayLimit,
  route(async (req, res, owner) => {
    const body = record(req.body);
    const resource = resourceOf(body);
    if (!resource) return refuse(res, 400, 'BAD_ADDRESS', 'Give the address of a file, starting with https.');
    return res.json({ ok: true, ...(await saveFromAddress(owner, { ...originOf(body, ['address', 'auto']), resource, linkOnly: body.linkOnly === true, signal: whileConnected(res) })) });
  })
);

libraryRouter.post(
  '/files',
  saveLimit,
  saveDayLimit,
  route(async (req, res, owner) => {
    // A body another reader has taken (JSON) is not a file on its way.
    if (req.readableEnded || req.is('application/json')) return refuse(res, 400, 'NO_FILE', 'Send the file itself.');
    if (Number(req.headers['content-length']) > libraryMaxFileBytes()) {
      res.set('Connection', 'close');
      throw new NotKept('too-big');
    }
    const about = fileHeader(req);
    const saved = await saveUpload(owner, {
      ...originOf(about, ['upload', 'chat']),
      body: req,
      name: text(about.name, 255) ?? 'Document',
      title: text(about.title, LIBRARY_TEXT_LIMITS.title),
      author: text(about.author, LIBRARY_TEXT_LIMITS.author),
      shelf: shelfOf(about.shelf),
      pageCount: whole(about.pageCount, 100_000),
      signal: whileConnected(res)
    });
    return res.json({ ok: true, ...saved });
  })
);

libraryRouter.get(
  '/items/:id',
  route(async (req, res, owner) => {
    const item = await readItem(owner, String(req.params.id));
    return item ? res.json({ ok: true, item: item.doc }) : notFound(res);
  })
);

libraryRouter.patch(
  '/items/:id',
  noteLimit,
  route(async (req, res, owner) => {
    const patch = patchOf(record(req.body));
    if (!Object.keys(patch).length) return refuse(res, 400, 'NOTHING_TO_CHANGE', 'There is nothing to change.');
    return (await patchItem(owner, String(req.params.id), patch)) ? res.json({ ok: true }) : notFound(res);
  })
);

libraryRouter.delete(
  '/items/:id',
  route(async (req, res, owner) => {
    const item = await readItem(owner, String(req.params.id));
    // Gone already is what was asked for.
    if (item) await removeItem(owner, item.row);
    return res.json({ ok: true, usage: await readUsage(owner) });
  })
);

libraryRouter.post(
  '/items/:id/link',
  route(async (req, res, owner) => {
    const item = await readItem(owner, String(req.params.id));
    if (!item) return notFound(res);
    if (!item.row.object_path || !item.row.kind) return refuse(res, 409, 'LINK_ONLY', 'Only the link to this is kept.');
    return res.json({ ok: true, link: { ...(await signFile(item.row.object_path)), compression: item.row.compression, mimeType: FILE_KINDS[item.row.kind].mime } });
  })
);

libraryRouter.post(
  '/items/:id/to-link',
  route(async (req, res, owner) => {
    const item = await readItem(owner, String(req.params.id));
    if (!item) return notFound(res);
    if (item.row.kept === 'account' && !(await turnIntoLink(owner, item.row))) {
      return refuse(res, 409, 'NO_ADDRESS', 'This came from your device, so there is no link to go back to.');
    }
    const now = await readItem(owner, item.row.id);
    return now ? res.json({ ok: true, item: now.doc, usage: now.usage }) : notFound(res);
  })
);

libraryRouter.put(
  '/items/:id/place',
  noteLimit,
  route(async (req, res, owner) => {
    const body = record(req.body);
    const at = text(body.at, LIBRARY_TEXT_LIMITS.at);
    if (!at) return refuse(res, 400, 'BAD_PLACE', 'Say where the reading stopped.');
    const percent = typeof body.percent === 'number' && Number.isFinite(body.percent) ? Math.max(0, Math.min(100, body.percent)) : 0;
    const label = text(body.label, LIBRARY_TEXT_LIMITS.label);
    // `kept: false`: a newer place from another device stands.
    const kept = await setPlace(owner, String(req.params.id), { at, percent, ...(label ? { label } : {}), when: when(body.when) });
    return res.json({ ok: true, kept });
  })
);

libraryRouter.put(
  '/items/:id/cover',
  noteLimit,
  express.raw({ type: 'image/*', limit: MAX_COVER_BYTES }),
  route(async (req, res, owner) => {
    const cover = Buffer.isBuffer(req.body) ? await smallCover(req.body) : null;
    if (!cover) return refuse(res, 415, 'BAD_COVER', 'Send a JPG, PNG or WebP picture.');
    const item = await readItem(owner, String(req.params.id));
    if (!item) return notFound(res);
    const path = `${folderOf(owner)}/${randomUUID()}.cover.webp`;
    await putCover(path, cover);
    if (!(await patchItem(owner, item.row.id, { cover_path: path }))) {
      await removeFiles([path]);
      return notFound(res);
    }
    await removeFiles([item.row.cover_path]).catch((err: Error) => logger.warn('library_old_cover_left', { message: err.message }));
    return res.json({ ok: true, item: (await readItem(owner, item.row.id))?.doc });
  })
);

libraryRouter.put(
  '/items/:id/highlights/:h',
  noteLimit,
  route(async (req, res, owner) => {
    const highlight = highlightOf(String(req.params.h).toLowerCase(), record(req.body));
    if (!highlight) return refuse(res, 400, 'BAD_HIGHLIGHT', 'A highlight needs its words and where they are.');
    const done = await mark(owner, String(req.params.id), highlight);
    if (done.ok) return res.json({ ok: true });
    if (done.reason === 'too-many') return refuse(res, 409, 'TOO_MANY', 'This item has as many highlights as it can hold. Remove one to make room.');
    if (done.reason === 'full') return refuse(res, 409, 'FULL', 'Your highlights and notes take up all the room there is for them. Remove some to make room.');
    return notFound(res);
  })
);

libraryRouter.delete(
  '/items/:id/highlights/:h',
  noteLimit,
  route(async (req, res, owner) => {
    await unmark(owner, String(req.params.id), String(req.params.h));
    return res.json({ ok: true });
  })
);
