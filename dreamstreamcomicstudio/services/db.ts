import { Project, GenerationArtifact, ComicPanel, Character, Item, Location, StyleVariant, ProjectReport, LearnProgress, ReaderState, UserProfile, UserPrivateProfile, AccountProfile, Comment, Follow, AppNotification, Review } from "../types";
import { buildProjectReport } from "./reporting";
import { getStoredSessionOwnerId, isStoredSession, supabase } from "./supabase";
import { isPrivatePath, sanitizeImagePath } from "../shared/comic/imagePaths";
import type { Session } from "@supabase/supabase-js";
import { ImageTransformPreset, sanitizeProjectForStorage } from "./projectStorage";
import { isMissingPrivateProfileTableError } from "./profilePrivate";
import { buildApiUrl } from "./clientConfig";
import { isStudioV4Project } from "./studioDeepLink";
import { isContentRating } from "../shared/comic/safety";
import { CARD_STATE, isCardState } from './projectCardState';
import { filterPublicListing, isPubliclyListed } from './publicListing';
import { canSee, DEVICE_OWNER, ownerTag } from './board/owner';

// --- Local Storage (IndexedDB) for Ephemeral Data (Tests, Learning, UI State) ---
const DB_NAME = "dreamstream_local_cache"; // Renamed to avoid confusion, though we can keep same name if we migrated data.
const DB_VERSION = 3;

const TEST_RUNS_STORE = "test_runs";
const TEST_IMAGES_STORE = "test_images";
const LEARN_PROGRESS_STORE = "learn_progress";
const READER_STATE_STORE = "reader_state";
const IMAGE_FETCH_METRIC_WINDOW = 200;
const imageFetchSamplesMs: number[] = [];
const IMAGE_URL_CACHE_TTL_MS = 15 * 60 * 1000;
const SIGNED_IMAGE_URL_TIMEOUT_MS = 8000;
const SIGNED_IMAGE_URL_MAX_ATTEMPTS = 2; // initial try + one retry on a transient failure
const SIGNED_IMAGE_URL_RETRY_DELAY_MS = 250;
/** Images asked for within this window share one request. */
const SIGNED_IMAGE_BATCH_WINDOW_MS = 10;
const SIGNED_IMAGE_BATCH_MAX = 100;
/** One request for a page of covers may be the one that wakes the backend, so it waits longer than a single image. */
const SIGNED_IMAGE_BATCH_TIMEOUT_MS = 20_000;
interface SignedImage { url: string; expiresAt: number }
const imageUrlCache = new Map<string, SignedImage>();
const pendingImageUrls = new Map<string, Promise<string | undefined>>();
const IMAGE_URL_CACHE_MAX = 1_024;
let imageOwner: string | null | undefined;
let imageOwnerVersion = 0;
let watchingImageOwner = false;

function changeImageOwner(next: string | null) {
  if (imageOwner === next) return;
  imageOwner = next;
  imageOwnerVersion++;
  imageUrlCache.clear();
  pendingImageUrls.clear();
}

function watchImageOwner() {
  if (watchingImageOwner || typeof window === 'undefined') return;
  watchingImageOwner = true;
  supabase.auth.onAuthStateChange?.((event, session) => {
    if (event === 'SIGNED_OUT') changeImageOwner(null);
    else if (!session || isStoredSession(session)) changeImageOwner(session?.user.id ?? null);
  });
}

// (Keeping IndexedDB logic for these specific stores)
const openDb = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(TEST_RUNS_STORE)) {
        const store = db.createObjectStore(TEST_RUNS_STORE, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(TEST_IMAGES_STORE)) {
        db.createObjectStore(TEST_IMAGES_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(LEARN_PROGRESS_STORE)) {
        db.createObjectStore(LEARN_PROGRESS_STORE, { keyPath: "moduleId" });
      }
      if (!db.objectStoreNames.contains(READER_STATE_STORE)) {
        db.createObjectStore(READER_STATE_STORE, { keyPath: "projectId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

const runTransaction = async <T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> => {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const request = fn(store);
    let result: T;
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error || request.error);
  });
};

const loadStoreAll = async <T>(storeName: string): Promise<T[]> => {
  return runTransaction<T[]>(storeName, "readonly", (store) => store.getAll());
};

// --- Helper Utils ---

const dataUrlToBlob = (dataUrl: string): Blob => {
  const [meta, base64] = dataUrl.split(",");
  const mimeMatch = meta.match(/data:(.*?);base64/);
  const mimeType = mimeMatch?.[1] || "image/png";
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
};

const parseDataUrl = (dataUrl: string) => {
  const [meta] = dataUrl.split(",");
  const mimeMatch = meta.match(/data:(.*?);base64/);
  return { mimeType: mimeMatch?.[1] || "image/png" };
};

const buildImagePathCandidates = (imagePath: string): string[] => {
  const trimmed = imagePath.trim();
  if (!trimmed) return [];
  const filename = trimmed.split('/').pop() || '';
  const candidates: string[] = [];
  if (!filename.includes('.')) {
    // Try the durable forms before the legacy tmp/ guesses. tmp/ is the ephemeral
    // lane and almost never where a referenced image actually lives, so probing it
    // first produced 400s for objects that don't exist and only delayed resolving
    // the real path.
    candidates.push(`${trimmed}.webp`, `${trimmed}.png`, `${trimmed}.jpg`, `${trimmed}.jpeg`, trimmed);
    const legacyMatch = trimmed.match(/^([0-9a-f-]{36})\/([^/]+)$/i);
    if (legacyMatch) {
      candidates.push(
        `u/${legacyMatch[1]}/tmp/${legacyMatch[2]}.webp`,
        `u/${legacyMatch[1]}/tmp/${legacyMatch[2]}.png`,
        `u/${legacyMatch[1]}/tmp/${legacyMatch[2]}.jpg`,
        `u/${legacyMatch[1]}/tmp/${legacyMatch[2]}.jpeg`
      );
    }
  } else {
    candidates.push(trimmed);
    const legacyMatch = trimmed.match(/^([0-9a-f-]{36})\/([^/]+)$/i);
    if (legacyMatch) {
      candidates.push(`u/${legacyMatch[1]}/tmp/${legacyMatch[2]}`);
    }
  }
  return Array.from(new Set(candidates));
};

const toTransformQuery = (transform?: ImageTransformPreset): string => {
  if (!transform) return '';
  const params = new URLSearchParams();
  if (typeof transform.width === 'number' && Number.isFinite(transform.width)) {
    params.set('w', String(Math.max(1, Math.floor(transform.width))));
  }
  if (typeof transform.height === 'number' && Number.isFinite(transform.height)) {
    params.set('h', String(Math.max(1, Math.floor(transform.height))));
  }
  if (typeof transform.quality === 'number' && Number.isFinite(transform.quality)) {
    params.set('q', String(Math.max(1, Math.floor(transform.quality))));
  }
  if (transform.format) {
    params.set('f', transform.format);
  }
  return params.toString();
};

type ImageSignResult = { signed?: SignedImage; denied?: boolean; retryable?: boolean };

const usableSignature = (url: unknown, ttl: unknown, started: number): ImageSignResult => {
  if (typeof url !== 'string' || !url.trim()) return {};
  // Older signers omit expiry. Hand that URL to this caller once without caching it.
  if (typeof ttl !== 'number' || !Number.isFinite(ttl)) return { signed: { url, expiresAt: 0 } };
  const lifeMs = ttl * 1000;
  if (lifeMs <= 0 || Date.now() >= started + lifeMs) return {};
  const usableMs = lifeMs - Math.min(30_000, lifeMs / 10);
  return { signed: { url, expiresAt: started + Math.min(IMAGE_URL_CACHE_TTL_MS, usableMs) } };
};

const failedSignature = (status: number): ImageSignResult => ({
  denied: status === 401 || status === 403,
  retryable: status >= 500 || status === 429 || status === 408
});

const signOneImage = async (imagePath: string, accessToken: string | undefined, transformQuery: string): Promise<ImageSignResult> => {
  const query = new URLSearchParams(transformQuery);
  query.set('path', imagePath);
  const started = Date.now();
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), SIGNED_IMAGE_URL_TIMEOUT_MS);
  try {
    const response = await fetch(buildApiUrl(`/api/system/image-url?${query.toString()}`), {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
      cache: 'no-store',
      signal: controller.signal
    });
    if (!response.ok) return failedSignature(response.status);
    const payload = await response.json().catch(() => null);
    return usableSignature(payload?.url, payload?.expiresIn, started);
  } catch {
    return { retryable: true };
  } finally {
    window.clearTimeout(timeout);
  }
};

// A page of comics asks for a dozen covers in the same moment. They go out as one request: the server then checks who
// is asking once, and reads each comic once. A single image keeps the plain GET.
type SignRequest = { path: string; transformQuery: string; settle: (result: ImageSignResult) => void };
const signQueues = new Map<string, { accessToken: string | undefined; items: SignRequest[]; timer: number }>();
/** The API is older than the batch route: every image goes on its own until the page is loaded again. */
let batchSigningMissing = false;

