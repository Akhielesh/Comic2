// The owner's own comic, ready to read (docs/ios/README.md § 2.1, "The owner's reading").
//
//   GET /api/comic/projects/:id/reading?audio=<language>
//       200 {v, version, comic, doc, urls, linksLastSec, reports}
//
// Mounted on /api/comic after requireAuth (routes/comicMounts.ts), behind the moderation gate and the text limit. OWNER
// ONLY: the person comes from the verified session, and anyone else gets the 404 of a comic that does not exist. `doc` has
// the public snapshot's shape (comic/publication/ownReading.ts); `urls` opens the pictures it names for a few minutes.
// Asking again is how a reader renews them.
//
// It only reads. A comic open in the studio answers from its live session, edits not saved yet included, but the session
// is only peeked at: opening one can put a comic right and save it. Nothing is written, copied, queued, metered or drawn.

import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import type { ComicDoc } from '../../../shared/comic/doc.js';
import { SIGNED_TTL_SEC, signedLinkReuseMs } from '../../../shared/comic/imagePaths.js';
import { defaultAssetStore, signAssetPaths } from '../comic/context.js';
import { buildOwnReading } from '../comic/publication/ownReading.js';
import { peekStudioSession } from '../comic/session.js';
import { refuseSetDoc } from '../comic/sets/guard.js';
import { createSupabaseDocStore } from '../comic/store.js';
import { StudioError, type AssetStore, type DocStore } from '../comic/types.js';
import { logger } from '../lib/logger.js';

export const READING_PATHS = ['/projects/:id/reading'];
/** The same path for the gate before the route. It names no parameter, so an id that cannot be decoded is gated like any other. */
export const READING_GATE_PATH = /^\/api\/comic\/projects\/[^/]+\/reading(?=\/|$)/i;

const PROJECT_ID = /^[A-Za-z0-9-]{1,64}$/;
const COULD_NOT_OPEN = "Couldn't open your comic right now. Please try again.";

/** How long every link of an answer still opens, at the least: the signer hands out one it signed earlier down to this. */
export const LINKS_LAST_SEC = Math.floor(signedLinkReuseMs(SIGNED_TTL_SEC.private) / 1000);

export interface ComicReadingRouterDeps {
  store?: DocStore;
  assets?: AssetStore;
}

const lazy = <T>(make: () => T) => {
  let v: T | undefined;
  return () => (v ??= make());
};

/** On every answer of the path, also the ones given before the route (comicMounts.ts): a private comic is never kept. */
export const readingHeaders: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  res.vary('Authorization');
  next();
};

const notFound = () => new StudioError('NOT_FOUND', "This comic doesn't exist or you don't have access to it.", { status: 404 });
const unavailable = (cause?: unknown) => new StudioError('INTERNAL', COULD_NOT_OPEN, { status: 503, retryable: true, cause });

/** A store that cannot answer is never read as "no such comic". */
const asked = <T>(answer: Promise<T>): Promise<T> => answer.catch((err) => { throw unavailable(err); });

/** Without Express's own ETag: the body holds fresh links, so no two answers are the same. */
const sendJson = (res: Response, status: number, body: unknown): void => {
  res.status(status).type('application/json').end(JSON.stringify(body));
};

function sendError(res: Response, err: unknown, next: NextFunction, about: { projectId: string; unsigned: number }): void {
  if (res.headersSent) return next(err);
  const refusal = err instanceof StudioError ? err : undefined;
  const status = refusal?.status ?? 500;
  // The project, the status and a count: never a title, a word of the comic or a link.
  if (status >= 500) logger.error('comic_reading_failed', { projectId: about.projectId, status, unsigned: about.unsigned });
  sendJson(res, status, { error: { code: refusal?.code ?? 'INTERNAL', message: status >= 500 ? COULD_NOT_OPEN : refusal!.userMessage } });
}

/**
 * The comic as its owner has it now. The app and the web delete a comic at the database, so a session still in memory
 * counts only while its row is there.
 */
export async function ownDoc(store: DocStore, projectId: string, userId: string): Promise<ComicDoc> {
  const load = () => asked(store.load(projectId, userId, { fillListing: false }));
  const session = peekStudioSession(projectId);
  if (session && session.userId === userId && !session.isGone) {
    const there = store.exists ? await asked(store.exists(projectId, userId)) : !!(await load());
    if (!there) throw notFound();
    if (!session.isGone) return session.doc;
  }
  const doc = await load();
  if (!doc) throw notFound();
  return doc;
}

export function createComicReadingRouter(deps: ComicReadingRouterDeps = {}): Router {
  const router = Router();
  const store = lazy(() => deps.store || createSupabaseDocStore());
  const assets = lazy(() => deps.assets || defaultAssetStore());

  router.use(READING_PATHS[0], readingHeaders);

  router.get(READING_PATHS[0], (req: Request, res: Response, next: NextFunction) => {
    // The database finds a comic by its id in any case. Its pictures' places and its open session have it as stored.
    const projectId = String(req.params.id || '').toLowerCase();
    const about = { projectId, unsigned: 0 };
    (async () => {
      const userId = req.user?.id;
      if (!userId) throw new StudioError('FORBIDDEN', 'Sign in to use the comic studio.', { status: 401 });
      if (!PROJECT_ID.test(projectId)) throw notFound();
      const doc = await ownDoc(store(), projectId, userId);
      refuseSetDoc(doc);
      const { answer, livePathOf } = buildOwnReading(doc, projectId, typeof req.query.audio === 'string' ? req.query.audio : undefined);

      const names = Object.entries(livePathOf);
      const signed = await signAssetPaths(assets(), names.map(([, path]) => path), { userId, projectId, via: 'own-reading' });
      const urls = Object.fromEntries(names.flatMap(([name, path]) => (signed[path] ? [[name, signed[path]] as const] : [])));
      about.unsigned = names.length - Object.keys(urls).length;
      if (names.length && about.unsigned === names.length) throw unavailable();
      if (about.unsigned) logger.warn('comic_reading_links_missing', { projectId, status: 200, unsigned: about.unsigned });
      // `reports`: this server takes a report about a picture (routes/comicSafety.ts), so a reader may offer it.
      sendJson(res, 200, { ...answer, urls, linksLastSec: LINKS_LAST_SEC, reports: true });
    })().catch((err) => sendError(res, err, next, about));
  });

  // The path is this route's alone: anything but a read ends here, not in the studio's router (which would count it twice).
  router.all(READING_PATHS[0], (_req: Request, res: Response) => {
    res.set('Allow', 'GET, HEAD');
    sendJson(res, 405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Only GET is supported here.' } });
  });

  // An id that is not percent-encoding fails while the paths above are matched. It is no comic either.
  router.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (!(err instanceof URIError)) return next(err);
    sendError(res, notFound(), next, { projectId: '', unsigned: 0 });
  });

  return router;
}

export const comicReadingRouter = createComicReadingRouter();
