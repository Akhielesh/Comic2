// Series routes (PUB-2; docs/features/series-and-collections.md). Owner-only, free, no spend:
//
//   POST /api/comic/projects/:id/next-issue      → { projectId, setId, n, doc, urls }   Start issue N+1 from comic :id
//   POST /api/comic/sets                         { fromProjectId } → { setId }         make a series around one comic
//                                                { kind:'collection', projectIds, wrapper?, family?, masthead?, title?,
//                                                  fromCard?: { projectId, cardId } } → { setId }   make a collection (PUB-3);
//                                                fromCard: the Director's card that asked, stamped "made" in its comic
//   PUT  /api/comic/projects/:id/set/members     { add } | { remove } | { order } → { members }   (:id is the set)
//   POST /api/comic/projects/:id/leave-sets      → { ok: true }                        before a delete (My comics)
//
// Mounted on /api/comic AFTER the global requireAuth (routes/comicMounts.ts), behind requireActiveUser() and the publish
// rate limit on these exact paths. The owner is the verified JWT user (req.user.id), never a body field; every comic is
// loaded owner-scoped (sets/service.ts), so another person's comic is a 404 like a missing one. No auth change.

import { Router, type NextFunction, type Request, type Response } from 'express';
import { DEFAULT_CAPS, youngCreatorOf, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { logger } from '../lib/logger.js';
import { studioCapsFor, type StudioCapsDeps } from '../comic/access.js';
import { createSupabaseAssetStore } from '../comic/assets.js';
import { spendIsByok } from '../comic/jobs.js';
import { studioKeysFromRequest } from '../comic/keys.js';
import { changeMembers, createCollection, createSeriesFrom, leaveSets, stampCollectionCard, startNextIssue, type MembersChange, type SetsDeps } from '../comic/sets/service.js';
import { SET_LIMITS, SET_WRAPPERS, type SetWrapper } from '../../../shared/comic/release/set.js';
import { createSupabaseDocStore } from '../comic/store.js';
import { StudioError, type AssetStore, type DocStore } from '../comic/types.js';

export const SET_PATHS = ['/projects/:id/next-issue', '/sets', '/projects/:id/set/members', '/projects/:id/leave-sets'];

const PROJECT_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface ComicSetsRouterDeps {
  store?: DocStore;
  assets?: AssetStore;
  capsDeps?: StudioCapsDeps;
  refresh?: SetsDeps['refresh'];
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function sendError(res: Response, err: unknown, next: NextFunction): void {
  if (res.headersSent) return next(err);
  res.set('Cache-Control', 'no-store');
  if (err instanceof StudioError) {
    if (err.status >= 500) logger.warn('comic_sets_route_error', { code: err.code, status: err.status });
    res.status(err.status).json({ error: { message: err.userMessage, code: err.code } });
    return;
  }
  logger.error('comic_sets_route_failed', { message: (err as Error)?.message });
  res.status(500).json({ error: { message: 'Something went wrong. Your comics are unchanged — please try again.', code: 'INTERNAL' } });
}

export function createComicSetsRouter(deps: ComicSetsRouterDeps = {}): Router {
  const router = Router();
  let store: DocStore | undefined = deps.store;
  let assets: AssetStore | undefined = deps.assets;
  const setsDeps = (): SetsDeps => ({
    store: (store ??= createSupabaseDocStore()),
    assets: (assets ??= createSupabaseAssetStore()),
    ...(deps.refresh ? { refresh: deps.refresh } : {})
  });

  const userOf = (req: Request): string => {
    const id = req.user?.id;
    if (!id) throw new StudioError('FORBIDDEN', 'Sign in to make a series.', { status: 401 });
    return id;
  };
  const idOf = (req: Request): string => {
    const id = String(req.params.id || '');
    if (!PROJECT_ID.test(id)) throw new StudioError('NOT_FOUND', "That comic doesn't exist or you don't have access to it.", { status: 404 });
    return id;
  };
  const handle =
    (fn: (req: Request, res: Response) => Promise<void>) =>
    (req: Request, res: Response, next: NextFunction): void => {
      res.vary('Authorization');
      fn(req, res).catch((err) => sendError(res, err, next));
    };
  const reply = (res: Response, status: number, body: unknown) => {
    res.set('Cache-Control', 'private, no-store');
    res.status(status).json(body);
  };

  router.post(
    '/projects/:id/next-issue',
    handle(async (req, res) => {
      const userId = userOf(req);
      const projectId = idOf(req);
      let caps: StudioCaps;
      try {
        caps = await studioCapsFor(req, { byok: spendIsByok(studioKeysFromRequest(req)) }, deps.capsDeps);
      } catch {
        caps = { ...DEFAULT_CAPS };
      }
      const d = setsDeps();
      const started = await startNextIssue(d, { userId, projectId, kids: youngCreatorOf(caps) || caps.simple === true });
      const urls = await d.assets.signUrls(collectPaths(started.doc), { scope: { userId, projectId: started.projectId } }).catch(() => ({}));
      reply(res, 201, { projectId: started.projectId, setId: started.setId, n: started.n, doc: started.doc, urls });
    })
  );

  router.post(
    '/sets',
    handle(async (req, res) => {
      const userId = userOf(req);
      const body = isObject(req.body) ? req.body : {};
      if (body.kind === 'collection') {
        // A collection of the person's own comics (PUB-3). Every id is checked here and loaded owner-scoped there.
        const ids = Array.isArray(body.projectIds) ? body.projectIds : [];
        if (ids.length > SET_LIMITS.stories || !ids.every((id) => typeof id === 'string' && PROJECT_ID.test(id))) {
          throw new StudioError('BAD_REQUEST', `Pick up to ${SET_LIMITS.stories} of your comics.`, { status: 400 });
        }
        const wrapper = typeof body.wrapper === 'string' && (SET_WRAPPERS as readonly string[]).includes(body.wrapper) ? (body.wrapper as SetWrapper) : undefined;
        const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max * 4) : undefined);
        const card = isObject(body.fromCard) ? body.fromCard : null;
        const fromCard =
          card && typeof card.projectId === 'string' && PROJECT_ID.test(card.projectId) && typeof card.cardId === 'string' && PROJECT_ID.test(card.cardId)
            ? { projectId: card.projectId, cardId: card.cardId }
            : null;
        const made = await createCollection(setsDeps(), {
          userId,
          projectIds: ids as string[],
          ...(wrapper ? { wrapper } : {}),
          family: body.family === true,
          ...(text(body.masthead, SET_LIMITS.mastheadChars) ? { masthead: text(body.masthead, SET_LIMITS.mastheadChars) } : {}),
          ...(text(body.title, SET_LIMITS.titleChars) ? { title: text(body.title, SET_LIMITS.titleChars) } : {})
        });
        // The Director's card remembers what it made (a reload shows "Open it", never a second collection).
        if (fromCard) await stampCollectionCard(setsDeps(), { userId, ...fromCard, setId: made.setId });
        reply(res, 201, made);
        return;
      }
      const from = typeof body.fromProjectId === 'string' ? body.fromProjectId : '';
      if (!PROJECT_ID.test(from)) throw new StudioError('BAD_REQUEST', 'Pick a comic to start the series with.', { status: 400 });
      reply(res, 201, await createSeriesFrom(setsDeps(), { userId, projectId: from }));
    })
  );

  router.put(
    '/projects/:id/set/members',
    handle(async (req, res) => {
      const userId = userOf(req);
      const setId = idOf(req);
      const body = isObject(req.body) ? req.body : {};
      let change: MembersChange;
      if (typeof body.add === 'string' && PROJECT_ID.test(body.add)) change = { add: body.add };
      else if (typeof body.remove === 'string' && PROJECT_ID.test(body.remove)) change = { remove: body.remove };
      else if (Array.isArray(body.order) && body.order.length <= 100) change = { order: body.order.filter((id): id is string => typeof id === 'string') };
      else throw new StudioError('BAD_REQUEST', 'Say which issue to add, remove, or the new order.', { status: 400 });
      reply(res, 200, { members: await changeMembers(setsDeps(), { userId, setId, change }) });
    })
  );

  router.post(
    '/projects/:id/leave-sets',
    handle(async (req, res) => {
      await leaveSets(setsDeps(), { userId: userOf(req), projectId: idOf(req) });
      reply(res, 200, { ok: true });
    })
  );

  return router;
}

/** The new issue's images, signed for the studio's first paint (sheets, the look's drawings, photos). */
const collectPaths = (doc: { cast: { sheet: { asset?: { path: string } }; refs: { path: string }[] }[]; places: { sheet: { asset?: { path: string } }; refs: { path: string }[] }[]; style: { refs: { path: string }[]; board?: { path: string } } }): string[] => {
  const out = new Set<string>();
  for (const c of [...doc.cast, ...doc.places]) {
    if (c.sheet.asset?.path) out.add(c.sheet.asset.path);
    for (const r of c.refs) out.add(r.path);
  }
  for (const r of doc.style.refs) out.add(r.path);
  if (doc.style.board?.path) out.add(doc.style.board.path);
  return [...out];
};

export const comicSetsRouter = createComicSetsRouter();
