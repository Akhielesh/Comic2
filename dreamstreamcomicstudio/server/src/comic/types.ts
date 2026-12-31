// Internal contracts between the Comic Studio (v4) server modules.
//
// Every module depends on these interfaces, not on each other's concrete
// implementations, so the director, job runner, prompt compiler, transports and
// persistence can be tested in isolation with in-memory fakes. See
// docs/features/comic-studio-v4.md §4 for how they fit together.

import type { UserSetTurn } from './direct/userSet.js';
import type {
  AspectRatio,
  AssetRef,
  AssetVariant,
  Box,
  ComicDoc,
  RefAsset,
  RefQuality,
  Resolution,
  SpendKind
} from '../../../shared/comic/doc.js';
import type { DocOp } from '../../../shared/comic/ops.js';
import type { OpsOrigin, StudioEvent, StudioHint } from '../../../shared/comic/events.js';
import type { StudioCaps } from '../../../shared/comic/capabilities.js';
import type { ContentRating } from '../../../shared/comic/safety.js';
import type { ImageModelSpec, ImageRoute } from '../../../shared/comic/models.js';
import type { PriceBook } from '../../../shared/comic/modelLock.js';
import type { TextOpTag } from './models/textRates.js';
import type { ProviderBalanceReport } from '../../../shared/providerBalances.js';
import type { ChatMessage, JsonSchemaSpec, ToolCall, ToolSpec } from '../ai/providers/types.js';

// ── Errors ───────────────────────────────────────────────────────────────────

export type StudioErrorCode =
  | 'NO_IMAGE_KEY'
  | 'NO_TEXT_KEY'
  | 'SAFETY_BLOCKED'
  | 'NO_IMAGE'
  | 'TIMEOUT'
  | 'RATE_LIMIT'
  | 'PROVIDER_ERROR'
  | 'BILLING_DENIED'
  | 'BUDGET_EXCEEDED'
  | 'BAD_REQUEST'
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'CANCELLED'
  | 'INTERNAL'
  // v5 (contract §12.9)
  /** 422: the text or image breaks the content policy for this comic's rating. */
  | 'CONTENT_POLICY'
  /** 429: a safety cooldown is active for this account. */
  | 'COOLDOWN'
  /** 409: a count limit (refs, pages, editions, doc size) would be exceeded. */
  | 'LIMIT'
  /** 422: the comic is not ready for this (nothing drawn, edition not reviewed…). */
  | 'NOT_READY'
  /** 409: a conflicting operation is running (busy render, publish in progress). */
  | 'CONFLICT'
  /** 501 (not built yet) or 503 (dependency down): the feature cannot run right now. */
  | 'NOT_AVAILABLE'
  /** 422: a language edition is not complete/reviewed enough for this (publish, per-language export). */
  | 'LANG_INCOMPLETE'
  // W-M model lock (models.md §3.4)
  /** 409: the comic's image model is locked; only the user's confirmed change_image_model action may change it. */
  | 'MODEL_LOCKED'
  /** 409: a render run is under way; the model cannot change until it finishes or is stopped. */
  | 'RUN_ACTIVE'
  // Live agent A2 (POST /projects/:id/steer, session.ts SteerRefusal)
  /** 409: no director turn is reading the steer inbox; the client sends the note as a message when the turn ends. */
  | 'NOT_RUNNING'
  /** 409: STEER_LIMITS.inbox notes already wait or are being screened; the note stays in Up next. */
  | 'BUSY'
  /** VIS-4, 422: a pose picture is a photo of a real person (likeness): a drawing, a figurine or the figure instead. */
  | 'PHOTO_OF_PERSON'
  /** VIS-4, 422: a pose picture is a photo of something other than a figurine or another made thing. */
  | 'PHOTO_NOT_FIGURINE';

export class StudioError extends Error {
  readonly code: StudioErrorCode;
  readonly status: number;
  /** Safe to show the user verbatim. */
  readonly userMessage: string;
  readonly retryable: boolean;

  constructor(code: StudioErrorCode, userMessage: string, opts: { status?: number; retryable?: boolean; cause?: unknown } = {}) {
    super(userMessage);
    this.name = 'StudioError';
    this.code = code;
    this.userMessage = userMessage;
    this.status = opts.status ?? 500;
    this.retryable = opts.retryable ?? false;
    if (opts.cause !== undefined) (this as { cause?: unknown }).cause = opts.cause;
  }
}