const signManyImages = async (items: SignRequest[], accessToken: string | undefined): Promise<ImageSignResult[] | null> => {
  const started = Date.now();
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), SIGNED_IMAGE_BATCH_TIMEOUT_MS);
  try {
    const response = await fetch(buildApiUrl('/api/system/image-urls'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
      body: JSON.stringify({
        items: items.map(({ path, transformQuery }) => {
          const size = new URLSearchParams(transformQuery);
          const number = (key: string) => (size.has(key) ? Number(size.get(key)) : undefined);
          return { path, width: number('w'), height: number('h'), quality: number('q'), format: size.get('f') ?? undefined };
        })
      }),
      cache: 'no-store',
      signal: controller.signal
    });
    if (response.status === 404 || response.status === 405) return null;
    if (!response.ok) return items.map(() => failedSignature(response.status));
    const payload = await response.json().catch(() => null);
    const results: unknown[] = Array.isArray(payload?.results) ? payload.results : [];
    if (results.length !== items.length) return null;
    return results.map((entry) => {
      const result = (entry ?? {}) as { url?: unknown; expiresIn?: unknown; error?: unknown };
      if (result.error) return { denied: result.error === 'forbidden', retryable: result.error === 'unavailable' };
      return usableSignature(result.url, result.expiresIn, started);
    });
  } catch {
    return items.map(() => ({ retryable: true }));
  } finally {
    window.clearTimeout(timeout);
  }
};

const flushSignQueue = async (key: string) => {
  const queue = signQueues.get(key);
  if (!queue) return;
  signQueues.delete(key);
  window.clearTimeout(queue.timer);
  const { items, accessToken } = queue;
  const signed = items.length > 1 && !batchSigningMissing ? await signManyImages(items, accessToken) : null;
  if (signed) {
    items.forEach((item, i) => item.settle(signed[i]));
    return;
  }
  if (items.length > 1) batchSigningMissing = true;
  for (const item of items) void signOneImage(item.path, accessToken, item.transformQuery).then(item.settle);
};

const signImage = (path: string, accessToken: string | undefined, version: number, transformQuery: string): Promise<ImageSignResult> =>
  new Promise((settle) => {
    // One queue per session and token: a batch never carries one account's images with another's authorization.
    const key = `${version}|${accessToken ?? ''}`;
    const queue = signQueues.get(key) ?? { accessToken, items: [], timer: window.setTimeout(() => void flushSignQueue(key), SIGNED_IMAGE_BATCH_WINDOW_MS) };
    signQueues.set(key, queue);
    queue.items.push({ path, transformQuery, settle });
    if (queue.items.length >= SIGNED_IMAGE_BATCH_MAX) void flushSignQueue(key);
  });

const fetchSignedImageUrlFromApi = async (
  imagePath: string, accessToken: string | undefined, version: number, transformQuery: string
): Promise<ImageSignResult> => {
  if (typeof window === 'undefined') return {};
  for (let n = 0; n < SIGNED_IMAGE_URL_MAX_ATTEMPTS; n++) {
    if (version !== imageOwnerVersion) return {};
    const result = await signImage(imagePath, accessToken, version, transformQuery);
    if (!result.retryable || n === SIGNED_IMAGE_URL_MAX_ATTEMPTS - 1) return result;
    await new Promise(resolve => window.setTimeout(resolve, SIGNED_IMAGE_URL_RETRY_DELAY_MS));
  }
  return {};
};


type ProjectRow = {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  published_at?: string | null;
  cover_image_url?: string;
  state: Project['state'];
  is_public?: boolean;
  user_id?: string;
  likes?: number;
  views?: number;
  likes_count?: number;
  views_count?: number;
  /** projects.content_rating: the publish gate's rating (server-set); anything but G / PG / PG-13 is ignored. */
  content_rating?: unknown;
  profiles?: { username?: string } | null;
};

type CommentRow = {
  id: string;
  project_id: string;
  user_id: string;
  text: string;
  created_at: string;
  updated_at?: string;
  user?: { username?: string; avatar_url?: string } | null;
};

type ProjectWithStats = Project & { userId?: string; likes?: number; views?: number };
type ProfilePreview = { username?: string; avatar_url?: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const normalizeTimestamp = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return numeric;
    const parsed = new Date(value).getTime();
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
};

const fallbackUsernameFromId = (userId?: string): string => {
  if (!userId) return 'Unknown creator';
  return `user-${userId.slice(0, 8)}`;
};

const readPublishedAtFromState = (state: Project['state']): number | undefined => {
  if (!isRecord(state)) return undefined;
  return normalizeTimestamp(state.publishedAt);
};

const resolvePublishedAt = (row: ProjectRow): number | undefined =>
  normalizeTimestamp(row.published_at)
  ?? readPublishedAtFromState(row.state)
  ?? (row.is_public ? normalizeTimestamp(row.created_at) : undefined);

const fetchProfileMapByIds = async (userIds: Array<string | undefined>): Promise<Map<string, ProfilePreview>> => {
  const ids = Array.from(
    new Set(
      userIds
        .filter((userId): userId is string => typeof userId === 'string' && userId.trim().length > 0)
    )
  );

  if (ids.length === 0) return new Map();

  const { data, error } = await supabase
    .from('profiles')
    .select('id, username, avatar_url')
    .in('id', ids);

  if (error) {
    console.warn('Failed to load profile usernames for user IDs.', error);
    return new Map();
  }

  const map = new Map<string, ProfilePreview>();
  for (const row of data || []) {
    if (!isRecord(row) || typeof row.id !== 'string') continue;
    const username = typeof row.username === 'string' && row.username.trim()
      ? row.username.trim()
      : undefined;
    const avatar_url = typeof row.avatar_url === 'string' && row.avatar_url.trim()
      ? row.avatar_url.trim()
      : undefined;
    map.set(row.id, { username, avatar_url });
  }
  return map;
};

const isProjectRow = (value: unknown): value is ProjectRow => {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.created_at === 'string' &&
    typeof value.updated_at === 'string' &&
    'state' in value
  );
};

const mapProjectRow = (row: ProjectRow, profileMap?: Map<string, ProfilePreview>): Project => {
  const profile = row.user_id ? profileMap?.get(row.user_id) : undefined;
  const authorName = row.profiles?.username || profile?.username || fallbackUsernameFromId(row.user_id);
  return {
    id: row.id,
    name: row.name,
    createdAt: new Date(row.created_at).getTime(),
    updatedAt: new Date(row.updated_at).getTime(),
    coverImage: row.cover_image_url,
    state: row.state,
    isPublic: row.is_public,
    userId: row.user_id,
    authorName,
    publishedAt: resolvePublishedAt(row),
    likesCount: row.likes_count ?? row.likes ?? 0,
    viewsCount: row.views_count ?? row.views ?? 0,
    // Validated here so no listing ever renders a rating word the gate never assigned; the cards
    // (PublicGallery / PublicProfile) honour it only beside the row's server-mirrored share slug.
    ...(isContentRating(row.content_rating) ? { contentRating: row.content_rating } : {})
  };
};

const isCommentRow = (value: unknown): value is CommentRow => {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.project_id === 'string' &&
    typeof value.user_id === 'string' &&
    typeof value.text === 'string' &&
    typeof value.created_at === 'string'
  );
};

const mapCommentRow = (row: CommentRow, profileMap?: Map<string, ProfilePreview>): Comment => {
  const profile = row.user ?? (row.user_id ? profileMap?.get(row.user_id) : undefined);
  return {
    id: row.id,
    project_id: row.project_id,
    user_id: row.user_id,
    text: row.text,
    created_at: row.created_at,
    updated_at: row.updated_at,
    user: {
      username: profile?.username || fallbackUsernameFromId(row.user_id),
      avatar_url: profile?.avatar_url
    }
  };
};


// --- CLOUD STORAGE (Supabase) for Projects, Images, Artifacts ---

// 1. Projects
// --- Local Storage Key ---
const LOCAL_PROJECT_LIKES_KEY = 'dreamstream_project_likes';
const LOCAL_NOTIFICATIONS_KEY = 'dreamstream_local_notifications';
let projectLikesTableUnavailable = false;

const getLocalProjectLikeKey = (userId?: string) => `${LOCAL_PROJECT_LIKES_KEY}:${userId || 'anon'}`;

const getLocalLikedProjects = (userId?: string): Set<string> => {
  try {
    const raw = localStorage.getItem(getLocalProjectLikeKey(userId));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id) => typeof id === 'string'));
  } catch {
    return new Set();
  }
};

const setLocalLikedProjects = (likes: Set<string>, userId?: string) => {
  try {
    localStorage.setItem(getLocalProjectLikeKey(userId), JSON.stringify(Array.from(likes)));
  } catch {
    // ignore
  }
};

const getLocalNotificationsRaw = (): AppNotification[] => {
  try {
    const raw = localStorage.getItem(LOCAL_NOTIFICATIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRecord).map((item) => ({
      id: String(item.id || crypto.randomUUID()),
      user_id: String(item.user_id || ''),
      actor_id: item.actor_id ? String(item.actor_id) : undefined,
      type: (
        item.type === 'generation'
          ? 'generation'
          : item.type === 'follow'
            ? 'follow'
            : item.type === 'comment'
              ? 'comment'
              : item.type === 'system'
                ? 'system'
                : 'like'
      ),
      entity_id: item.entity_id ? String(item.entity_id) : undefined,
      is_read: Boolean(item.is_read),
      created_at: typeof item.created_at === 'string' ? item.created_at : new Date().toISOString(),
      title: typeof item.title === 'string' ? item.title : undefined,
      message: typeof item.message === 'string' ? item.message : undefined,
      actor: isRecord(item.actor) ? {
        username: typeof item.actor.username === 'string' ? item.actor.username : 'System',
        avatar_url: typeof item.actor.avatar_url === 'string' ? item.actor.avatar_url : undefined
      } : undefined
    }));
  } catch {
    return [];
  }
};

const setLocalNotificationsRaw = (items: AppNotification[]) => {
  try {
    localStorage.setItem(LOCAL_NOTIFICATIONS_KEY, JSON.stringify(items));
  } catch {
    // ignore
  }
};

