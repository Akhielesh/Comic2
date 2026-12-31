// One queue per service that allows only so many requests a second, for the whole server.
//
// OpenStreetMap's place search allows one request a second (operations.osmfoundation.org/policies/nominatim). Many
// tools look places up, so the wait is here, where every request passes, and not in each tool.

/** Host to the least time between two requests to it. */
const GAPS: Record<string, number> = {
  'nominatim.openstreetmap.org': 1_050,
  // Three a second for a client that says who it is (openlibrary.org/developers/api).
  'openlibrary.org': 350,
  // It states no figure and refuses an address that asks too fast.
  'www.cheapshark.com': 260,
  // Lists of papers: one a second without a contact address (the register's limits since December 2025).
  'api.crossref.org': 1_050
};
/** What a request still needs after its wait to be worth sending. */
const LEAST_MS = 1_000;
const LONGEST_LINE_MS = 30_000;

/** Our own queue is too long for the time this request has. Nothing was sent. */
export class HostQueueError extends Error {
  constructor(host: string) {
    super(`${host} is busy: too many look-ups are waiting`);
    this.name = 'HostQueueError';
  }
}

const nextFree = new Map<string, number>();

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
};

/** How long a request sent now would have to wait, and take that place in the queue. Throws when `until` is too soon. */
const take = (host: string, gap: number, until: number): number => {
  const now = Date.now();
  const due = nextFree.get(host) ?? 0;
  // No line is ever this long (each request gives up at its own deadline): the clock was set back, so start again.
  const mine = due - now > LONGEST_LINE_MS ? now : Math.max(now, due);
  if (mine > now && mine + LEAST_MS > until) throw new HostQueueError(host);
  nextFree.set(host, mine + gap);
  return mine - now;
};

/** Undefined for a host without a rule or when it is free; else a promise that resolves when it is this request's turn. */
export const hostTurn = (url: string, until: number, signal?: AbortSignal): Promise<void> | undefined => {
  const host = hostOf(url);
  const gap = GAPS[host];
  if (!gap || signal?.aborted) return undefined;
  const wait = take(host, gap, until);
  if (wait <= 0) return undefined;
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, wait);
    signal?.addEventListener('abort', done, { once: true });
  });
};

/** Test hook. */
export const __resetHostPace = (): void => nextFree.clear();
