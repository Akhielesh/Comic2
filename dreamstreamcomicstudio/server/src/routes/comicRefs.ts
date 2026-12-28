// Reference-photo upload API (contract §14.1; refs.md §3–§4). Owner: P1-REFS.
//
//   POST   /api/comic/projects/:id/refs?to=&label=&name=&hash=&index=   raw image body ≤ 10 MB
//          order: owner + capacity → exact dedupe → magic bytes / encode → content screen →
//                 near-dup → store PRIVATE (u/<user>/p/<project>/ref/…) → commit ref_add
//          201 {ref, rev, ops, urls, notice?, photoId?} · 200 {duplicateOf} · 409 LIMIT · 413 · 415 · 422 CONTENT_POLICY
//          to=handmade (+ recipe=<CleanupRecipe JSON>&conf=&flags=&rank=&replaces=): a photo of a handmade book. It keeps a
//          3072 px long edge, starts the book on a comic with no pages (409 otherwise), and commits ref_add +
//          handmade_photo; `replaces=<photoId>` (Retake) swaps that photo out in the same commit, in its story place and
//          role, without needing room. The client then asks for its flat (action handmade_flatten).
//   DELETE /api/comic/projects/:id/refs?owner=inbox&path=               commits ref_remove (idempotent)
//
// Mounted on /api/comic after requireAuth (routes/comicMounts.ts), behind requireActiveUser() and
// comicUploadRateLimit (30/min, 300/h). The raw body parser lives here, on this route only.
//
// Security: the owner is the verified JWT user (req.user.id), never a parameter; the session is
// loaded owner-scoped, so anyone else gets 404. Bodies are sniffed by magic bytes (SVG/HTML/HEIC never
// pass, whatever the Content-Type says). A blocked image is NEVER stored — the screen runs on the
// in-memory buffer before saveRef. Photos land in the private bucket and are signed for 5 minutes;
// the image proxy serves /ref/ paths to their owner only. Errors are honest sentences; nothing about
// storage, keys or other users leaks. Uploads never redraw anything: a ready sheet is not marked stale
// (the client shows the "new photos since this sheet" hint itself).