const isProjectLikesMissingError = (error: unknown): boolean => {
  if (!isRecord(error)) return false;
  const message = typeof error.message === 'string' ? error.message.toLowerCase() : '';
  const details = typeof error.details === 'string' ? error.details.toLowerCase() : '';
  const code = typeof error.code === 'string' ? error.code.toLowerCase() : '';
  return (
    message.includes('project_likes') ||
    details.includes('project_likes') ||
    code === '42p01' ||
    message.includes('relation') && message.includes('does not exist')
  );
};

// Throttle the project_state_bytes metric so it doesn't spam the console on every save (saves
// fire on every generation tick). Only log the first time, or when the size changes meaningfully.
const lastStateBytesLogged = new Map<string, number>();

// --- Library cards (EGRESS-DB E1) ---
// The library list reads a CARD per comic: the row's columns plus the few state keys the dashboard,
// the cover hydration, the deep-link routing and the assistant summaries read. Never `versions` (the
// classic editor's snapshots, ~70% of all state bytes) or `pageStudio.style` (an inline image). The
// full state loads only when a comic is opened, duplicated or changed (loadProjectState).
export const PROJECT_CARD_STATE_KEYS = ['studioVersion', 'studioPages', 'studioRendered', 'pipelineMode', 'shareSlug',
  'publicCover', 'publishedAt', 'isFeatured', 'step', 'overview', 'generationStatus', 'comments', 'coverImageId',
  'coverImageUrl', 'coverFit', 'coverTone', 'coverTemplateImageId', 'panels', 'styleVariants', 'scenes', 'script', 'layoutType', 'textLayout',
  'styleCategory', 'styleAspectRatio', 'imageResolution', 'pricingConfig', 'characters', 'items', 'locations',
  // dr-chatlink: a private v4 row's status for Chat (shared/comic/chatLink.ts): stage counts and keys only, a few dozen bytes.
  'studioStatus'] as const;
const PROJECT_CARD_STATE_SELECT = [
  ...PROJECT_CARD_STATE_KEYS.map((k) => `${k}:state->${k}`),
  'pageStudioPages:state->pageStudio->pages,pageStudioActivePageId:state->pageStudio->activePageId'
].join(',');
export const PROJECT_CARD_SELECT = [
  'id,user_id,name,cover_image_url,is_public,is_forced_private,content_rating,likes_count,views_count,created_at,updated_at',
  PROJECT_CARD_STATE_SELECT
].join(',');
/** The same card on a database without the moderation, rating and counter columns (error 42703). */
const PROJECT_CARD_SELECT_LEGACY = ['id,user_id,name,cover_image_url,is_public,created_at,updated_at', PROJECT_CARD_STATE_SELECT].join(',');

const CARD_ARRAY_KEYS: ReadonlySet<string> = new Set(['panels', 'styleVariants', 'scenes', 'characters', 'items', 'locations', 'comments']);

// The card marker (CARD_STATE, isCardState) lives in services/projectCardState.ts; re-exported here.
export { CARD_STATE, isCardState };

/** The state a card row stands for: its projected keys, arrays defaulted to [] and the script to ''. */
export const projectCardStateOf = (row: Record<string, unknown>): Project['state'] => {
  const state: Record<string | symbol, unknown> = { [CARD_STATE]: true };
  for (const key of PROJECT_CARD_STATE_KEYS) {
    const value = row[key];
    if (CARD_ARRAY_KEYS.has(key)) state[key] = Array.isArray(value) ? value : [];
    else if (key === 'script') state[key] = typeof value === 'string' ? value : '';
    else if (value !== null && value !== undefined) state[key] = value;
  }
  const pages = row.pageStudioPages;
  const activePageId = row.pageStudioActivePageId;
  if (Array.isArray(pages) || typeof activePageId === 'string') {
    state.pageStudio = { pages: Array.isArray(pages) ? pages : [], ...(typeof activePageId === 'string' ? { activePageId } : {}) };
  }
  return state as unknown as Project['state'];
};

const isProjectCardRow = (value: unknown): value is Record<string, unknown> & Omit<ProjectRow, 'state'> =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.name === 'string' &&
  typeof value.created_at === 'string' &&
  typeof value.updated_at === 'string';

const isUndefinedColumnError = (error: unknown): boolean => isRecord(error) && String(error.code ?? '') === '42703';

// --- Public gallery and profile cards (EGRESS-DB E3) ---
// What a public card reads: the row's columns plus the state keys behind the share link, the published
// cover, the rating badge and the cover fallbacks (shareSlugOf, publicCoverUrl, gateRatingOf,
// coverCandidates, hydratePreview). Never the whole state: a public classic comic's `versions` alone are
// ~0.7 MB, and every gallery view shipped every public comic's.
// Cards never carry an owner id: a profile grid knows whose comics it lists (getPublicProjectsByUser), and a like
// looks up its one owner (toggleProjectLike).
export const GALLERY_CARD_STATE_KEYS = ['studioVersion', 'shareSlug', 'publicCover', 'publishedAt', 'coverImageId', 'coverImageUrl', 'panels', 'styleVariants', 'setKind', 'releaseAt'] as const;
export const GALLERY_CARD_SELECT = [
  'id,name,created_at,updated_at,cover_image_url,is_public,is_forced_private,likes_count,views_count,content_rating',
  ...GALLERY_CARD_STATE_KEYS.map((k) => `${k}:state->${k}`)
].join(',');
/** The gallery shows at most this many comics per view. */
export const GALLERY_PAGE_SIZE = 48;

/** The state a public card row stands for (arrays default to []). */
export const galleryCardStateOf = (row: Record<string, unknown>): Project['state'] => {
  const state: Record<string, unknown> = {};
  for (const key of GALLERY_CARD_STATE_KEYS) {
    const value = row[key];
    if (key === 'panels' || key === 'styleVariants') state[key] = Array.isArray(value) ? value : [];
    else if (value !== null && value !== undefined) state[key] = value;
  }
  return state as unknown as Project['state'];
};

/**
 * Ids whose in-memory project is a card (a state subset), or a full copy older than the row: saveProject refuses
 * them. The save guard is keyed by the id, not by the state object, so a state rebuilt from a card (a spread, an
 * update) is still refused. The project manager (hooks/useProjectManager.ts) owns the flags: it sets and clears
 * them in the same synchronous step as the in-memory change they describe, so no update can land in between.
 */
const cardOnlyIds = new Set<string>();
export const isCardOnly = (id: string): boolean => cardOnlyIds.has(id);
export const markCardOnly = (id: string): void => {
  cardOnlyIds.add(id);
};
export const markStateLoaded = (id: string): void => {
  cardOnlyIds.delete(id);
};

/** saveProject refused a project whose in-memory state is only its library card (or was built from one). */
export class CardSaveRefusedError extends Error {
  code = 'CARD_ONLY' as const;
  projectId: string;
  constructor(projectId: string) {
    super(`Refused to save comic ${projectId}: only its library card is loaded, not its full state.`);
    this.name = 'CardSaveRefusedError';
    this.projectId = projectId;
  }
}

// 1. Projects
export const saveProject = async (
  project: Project,
  editing?: { ownerId: string; revision?: string }
): Promise<string | undefined> => {
  // Before any await: a card must never be upserted over the full row. A save that passed this check
  // carries a full state, whatever a library reload flags while it is in flight.
  if (cardOnlyIds.has(project.id) || isCardState(project.state)) throw new CardSaveRefusedError(project.id);
  const { data: { user } } = await supabase.auth.getUser();

  if (editing && user?.id !== editing.ownerId) throw new Error('Sign back in to the account that owns this comic.');
  if (!user) {
    // Auth-first mode: do not persist projects without a signed-in user.
    return;
  }

  const sanitized = sanitizeProjectForStorage(project);
  const { id, name, coverImage, state, createdAt, updatedAt, isPublic, publishedAt } = sanitized;
  // Comic Studio (v4) visibility is server-owned (published from the studio Share sheet; the
  // database guard refuses client is_public changes on v4 rows), so a v4 upsert never carries
  // is_public — an omitted column is left untouched on conflict — and never stamps publishedAt.
  // A classic comic is never made public (it has no publish check or rating; the database refuses
  // it too, classic_publish_gate_2026_11.sql): its save carries is_public only as false (a new
  // comic, Make private), so an older public comic's save leaves the stored value as it is.
  // Nor is a publish date made up on a save: an older public row keeps the one it has (resolvePublishedAt falls back
  // to created_at when it reads a public row without one).
  const isStudioComic = isStudioV4Project(project) || isStudioV4Project({ state });
  const effectivePublishedAt = normalizeTimestamp(publishedAt) ?? readPublishedAtFromState(state);
  const stateWithPublishMeta = effectivePublishedAt ? { ...state, publishedAt: effectivePublishedAt } : state;
  const stateBytes = new Blob([JSON.stringify(stateWithPublishMeta)]).size;
  const prevBytes = lastStateBytesLogged.get(id);
  if (prevBytes === undefined || Math.abs(stateBytes - prevBytes) >= 4096) {
    lastStateBytesLogged.set(id, stateBytes);
    // Dev-only: this fired on every save in production and drowned the console.
    if (import.meta.env.DEV) console.info("[METRICS] project_state_bytes", { projectId: id, bytes: stateBytes });
  }

  // Preserve the database's original microseconds in the comparison. Advancing
  // even during a rapid pair of edits prevents two writers claiming the same revision.
  const expected = !isStudioComic ? editing?.revision : undefined;
  const revision = new Date(Math.max(updatedAt, expected ? Date.parse(expected) + 1 : updatedAt)).toISOString();
  const row = {
    id,
    user_id: user.id,
    name,
    cover_image_url: coverImage,
    ...(isStudioComic || isPublic ? {} : { is_public: false }),
    state: stateWithPublishMeta, // JSONB
    updated_at: revision,
    created_at: new Date(createdAt).toISOString()
  };
  if (expected) {
    const { error, count } = await supabase.from('projects').update(row, { count: 'exact' })
      .eq('id', id).eq('user_id', user.id).eq('updated_at', expected);
    if (error) throw error;
    if (count !== 1) throw Object.assign(new Error('The saved comic changed on another device.'), { code: 'PROJECT_SAVE_CONFLICT' });
    return revision;
  }
  const { error } = await supabase.from('projects').upsert(row);
  if (error) throw error;
  return revision;
};

