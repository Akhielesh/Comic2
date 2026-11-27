// "Save to story" from the Universal Assistant (docs/features/universal-assistant.md § Save to story).
//
// A reply saves into the comic that was open when it was asked (the thread tags each question), never into one opened
// later. Where it goes depends on the comic:
// - A classic comic keeps it in its creative direction (`state.creativeDirection`), which the classic script analysis,
//   world builder and drawing read.
// - A Comic Studio (v4) comic has no such field: its Director reads only its conversation. The note waits here, per
//   account and per comic in this tab's sessionStorage, and the next time that comic opens the studio puts it in the
//   message box (the studio's own project-scoped first-draft prefill, ComicStudio `initialIdea`). Nothing is sent, and
//   nothing spends, until the person presses Send. The studio and the assistant never show at the same time
//   (services/assistantChrome.ts), so a note always waits for the next open.
// Every storage read and write sits in try/catch: a blocked storage keeps the notes for this page only.

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { Project } from '../types';
import { isStudioV4Project } from './studioDeepLink';

/** Where a reply saves: a classic comic's story, or a note for a Comic Studio comic's Director. */
export type StoryTarget = 'story' | 'director';

export const storyTargetOf = (project: Project | null | undefined): StoryTarget | null => {
  if (!project?.id) return null;
  return isStudioV4Project(project) ? 'director' : 'story';
};

export type StorySaveOutcome = 'saved' | 'full' | 'missing';

/**
 * Characters of notes one comic may hold. The studio saves any message longer than 6,000 characters as the comic's
 * source script (STEER_LIMITS.noteChars); this leaves room for the heading and the person's own words, so a waiting
 * note can never turn a message into a script.
 */
export const DIRECTOR_NOTES_MAX_CHARS = 4_000;
/** The line the notes open with in the message box, so the Director knows where they came from. */
export const DIRECTOR_NOTES_HEADING = 'Notes from my chat with the assistant:';

export interface DirectorNote {
  id: string;
  text: string;
  at: number;
}

type AccountNotes = Record<string, DirectorNote[]>;

export const DIRECTOR_NOTES_PREFIX = 'ds.assistant.director-notes.v1.';
const MAX_COMICS = 40;
const EMPTY_NOTES: readonly DirectorNote[] = Object.freeze([]) as readonly DirectorNote[];

const memory = new Map<string, AccountNotes>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

const storage = (): Storage | null => {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
};

const sanitizeNotes = (raw: unknown): AccountNotes => {
  const out: AccountNotes = {};
  if (!raw || typeof raw !== 'object' || (raw as { v?: unknown }).v !== 1) return out;
  const comics = (raw as { comics?: unknown }).comics;
  if (!comics || typeof comics !== 'object') return out;
  for (const [projectId, list] of Object.entries(comics as Record<string, unknown>).slice(0, MAX_COMICS)) {
    if (!projectId || projectId.length > 120 || !Array.isArray(list)) continue;
    let total = 0;
    const notes: DirectorNote[] = [];
    for (const n of list) {
      const note = n as { id?: unknown; text?: unknown; at?: unknown };
      if (typeof note?.id !== 'string' || !note.id || note.id.length > 80 || typeof note.text !== 'string' || !note.text.trim()) continue;
      total += note.text.length;
      if (total > DIRECTOR_NOTES_MAX_CHARS) break;
      notes.push({ id: note.id, text: note.text, at: typeof note.at === 'number' && Number.isFinite(note.at) ? note.at : 0 });
    }
    if (notes.length) out[projectId] = notes;
  }
  return out;
};

const read = (accountId: string): AccountNotes => {
  const cached = memory.get(accountId);
  if (cached) return cached;
  let loaded: AccountNotes = {};
  try {
    const raw = storage()?.getItem(DIRECTOR_NOTES_PREFIX + accountId);
    if (raw && raw.length <= 200_000) loaded = sanitizeNotes(JSON.parse(raw));
  } catch {
    loaded = {};
  }
  memory.set(accountId, loaded);
  return loaded;
};

const write = (accountId: string, next: AccountNotes) => {
  memory.set(accountId, next);
  try {
    const store = storage();
    if (store) {
      if (Object.keys(next).length) store.setItem(DIRECTOR_NOTES_PREFIX + accountId, JSON.stringify({ v: 1, comics: next }));
      else store.removeItem(DIRECTOR_NOTES_PREFIX + accountId);
    }
  } catch {
    /* private mode or a full quota: the notes still wait for this page */
  }
  notify();
};

/** The notes waiting for one comic's Director. */
export const directorNotesFor = (accountId: string | null | undefined, projectId: string | null | undefined): readonly DirectorNote[] =>
  accountId && projectId ? read(accountId)[projectId] ?? EMPTY_NOTES : EMPTY_NOTES;