// ── Keys ─────────────────────────────────────────────────────────────────────

export interface ResolvedKey {
  key: string;
  /** User's own key (BYOK) — not billed by DreamStream, but spend is still tracked. */
  byok: boolean;
}

export interface StudioKeys {
  openrouter?: ResolvedKey;
  gemini?: ResolvedKey;
}

// ── Text LLM ─────────────────────────────────────────────────────────────────

/**
 * v5 adds `safety` (platform-paid classifier), `translator` (the writer-class chain) and
 * `linguist` (automated translation review); see textModels.ts TEXT_ROLE_DEFAULTS.
 */
export type TextRole = 'director' | 'writer' | 'vision' | 'safety' | 'translator' | 'linguist';

export interface LlmRequest {
  role: TextRole;
  messages: ChatMessage[];
  jsonSchema?: JsonSchemaSpec;
  tools?: ToolSpec[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  /** Streaming text callback (director narration). */
  onDelta?: (text: string) => void;
  /**
   * A strict-JSON reply read as it arrives (the page plan's previews): the raw text, piece by piece. Asking for it only
   * changes how the reply travels: the whole reply is still parsed and checked, and one that cannot be read is asked for
   * once more the ordinary way, so a piece may belong to a reply that is not the one returned.
   */
  onJsonText?: (text: string) => void;
  /**
   * A repair round of a strict-JSON completion (writer.ts completeStructured): the model's reply sent back once with
   * its problems. Billing marks the call so the observed text rates leave repairs out of a pass's cost.
   */
  repair?: boolean;
  /**
   * The input tokens this request's images cost on its model (shared/comic/models.ts imageTokensFor), for the billing
   * hold; absent ⇒ the flat 1100 per image. Settling still uses the tokens the provider reports.
   */
  imageTokens?: number;
}

export interface LlmResult {
  text: string;
  json?: unknown;
  toolCalls?: ToolCall[];
  model: string;
  /** Provider-reported USD cost when available. */
  costUsd?: number;
  promptTokens?: number;
  completionTokens?: number;
  byok: boolean;
  provider: ImageRoute;
}

export interface LlmClient {
  complete(req: LlmRequest): Promise<LlmResult>;
}

// ── Images ───────────────────────────────────────────────────────────────────

export interface ImageReference {
  /** Human label used in the prompt legend ("CHARACTER SHEET: MAYA"). */
  label: string;
  /** data: URL (the transport never fetches storage itself). */
  dataUrl: string;
  /** One of the person's own drawings sent as a style sample (style-from-drawings.md): never cut by a route's cap. */
  sample?: true;
}

export interface ImageRequest {
  /** One generation dispatch only: no automatic retry, nudge, or route fallback. */
  singleRequest?: boolean;
  spec: ImageModelSpec;
  resolution: Resolution;
  aspect: AspectRatio;
  prompt: string;
  references: ImageReference[];
  signal?: AbortSignal;
  /**
   * The route the money-safe preflight chose (reliability.md §2): the same model on the other route, used ONLY when
   * that route's key has the same payer as the primary's (pickAlternateRoute); anything else is ignored.
   */
  preferRoute?: ImageRoute;
  /**
   * Routes this request must never call: a run marks a route here once its key was refused for credit
   * (imageClient creditRefusalOf), so neither the first try nor the same-payer fallback spends on it again.
   */
  excludeRoutes?: ImageRoute[];
  /** Images-API transport: the per-image provider price the run was quoted at (`provider.only` keeps endpoints ≤ it). */
  maxUsd?: number;
}

export interface ImageResult {
  dataUrl: string;
  /** Provider model id actually used. */
  model: string;
  route: ImageRoute;
  byok: boolean;
  costUsd?: number;
  /** Any text the model returned alongside the image. */
  text?: string;
  latencyMs: number;
  /** The upstream provider that served the call (OpenRouter's `provider`), when reported. */
  providerName?: string;
  /** The model version the provider reported (OpenRouter `model`, Gemini `modelVersion`; models.md §2.5). */
  modelVersion?: string;
}

export type ImageGenerator = (req: ImageRequest) => Promise<ImageResult>;

/** A compiled image job: the prompt + which stored assets to attach (in order) with labels. */
export interface CompiledImageJob {
  /** Historical reference actually selected for this page; record only if its bytes were attached. */
  earlierPage?: { id: string; path: string };
  spec: ImageModelSpec;
  resolution: Resolution;
  aspect: AspectRatio;
  prompt: string;
  references: { label: string; path: string; sample?: true }[];
  /**
   * USER reference paths the compiler attached (author photos, place photos, user style refs — never
   * generated sheets/boards/pages), in attachment order; for a character sheet exactly that character's
   * photos. The job runner records them (filtered to what was really attached) as VersionMeta.refPaths;
   * an empty list is meaningful ("drawn without photos"). Absent = unknown (older compilers).
   */
  refPaths?: string[];
}

// ── Assets ───────────────────────────────────────────────────────────────────

/** A validated, re-encoded image ready to store (contract §12.5). */
export interface EncodedImage {
  buffer: Buffer;
  mime: 'image/webp';
  w: number;
  h: number;
  bytes: number;
}

/**
 * Storage for studio images (contract §12.5). The real store is assets.ts (P1-STORAGE); the
 * in-memory fakes (orchestrator.fakes.ts) implement every method so feature tests run offline.
 */
export interface AssetStore {
  /**
   * Store a generated image under the project. Lossless is only for a server-composited WebP. `variants: false` skips
   * the display sizes (an image only ever read whole by the server: a handmade page's paper-free sibling).
   */
  saveGenerated(args: { userId: string; projectId: string; dataUrl: string; model?: string; lossless?: boolean; variants?: false }): Promise<AssetRef>;
  /** Store a user upload (image data URL) under the project. */
  saveUpload(args: { userId: string; projectId: string; dataUrl: string }): Promise<AssetRef>;
  /** Load a stored asset as a data URL (for references). Implementations cache. */
  loadDataUrl(path: string): Promise<string>;
  /**
   * Optional: resolve where these stored images live with one lookup before they are read one by one (a drawing's
   * references). Images already in memory need none. Throws NOT_AVAILABLE when a location can't be verified.
   */
  locate?(paths: string[]): Promise<void>;
  /**
   * Short-lived signed URLs for display. Missing/failed paths are omitted. v5: routes each
   * path to its bucket (storagePaths.bucketForPath); private paths sign with a 300 s TTL.
   */
  signUrls(paths: string[], opts?: { ttlSec?: number; scope?: { userId: string; projectId: string } }): Promise<Record<string, string>>;
  /** Draw a red outline on a copy of the image (Mark-up edits); box is normalized. */
  outlineRegion(dataUrl: string, box: { x: number; y: number; w: number; h: number }, shape?: 'ellipse'): Promise<string>;
  /** VIS-3 (Point and say): numbered circles for the pinned spots on a copy of the image (spots normalized). */
  outlineSpots?(dataUrl: string, spots: readonly { n: number; x: number; y: number; r: number }[]): Promise<string>;