import express, { Router, type NextFunction, type Request, type Response } from 'express';
import type { RefAsset, RefLabel, RefOwner } from '../../../shared/comic/doc.js';
import type { DocOp } from '../../../shared/comic/ops.js';
import { dhashDistance } from '../../../shared/comic/refRanking.js';
import { REF_LABELS_FOR, REF_LIMITS, isRefLabel, parseRefOwnerKey, refOwnerKey, refsOf } from '../../../shared/comic/refs.js';
import { SAFE_ID_RE } from '../../../shared/comic/ops.js';
import { logger } from '../lib/logger.js';
import { createStudioContext, signAssetPaths, type StudioContextDeps } from '../comic/context.js';
import { cleanFileName, inboxRemoveOp, limitMessage, ownerName, pruneInboxOps, roomFor } from '../comic/refs/index.js';
import { screenUploadPreview } from '../comic/safety/index.js';
import { getStudioSession } from '../comic/session.js';
import { createSupabaseDocStore } from '../comic/store.js';
import { StudioError, type DocStore, type StudioContext } from '../comic/types.js';
import { HANDMADE_UPLOAD_EDGE } from '../comic/assets.js';
import { drawGuidesOn, styleSamplesCapsFromEnv, styleSamplesOn, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { PIN_LIMITS, type GuideRef, type Page, type PagePin } from '../../../shared/comic/doc.js';
import { orphanGuides } from '../../../shared/comic/direct/pins.js';
import { directEdit } from '../../../shared/comic/direct/ops.js';
import { POSE_REFUSALS } from '../../../shared/comic/direct/pose/refusals.js';
import { studioCapsFor } from '../comic/access.js';
import { measureInBackground } from '../comic/style/measure.js';
import { applyOps } from '../../../shared/comic/ops.js';
import { questionStampOps } from '../../../shared/comic/questions.js';
import type { ComicDoc } from '../../../shared/comic/doc.js';
import { defaultRecipe, parseRecipe } from '../../../shared/comic/handmade/recipe.js';
import { photoById } from '../../../shared/comic/handmade/book.js';
import { handmadeStartOps, handmadeStartProblem } from '../../../shared/comic/handmade/start.js';
import { CLEANUP_FLAGS, type CleanupFlag, type CleanupRecipe, type HandmadeOrderItem, type HandmadePhoto } from '../../../shared/comic/handmade/types.js';

export const REFS_PATHS = ['/projects/:id/refs'];

const PROJECT_ID = /^[A-Za-z0-9-]{1,64}$/;
const HASH_RE = /^[0-9a-f]{16}$/;
/** dHash bits within which a new photo "looks the same as" one already on the owner. */
export const NEAR_DUP_BITS = 4;
/** What the vision piggyback may say a photo shows (anything else is dropped). */
const REF_SUBJECTS = new Set<string>(['person', 'animal', 'creature', 'robot', 'toy', 'vehicle', 'object', 'place', 'artwork', 'other']);
/** The content screen may not hold an upload longer than this (then the photo is stored unchecked). */
export const SCREEN_TIMEOUT_MS = 15_000;

const NOT_FOUND = "This comic doesn't exist or you don't have access to it.";
const BLOCKED = "This image doesn't fit DreamStream's content rules, so it wasn't added.";
const RESTRICTED = 'Your account is limited right now, so adding photos is paused. You can still read and edit your comic.';
const TOO_BIG = 'That image is larger than 10 MB even after shrinking. Please choose a smaller photo.';

type ScreenFn = typeof screenUploadPreview;

export interface ComicRefsRouterDeps {
  store?: DocStore;
  contextDeps?: (req: Request) => StudioContextDeps;
  /** The upload content screen (tests inject a fake). */
  screen?: ScreenFn;
  now?: () => number;
  /** The person's caps (a page's doodles need COMIC_DRAW_GUIDES; tests inject them). */
  capsFor?: (req: Request) => Promise<Pick<StudioCaps, 'drawGuides'>>;
}

// ── A doodle for a pin (VIS-3; docs/features/direct.md § Point and say) ──────

/** The pin a page's doodle is for: `pin=<id>`, a pin on that page. */
const PIN_ARG = /^[A-Za-z0-9_-]{1,64}$/;
const pinFor = (doc: ComicDoc, pageId: string, raw: unknown): { page: Page; pin: PagePin } => {
  const page = doc.pages.find((p) => p.id === pageId);
  if (!page) throw new StudioError('BAD_REQUEST', 'That page is no longer in the comic.', { status: 400 });
  const id = first(raw);
  const pin = id && PIN_ARG.test(id) ? page.pins?.find((p) => p.id === id) : undefined;
  if (!pin) throw new StudioError('CONFLICT', 'That pin is no longer on the page. Pin the spot again, then draw it.', { status: 409 });
  return { page, pin };
};
/** The doodles this one replaces: the pin's own earlier doodle and any no pin points at any more. */
const guidesReplaced = (page: Page, pin: PagePin): GuideRef[] => {
  const orphans = orphanGuides(page);
  const own = pin.guide ? (page.guides ?? []).filter((g) => g.path === pin.guide) : [];
  return [...new Map([...orphans, ...own].map((g) => [g.path, g])).values()];
};
/** The page as the doodle's capacity sees it: the doodles it replaces are gone. */
const withoutGuides = (doc: ComicDoc, pageId: string, drop: readonly GuideRef[]): ComicDoc =>
  drop.length ? applyOps(doc, drop.map((g): DocOp => ({ op: 'ref_remove', owner: { kind: 'page', id: pageId }, path: g.path }))) : doc;
/** A panel holds PIN_LIMITS.guidesPerPanel doodles (after the ones this replaces). */
const panelFull = (page: Page, pin: PagePin, drop: readonly GuideRef[]): boolean =>
  !!pin.panelId && (page.guides ?? []).filter((g) => g.panelId === pin.panelId && !drop.some((d) => d.path === g.path)).length >= PIN_LIMITS.guidesPerPanel;
/** Why the panel has no room for this doodle: its pins' drawings, or (VIS-4) a pose drawing holding a slot too. */
const panelGuidesFull = (page: Page, pin: PagePin): StudioError => {
  const drop = guidesReplaced(page, pin);
  const posed = (page.guides ?? []).some((g) => g.panelId === pin.panelId && g.guide === 'pose' && !drop.some((d) => d.path === g.path));
  return new StudioError(
    'LIMIT',
    posed
      ? `A panel holds ${PIN_LIMITS.guidesPerPanel} drawings: remove a pin’s drawing or a pose drawing in it first.`
      : `A panel holds ${PIN_LIMITS.guidesPerPanel} drawings for its pins: send or remove one of its pins first.`,
    { status: 409 }
  );
};
const GUIDES_OFF = 'Drawing on a pin isn’t on for your account yet. Say what to change instead; it goes with the pin.';

// ── A pose drawing or picture for one person in a panel (VIS-4; docs/features/direct.md § Show it with a drawing) ──

/** The person a pose drawing is for: `pose=<panelId>&cast=<castId>`, someone in that panel of this page. */
const poseFor = (doc: ComicDoc, pageId: string, rawPanel: unknown, rawCast: unknown): { page: Page; panelId: string; castId: string } => {
  const page = doc.pages.find((p) => p.id === pageId);
  if (!page) throw new StudioError('BAD_REQUEST', 'That page is no longer in the comic.', { status: 400 });
  const panelId = first(rawPanel);
  const castId = first(rawCast);
  const panel = panelId && PIN_ARG.test(panelId) ? page.panels.find((p) => p.id === panelId) : undefined;
  if (!panel) throw new StudioError('CONFLICT', 'That panel is no longer on the page.', { status: 409 });
  if (!castId || !PIN_ARG.test(castId) || !panel.castIds.includes(castId) || !doc.cast.some((c) => c.id === castId)) {
    throw new StudioError('CONFLICT', 'That person is no longer in this panel. Add them first, then show their pose.', { status: 409 });
  }
  return { page, panelId: panel.id, castId };
};
/** The pose guides this one replaces: the person's earlier pose drawing in this panel, and any guide nothing points at. */
const posesReplaced = (page: Page, panelId: string, castId: string): GuideRef[] => {
  const own = (page.guides ?? []).filter((g) => g.guide === 'pose' && g.panelId === panelId && g.castId === castId);
  return [...new Map([...orphanGuides(page), ...own].map((g) => [g.path, g])).values()];
};
const poseFull = (page: Page, panelId: string, drop: readonly GuideRef[]): boolean =>
  (page.guides ?? []).filter((g) => g.panelId === panelId && !drop.some((d) => d.path === g.path)).length >= PIN_LIMITS.guidesPerPanel;
const POSE_PANEL_FULL = `A panel holds ${PIN_LIMITS.guidesPerPanel} drawings: remove a pin’s drawing or another pose drawing in it first.`;
const POSE_GUIDES_OFF = 'Pose drawings aren’t on for your account yet. Pose the figure instead; its words always go.';
/** A photo may show a pose only when it is of a figurine or another made thing (never a real person: likeness). */
const FIGURINE_SUBJECTS: ReadonlySet<string> = new Set(['toy', 'robot', 'creature', 'animal', 'artwork', 'object']);
export const POSE_PHOTO_OF_PERSON = POSE_REFUSALS.person;
export const POSE_PHOTO_OTHER = POSE_REFUSALS.photo;
export const POSE_UNCHECKED = POSE_REFUSALS.unchecked;

const lazy = <T>(make: () => T) => {
  let v: T | undefined;
  return () => (v ??= make());
};

// ── Reservations: parallel uploads (the client sends 3 at a time) can't squeeze past a cap ──

const pending = new Map<string, { count: number; storing: Set<string> }>();
const reserveKey = (projectId: string, owner: RefOwner) => `${projectId}\u0000${refOwnerKey(owner)}`;
const pendingFor = (projectId: string, owner: RefOwner) => pending.get(reserveKey(projectId, owner));
const pendingProject = (projectId: string): number => {
  let n = 0;
  for (const [key, v] of pending) if (key.startsWith(`${projectId}\u0000`)) n += v.count;
  return n;
};
/** Hold one slot on `owner` until the returned release() runs (idempotent). */
const reserve = (projectId: string, owner: RefOwner) => {
  const key = reserveKey(projectId, owner);
  const entry = pending.get(key) || { count: 0, storing: new Set<string>() };
  entry.count += 1;
  pending.set(key, entry);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    entry.count -= 1;
    if (entry.count <= 0 && !entry.storing.size) pending.delete(key);
  };
};