export const deleteProject = async (projectId: string): Promise<void> => {
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    // Auth-first mode: nothing to delete while signed out.
    return;
  }

  const { error } = await supabase
    .from('projects')
    .delete()
    .eq('id', projectId)
    .eq('user_id', user.id);
  if (error) throw error;
};

/**
 * The signed-in user's library as cards (see PROJECT_CARD_SELECT). It flags nothing: the caller that keeps the
 * cards in memory marks them card-only (markCardOnly) in the same step as it holds them.
 */
export const loadProjectCards = async (): Promise<Project[]> => {
  // The session this browser holds says whose list to ask for (the row rules decide what comes back), so the list
  // needs no trip to the auth server first. A session that could not be renewed is a failed read, never "no comics".
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  const ownerId = session?.user?.id;
  // Auth-first mode: dashboard data is user-owned and stored in Supabase.
  if (!ownerId) return [];

  const selectCards = (columns: string) => supabase
    .from('projects')
    .select(columns)
    .eq('user_id', ownerId)
    .order('updated_at', { ascending: false });
  const readCards = async () => {
    const first = await selectCards(PROJECT_CARD_SELECT);
    return first.error && isUndefinedColumnError(first.error) ? selectCards(PROJECT_CARD_SELECT_LEGACY) : first;
  };

  // Every card is the owner's own, so their name is asked for beside the list, not after it.
  const [{ data, error }, profileMap] = await Promise.all([readCards(), fetchProfileMapByIds([ownerId])]);
  if (error) throw error;

  const rows = ((data || []) as unknown[]).filter(isProjectCardRow);
  return rows.map((row) => mapProjectRow({ ...row, state: projectCardStateOf(row) } as ProjectRow, profileMap));
};

/** The library as cards (no full state, no card-only flag): see loadProjectCards. */
export const loadProjects = (): Promise<Project[]> => loadProjectCards();

export const reloadProjects = async (): Promise<Project[]> => {
  return loadProjects();
};

/**
 * One comic's full state (the only read that ships `versions`): for opening, duplicating, changing or
 * generating a comic listed as a card. It does not clear the card-only flag: the caller does, in the same step as
 * it puts the state in memory (markStateLoaded).
 */
export const loadProjectState = async (projectId: string): Promise<{ state: Project['state']; updatedAt: number; revision: string }> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Sign in to open this comic.');

  const { data, error } = await supabase
    .from('projects')
    .select('state,updated_at')
    .eq('id', projectId)
    .eq('user_id', user.id)
    .single();

  if (error) throw error;
  if (!isRecord(data) || !isRecord(data.state) || typeof data.updated_at !== 'string') {
    throw new Error('This comic could not be loaded.');
  }
  return { state: data.state as unknown as Project['state'], updatedAt: new Date(data.updated_at).getTime(), revision: data.updated_at };
};

// A public read signs what the reader shows: the cover, each panel's current art and each Page Studio page's current
// art (stored as ids; saving strips their URLs). A panel's older renders (imageIdHistory) and a page's base image are
// never shown there, and signing them too multiplied the requests the reader waited on before it could open (and a
// signed-out reader is not allowed them).
const hydratePublicProjectForRead = async (project: Project): Promise<Project> => {
  const pageStudio = project.state.pageStudio;
  const [coverImageUrl, panels, pages] = await Promise.all([
    project.state.coverImageId
      ? getImageUrl(project.state.coverImageId)
      : Promise.resolve(project.state.coverImageUrl),
    Promise.all(project.state.panels.map(async (panel) => {
      const imageUrl = panel.imageId ? await getImageUrl(panel.imageId) : panel.imageUrl;
      return { ...panel, imageUrl };
    })),
    Promise.all((pageStudio?.pages ?? []).map(async (page) => {
      const imageUrl = page.imageId ? await getImageUrl(page.imageId) : page.imageUrl;
      return { ...page, imageUrl };
    }))
  ]);

  return {
    ...project,
    state: {
      ...project.state,
      coverImageUrl,
      panels,
      ...(pageStudio ? { pageStudio: { ...pageStudio, pages } } : {})
    }
  };
};

/**
 * What a public read by id asks for: what the reader shows and nothing else. Never `*`: the row also carries
 * moderation bookkeeping (is_forced_private, forced_private_*, republish_*), which never reaches a reader.
 */
export const PUBLIC_PROJECT_SELECT = 'id,user_id,name,cover_image_url,is_public,content_rating,likes_count,views_count,created_at,updated_at,state';
/** The same on a database without the rating and counter columns (error 42703). */
const PUBLIC_PROJECT_SELECT_LEGACY = 'id,user_id,name,cover_image_url,is_public,created_at,updated_at,state';

export const getPublicProject = async (projectId: string): Promise<Project | null> => {
  const readPublic = (columns: string) => supabase
    .from('projects')
    .select(columns)
    .eq('id', projectId)
    .eq('is_public', true) // Security check
    .single();

  let { data, error } = await readPublic(PUBLIC_PROJECT_SELECT);
  if (error && isUndefinedColumnError(error)) ({ data, error } = await readPublic(PUBLIC_PROJECT_SELECT_LEGACY));
  if (error || !data) return null;

  if (!isProjectRow(data)) return null;
  const profileMap = await fetchProfileMapByIds([data.user_id]);
  return hydratePublicProjectForRead(mapProjectRow(data, profileMap));
};

export type PlanTier = 'free' | 'creator' | 'pro' | 'studio' | 'custom' | 'admin';

export interface UsageLimits {
  images_generated_count: number;
  max_images_allowed: number;
  has_byok: boolean;
  is_premium: boolean; // Computed or legacy
  plan_tier: PlanTier;
  available_ct?: number;
  daily_remaining_ct?: number;
  daily_guardrail_ct?: number;
}

export const getUsageLimits = async (): Promise<UsageLimits | null> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const fallback: UsageLimits = {
    images_generated_count: 0,
    max_images_allowed: 30,
    has_byok: false,
    is_premium: false,
    plan_tier: 'free',
    available_ct: 0,
    daily_remaining_ct: 0,
    daily_guardrail_ct: 0
  };

  const { data: walletData } = await supabase
    .from('token_wallets')
    .select('plan_tier, included_monthly_ct, used_monthly_ct, purchased_ct, reserved_ct, daily_guardrail_ct, used_daily_ct')
    .eq('user_id', user.id)
    .maybeSingle();

  if (walletData) {
    const rawTier = typeof walletData.plan_tier === 'string' ? walletData.plan_tier.toLowerCase() : 'free';
    const plan_tier: PlanTier =
      rawTier === 'creator' || rawTier === 'pro' || rawTier === 'studio' || rawTier === 'custom' || rawTier === 'admin'
        ? rawTier
        : 'free';
    const included = typeof walletData.included_monthly_ct === 'number' ? walletData.included_monthly_ct : 0;
    const used = typeof walletData.used_monthly_ct === 'number' ? walletData.used_monthly_ct : 0;
    const purchased = typeof walletData.purchased_ct === 'number' ? walletData.purchased_ct : 0;
    const reserved = typeof walletData.reserved_ct === 'number' ? walletData.reserved_ct : 0;
    const dailyGuardrail = typeof walletData.daily_guardrail_ct === 'number' ? walletData.daily_guardrail_ct : 0;
    const dailyUsed = typeof walletData.used_daily_ct === 'number' ? walletData.used_daily_ct : 0;

    return {
      images_generated_count: 0,
      max_images_allowed: 30,
      has_byok: false,
      is_premium: plan_tier === 'pro' || plan_tier === 'studio' || plan_tier === 'admin',
      plan_tier,
      available_ct: Math.max(0, included - used + purchased - reserved),
      daily_guardrail_ct: Math.max(0, dailyGuardrail),
      daily_remaining_ct: Math.max(0, dailyGuardrail - dailyUsed)
    };
  }

  const { data, error } = await supabase
    .from('usage_limits')
    .select('images_generated_count, max_images_allowed, has_byok, is_premium, plan_tier')
    .eq('user_id', user.id)
    .maybeSingle();

  if (error || !data) return fallback;

  const rawTier = typeof data.plan_tier === 'string' ? data.plan_tier.toLowerCase() : 'free';
  const plan_tier: PlanTier =
    rawTier === 'creator' || rawTier === 'pro' || rawTier === 'studio' || rawTier === 'custom' || rawTier === 'admin'
      ? rawTier
      : (data.is_premium ? 'pro' : 'free');

  return {
    images_generated_count: typeof data.images_generated_count === 'number' ? data.images_generated_count : 0,
    max_images_allowed: typeof data.max_images_allowed === 'number' ? data.max_images_allowed : 30,
    has_byok: data.has_byok === true,
    is_premium: data.is_premium === true,
    plan_tier
  };
};

export const generateCoupon = async (): Promise<string | null> => {
  console.warn('[db] generateCoupon is deprecated. Use /api/billing/admin/coupons.');
  return null;
};

export const redeemCoupon = async (code: string): Promise<{ success: boolean; message: string }> => {
  console.warn('[db] redeemCoupon via direct RPC is deprecated. Use /api/billing/coupons/redeem.', code);
  return { success: false, message: 'Legacy coupon redemption is disabled.' };
};

export const loadCoupons = async (): Promise<any[]> => {
  console.warn('[db] loadCoupons is deprecated. Use /api/billing/admin/coupons.');
  return [];
};