  // ── v5 (contract §12.5) ──
  /** Magic-byte sniff + pixel limits + AVIF + min edge 128 → WebP (long edge 2048, or 3072 for a handmade book). */
  encodeUploadBuffer(buffer: Buffer, mime: string, opts?: { maxEdge?: number }): Promise<EncodedImage>;
  /** Store a reference photo in the PRIVATE bucket under u/<user>/p/<project>/ref/. */
  saveRef(args: { userId: string; projectId: string; encoded: EncodedImage }): Promise<RefAsset>;
  /** ≤ 768 px WebP data URL for the safety check and the director's eyes. */
  previewDataUrl(pathOrBuffer: string | Buffer, edge?: number): Promise<string>;
  measureRef(buffer: Buffer): Promise<{ dhash: string; quality?: RefQuality }>;
  /** 64-bit difference hash (16 hex); the single implementation for refs and safety. */
  dHash(buffer: Buffer): Promise<string>;
  cropRef(args: { userId: string; projectId: string; path: string; box?: Box; aspect?: '1:1' | '3:4' | '4:3' }): Promise<RefAsset>;
  /** Pad/crop a stored image to an aspect; returns a NEW asset with source 'derived'. */
  fitToAspect(args: { userId: string; projectId: string; path: string; aspect: AspectRatio; mode: 'pad' | 'crop' | 'auto' }): Promise<AssetRef>;
  /**
   * PUB-1: cut a part (box 0..1) of the owner's stored art into a NEW image in the comic's art lane (source 'derived',
   * never a reference): "From a picture in the book". Optional: stores without it answer that it isn't available.
   */
  cropArt?(args: { userId: string; projectId: string; path: string; box: Box }): Promise<AssetRef>;
  /**
   * PUB-2: copy one of the owner's stored images from comic `from` into comic `to` (Start issue 2): the same lane (ref
   * or img) under `to`, a new name, the same bytes, and every field of the asset kept (its source and safety verdict, so
   * an upload stays an upload). Library images are shared and come back unchanged. Refuses anything else (another
   * person's or comic's lane, tmp, q/, pub/). Optional: stores without it answer that it isn't available.
   */
  copyIntoComic?<T extends AssetRef>(asset: T, args: { userId: string; from: string; to: string }): Promise<T>;
  ensureVariants(asset: AssetRef): Promise<AssetVariant[]>;
  /** Move an object to the private quarantine lane (q/…); the original path stops resolving. */
  quarantine(path: string, reason: string): Promise<{ quarantinePath: string }>;
  remove(paths: string[]): Promise<void>;
  /** Server-side copy (any bucket → the public pub/ lane). */
  copyObject(srcPath: string, dstPath: string): Promise<void>;
  putObject(path: string, buffer: Buffer, contentType: string, cacheControl?: string): Promise<void>;
  /**
   * Table read (TR-1): store one recorded line (a WAV) in the PRIVATE bucket under u/<user>/p/<project>/audio/. Optional:
   * a store without it cannot keep a table read, and the run says so before any paid call.
   */
  saveAudio?(args: { userId: string; projectId: string; wav: Buffer }): Promise<{ path: string }>;
  /** Delete every object under a prefix (pub/<key>/ cleanup); returns the count removed. */
  removePrefix(prefix: string): Promise<number>;
  /**
   * Optional (P1-SAFETY): bring a quarantined object back — copy q/… from the private bucket to
   * `originalPath` in its own bucket and clear the quarantine hold. Resolves on success. Stores
   * without it make an appeal/moderator restore answer honestly that a human must finish it.
   */
  restoreQuarantined?(quarantinePath: string, originalPath: string): Promise<void>;
}

// ── Persistence ──────────────────────────────────────────────────────────────

export interface ProjectRowSummary {
  title: string;
  coverPath?: string;
  logline?: string;
}

export interface DocStore {
  /**
   * Owner-scoped load. Returns null when missing or not owned by userId. Opening an older comic also fills its missing
   * listing summary in the stored row; `fillListing: false` is for a read that must write nothing.
   */
  load(projectId: string, userId: string, opts?: { fillListing?: boolean }): Promise<ComicDoc | null>;
  /**
   * Whether this person's comic still has its row, without reading the comic. The app and the web delete a comic at the
   * database, so a session still in memory cannot answer this. Throws when the store cannot say. Optional: a store
   * without it is asked with `load`.
   */
  exists?(projectId: string, userId: string): Promise<boolean>;
  /** Create the projects row + comic_docs row. */
  create(args: { projectId: string; userId: string; doc: ComicDoc }): Promise<void>;
  /** Persist the doc (and mirror the listing summary onto the projects row). */
  save(args: { projectId: string; userId: string; doc: ComicDoc; summary: ProjectRowSummary; expectedRev?: number }): Promise<void>;
  /** Public (published) read; null unless the project is public and not force-private. */
  loadPublic(projectId: string): Promise<ComicDoc | null>;
  /** Legacy ComicState for "open in the new studio" import (owner only). */
  loadLegacyState(projectId: string, userId: string): Promise<{ name: string; state: Record<string, unknown> } | null>;
}

// ── Billing ──────────────────────────────────────────────────────────────────

export interface BillingReservation {
  /** `estimated`: costUsd is our own guess (a cancelled or timed-out call), not the provider's figure. */
  settle(args: { costUsd?: number; imageUnits?: number; promptTokens?: number; completionTokens?: number; estimated?: boolean }): Promise<{ billableUsd?: number }>;
  release(reason: string): Promise<void>;
}

export type BillingReserveResult =
  | { ok: true; reservation: BillingReservation }
  | { ok: false; code: 'BILLING_DENIED'; message: string };

export interface BillingHooks {
  reserve(args: {
    operation: string;
    provider: ImageRoute;
    model: string;
    stage: SpendKind;
    imageUnits?: number;
    resolution?: Resolution;
    /** Image calls: how many reference pictures are sent, so the hold covers them as the quote does. */
    references?: number;
    inputTokens?: number;
    outputTokens?: number;
    /** Text calls: every model the call may be served by (the route's fallback chain, primary first). The hold covers the dearest. */
    models?: string[];
    /** Text calls of one priced operation (a page plan, a style proposal, one language): rides on the ledger rows so
     *  the observed text rates can be derived from what was really paid (models/textRates.ts). */
    textOp?: TextOpTag;
  }): Promise<BillingReserveResult>;
}

// ── Session / context ────────────────────────────────────────────────────────

export type StudioEventListener = (event: StudioEvent) => void;

export interface StudioSessionApi {
  readonly projectId: string;
  readonly userId: string;
  /** Current committed doc (immutable snapshot). */
  get doc(): ComicDoc;
  /**
   * Apply ops atomically, bump rev, emit an `ops` event, schedule persistence. Returns the new doc.
   * `origin`/`label` ride on the ops event (undo labels, "saved by software" attribution).
   */
  /** VIS-2: `undo` makes the change the person's to undo (shared/comic/undo.ts undoOfCommit; sent only when exact). */
  commit(ops: DocOp[], opts?: { origin?: OpsOrigin; label?: string; undo?: true | { forward: DocOp[]; inverse: DocOp[]; note?: string } }): ComicDoc;
  emit(event: StudioEvent): void;
  subscribe(listener: StudioEventListener): () => void;
  /** Persist now (end of turn). */
  flush(): Promise<void>;
  /** Abort controller for the currently running turn/jobs. */
  readonly abort: AbortController;
  resetAbort(): AbortController;
  /**
   * VIS-1 USER-SET (server/src/comic/direct/userSet.ts): the Director turn now running (the person's words and focus),
   * so a Director commit keeps the picks on panels that turn did not name. Set when a turn starts.
   */
  directing?: UserSetTurn;
  /**
   * The pages the writer is writing right now (jobs.ts planPages sets and clears it; never on a plan of work's own row).
   * In memory only, so a restart clears it. While it is set, nothing priced for the old pages may be approved.
   */
  planning?: PlanningNow | null;
}

/** Which pages are being written, and since when (ms). */
export interface PlanningNow {
  pageIds: 'all' | string[];
  since: number;
}

export interface StudioContext {
  session: StudioSessionApi;
  userId: string;
  projectId: string;
  keys: StudioKeys;
  llm: LlmClient;
  images: ImageGenerator;
  assets: AssetStore;
  billing: BillingHooks;
  signal: AbortSignal;
  /** Emit signed URLs for newly created assets to the client. */
  publishUrls(paths: string[]): Promise<void>;
  /** Tracks background work started by this turn so the stream stays open until it settles. */
  track<T>(work: Promise<T>): Promise<T>;
  /** v5: what this user may do (resolveStudioCaps). Absent ⇒ DEFAULT_CAPS. */
  caps?: StudioCaps;
  /** v5: effectiveRating() resolved for this request (account ceiling applied). Absent ⇒ computed from the doc. */
  rating?: ContentRating;
  /**
   * W-M (models.md §2.3): this request's PriceBook, memoised per request (live OpenRouter prices + the user's observed
   * costs; never throws). Absent ⇒ jobs.ts priceBookFor builds one itself.
   */
  prices?: () => Promise<PriceBook>;
  /**
   * The balance check before spending (creditCheck.ts): reads the owner's own key balance. Absent ⇒ every own-key
   * balance is unknown and paid steps start as before (the allowance check needs only `caps.usage`).
   */
  credit?: CreditPort;
  /**
   * dr-chatlink: this person's CREATOR PREFERENCES block for the Director (shared/comic/creatorPrefs.ts), read once per
   * turn, time-boxed and fail-open (null). Absent (tests, other surfaces): no block.
   */
  creatorPrefs?: () => Promise<string | null>;
  /**
   * This request's hint from the client (simple-creation.md § Hint): its surface, how the words came in, what is on
   * screen, the account's voice preference. For this turn only: never stored, never logged. Absent ⇒ desktop, typed.
   */
  hint?: StudioHint;
}

/** How a paid step learns what the owner's OWN key has left (never anyone else's, never a platform key). */
export interface CreditPort {
  /**
   * The newest provider reading for exactly this owner and key, refreshed on the server when it is older than
   * `maxAgeMs` (default 15 minutes: a stricter age reads the provider again, as a check about to refuse a step does);
   * null when unknown or unsupported. Never throws.
   */
  ownKeyBalance(input: { ownerId: string; provider: 'openrouter'; key: string; maxAgeMs?: number }): Promise<ProviderBalanceReport | null>;
}
