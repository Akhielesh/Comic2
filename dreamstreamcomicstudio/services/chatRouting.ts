// How a chat request says where it may be answered.
//
// The app-wide text model and source (Settings, the Model Library) belong to the comic tools. A chat has its own
// choice, so it never sends them as a choice for the turn: an old library pick must not turn Auto into one pinned
// model. Two promises made in Settings still reach the chat, each under its own name: "Lock to one provider" (never
// another one) and "Preferred default source" (tried first on Auto, passed over when it cannot answer).
import { getLockedSource, getPreferredSource } from './modelSelection';

/** The routing fields of a chat request (ChatRequest in apiTypes.ts). */
export interface ChatRouting {
  /** The turn's model: the server's pick, or the one named in `model`. */
  routing: 'auto' | 'pinned';
  /** Settings → "Lock to one provider": no other source may answer. */
  lockedSource?: string;
  /** Settings → "Preferred default source": tried first on Auto. */
  preferredSource?: string;
}

/** The chat calls that ask a model. Everything else under /api/chat keeps its body as it is. */
const ASKS_A_MODEL =
  /^\/api\/(?:chat(?:\/(?:stream|swarm|enhance|title|memory|memory\/import|followups|dashboard-plan|board-extract|compact))?|recipes\/(?:run|distill))$/;

const pathOf = (path: string): string => path.split('?')[0];

/** A request the chat's own routing decides: the app-wide model headers are left off it. */
export const isChatModelPath = (path: string): boolean => ASKS_A_MODEL.test(pathOf(path));

/**
 * The person tapped "Allow a paid model" on this one message: its request goes without the Free only mark, and the
 * setting itself stays as it is.
 */
export const allowsPaidTurn = (path: string, body: unknown): boolean =>
  isChatModelPath(path) && Boolean(body) && (body as { allowPaidTurn?: unknown }).allowPaidTurn === true;

/**
 * The body with its routing fields. A body that already says how it is routed is left alone, which is how one turn
 * answers outside a Settings lock when the person asks for it.
 */
export const withChatRouting = <T>(path: string, body: T): T => {
  if (!isChatModelPath(path) || !body || typeof body !== 'object' || Array.isArray(body)) return body;
  // `allowPaidTurn` is for this page alone (allowsPaidTurn).
  const { allowPaidTurn: _allowPaidTurn, ...given } = body as { routing?: unknown; model?: unknown; allowPaidTurn?: unknown };
  if (given.routing) return given as T;
  const locked = getLockedSource();
  const preferred = getPreferredSource('text');
  const routing: ChatRouting = {
    routing: typeof given.model === 'string' && given.model.trim() ? 'pinned' : 'auto',
    ...(locked ? { lockedSource: locked } : {}),
    ...(preferred && !locked ? { preferredSource: preferred } : {})
  };
  return { ...given, ...routing } as T;
};