export const incrementViewCount = async (projectId: string) => {
  await supabase.rpc('increment_project_view', { p_id: projectId });
};

export const incrementLikeCount = async (projectId: string) => {
  await supabase.rpc('increment_project_like', { p_id: projectId });
};

const decrementLikeCount = async (projectId: string) => {
  await supabase.rpc('decrement_project_like', { p_id: projectId });
};

export const getProjectLikeMap = async (projectIds: string[], expectedOwner?: string): Promise<Record<string, boolean>> => {
  if (!projectIds.length) return {};
  const { data: { user } } = await supabase.auth.getUser();
  const emptyMap = projectIds.reduce<Record<string, boolean>>((acc, projectId) => {
    acc[projectId] = false;
    return acc;
  }, {});
  const fallbackSet = getLocalLikedProjects(user?.id);
  const fallbackMap = projectIds.reduce<Record<string, boolean>>((acc, projectId) => {
    acc[projectId] = fallbackSet.has(projectId);
    return acc;
  }, {});

  if (!user || (expectedOwner && expectedOwner !== user.id)) return emptyMap;
  if (projectLikesTableUnavailable) return fallbackMap;

  const { data, error } = await supabase
    .from('project_likes')
    .select('project_id')
    .eq('user_id', user.id)
    .in('project_id', projectIds);

  if (error) {
    if (isProjectLikesMissingError(error)) {
      projectLikesTableUnavailable = true;
    }
    return fallbackMap;
  }

  const likedSet = new Set(
    (data || [])
      .filter(isRecord)
      .map((row) => row.project_id)
      .filter((id): id is string => typeof id === 'string')
  );

  return projectIds.reduce<Record<string, boolean>>((acc, projectId) => {
    acc[projectId] = likedSet.has(projectId);
    return acc;
  }, {});
};

/**
 * Tell a comic's owner about a new like. A Library card carries no owner id (GALLERY_CARD_SELECT), so without one this
 * reads the owner of this one comic, for the signed-in liker only, after the like was made. Best effort and never
 * awaited by the like: a failed lookup or insert never undoes the like, and the heart settles without waiting for it.
 * Between two people of whom one has blocked the other the database keeps no such row (comic_creator_blocks.sql), and
 * answers this insert as usual: the liker's page is not told of a block, so there is nothing to check here.
 */
const notifyLikeOwner = async (projectId: string, likerId: string, ownerUserId?: string): Promise<void> => {
  try {
    let owner = ownerUserId;
    if (!owner) {
      const { data } = await supabase.from('projects').select('user_id').eq('id', projectId).maybeSingle();
      owner = isRecord(data) && typeof data.user_id === 'string' ? data.user_id : undefined;
    }
    if (owner && owner !== likerId) await createNotification(owner, likerId, 'like', projectId);
  } catch {
    /* The like stands without its notification. */
  }
};

export const toggleProjectLike = async (projectId: string, ownerUserId?: string, expectedOwner?: string): Promise<{ liked: boolean; persisted: boolean }> => {
  const { data: { user } } = await supabase.auth.getUser();

  if (expectedOwner && user?.id !== expectedOwner) throw new Error('Account changed.');
  if (!user) {
    return { liked: false, persisted: false };
  }

  const localLikes = getLocalLikedProjects(user.id);
  if (projectLikesTableUnavailable) {
    if (localLikes.has(projectId)) {
      localLikes.delete(projectId);
      setLocalLikedProjects(localLikes, user.id);
      await decrementLikeCount(projectId).catch(() => null);
      return { liked: false, persisted: false };
    }
    localLikes.add(projectId);
    setLocalLikedProjects(localLikes, user.id);
    await incrementLikeCount(projectId).catch(() => null);
    void notifyLikeOwner(projectId, user.id, ownerUserId);
    return { liked: true, persisted: false };
  }
  const { data: existing, error: selectError } = await supabase
    .from('project_likes')
    .select('id')
    .eq('project_id', projectId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (selectError) {
    if (isProjectLikesMissingError(selectError)) {
      projectLikesTableUnavailable = true;
    }
    if (localLikes.has(projectId)) {
      localLikes.delete(projectId);
      setLocalLikedProjects(localLikes, user.id);
      await decrementLikeCount(projectId).catch(() => null);
      return { liked: false, persisted: false };
    }
    localLikes.add(projectId);
    setLocalLikedProjects(localLikes, user.id);
    await incrementLikeCount(projectId).catch(() => null);
    void notifyLikeOwner(projectId, user.id, ownerUserId);
    return { liked: true, persisted: false };
  }

  if (existing?.id) {
    const { error } = await supabase
      .from('project_likes')
      .delete()
      .eq('project_id', projectId)
      .eq('user_id', user.id);

    if (error) {
      return { liked: true, persisted: true };
    }

    localLikes.delete(projectId);
    setLocalLikedProjects(localLikes, user.id);
    await decrementLikeCount(projectId).catch(() => null);
    return { liked: false, persisted: true };
  }

  const { error } = await supabase
    .from('project_likes')
    .insert({ project_id: projectId, user_id: user.id });

  if (error) {
    if (localLikes.has(projectId)) {
      return { liked: true, persisted: false };
    }
    localLikes.add(projectId);
    setLocalLikedProjects(localLikes, user.id);
    await incrementLikeCount(projectId).catch(() => null);
    void notifyLikeOwner(projectId, user.id, ownerUserId);
    return { liked: true, persisted: false };
  }

  localLikes.add(projectId);
  setLocalLikedProjects(localLikes, user.id);
  await incrementLikeCount(projectId).catch(() => null);
  void notifyLikeOwner(projectId, user.id, ownerUserId);
  return { liked: true, persisted: true };
};

// 2. Images (Cloud Storage)

const BUCKET_NAME = 'comic-assets';

/** Image types a client upload may carry, mapped to the stored extension (anything else is refused). */
const CLIENT_UPLOAD_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif'
};

/** An avatar is a small picture: refuse anything bigger before it is uploaded. */
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Storage path for an upload the BROWSER writes to `comic-assets` (with the user's own token).
 * The bucket's storage policies ("Authenticated Upload" / "Authenticated Manage") let a
 * signed-in user write only under a first folder equal to their uid, so a client upload lives at
 * `<uid>/<file>` — the classic lane every reader already resolves (getImageUrl's candidates,
 * the /api/system/image-url owner/public rules, publicReaderPaths, the Comic Studio importers).
 * The `u/<uid>/…` lanes (tmp, p/<project>/img, ref) are written by the server with the service
 * role only; a browser upload there is refused by RLS, which is why avatar uploads failed.
 */
export const clientUploadPath = (
  userId: string,
  id: string,
  mimeType: string,
  kind: 'image' | 'avatar' = 'image'
): string => {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error('Invalid user id for an upload.');
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) throw new Error('Invalid upload id.');
  const ext = CLIENT_UPLOAD_EXT[String(mimeType || '').toLowerCase()];
  if (!ext) throw new Error('That file type is not supported. Use a PNG, JPEG, WebP, GIF or AVIF image.');
  return `${userId}/${kind === 'avatar' ? 'avatar-' : ''}${id}.${ext}`;
};

const uploadClientImage = async (dataUrl: string, kind: 'image' | 'avatar'): Promise<string> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("User not logged in");

  const id = crypto.randomUUID();
  const blob = dataUrlToBlob(dataUrl);
  if (kind === 'avatar' && blob.size > AVATAR_MAX_BYTES) {
    throw new Error('That picture is larger than 5 MB. Choose a smaller one.');
  }
  const filePath = clientUploadPath(user.id, id, blob.type, kind);

  const { error } = await supabase.storage
    .from(BUCKET_NAME)
    .upload(filePath, blob, {
      upsert: false,
      contentType: blob.type,
      cacheControl: "31536000"
    });

  if (error) {
    console.error('[DB] saveImage error:', error);
    // If bucket doesn't exist, this fails.
    if (error.message.includes("Bucket not found")) {
      throw new Error("Storage bucket 'comic-assets' not found. Please create it in Supabase Dashboard.");
    }
    throw error;
  }

  // An avatar is referenced from profiles.avatar_url, which the image-asset retention job does
  // not scan: registering it would mark it unreferenced and purge it after the grace period.
  if (kind === 'avatar') return filePath;

  // Best-effort metadata write if image_assets migration exists.
  const { error: metadataError } = await supabase.rpc("register_image_asset", {
    p_path: filePath,
    p_bucket: BUCKET_NAME,
    p_mime_type: blob.type,
    p_bytes: blob.size,
    p_source: "upload",
    p_project_id: null
  });
  if (metadataError) {
    console.warn("[DB] register_image_asset RPC unavailable or failed", metadataError.message);
  }

  return filePath;
};

/** Upload a studio image from the browser; returns its storage path (registered for retention). */
export const saveImage = (dataUrl: string): Promise<string> => uploadClientImage(dataUrl, 'image');

/** Upload a profile picture (≤ 5 MB); returns its storage path. Not registered for retention. */
export const saveAvatarImage = (dataUrl: string): Promise<string> => uploadClientImage(dataUrl, 'avatar');

