// Which API calls carry this browser's own provider keys.
//
// A key the user pasted on this device rides only on the requests whose server handlers call a
// model provider with the caller's key (server/src/middleware/keys.ts resolves them for those
// routes). Every other call — telemetry, analytics, feedback, account, billing, sharing,
// connectors, admin — goes without them. A signed-in account's saved keys never need the
// browser at all: the server adds them itself (server/src/middleware/accountKeys.ts).
//
// The list is by studio, not by endpoint, so a new endpoint inside an AI studio keeps working
// with the user's key; the exceptions below are the studio paths that never call a model.

/** Paths (and everything under them) whose handlers call a model with the caller's key. */
export const PROVIDER_KEY_ROUTES: readonly string[] = [
  '/api/assistant',
  '/api/chat',
  '/api/text',
  '/api/image',
  '/api/vision',
  '/api/comic',
  // Checks of the caller's own key (validate, balance).
  '/api/keys',
  // Model lists that include what the caller's own key can reach.
  '/api/models/catalog',
  '/api/models/verify',
  '/api/recipes/run',
  '/api/recipes/distill',
  '/api/ventures/intake'
];

/** Paths inside those studios that never call a model: no keys, even though the studio has them. */
export const KEYLESS_STUDIO_ROUTES: readonly string[] = [
  '/api/chat/unfurl',
  '/api/chat/read-url',
  '/api/chat/tool-refresh',
  '/api/chat/memory/list',
  '/api/chat/memory/prefs',
  '/api/chat/memory/all',
  '/api/chat/models',
  '/api/chat/trip-ways',
  // Taking up a kept answer, and ending one: what it needed went with the question.
  '/api/chat/turns',
  '/api/comic/public',
  '/api/comic/admin',
  '/api/comic/oembed'
];

/** Under /api/chat/memory/ only the import calls a model; the rest (one memory's delete) does not. */
const CHAT_MEMORY = '/api/chat/memory';
const CHAT_MEMORY_IMPORT = '/api/chat/memory/import';

const under = (path: string, prefix: string): boolean => path === prefix || path.startsWith(`${prefix}/`);

/**
 * The path a request will really reach: query and fragment dropped, `.`/`..` segments (plain or
 * percent-encoded) resolved the way fetch resolves them. '' when it is not an `/api/` path.
 */
const PATH_BASE = 'https://api.invalid';
const requestPath = (path: string): string => {
  if (typeof path !== 'string' || !path.startsWith('/')) return '';
  try {
    const resolved = new URL(path, PATH_BASE);
    // A path that names another host ("//host/…") is not an API path.
    if (resolved.origin !== PATH_BASE) return '';
    return resolved.pathname.startsWith('/api/') ? resolved.pathname : '';
  } catch {
    return '';
  }
};

/** True when a request to `path` should carry this browser's provider keys. */
export const routeUsesProviderKeys = (path: string): boolean => {
  const target = requestPath(path);
  if (!target) return false;
  if (KEYLESS_STUDIO_ROUTES.some((route) => under(target, route))) return false;
  if (under(target, CHAT_MEMORY)) return target === CHAT_MEMORY || under(target, CHAT_MEMORY_IMPORT);
  return PROVIDER_KEY_ROUTES.some((route) => under(target, route));
};