/** Test hook. */
export const __resetRefUploadsForTests = () => pending.clear();

// ── Helpers ──────────────────────────────────────────────────────────────────

const first = (v: unknown): string | undefined => (typeof v === 'string' ? v : Array.isArray(v) && typeof v[0] === 'string' ? v[0] : undefined);

const ownerFromQuery = (raw: unknown): RefOwner => {
  const owner = parseRefOwnerKey(first(raw) || '');
  if (!owner || ((owner.kind === 'character' || owner.kind === 'place' || owner.kind === 'page') && !SAFE_ID_RE.test(owner.id))) {
    throw new StudioError('BAD_REQUEST', 'Choose where the photo goes (a character, a place, the style or the composer).', { status: 400 });
  }
  return owner;
};

const missingOwner = (owner: RefOwner) =>
  new StudioError(
    'BAD_REQUEST',
    owner.kind === 'character' ? 'That character is no longer in the cast.' : owner.kind === 'place' ? 'That place is no longer in the story.' : 'Invalid photo owner.',
    { status: 400 }
  );

/** 409 LIMIT when the owner or the comic is full, counting other in-flight uploads (`self` = slots this request holds). */
const capacityError = (doc: Parameters<typeof limitMessage>[0], owner: RefOwner, projectId: string, self = 0) => {
  const reserved = Math.max(0, (pendingFor(projectId, owner)?.count || 0) - self);
  const room = roomFor(doc, owner, { owner: reserved, project: Math.max(0, pendingProject(projectId) - self) });
  if (room.owner <= 0) return new StudioError('LIMIT', limitMessage(doc, owner), { status: 409 });
  if (room.project <= 0) return new StudioError('LIMIT', limitMessage(doc, owner, 'project'), { status: 409 });
  return null;
};

/** A label the owner can carry (the vision "view" is only a suggestion and must fit the owner). A handmade book's
 *  photos carry none. */
const labelFits = (owner: RefOwner, label: unknown): label is RefLabel =>
  isRefLabel(label) && owner.kind !== 'handmade' && owner.kind !== 'page' && (owner.kind === 'inbox' || REF_LABELS_FOR[owner.kind].includes(label));

/** What the phone found about a photo of a handmade book: the cleanup recipe (validated again by the shared parser),
 *  its confidence and flags, and the photo's capture rank (never a timestamp). */