export const getImageUrl = async (
  imageId: string,
  options?: { transform?: ImageTransformPreset }
): Promise<string | undefined> => {
  const path = sanitizeImagePath(imageId);
  if (!path) return undefined;
  watchImageOwner();
  const beforeSession = imageOwnerVersion;
  let session: Session | null = null;
  try {
    ({ data: { session } } = await supabase.auth.getSession());
  } catch {
    // A session that cannot be resolved cannot authorize a private lookup.
    if (isPrivatePath(path) || imageOwner) return undefined;
  }
  const owner = session?.user?.id ?? null;
  if (session && (!owner || !isStoredSession(session))) return undefined;
  if (beforeSession !== imageOwnerVersion && owner !== imageOwner) return undefined;
  changeImageOwner(owner);
  if (isPrivatePath(path) && (!owner || !path.startsWith(`u/${owner}/`))) return undefined;
  const version = imageOwnerVersion;
  const transformQuery = toTransformQuery(options?.transform);
  const key = JSON.stringify([owner, path, transformQuery]);
  const cached = imageUrlCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.url;
  imageUrlCache.delete(key);
  const pending = pendingImageUrls.get(key);
  if (pending) return pending;

  const resolve = async () => {
    const candidates = buildImagePathCandidates(path);
    let primaryDenied = false;
    for (const candidate of candidates) {
      const result = await fetchSignedImageUrlFromApi(candidate, session?.access_token, version, transformQuery);
      if (version !== imageOwnerVersion) return undefined;
      if (session && !isStoredSession(session) && getStoredSessionOwnerId() !== owner) return undefined;
      if (result.signed) {
        if (result.signed.expiresAt > Date.now()) {
          if (imageUrlCache.size >= IMAGE_URL_CACHE_MAX) imageUrlCache.delete(imageUrlCache.keys().next().value!);
          imageUrlCache.set(key, result.signed);
        }
        return result.signed.url;
      }
      if (candidate === candidates[0] && result.denied) primaryDenied = true;
    }
    // A constructed public URL is appropriate only for legacy/public artwork. Project working
    // copies can be restricted to the author even when their storage bucket is publicly addressable.
    if (primaryDenied || isPrivatePath(path) || /^u\/[^/]+\/p\//.test(path)) return undefined;
    // Keep retrying the signer on future loads. getPublicUrl only constructs a string.
    return supabase.storage.from(BUCKET_NAME).getPublicUrl(
      candidates[0], options?.transform ? { transform: options.transform as any } : undefined
    ).data?.publicUrl;
  };
  const resolution = resolve().finally(() => {
    if (pendingImageUrls.get(key) === resolution) pendingImageUrls.delete(key);
  });
  pendingImageUrls.set(key, resolution);
  return resolution;
};

export const getImageDataUrl = async (imageId: string): Promise<string | undefined> => {
  if (!imageId) return undefined;

  // 1. Try Test Images Store first (Local Blob)
  const testRecord = await runTransaction<any>(TEST_IMAGES_STORE, "readonly", (store) => store.get(imageId));
  if (testRecord && testRecord.dataUrl) {
    return testRecord.dataUrl;
  }

  // 2. Try Supabase Storage (Cloud)
  // Logic: Fetch the blob from the public URL and convert to Base64
  const url = await getImageUrl(imageId);
  if (!url) return undefined;

  try {
    const fetchStart = performance.now();
    const response = await fetch(url);
    const blob = await response.blob();
    const fetchMs = Math.round(performance.now() - fetchStart);
    imageFetchSamplesMs.push(fetchMs);
    if (imageFetchSamplesMs.length > IMAGE_FETCH_METRIC_WINDOW) {
      imageFetchSamplesMs.splice(0, imageFetchSamplesMs.length - IMAGE_FETCH_METRIC_WINDOW);
    }
    const sorted = [...imageFetchSamplesMs].sort((a, b) => a - b);
    const p95Index = Math.max(0, Math.ceil(sorted.length * 0.95) - 1);
    const p95 = sorted[p95Index] || fetchMs;
    // Dev-only: per-image logging was pure console noise in production.
    if (import.meta.env.DEV) console.info("[METRICS] image_fetch_ms_p95", { p95, samples: sorted.length });
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch (e) {
    console.warn("Failed to fetch image data for gemini", e);
    return undefined;
  }
};

// 3. Artifacts

export const saveArtifact = async (artifact: GenerationArtifact): Promise<void> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return; // Silent fail if not logged in?

  // Artifact has `projectId`.
  await supabase.from('artifacts').insert({
    user_id: user.id,
    project_id: artifact.projectId,
    data: artifact, // Store the whole JSON object
    created_at: new Date().toISOString()
  });
  invalidateArtifactMemo(artifact.projectId);
};

// EGRESS-DB E5: the cost panels and the assistant read artifacts without `responseText` (a third of the table's
// bytes, rendered by none of them), memoised per project for 5 minutes in this tab; saveArtifact drops the entry.
// An export (and anything else that needs the response text) passes { withResponse: true }.
const ARTIFACT_SLIM_KEYS = ['id', 'projectId', 'timestamp', 'type', 'provider', 'model', 'prompt', 'inputImageIds', 'outputImageId',
  'referenceCount', 'fallbackOccurred', 'fallbackFromModel', 'fallbackToModel', 'styleLockUsed', 'meta', 'stage', 'success', 'error',
  'aspectRatio', 'resolution', 'timings', 'usage', 'cost'] as const;
export const ARTIFACT_SLIM_SELECT = ARTIFACT_SLIM_KEYS.map((k) => `${k}:data->${k}`).join(',');
export const ARTIFACT_MEMO_TTL_MS = 5 * 60_000;

type Memo<T> = { at: number; value: Promise<T> };
// Keyed by `${signed-in user id}:${projectId}`: a tab another account signs in to never gets the previous
// account's artifacts from memory (RLS is checked on every read the memo serves first).
const artifactMemo = new Map<string, Memo<GenerationArtifact[]>>();
const artifactCountMemo = new Map<string, Memo<number>>();

/** Forget the memoised artifacts (and count) of one project, for every account, or of every project. */
export const invalidateArtifactMemo = (projectId?: string): void => {
  if (projectId === undefined) {
    artifactMemo.clear();
    artifactCountMemo.clear();
    return;
  }
  for (const memo of [artifactMemo, artifactCountMemo] as Map<string, unknown>[]) {
    for (const key of [...memo.keys()]) if (key.endsWith(`:${projectId}`)) memo.delete(key);
  }
};

/** The memo key for this project and the signed-in user; none without a session (that read is never memoised). */
const artifactMemoKey = async (projectId: string): Promise<string | null> => {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const userId = session?.user?.id;
    return userId ? `${userId}:${projectId}` : null;
  } catch {
    return null;
  }
};

/** The memo entry for `key`, or a new one from `load` (a failed load is never kept; no key, no memo). */
const memoized = <T>(memo: Map<string, Memo<T>>, key: string | null, load: () => Promise<T>): Promise<T> => {
  if (key === null) return load();
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ARTIFACT_MEMO_TTL_MS) return hit.value;
  const entry: Memo<T> = { at: Date.now(), value: load() };
  memo.set(key, entry);
  entry.value.catch(() => {
    if (memo.get(key) === entry) memo.delete(key);
  });
  return entry.value;
};

const slimArtifactOf = (row: Record<string, unknown>): GenerationArtifact => {
  const artifact: Record<string, unknown> = {};
  for (const key of ARTIFACT_SLIM_KEYS) if (row[key] !== null && row[key] !== undefined) artifact[key] = row[key];
  return artifact as unknown as GenerationArtifact;
};

export const loadArtifactsForProject = async (
  projectId: string,
  options: { withResponse?: boolean } = {}
): Promise<GenerationArtifact[]> => {
  if (options.withResponse) {
    const { data } = await supabase
      .from('artifacts')
      .select('data')
      .eq('project_id', projectId);
    return (data || []).map((row: any) => row.data);
  }
  try {
    const artifacts = await memoized(artifactMemo, await artifactMemoKey(projectId), async () => {
      const { data, error } = await supabase
        .from('artifacts')
        .select(ARTIFACT_SLIM_SELECT)
        .eq('project_id', projectId);
      if (error) throw error;
      return ((data || []) as unknown as Record<string, unknown>[]).map(slimArtifactOf);
    });
    // A copy per caller: some sort the list in place.
    return artifacts.slice();
  } catch {
    return [];
  }
};

/** How many artifacts a project has: a HEAD count (no rows), or the memoised list's length when it is fresh. */
export const countArtifactsForProject = async (projectId: string): Promise<number> => {
  const key = await artifactMemoKey(projectId);
  const listed = key === null ? undefined : artifactMemo.get(key);
  if (listed && Date.now() - listed.at < ARTIFACT_MEMO_TTL_MS) {
    try {
      return (await listed.value).length;
    } catch {
      /* fall through to the count */
    }
  }
  try {
    return await memoized(artifactCountMemo, key, async () => {
      const { count, error } = await supabase
        .from('artifacts')
        .select('id', { count: 'exact', head: true })
        .eq('project_id', projectId);
      if (error) throw error;
      return count ?? 0;
    });
  } catch {
    return 0;
  }
};


// --- Legacy / Ephemeral Implementation (IndexedDB) ---
// Inline "test" images back the storage === 'test' generation mode (samples that are
// kept local instead of being persisted to cloud storage) — they are NOT a test suite.
export const saveTestImage = async (dataUrl: string): Promise<string> => {
  const id = crypto.randomUUID();
  const { mimeType } = parseDataUrl(dataUrl);
  const record = { id, dataUrl, mimeType, createdAt: Date.now(), owner: ownerTag() };
  await runTransaction(TEST_IMAGES_STORE, "readwrite", (store) => store.put(record));
  return id;
};

export const getTestImageUrl = async (imageId: string): Promise<string | undefined> => {
  const record = await runTransaction<any>(TEST_IMAGES_STORE, "readonly", (store) => store.get(imageId));
  if (!record) return undefined;
  return URL.createObjectURL(dataUrlToBlob(record.dataUrl));
};

