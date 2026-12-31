// The records this tab keeps for one identity (an account, or 'guest' signed out): the Universal Assistant's thread
// and its notes for a comic's Director (docs/features/universal-assistant.md), the drafts in every message box
// (services/composerDrafts.ts, docs/features/composer-drafts.md) and the comic the studio showed last
// (components/comicstudio/live/studioSnapshot.ts, docs/features/reliability.md). App loads this file on first paint, so
// it holds only the sweep that drops another identity's records; the stores themselves (services/identityStore.ts,
// services/composerDrafts.ts, studioSnapshot.ts) load with the assistant, Chat and the studio.

/** The identity a record belongs to: the account id, or 'guest' signed out. */
export const identityKey = (accountId?: string | null): string => (accountId ? accountId : 'guest');

/** Every per-identity record, by its sessionStorage prefix (the key is prefix + identity). */
export const IDENTITY_RECORDS = {
  assistantThread: 'ds.assistant.thread.v1.',
  directorNotes: 'ds.assistant.director-notes.v1.',
  composerDrafts: 'ds.composer-draft.v1.',
  /** Questions from the reader that wait for the answer before them (services/reader/waitingAsks.ts). */
  readerAsks: 'ds.reader.asks.v1.',
  /** The comic this tab last showed, for coming back to it at once (components/comicstudio/live/studioSnapshot.ts). */
  studioSnapshot: 'ds.studio.lastSeen.v1.'
} as const;

export type IdentityRecord = keyof typeof IDENTITY_RECORDS;

/** The loaded stores' own memory sweeps (each store registers one when its module loads). */
const memorySweeps = new Set<(keep: string) => void>();

export const onForgetOtherIdentities = (sweep: (keep: string) => void): void => {
  memorySweeps.add(sweep);
};

/**
 * Keep only this identity's records: a sign-out, or another account signing in on this tab, drops the previous one's
 * thread, notes and drafts from memory and from this tab's storage. App calls it once the identity has settled.
 */
export const forgetOtherIdentities = (keep: string): void => {
  memorySweeps.forEach((sweep) => sweep(keep));
  try {
    const store = typeof window !== 'undefined' ? window.sessionStorage : null;
    if (!store) return;
    const prefixes = Object.values(IDENTITY_RECORDS);
    for (let i = store.length - 1; i >= 0; i--) {
      const k = store.key(i);
      const prefix = k ? prefixes.find((p) => k.startsWith(p)) : undefined;
      if (k && prefix && k !== prefix + keep) store.removeItem(k);
    }
  } catch {
    /* storage unavailable: memory is already clean */
  }
};