const noteId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `note-${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** Keep a reply for a comic's Director. 'full' when it would pass DIRECTOR_NOTES_MAX_CHARS for that comic. */
export const addDirectorNote = (accountId: string, projectId: string, text: string): 'saved' | 'full' => {
  const clean = text.trim();
  if (!clean) return 'saved';
  const all = read(accountId);
  const notes = all[projectId] ?? [];
  const used = notes.reduce((n, note) => n + note.text.length, 0);
  if (used + clean.length > DIRECTOR_NOTES_MAX_CHARS) return 'full';
  const others = Object.keys(all).filter((id) => id !== projectId);
  // A bounded store: the comics with the oldest notes go first past MAX_COMICS.
  const kept = others.length >= MAX_COMICS ? others.slice(others.length - MAX_COMICS + 1) : others;
  const next: AccountNotes = {};
  for (const id of kept) next[id] = all[id];
  next[projectId] = [...notes, { id: noteId(), text: clean, at: Date.now() }];
  write(accountId, next);
  return 'saved';
};

/** What the message box receives when the comic opens: one id per set of notes, and the joined text. */
export interface DirectorSeed {
  id: string;
  text: string;
}

const SEED_PREFIX = 'assistant-notes:';

export const directorSeedOf = (notes: readonly DirectorNote[]): DirectorSeed | undefined => {
  if (!notes.length) return undefined;
  return {
    id: `${SEED_PREFIX}${notes[notes.length - 1].id}`,
    text: `${DIRECTOR_NOTES_HEADING}\n\n${notes.map((n) => n.text).join('\n\n')}`
  };
};

/** The notes went into the message box: forget them, up to and including the seed's last note (a newer one stays). */
export const consumeDirectorSeed = (accountId: string | null | undefined, projectId: string | null | undefined, seedId: string): void => {
  if (!accountId || !projectId || !seedId.startsWith(SEED_PREFIX)) return;
  const all = read(accountId);
  const notes = all[projectId];
  if (!notes) return;
  const last = notes.findIndex((n) => n.id === seedId.slice(SEED_PREFIX.length));
  if (last === -1) return;
  const rest = notes.slice(last + 1);
  const next: AccountNotes = { ...all };
  if (rest.length) next[projectId] = rest;
  else delete next[projectId];
  write(accountId, next);
};

/** Keep only the current account's notes (App calls it once the identity has settled, as for the idea drafts). */
export const forgetOtherDirectorNotes = (accountId: string | null): void => {
  let changed = false;
  for (const k of [...memory.keys()]) {
    if (k !== accountId) {
      memory.delete(k);
      changed = true;
    }
  }
  try {
    const store = storage();
    if (store) {
      for (let i = store.length - 1; i >= 0; i--) {
        const k = store.key(i);
        if (k?.startsWith(DIRECTOR_NOTES_PREFIX) && k !== (accountId ? DIRECTOR_NOTES_PREFIX + accountId : null)) store.removeItem(k);
      }
    }
  } catch {
    /* storage unavailable: memory is already clean */
  }
  if (changed) notify();
};

/** Test helper: empty the notes in memory (storage is the test's own to clear). */
export const resetDirectorNotesForTests = (): void => {
  memory.clear();
  notify();
};

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** The seed for the comic the studio is about to show (stable while the notes are unchanged). */
export const useDirectorSeed = (accountId: string | null | undefined, projectId: string | null | undefined): DirectorSeed | undefined => {
  const notes = useSyncExternalStore(subscribe, () => directorNotesFor(accountId, projectId), () => EMPTY_NOTES);
  return useMemo(() => directorSeedOf(notes), [notes]);
};

/** The consume callback for that seed. */
export const useConsumeDirectorSeed = (accountId: string | null | undefined, projectId: string | null | undefined) =>
  useCallback((seedId: string) => consumeDirectorSeed(accountId, projectId, seedId), [accountId, projectId]);

/**
 * Save one reply into its comic. `project` is the comic the question was asked about (looked up by the id the thread
 * kept), `updateProject` the classic project manager's update.
 */
export const saveReplyToStory = (
  input: {
    project: Project | null | undefined;
    accountId: string | null | undefined;
    updateProject: (id: string, updater: (prev: Project) => Partial<Project>) => void;
  },
  text: string
): StorySaveOutcome => {
  const { project, accountId } = input;
  const target = storyTargetOf(project);
  if (!project || !target) return 'missing';
  if (target === 'director') return accountId ? addDirectorNote(accountId, project.id, text) : 'missing';
  input.updateProject(project.id, (prev) => ({
    state: { ...prev.state, creativeDirection: [prev.state.creativeDirection, text].filter(Boolean).join('\n\n') }
  }));
  return 'saved';
};