// Lessons done and places in comics are kept per account: the owner is on the row and in front of its id, so two people can
// take the same lesson in one browser. A row from before that has the plain id and is whoever's board/owner.ts says.
const ownId = (owner: string, id: string): string => `${owner}|${id}`;
/** Where this person's row can be, best first: their own, one made signed out, one from before owners. */
const placesOf = (id: string): string[] => [...new Set([ownId(ownerTag(), id), ownId(DEVICE_OWNER, id)]), ...(canSee(undefined) ? [id] : [])];

export const saveLearnProgress = async (progress: LearnProgress): Promise<void> => {
  const owner = ownerTag();
  await runTransaction(LEARN_PROGRESS_STORE, "readwrite", (store) => store.put({ ...progress, moduleId: ownId(owner, progress.moduleId), owner }));
};

export const loadLearnProgress = async (): Promise<LearnProgress[]> => {
  const rows = new Map((await loadStoreAll<LearnProgress>(LEARN_PROGRESS_STORE)).map((row) => [row.moduleId, row]));
  const modules = new Set([...rows.keys()].map((key) => key.slice(key.indexOf('|') + 1)));
  return [...modules].flatMap((moduleId) => {
    const row = placesOf(moduleId).map((key) => rows.get(key)).find(Boolean);
    return row ? [{ ...row, moduleId }] : [];
  });
};

export const saveReaderState = async (state: ReaderState): Promise<void> => {
  const owner = ownerTag();
  await runTransaction(READER_STATE_STORE, "readwrite", (store) => store.put({ ...state, projectId: ownId(owner, state.projectId), owner }));
};

export const loadReaderState = async (projectId: string): Promise<ReaderState | undefined> => {
  for (const key of placesOf(projectId)) {
    const row = await runTransaction<ReaderState | undefined>(READER_STATE_STORE, "readonly", (store) => store.get(key));
    if (row) return { ...row, projectId };
  }
  return undefined;
};


// Stats are harder now (part cloud, part local).
// Simplified for MVP:
export const getDbStats = async (): Promise<{
  projects: number;
  images: number; // This is hard to count on storage without list call
  artifacts: number;
  testRuns?: number;
  testImages?: number;
  storage?: { usage: number; quota: number };
}> => {
  // Local stats
  const testRuns = await runTransaction(TEST_RUNS_STORE, "readonly", s => s.count());

  // Remote stats (Optional, might be slow)
  const { count: projects } = await supabase.from('projects').select('*', { count: 'exact', head: true });
  const { count: artifacts } = await supabase.from('artifacts').select('*', { count: 'exact', head: true });

  return {
    projects: projects || 0,
    images: 0, // Placeholder
    artifacts: artifacts || 0,
    testRuns: testRuns || 0,
    testImages: 0,
    storage: { usage: 0, quota: 0 }
  };
};

export const clearImageCache = () => {
  // No-op for cloud URLs usually, or revoke if we used objectURLs for test images
};

// --- Migration Utils ---

export const migrateLegacyData = async (): Promise<{ projects: number; errors: number }> => {
  const LEGACY_DB_NAME = "dreamstream_db"; // The old name before we switched to SaaS
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Must be logged in to migrate.");

  let migratedCount = 0;
  let errorCount = 0;

  try {
    // Open Legacy DB
    const legacyDb = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(LEGACY_DB_NAME);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    if (!legacyDb.objectStoreNames.contains("projects")) {
      console.warn("No projects store found in legacy DB.");
      return { projects: 0, errors: 0 };
    }

    // Read all projects
    const tx = legacyDb.transaction("projects", "readonly");
    const store = tx.objectStore("projects");
    const request = store.getAll();

    const projects = await new Promise<Project[]>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    console.log(`Found ${projects.length} legacy projects to migrate.`);

    // Upload to Supabase
    for (const p of projects) {
      try {
        await saveProject(p);
        migratedCount++;
      } catch (err) {
        console.error(`Failed to migrate project ${p.id}:`, err);
        errorCount++;
      }
    }

    // Try to migrate artifacts if they exist
    // (Assuming they were stored in 'artifacts' or we just rely on loading them later? 
    // Actually artifacts were likely in proper store or sub-collection. 
    // If we skip them, projects might verify empty. 
    // Let's check for 'artifacts' store.)
    if (legacyDb.objectStoreNames.contains("artifacts")) {
      const aTx = legacyDb.transaction("artifacts", "readonly");
      const aStore = aTx.objectStore("artifacts");
      const aRequest = aStore.getAll();
      const artifacts = await new Promise<GenerationArtifact[]>((resolve) => {
        aRequest.onsuccess = () => resolve(aRequest.result);
        aRequest.onerror = () => resolve([]);
      });

      for (const a of artifacts) {
        try {
          await saveArtifact(a);
        } catch {
          // ignore artifact dupes
        }
      }
    }

    legacyDb.close();

  } catch (e) {
    console.error("Migration failed:", e);
    throw e;
  }

  return { projects: migratedCount, errors: errorCount };
};

// Stub for exportProject (Needs rewrite for cloud)
export const exportProject = async (projectId: string): Promise<any> => {
  try {
    const { data: project, error } = await supabase.from('projects').select('*').eq('id', projectId).single();
    if (error || !project) throw new Error("Project not found");

    // An export carries every artifact whole, response text included.
    const artifacts = await loadArtifactsForProject(projectId, { withResponse: true });

    // For MVP, we don't download all images to blob yet, but we return structure so UI doesn't crash.
    return { project, images: {}, artifacts };
  } catch (e) {
    console.error("Export failed:", e);
    return { project: undefined, images: {}, artifacts: [] };
  }
};

// --- USER PROFILES ---

export const getUserProfile = async (userId: string): Promise<UserProfile | null> => {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();

  if (error) return null;
  return data as UserProfile;
};

/** The two fields the account menu shows (the @handle and the photo), and nothing else from the profile row. */
export const getProfileFace = async (userId: string): Promise<Pick<UserProfile, 'username' | 'avatar_url'> | null> => {
  const { data, error } = await supabase
    .from('profiles')
    .select('username, avatar_url')
    .eq('id', userId)
    .maybeSingle();

  if (error || !data) return null;
  return data as Pick<UserProfile, 'username' | 'avatar_url'>;
};

export const getPrivateProfile = async (userId: string): Promise<UserPrivateProfile | null> => {
  const { data, error } = await supabase
    .from('profile_private')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    if (isMissingPrivateProfileTableError(error)) return null;
    throw error;
  }
  return data as UserPrivateProfile | null;
};

export const upsertPrivateProfile = async (
  userId: string,
  updates: Partial<Omit<UserPrivateProfile, 'id' | 'created_at' | 'updated_at'>>
) => {
  const payload = { id: userId, ...updates };
  const { error } = await supabase
    .from('profile_private')
    .upsert(payload, { onConflict: 'id' });

  if (error) throw error;
};

export const getAccountProfile = async (userId: string): Promise<AccountProfile> => {
  const [publicProfile, privateProfile] = await Promise.all([
    getUserProfile(userId),
    getPrivateProfile(userId)
  ]);

  return { publicProfile, privateProfile };
};

// Only the columns a client may write on profiles (the planned client_privilege_lockdown keeps
// exactly these client-writable); everything else on the row is server-owned.
export const updateUserProfile = async (
  userId: string,
  updates: Pick<Partial<UserProfile>, 'username' | 'avatar_url' | 'marketing_consent'>
) => {
  const { error } = await supabase
    .from('profiles')
    .update(updates)
    .eq('id', userId);

  if (error) throw error;
};

export const updateUserAvatar = async (userId: string, avatarUrl: string) => {
  return updateUserProfile(userId, { avatar_url: avatarUrl });
};

export const syncMarketingConsentLegacy = async (userId: string, marketingEnabled: boolean) => {
  const { error } = await supabase
    .from('profiles')
    .update({ marketing_consent: marketingEnabled })
    .eq('id', userId);

  if (error) throw error;
};

// --- CONTACT FORM ---
// --- CONTACT FORM ---
export const savePublicContactMessage = async (email: string, message: string) => {
  // Sends through the authenticated, rate-limited POST /api/contact (server/src/routes/contact.ts); the
  // server stores it with the service role in public.contact_messages, which no client can read or write.
  // Only the session token travels with it (no provider keys). True only when the server answered 2xx with
  // { ok: true }; false for signed out, offline, a refusal (400/401/429/503) or a misrouted reply. Never throws.
  try {
    const normalizedEmail = typeof email === 'string' ? email.trim() : '';
    const normalizedMessage = typeof message === 'string' ? message.trim() : '';
    if (!normalizedEmail || !normalizedMessage) return false;
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) return false;
    const response = await fetch(buildApiUrl('/api/contact'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ email: normalizedEmail, message: normalizedMessage })
    });
    if (!response.ok) return false;
    const body = (await response.json().catch(() => null)) as { ok?: unknown } | null;
    return body?.ok === true;
  } catch {
    return false;
  }
};
// --- COMMUNITY FEATURES (Phase 11) ---

export const addComment = async (projectId: string, text: string): Promise<Comment | null> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  // 1. Fetch Project to get Owner
  const { data: project } = await supabase.from('projects').select('user_id').eq('id', projectId).single();

  const { data, error } = await supabase
    .from('comments')
    .insert({ project_id: projectId, user_id: user.id, text })
    .select('*')
    .single();

  if (error) {
    console.error("Failed to add comment:", error);
    return null;
  }

  // 2. Notify Project Owner
  if (project && project.user_id !== user.id) {
    await createNotification(project.user_id, user.id, 'comment', projectId);
  }

  if (!isCommentRow(data)) return null;
  const profileMap = await fetchProfileMapByIds([data.user_id]);
  return mapCommentRow(data, profileMap);
};

