// Two tabs of the same comic stay in step with no network (RES-1, dr-resume item 2; docs/features/live-agent.md §18).
//
// One BroadcastChannel per account and comic (`ds-comic:<account>:<comic>`). A tab passes on each batch of ops its own
// streams brought from the server (the revision, the ops, who made them and the undo label) and the signed links they
// carried; another tab of the same comic applies the batch through the reducer's `server_ops`, with the same revision
// guard every stream uses: a batch it already has changes nothing, and a gap (it missed one) makes the studio read the
// comic once. A tab never passes on what it heard from another tab, so nothing echoes. Nothing here reaches the
// backend, and where BroadcastChannel does not exist (an old browser, a test) the studio simply works as before.

import type { DocOp } from '../../../shared/comic/ops';
import type { OpsOrigin } from '../../../shared/comic/events';

/** The most ops one message may carry (a batch is far smaller; a bigger one is a reason to read instead). */
export const TAB_SYNC_MAX_OPS = 500;
/** The most links one message may carry. */
export const TAB_SYNC_MAX_URLS = 400;

export interface TabOpsBatch {
  rev: number;
  ops: DocOp[];
  origin?: OpsOrigin;
  label?: string;
}

type Wire = { v: 1; from: string; batch?: TabOpsBatch; urls?: Record<string, string> };

/** What the studio needs of a BroadcastChannel (a fake stands in for it in tests). */
export interface ChannelLike {
  postMessage(message: unknown): void;
  close(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

export type ChannelFactory = (name: string) => ChannelLike | null;

const defaultChannel: ChannelFactory = (name) => {
  try {
    return typeof BroadcastChannel === 'function' ? (new BroadcastChannel(name) as unknown as ChannelLike) : null;
  } catch {
    return null;
  }
};

export const tabSyncChannelName = (key: string): string => `ds-comic:${key}`;

const ORIGINS: ReadonlySet<string> = new Set(['user', 'director', 'job']);

/** A batch from another tab, checked the way a stream's `ops` event is parsed (anything else is dropped). */
export const readBatch = (raw: unknown): TabOpsBatch | null => {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as { rev?: unknown; ops?: unknown; origin?: unknown; label?: unknown };
  if (typeof b.rev !== 'number' || !Number.isInteger(b.rev) || b.rev < 1 || !Array.isArray(b.ops) || !b.ops.length || b.ops.length > TAB_SYNC_MAX_OPS) return null;
  const ops = b.ops.filter((op): op is DocOp => !!op && typeof op === 'object' && typeof (op as { op?: unknown }).op === 'string');
  if (ops.length !== b.ops.length) return null;
  const origin = typeof b.origin === 'string' && ORIGINS.has(b.origin) ? (b.origin as OpsOrigin) : undefined;
  const label = typeof b.label === 'string' && b.label.trim() ? b.label.trim().slice(0, 120) : undefined;
  return { rev: b.rev, ops, ...(origin ? { origin } : {}), ...(label ? { label } : {}) };
};

const readUrls = (raw: unknown): Record<string, string> | null => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: Record<string, string> = {};
  let n = 0;
  for (const [path, url] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof url !== 'string' || !/^https:\/\//.test(url) || !path) continue;
    out[path] = url;
    if (++n >= TAB_SYNC_MAX_URLS) break;
  }
  return n ? out : null;
};

export interface TabSync {
  /** Pass on a batch this tab's own streams brought. */
  postBatch(batch: TabOpsBatch): void;
  /** Pass on signed links this tab's own streams brought. */
  postUrls(urls: Record<string, string>): void;
  close(): void;
}

let tabSeq = 0;

/**
 * Join the comic's channel. `onBatch` / `onUrls` hear the other tabs. Returns a no-op sync where BroadcastChannel is
 * missing.
 */
export function openTabSync(
  key: string,
  handlers: { onBatch: (batch: TabOpsBatch) => void; onUrls?: (urls: Record<string, string>) => void },
  channel: ChannelFactory = defaultChannel
): TabSync {
  const ch = key ? channel(tabSyncChannelName(key)) : null;
  if (!ch) return { postBatch: () => undefined, postUrls: () => undefined, close: () => undefined };
  const me = `t${Date.now().toString(36)}${(tabSeq = (tabSeq + 1) % 1e6).toString(36)}`;
  let open = true;
  ch.onmessage = (event) => {
    const data = event?.data as Partial<Wire> | undefined;
    if (!open || !data || data.v !== 1 || data.from === me) return;
    if (data.batch) {
      const batch = readBatch(data.batch);
      if (batch) handlers.onBatch(batch);
    }
    if (data.urls && handlers.onUrls) {
      const urls = readUrls(data.urls);
      if (urls) handlers.onUrls(urls);
    }
  };
  const post = (message: Omit<Wire, 'v' | 'from'>) => {
    if (!open) return;
    try {
      ch.postMessage({ v: 1, from: me, ...message } satisfies Wire);
    } catch {
      /* a closed or unserialisable channel: the other tab reads the comic when it comes back */
    }
  };
  return {
    postBatch: (batch) => {
      const checked = readBatch(batch);
      if (checked) post({ batch: checked });
    },
    postUrls: (urls) => {
      const checked = readUrls(urls);
      if (checked) post({ urls: checked });
    },
    close: () => {
      if (!open) return;
      open = false;
      ch.onmessage = null;
      try {
        ch.close();
      } catch {
        /* already closed */
      }
    }
  };
}