interface HandmadeUpload {
  recipe: CleanupRecipe;
  cleanup: { confidence: number; flags: CleanupFlag[] };
  rank?: number;
}
const handmadeFromQuery = (query: Request['query']): HandmadeUpload => {
  const raw = first(query.recipe);
  let recipe = defaultRecipe('text');
  if (raw) {
    if (raw.length > 2000) throw new StudioError('BAD_REQUEST', 'That cleanup is not readable.', { status: 400 });
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new StudioError('BAD_REQUEST', 'That cleanup is not readable.', { status: 400 });
    }
    const out = parseRecipe(parsed);
    if ('error' in out) throw new StudioError('BAD_REQUEST', out.error, { status: 400 });
    recipe = out.recipe;
  }
  const conf = Number(first(query.conf));
  const flags = (first(query.flags) || '')
    .split(',')
    .filter((f): f is CleanupFlag => (CLEANUP_FLAGS as readonly string[]).includes(f) && f !== 'finger_on_art');
  const rankArg = first(query.rank);
  const rank = rankArg !== undefined && /^\d{1,3}$/.test(rankArg) ? Number(rankArg) : undefined;
  return {
    recipe,
    cleanup: { confidence: Number.isFinite(conf) ? Math.min(1, Math.max(0, conf)) : 0, flags: [...new Set(flags)] },
    ...(rank !== undefined ? { rank } : {})
  };
};

/** The doc as the upload sees it: a comic about to become a handmade book is counted as one already. */
const asBook = (doc: ComicDoc, owner: RefOwner): ComicDoc => (owner.kind === 'handmade' && !doc.handmade ? applyOps(doc, handmadeStartOps(doc)) : doc);

const PHOTO_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** A retake (`replaces=<photoId>`): the photo it takes the place of, while that photo (and its original) is in the book. */
const replacedIn = (doc: ComicDoc, id: string | undefined): HandmadePhoto | undefined =>
  id && PHOTO_ID.test(id) ? doc.handmade?.photos.find((p) => p.id === id && !!p.ref) : undefined;
/** The doc as the book's capacity sees a retake: the new photo takes the old one's place, so it never needs room. */
const withoutReplaced = (doc: ComicDoc, old: HandmadePhoto | undefined): ComicDoc =>
  old?.ref ? applyOps(doc, [{ op: 'ref_remove', owner: { kind: 'handmade' }, path: old.ref.path }]) : doc;

const withTimeout = <T>(work: Promise<T>, ms: number, fallback: T): Promise<T> =>
  new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    (timer as { unref?: () => void }).unref?.();
    work.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      }
    );
  });

const dataUrlBytes = (dataUrl: string): Buffer | null => {
  const m = /^data:image\/[a-z0-9.+-]+;base64,(.+)$/i.exec(dataUrl || '');
  return m ? Buffer.from(m[1], 'base64') : null;
};

function sendError(res: Response, err: unknown, next: NextFunction): void {
  if (res.headersSent) return next(err);
  res.set('Cache-Control', 'no-store');
  const e = err as { type?: string; status?: number };
  if (e?.type === 'entity.too.large') {
    res.status(413).json({ error: { message: TOO_BIG, code: 'BAD_REQUEST' } });
    return;
  }
  if (e?.type === 'request.aborted' || e?.type === 'request.size.invalid' || e?.type === 'stream.encoding.set') {
    res.status(400).json({ error: { message: 'The upload was interrupted — please try again.', code: 'BAD_REQUEST' } });
    return;
  }
  if (err instanceof StudioError) {
    if (err.status >= 500) logger.warn('comic_refs_route_error', { code: err.code, status: err.status });
    res.status(err.status).json({ error: { message: err.userMessage, code: err.code } });
    return;
  }
  logger.error('comic_refs_route_failed', { message: (err as Error)?.message });
  res.status(500).json({ error: { message: "Couldn't add that photo — nothing was changed. Please try again.", code: 'INTERNAL' } });
}

// ── Router ───────────────────────────────────────────────────────────────────