export const getComments = async (projectId: string, currentUserId?: string): Promise<Comment[]> => {
  const { data, error } = await supabase
    .from('comments')
    .select('*')
    .eq('project_id', projectId)
    .order('created_at', { ascending: true });

  if (error) {
    console.error("Failed to load comments:", error);
    return [];
  }

  const rows = (data || []).filter(isCommentRow);
  const profileMap = await fetchProfileMapByIds(rows.map((row) => row.user_id));
  let validComments = rows.map((row) => mapCommentRow(row, profileMap));

  // Fetch likes for current user if provided
  if (currentUserId && validComments.length > 0) {
    const commentIds = validComments.map((c) => c.id);
    const { data: likes } = await supabase
      .from('comment_likes')
      .select('comment_id')
      .eq('user_id', currentUserId)
      .in('comment_id', commentIds);

    const likedSet = new Set((likes || []).filter(isRecord).map((l) => l.comment_id).filter((id): id is string => typeof id === 'string'));
    validComments = validComments.map((c) => ({
      ...c,
      isLiked: likedSet.has(c.id)
    }));
  }

  return validComments;
};

export const deleteComment = async (commentId: string): Promise<boolean> => {
  const { error } = await supabase.from('comments').delete().eq('id', commentId);
  return !error;
};

export const updateComment = async (commentId: string, text: string): Promise<Comment | null> => {
  const { data, error } = await supabase
    .from('comments')
    .update({ text })
    .eq('id', commentId)
    .select('*')
    .single();

  if (error) {
    console.error("Failed to update comment:", error);
    return null;
  }

  if (!isCommentRow(data)) return null;
  const profileMap = await fetchProfileMapByIds([data.user_id]);
  return mapCommentRow(data, profileMap);
};

export const followUser = async (targetUserId: string): Promise<boolean> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;

  const { error } = await supabase
    .from('follows')
    .insert({ follower_id: user.id, following_id: targetUserId });

  if (error) return false;

  await createNotification(targetUserId, user.id, 'follow');
  return true;
};

export const unfollowUser = async (targetUserId: string): Promise<boolean> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;

  const { error } = await supabase
    .from('follows')
    .delete()
    .eq('follower_id', user.id)
    .eq('following_id', targetUserId);

  return !error;
};

export const isFollowing = async (targetUserId: string): Promise<boolean> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;

  const { data, error } = await supabase
    .from('follows')
    .select('*')
    .eq('follower_id', user.id)
    .eq('following_id', targetUserId)
    .single();

  return !!data && !error;
};

export const getFollowersCount = async (userId: string): Promise<number> => {
  const { count, error } = await supabase
    .from('follows')
    .select('*', { count: 'exact', head: true })
    .eq('following_id', userId);

  return count || 0;
};
export const getProfileByUsername = async (username: string): Promise<UserProfile | null> => {
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .ilike('username', username) // Case insensitive lookup
    .single();

  if (error) return null;
  return data as UserProfile;
};

export const getPublicProjectsByUser = async (userId: string): Promise<Project[]> => {
  // Cards only (EGRESS-DB E3), and only comics the public listing rule shows (services/publicListing.ts):
  // the database leaves the others out, and the client drops any that slip through.
  const { data, error } = await filterPublicListing(supabase
    .from('projects')
    .select(GALLERY_CARD_SELECT)
    .eq('user_id', userId))
    .order('created_at', { ascending: false });

  if (error) return [];

  // The card select carries no owner id; every row here is this creator's (the query asked for exactly that).
  const rows = ((data || []) as unknown[])
    .filter(isProjectCardRow)
    .map((row) => ({ ...row, user_id: userId, state: galleryCardStateOf(row) }) as ProjectRow)
    .filter(isProjectRow)
    .filter((row) => isPubliclyListed(row));
  const profileMap = await fetchProfileMapByIds(rows.map((row) => row.user_id));
  return rows.map((row): Project => {
    const project: ProjectWithStats = {
      ...mapProjectRow(row, profileMap),
      userId: row.user_id,
      likes: row.likes_count ?? row.likes ?? 0,
      views: row.views_count ?? row.views ?? 0
    };
    return project;
  });
};

// --- Notifications ---

export const getNotifications = async (userId: string): Promise<AppNotification[]> => {
  const { data, error } = await supabase
    .from('notifications')
    .select(`
      *,
      actor:actor_id (username, avatar_url)
    `)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(20);

  const cloud = error ? [] : (data || []) as AppNotification[];
  const local = getLocalNotificationsRaw().filter((notification) => notification.user_id === userId);
  return [...cloud, ...local].sort((a, b) =>
    new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
};

export const markNotificationRead = async (notificationId: string) => {
  if (notificationId.startsWith('local:')) {
    const current = getLocalNotificationsRaw();
    const next = current.map((item) =>
      item.id === notificationId ? { ...item, is_read: true } : item
    );
    setLocalNotificationsRaw(next);
    return;
  }

  await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', notificationId);
};

export const markAllNotificationsRead = async (userId: string) => {
  await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', userId)
    .eq('is_read', false);

  const local = getLocalNotificationsRaw();
  const next = local.map((item) =>
    item.user_id === userId ? { ...item, is_read: true } : item
  );
  setLocalNotificationsRaw(next);
};

export const createNotification = async (
  userId: string,
  actorId: string,
  type: 'follow' | 'comment' | 'like' | 'system',
  entityId?: string
) => {
  if (userId === actorId) return; // Don't notify self
  await supabase.from('notifications').insert({
    user_id: userId,
    actor_id: actorId,
    type,
    entity_id: entityId
  });
};

export const createSystemNotification = async (
  message: string,
  context?: { projectId?: string; stage?: string }
) => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;

  const current = getLocalNotificationsRaw();
  const duplicate = current.find((item) =>
    item.user_id === user.id &&
    item.type === 'system' &&
    item.message === message &&
    (Date.now() - new Date(item.created_at).getTime()) < 30_000
  );
  if (duplicate) return;

  const next: AppNotification = {
    id: `local:${crypto.randomUUID()}`,
    user_id: user.id,
    type: 'system',
    entity_id: context?.projectId,
    is_read: false,
    created_at: new Date().toISOString(),
    title: 'Auto Fallback Applied',
    message
  };
  setLocalNotificationsRaw([next, ...current].slice(0, 50));
};

export const createGenerationNotification = async (projectId: string, projectName: string) => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;

  const current = getLocalNotificationsRaw();
  const recentDuplicate = current.find(
    (item) =>
      item.user_id === user.id &&
      item.type === 'generation' &&
      item.entity_id === projectId &&
      (Date.now() - new Date(item.created_at).getTime()) < 30_000
  );
  if (recentDuplicate) return;

  const notification: AppNotification = {
    id: `local:${crypto.randomUUID()}`,
    user_id: user.id,
    type: 'generation',
    entity_id: projectId,
    is_read: false,
    created_at: new Date().toISOString(),
    title: 'Comic Generation Complete',
    message: `"${projectName}" is ready to read.`
  };

  setLocalNotificationsRaw([notification, ...current].slice(0, 50));
};

// --- Comment Likes ---

export const likeComment = async (commentId: string, userId: string): Promise<boolean> => {
  const { error } = await supabase
    .from('comment_likes')
    .insert({ comment_id: commentId, user_id: userId });

  return !error;
};

export const unlikeComment = async (commentId: string, userId: string): Promise<boolean> => {
  const { error } = await supabase
    .from('comment_likes')
    .delete()
    .eq('comment_id', commentId)
    .eq('user_id', userId);

  return !error;
};

export const getCommentLikes = async (commentIds: string[], userId?: string): Promise<Record<string, { count: number, hasLiked: boolean }>> => {
  // This is a bit complex efficiently. For now, we might just load it client side or assume small scale.
  // Better: Fetch all likes for these comments.

  // 1. Get counts
  const { data: counts } = await supabase
    .from('comment_likes')
    .select('comment_id');
  // .in('comment_id', commentIds) -> fetching all for these comments to count? noisy.

  // Actually, let's just use the `comments` view or similar if we had one.
  // For MVP, simplistic approach: 
  return {}; // Placeholder if we do individual fetching
};
// --- REVIEWS ---

export const submitReview = async (review: Omit<Review, 'id' | 'userId' | 'createdAt' | 'user'>): Promise<boolean> => {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;

  const { error } = await supabase.from('reviews').insert({
    project_id: review.projectId,
    user_id: user.id,
    rating: review.rating,
    scores: review.scores, // JSONB
    text: review.text
  });

  if (error) {
    console.error("Failed to submit review:", error);
    return false;
  }
  return true;
};

export const getReviews = async (projectId: string): Promise<Review[]> => {
  const { data, error } = await supabase
    .from('reviews')
    .select('*')
    .eq('project_id', projectId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error("Failed to load reviews:", error);
    return [];
  }

  const rows = (data || []).filter(isRecord);
  const profileMap = await fetchProfileMapByIds(
    rows.map((row) => (typeof row.user_id === 'string' ? row.user_id : undefined))
  );

  return rows
    .filter((row) =>
      typeof row.id === 'string' &&
      typeof row.project_id === 'string' &&
      typeof row.user_id === 'string' &&
      typeof row.created_at === 'string' &&
      typeof row.text === 'string'
    )
    .map((row) => {
      const profile = profileMap.get(row.user_id as string);
      const numericRating = typeof row.rating === 'number'
        ? row.rating
        : Number(row.rating);
      return {
        id: row.id as string,
        projectId: row.project_id as string,
        userId: row.user_id as string,
        rating: Number.isFinite(numericRating) ? numericRating : 0,
        scores: row.scores as Review['scores'],
        text: row.text as string,
        createdAt: new Date(row.created_at as string).getTime(),
        user: {
          username: profile?.username || fallbackUsernameFromId(row.user_id as string),
          avatar_url: profile?.avatar_url
        }
      };
    });
};
