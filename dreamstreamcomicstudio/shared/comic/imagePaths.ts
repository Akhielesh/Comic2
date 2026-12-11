/** Signed-link lifetimes per bucket (seconds): a private link (new Director art, refs, quarantine) lasts 5 minutes. */
export const SIGNED_TTL_SEC = { public: 3600, private: 300 } as const;

/**
 * The signer hands back a link it signed earlier while more than this much of it is left (server assets.ts signUrls):
 * half its lifetime, at most 10 minutes. A client renewing a link sooner than that gets the same link back.
 */
export const signedLinkReuseMs = (ttlSec: number): number => Math.min(10 * 60_000, (ttlSec * 1000) / 2);

/** These paths reside in the private bucket. Keep the signer and browser fallback in agreement. */
export const isQuarantinePath = (path: string): boolean => typeof path === 'string' && path.startsWith('q/');

export const isReferencePath = (path: string): boolean =>
  typeof path === 'string' && /^u\/[^/]+\/p\/[^/]+\/ref\//.test(path);

export const PRIVATE_DRAFT_PREFIX = 'draft-v1-';
// The versioned basename marks the physical bucket without changing persisted project, history or publication paths.
// A Director may also save to the owner's temporary lane while the project has no database ID.
const draftRaster = new RegExp(
  '^u/[A-Za-z0-9_-]+/(?:p/[A-Za-z0-9_-]+/img|tmp)/' + PRIVATE_DRAFT_PREFIX +
  '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:_w480|_w1080)?\\.webp$'
);
export const isPrivateDraftPath = (path: string): boolean => typeof path === 'string' && draftRaster.test(path);

/** A recorded Table read line (TR-1): u/<user>/p/<project>/audio/<id>.wav, private like the owner's art. */
export const isAudioPath = (path: string): boolean => typeof path === 'string' && /^u\/[^/]+\/p\/[^/]+\/audio\/[A-Za-z0-9_-]+\.wav$/.test(path);

export const isPrivatePath = (path: string): boolean =>
  isReferencePath(path) || isPrivateDraftPath(path) || isQuarantinePath(path) || isAudioPath(path);

const uuidPart = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const LEGACY_PROJECT_IMAGE = new RegExp('^u/(' + uuidPart + ')/p/(' + uuidPart + ')/img/[A-Za-z0-9_@.-]+$');
export function legacyArtScope(path: string): {owner: string; project: string} | undefined {
  if (typeof path !== 'string' || path.includes('..') || path.endsWith('/.') || isPrivateDraftPath(path)) return;
  const match = LEGACY_PROJECT_IMAGE.exec(path);
  return match ? { owner: match[1], project: match[2] } : undefined;
}

export const sanitizeImagePath = (value: unknown): string | null => {
  const raw = typeof value === 'string' ? value : Array.isArray(value) ? value[0] : '';
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().replace(/^\/+/, '');
  if (!normalized) return null;
  if (normalized.length > 512) return null;
  if (normalized.includes('..') || normalized.includes('\\')) return null;
  // The path is authorized as a literal string but signed through a URL (storage-js does not
  // encode it), and URL parsing collapses dot segments — including percent-encoded ones
  // (`%2e%2e`) — so `u/<me>/%2e%2e/<victim>/...` would be authorized as the requester's own
  // path yet signed as the victim's. Storage paths are plain [A-Za-z0-9._-] segments: refuse
  // percent-escapes, query/fragment markers, control characters and empty or dot segments.
  if (/[%?#\u0000-\u001f\u007f]/.test(normalized)) return null;
  if (normalized.split('/').some((segment) => segment === '' || segment === '.')) return null;
  return normalized;
};