export function createComicRefsRouter(deps: ComicRefsRouterDeps = {}): Router {
  const router = Router();
  const store = lazy(() => deps.store || createSupabaseDocStore());
  const screen: ScreenFn = deps.screen || screenUploadPreview;
  const now = deps.now || (() => Date.now());
  const capsFor = deps.capsFor || ((req: Request) => studioCapsFor(req, { byok: false }));

  const sessionFor = async (req: Request) => {
    const userId = req.user?.id;
    if (!userId) throw new StudioError('FORBIDDEN', 'Sign in to add photos.', { status: 401 });
    const projectId = String(req.params.id || '');
    if (!PROJECT_ID.test(projectId)) throw new StudioError('NOT_FOUND', NOT_FOUND, { status: 404 });
    return getStudioSession(projectId, userId, store());
  };

  const handle =
    (fn: (req: Request, res: Response) => Promise<void>) =>
    (req: Request, res: Response, next: NextFunction): void => {
      res.vary('Authorization');
      fn(req, res).catch((err) => sendError(res, err, next));
    };

  // Any Content-Type is read as bytes: the magic-byte sniff (not the header) decides what it is,
  // so a mislabelled SVG/HTML/HEIC gets an honest 415 instead of an empty body.
  const rawBody = express.raw({ type: () => true, limit: REF_LIMITS.maxUploadBytes });

  router.post(
    REFS_PATHS[0],
    (req, res, next) => rawBody(req, res, (err?: unknown) => (err ? sendError(res, err, next) : next())),
    handle(async (req, res) => {
      if ((res.locals as Record<string, unknown>)?.moderationStatus === 'restricted') {
        throw new StudioError('FORBIDDEN', RESTRICTED, { status: 403 });
      }
      const session = await sessionFor(req);
      const owner = ownerFromQuery(req.query.to);
      // VIS-3: a page's doodle is for one of its pins (Draw it); VIS-4: or a person's pose in one of its panels (pose=,
      // cast=). Only where COMIC_DRAW_GUIDES lets this person send guides.
      const posing = owner.kind === 'page' && req.query.pose !== undefined;
      if (owner.kind === 'page') {
        if (!drawGuidesOn(await capsFor(req).catch(() => ({ drawGuides: false })))) throw new StudioError('FORBIDDEN', posing ? POSE_GUIDES_OFF : GUIDES_OFF, { status: 403 });
        if (posing) {
          const { page, panelId, castId } = poseFor(session.doc, owner.id, req.query.pose, req.query.cast);
          if (poseFull(page, panelId, posesReplaced(page, panelId, castId))) throw new StudioError('LIMIT', POSE_PANEL_FULL, { status: 409 });
        } else {
          const { page, pin } = pinFor(session.doc, owner.id, req.query.pin);
          if (panelFull(page, pin, guidesReplaced(page, pin))) throw panelGuidesFull(page, pin);
        }
      }
      // A handmade book: the photo starts the book on a comic with no pages, keeps 3072 px and carries its recipe.
      const handmade = owner.kind === 'handmade' ? handmadeFromQuery(req.query) : undefined;
      if (handmade) {
        const problem = handmadeStartProblem(session.doc);
        if (problem) throw new StudioError('CONFLICT', problem, { status: 409 });
      }
      const labelArg = first(req.query.label);
      if (labelArg && !labelFits(owner, labelArg)) throw new StudioError('BAD_REQUEST', 'Unknown photo label.', { status: 400 });
      const name = cleanFileName(first(req.query.name));
      const hashArg = first(req.query.hash);
      const hash = hashArg && HASH_RE.test(hashArg) ? hashArg : undefined;
      const indexArg = first(req.query.index);
      const index = indexArg !== undefined && /^\d{1,3}$/.test(indexArg) ? Number(indexArg) : undefined;
      // A retake of a photo in the book: it takes that photo's place (its story slot and its role) in one commit.
      const replacesArg = handmade ? first(req.query.replaces) : undefined;

      // Expired composer drafts never count against the inbox.
      if (owner.kind === 'inbox') {
        const pruned = pruneInboxOps(session.doc, now());
        if (pruned.length) session.commit(pruned, { origin: 'job', label: 'Clear old uploads' });
      }
      const list = refsOf(asBook(session.doc, owner), owner);
      if (!list) throw missingOwner(owner);

      // 1. Exact duplicate of a photo already on this owner (same original file): nothing stored.
      if (hash) {
        const dup = list.find((r) => r.hash === hash);
        if (dup) {
          res.set('Cache-Control', 'private, no-store');
          res.status(200).json({ duplicateOf: dup.path, rev: session.doc.rev, ops: [], urls: {} });
          return;
        }
      }
      // 2. Capacity (never silent): checked before any work, and again before the commit.
      const freed = (doc: ComicDoc): ComicDoc => {
        if (owner.kind !== 'page') return doc;
        const page = doc.pages.find((p) => p.id === owner.id);
        if (posing) {
          const panelId = first(req.query.pose);
          const castId = first(req.query.cast);
          return page && panelId && castId ? withoutGuides(doc, page.id, posesReplaced(page, panelId, castId)) : doc;
        }
        const pin = page?.pins?.find((p) => p.id === first(req.query.pin));
        return page && pin ? withoutGuides(doc, page.id, guidesReplaced(page, pin)) : doc;
      };
      const full = capacityError(freed(withoutReplaced(asBook(session.doc, owner), replacedIn(session.doc, replacesArg))), owner, session.projectId);
      if (full) throw full;
      const body = req.body;
      if (!Buffer.isBuffer(body) || !body.byteLength) {
        throw new StudioError('BAD_REQUEST', "That file isn't a readable image.", { status: 400 });
      }

      const release = reserve(session.projectId, owner);
      const abort = new AbortController();
      const onClose = () => {
        if (!res.writableEnded) abort.abort();
      };
      res.on('close', onClose);
      try {
        const contextDeps = deps.contextDeps?.(req) || {};
        const ctx: StudioContext = createStudioContext({ req, session, signalFrom: abort.signal, deps: contextDeps });
        const contentType = String(req.headers['content-type'] || '');

        // 3. Magic bytes, pixel limits, min edge, EXIF-upright WebP ≤ 2048 (415 / 413 / 422 / 400).
        const encoded = await ctx.assets.encodeUploadBuffer(body, contentType, handmade ? { maxEdge: HANDMADE_UPLOAD_EDGE } : {});

        // 4. Content screen on the in-memory preview, BEFORE anything is stored.
        let preview: Buffer = encoded.buffer;
        try {
          const url = await ctx.assets.previewDataUrl(encoded.buffer, 768);
          preview = dataUrlBytes(url) || encoded.buffer;
        } catch {
          preview = encoded.buffer;
        }
        const screened = await withTimeout(
          screen(ctx, preview, 'upload').catch(() => ({ decision: 'unavailable' as const })),
          SCREEN_TIMEOUT_MS,
          { decision: 'unavailable' as const }
        );
        if (screened.decision === 'block') {
          logger.info('comic_ref_upload_blocked', { projectId: session.projectId, owner: owner.kind });
          throw new StudioError('CONTENT_POLICY', BLOCKED, { status: 422 });
        }
        if (abort.signal.aborted) return;
        // VIS-4: a pose picture is a drawing or a figurine, never a photo of a real person (likeness): the same check's
        // photo verdict decides, before anything is stored. Without a verdict nothing is kept (fail closed).
        if (posing) {
          const photo = 'photo' in screened ? screened.photo : undefined;
          const subject = 'describe' in screened ? screened.describe?.subject : undefined;
          if (photo === true && (subject === 'person' || !subject)) throw new StudioError('PHOTO_OF_PERSON', POSE_PHOTO_OF_PERSON, { status: 422 });
          if (photo === true && !FIGURINE_SUBJECTS.has(subject)) throw new StudioError('PHOTO_NOT_FIGURINE', POSE_PHOTO_OTHER, { status: 422 });
          if (photo !== true && photo !== false) throw new StudioError('NOT_AVAILABLE', POSE_UNCHECKED, { status: 503, retryable: true });
        }

        // 5. Free measurements: dHash (near-duplicates) and quality flags (blurry / dark / low-res).
        let measured: { dhash?: string; quality?: RefAsset['quality'] } = {};
        try {
          measured = await ctx.assets.measureRef(encoded.buffer);
        } catch (err) {
          logger.warn('comic_ref_measure_failed', { projectId: session.projectId, message: (err as Error)?.message });
        }

        // The doc may have moved on while we worked: the owner must still exist and have room.
        if (handmade) {
          const problem = handmadeStartProblem(session.doc);
          if (problem) throw new StudioError('CONFLICT', problem, { status: 409 });
        }
        const current = refsOf(asBook(session.doc, owner), owner);
        if (!current) throw missingOwner(owner);
        const replaced = replacedIn(session.doc, replacesArg);
        const fullNow = capacityError(freed(withoutReplaced(asBook(session.doc, owner), replaced)), owner, session.projectId, 1);
        if (fullNow) throw fullNow;
        // The pin (or the person in the panel) must still be there, with room, now the picture is ready.
        const doodle = owner.kind === 'page' && !posing ? pinFor(session.doc, owner.id, req.query.pin) : undefined;
        if (doodle && panelFull(doodle.page, doodle.pin, guidesReplaced(doodle.page, doodle.pin))) throw panelGuidesFull(doodle.page, doodle.pin);
        const poser = owner.kind === 'page' && posing ? poseFor(session.doc, owner.id, req.query.pose, req.query.cast) : undefined;
        if (poser && poseFull(poser.page, poser.panelId, posesReplaced(poser.page, poser.panelId, poser.castId))) throw new StudioError('LIMIT', POSE_PANEL_FULL, { status: 409 });
        if (hash && current.some((r) => r.hash === hash)) {
          const dup = current.find((r) => r.hash === hash)!;
          res.set('Cache-Control', 'private, no-store');
          res.status(200).json({ duplicateOf: dup.path, rev: session.doc.rev, ops: [], urls: {} });
          return;
        }
        const slot = pendingFor(session.projectId, owner);
        if (hash && slot?.storing.has(hash)) {
          // The same file is being stored by a parallel request (a retry): ask the client to try again.
          throw new StudioError('CONFLICT', 'That photo is already being added — one moment.', { status: 409, retryable: true });
        }
        // A near-duplicate is another photo of the same page. Not the photo a retake replaces, and not the other page of
        // this very picture: a two-page photo is sent twice (left page, right page), with the same pixels and dHash.
        const halfOf = new Map((session.doc.handmade?.photos ?? []).flatMap((p) => (p.ref ? [[p.ref.path, p.recipe.half] as const] : [])));
        const half = handmade?.recipe.half;
        const otherPageOfThis = (r: RefAsset) => !!half && r.dhash === measured.dhash && !!halfOf.get(r.path) && halfOf.get(r.path) !== half;
        const nearOf = measured.dhash
          ? current.find((r) => r.dhash && r.path !== replaced?.ref?.path && !otherPageOfThis(r) && dhashDistance(measured.dhash, r.dhash) <= NEAR_DUP_BITS)
          : undefined;
        if (hash) slot?.storing.add(hash);
        let ref: RefAsset;
        let op: DocOp;
        let ops: DocOp[] = [];
        let photoId: string | undefined;
        let savedPath: string | undefined;
        try {
          // 6. Store in the PRIVATE bucket.
          const saved = await ctx.assets.saveRef({ userId: session.userId, projectId: session.projectId, encoded });
          savedPath = saved.path;
          // A doodle: its page and pin read again now the picture is stored (a fix may have landed and drawn the pin, or
          // the person removed it, while it was stored): the commit is built from the comic as it is, never the snapshot.
          const pinNow = doodle && owner.kind === 'page' ? pinFor(session.doc, owner.id, req.query.pin) : undefined;
          if (pinNow && panelFull(pinNow.page, pinNow.pin, guidesReplaced(pinNow.page, pinNow.pin))) throw panelGuidesFull(pinNow.page, pinNow.pin);
          const poseNow = poser && owner.kind === 'page' ? poseFor(session.doc, owner.id, req.query.pose, req.query.cast) : undefined;
          if (poseNow && poseFull(poseNow.page, poseNow.panelId, posesReplaced(poseNow.page, poseNow.panelId, poseNow.castId))) throw new StudioError('LIMIT', POSE_PANEL_FULL, { status: 409 });
          const fullAfter = pinNow || poseNow ? capacityError(freed(withoutReplaced(asBook(session.doc, owner), replaced)), owner, session.projectId, 1) : null;
          if (fullAfter) throw fullAfter;
          const describe = 'describe' in screened ? screened.describe : undefined;
          const quality = { ...(measured.quality || {}), ...(describe?.multipleSubjects ? { multiSubject: true as const } : {}) };
          ref = {
            ...saved,
            source: 'upload',
            at: saved.at || now(),
            ...(labelArg && labelFits(owner, labelArg) ? { label: labelArg } : describe?.view && labelFits(owner, describe.view) ? { label: describe.view } : {}),
            ...(name ? { name } : {}),
            ...(hash ? { hash } : {}),
            ...(measured.dhash ? { dhash: measured.dhash } : {}),
            ...(Object.keys(quality).length ? { quality } : {}),
            ...(describe?.caption ? { caption: String(describe.caption).replace(/\s+/g, ' ').trim().slice(0, 160) } : {}),
            ...(describe?.subject && REF_SUBJECTS.has(describe.subject) ? { subject: describe.subject } : {}),
            ...('verdict' in screened && screened.verdict ? { safety: screened.verdict } : {}),
            // A drawing (false) is never asked "Who is in this photo?"; server-only, from the same check.
            ...('photo' in screened && typeof screened.photo === 'boolean' ? { photo: screened.photo } : {}),
            addedBy: 'user'
          };
          if (pinNow) {
            // A doodle: which panel it is for and that it is an object to draw (not a pose; VIS-4 adds those).
            ref = { ...ref, ...(pinNow.pin.panelId ? { panelId: pinNow.pin.panelId } : {}), guide: 'object' } as GuideRef;
          }
          op = { op: 'ref_add', owner, ref, ...(index !== undefined ? { index } : {}) };
          ops = [op];
          if (poseNow) {
            // One commit: the pose drawings it replaces go, the new one comes, and the person's pose in the panel points at
            // it (it replaces their figure: one pose source; the panel's own edit, shared/comic/direct/ops.ts).
            ref = { ...ref, panelId: poseNow.panelId, castId: poseNow.castId, guide: 'pose' } as GuideRef;
            op = { op: 'ref_add', owner, ref };
            const drop = posesReplaced(poseNow.page, poseNow.panelId, poseNow.castId);
            const posed = directEdit(session.doc, { pageId: poseNow.page.id, panelId: poseNow.panelId }, { kind: 'figure', castId: poseNow.castId, guide: { v: 1, guide: ref.path } });
            if (posed.ok === false) throw new StudioError('CONFLICT', posed.reason, { status: 409 });
            ops = [...drop.map((g): DocOp => ({ op: 'ref_remove', owner, path: g.path })), op, ...posed.ops];
          }
          if (pinNow) {
            // One commit: the doodles it replaces go, the new one comes, and its pin points at it.
            const drop = guidesReplaced(pinNow.page, pinNow.pin);
            const pins = (pinNow.page.pins ?? []).map((p) => (p.id === pinNow.pin.id ? { ...p, guide: ref.path } : p));
            ops = [
              ...drop.map((g): DocOp => ({ op: 'ref_remove', owner, path: g.path })),
              op,
              { op: 'page', id: pinNow.page.id, patch: { pins } }
            ];
          }
          if (handmade) {
            // The book (if this is its first photo), the photo, and what the phone found about it, in one commit. A
            // retake swaps the old photo out in the same commit: the new one keeps its place in the story and its role
            // (a retaken cover is the cover, and is adopted the moment its flat lands).
            const start = handmadeStartOps(session.doc);
            const before = applyOps(session.doc, start);
            const old = replaced ? photoById(before.handmade, replaced.id) : undefined;
            const swap: DocOp[] = old?.ref ? [{ op: 'ref_remove', owner, path: old.ref.path }] : [];
            if (old) op = { op: 'ref_add', owner, ref, index: before.handmade!.photos.findIndex((p) => p.id === old.id) };
            const after = applyOps(before, [...swap, op]);
            photoId = after.handmade?.photos.find((p) => p.ref?.path === ref.path)?.id;
            const keyOf = (it: HandmadeOrderItem) => ('photoId' in it ? it.photoId : `gap:${it.gapId}`);
            const order = old && photoId ? before.handmade!.order.map((it) => (keyOf(it) === old.id ? photoId! : keyOf(it))) : null;
            ops = [
              ...start,
              ...swap,
              op,
              ...(photoId
                ? [
                    {
                      op: 'handmade_photo',
                      photoId,
                      patch: { recipe: handmade.recipe, cleanup: handmade.cleanup, ...(handmade.rank !== undefined ? { captureRank: handmade.rank } : {}), ...(old && old.role !== 'page' ? { role: old.role } : {}) }
                    } as DocOp
                  ]
                : []),
              ...(order ? [{ op: 'handmade_order', order } as DocOp] : [])
            ];
          }
          // 7. Commit. Never a stale op on the sheet: a redraw is offered, never forced.
          // Adding a picture to the comic ends a question they were being asked (a photo in the message box does not).
          if (owner.kind !== 'inbox') ops = [...ops, ...questionStampOps(session.doc, 'acted', Date.now())];
          session.commit(ops, { origin: 'user', label: owner.kind === 'inbox' ? 'Attach photo' : handmade ? 'Add a page of the book' : pinNow ? 'Draw on a pin' : poseNow ? 'Pose from a drawing' : 'Add photo' });
        } catch (err) {
          // Stored but never committed (e.g. the doc-size guard refused it): nothing points at the file.
          if (savedPath) void ctx.assets.remove([savedPath]).catch(() => undefined);
          throw err;
        } finally {
          if (hash) slot?.storing.delete(hash);
        }
        const landed = refsOf(session.doc, owner)?.some((r) => r.path === ref.path);
        if (!landed) {
          // Lost a race (owner removed / filled meanwhile): nothing points at the file; drop it.
          void ctx.assets.remove([ref.path]).catch(() => undefined);
          const after = refsOf(session.doc, owner);
          throw after ? new StudioError('LIMIT', limitMessage(session.doc, owner), { status: 409 }) : missingOwner(owner);
        }
        await session.flush();
        const urls = await signAssetPaths(ctx.assets, [ref.path, ...(ref.variants || []).map((v) => v.path)], { projectId: session.projectId, userId: session.userId, via: 'refs' });
        res.set('Cache-Control', 'private, no-store');
        res.status(201).json({
          ref,
          rev: session.doc.rev,
          ops,
          urls,
          ...(photoId ? { photoId } : {}),
          ...(nearOf ? { notice: { kind: 'near_duplicate', of: nearOf.path } } : {})
        });
        logger.info('comic_ref_uploaded', {
          projectId: session.projectId,
          owner: owner.kind,
          bytes: encoded.bytes,
          screened: screened.decision,
          near: !!nearOf,
          ...(handmade ? { handmade: true } : {})
        });
        // Your drawings lead (style-from-drawings.md): a drawing added to Style while they lead is measured now, in the
        // background of this request ($0, numbers only, never on a timer). The flag as shipped to everyone ('all'); with
        // 'admins' the next change to the drawings (a star, a hide, the lead) measures them.
        if (owner.kind === 'style' && session.doc.style.lead === 'samples' && styleSamplesOn(styleSamplesCapsFromEnv(process.env, false))) measureInBackground(ctx);
      } finally {
        release();
        res.off('close', onClose);
      }
    })
  );

  router.delete(
    REFS_PATHS[0],
    handle(async (req, res) => {
      const session = await sessionFor(req);
      const ownerKey = first(req.query.owner) || 'inbox';
      if (ownerKey !== 'inbox') {
        throw new StudioError('BAD_REQUEST', 'Only photos waiting in the composer can be removed here — use the photo menu for the rest.', { status: 400 });
      }
      const path = first(req.query.path);
      if (!path || path.length > 512) throw new StudioError('BAD_REQUEST', 'Which photo?', { status: 400 });
      const op = inboxRemoveOp(session.doc, path);
      if (op) {
        session.commit([op], { origin: 'user', label: 'Remove photo' });
        await session.flush();
      }
      res.set('Cache-Control', 'private, no-store');
      res.status(200).json({ rev: session.doc.rev, ops: op ? [op] : [] });
    })
  );

  return router;
}

export const comicRefsRouter = createComicRefsRouter();

/** For log lines / tests: the owner's display name. */
export const refsOwnerName = ownerName;
