// "Save to story" from the Universal Assistant (docs/features/universal-assistant.md § Save to story).
//
// A reply saves into the comic that was open when it was asked (the thread tags each question), never into one opened
// later. Where it goes depends on the comic:
// - A classic comic keeps it in its creative direction (`state.creativeDirection`), which the classic script analysis,
//   world builder and drawing read.
// - A Comic Studio (v4) comic has no such field: its Director reads only its conversation. The note waits here, per
//   account and per comic in this tab's sessionStorage, and the next time that comic opens the studio puts it in the
//   message box (ComicStudio reads it with useDirectorSeed and hands it to the box's project-scoped first-draft
//   prefill, StudioComposer `initialIdea`). Nothing is sent, and
//   nothing spends, until the person presses Send. The studio and the assistant never show at the same time
//   (services/assistantChrome.ts), so a note always waits for the next open, and it keeps waiting until a message
//   goes from that box: a comic opened and left without Send gets the notes again next time.
// The notes live in a per-identity store (services/identityStore.ts): a blocked storage keeps them for this page only.

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { Project } from '../types';
import { createIdentityStore } from './identityStore';
import { IDENTITY_RECORDS } from './sessionIdentity';
import { isStudioV4Project } from './studioDeepLink';

/** Where a reply saves: a classic comic's story, or a note for a Comic Studio comic's Director. */
export type StoryTarget = 'story' | 'director';

export const storyTargetOf = (project: Project | null | undefined): StoryTarget | null => {
  if (!project?.id) return null;
  return isStudioV4Project(project) ? 'director' : 'story';
};

/**
 * 'full': notes already wait for that comic and this one would pass the cap; 'too-long': this reply alone is past it
 * (a long outline), so no amount of sending first would make room; 'missing': the comic is not here.
 */
export type StorySaveOutcome = 'saved' | 'full' | 'too-long' | 'missing';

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

export const DIRECTOR_NOTES_PREFIX = IDENTITY_RECORDS.directorNotes;
const MAX_COMICS = 40;
const EMPTY_NOTES: readonly DirectorNote[] = Object.freeze([]) as readonly DirectorNote[];
const NO_NOTES: AccountNotes = Object.freeze({}) as AccountNotes;

const sanitizeNotes = (raw: unknown): AccountNotes => {
  const out: AccountNotes = {};
  if (!raw || typeof raw !== 'object' || (raw as { v?: unknown }).v !== 1) return NO_NOTES;
  const comics = (raw as { comics?: unknown }).comics;
  if (!comics || typeof comics !== 'object') return NO_NOTES;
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

const notesStore = createIdentityStore<AccountNotes>('directorNotes', {
  empty: NO_NOTES,
  maxChars: 200_000,
  decode: sanitizeNotes,
  encode: (comics) => (Object.keys(comics).length ? JSON.stringify({ v: 1, comics }) : null)
});
const read = notesStore.read;
const write = notesStore.write;

/** The notes waiting for one comic's Director. */
export const directorNotesFor = (accountId: string | null | undefined, projectId: string | null | undefined): readonly DirectorNote[] =>
  accountId && projectId ? read(accountId)[projectId] ?? EMPTY_NOTES : EMPTY_NOTES;

const noteId = (): string =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : `note-${Date.now()}-${Math.random().toString(36).slice(2)}`;

/**
 * Keep a reply for a comic's Director. 'too-long' when the reply alone passes DIRECTOR_NOTES_MAX_CHARS, 'full' when the
 * notes already waiting for that comic leave no room for it.
 */
export const addDirectorNote = (accountId: string, projectId: string, text: string): 'saved' | 'full' | 'too-long' => {
  const clean = text.trim();
  if (!clean) return 'saved';
  if (clean.length > DIRECTOR_NOTES_MAX_CHARS) return 'too-long';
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

/**
 * What the message box receives when the comic opens: one id per set of notes, the joined text, the hint above the
 * box, and keepUntilSent (the studio forgets the notes only once a message goes from that box, never on prefill).
 */
export interface DirectorSeed {
  id: string;
  text: string;
  hint: string;
  keepUntilSent: true;
  /**
   * Each note on its own, by id (the last one's id is the seed's). A box whose draft already holds some of them (the
   * comic was opened and left without Send, then the assistant saved another) adds only the new ones.
   */
  parts: Array<{ id: string; text: string }>;
}

export const DIRECTOR_NOTES_HINT = 'Your notes from the assistant are ready. Review them, then Send to the Director.';

const SEED_PREFIX = 'assistant-notes:';

export const directorSeedOf = (notes: readonly DirectorNote[]): DirectorSeed | undefined => {
  if (!notes.length) return undefined;
  return {
    id: `${SEED_PREFIX}${notes[notes.length - 1].id}`,
    text: `${DIRECTOR_NOTES_HEADING}\n\n${notes.map((n) => n.text).join('\n\n')}`,
    hint: DIRECTOR_NOTES_HINT,
    keepUntilSent: true,
    parts: notes.map((n) => ({ id: `${SEED_PREFIX}${n.id}`, text: n.text }))
  };
};

/** A message carrying the notes went out: forget them, up to and including the seed's last note (a newer one stays). */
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

/** Test helper: empty the notes in memory, as a reload does (storage is the test's own to clear). */
export const resetDirectorNotesForTests = (): void => notesStore.resetForTests();

/** The seed for the comic the studio is about to show (stable while the notes are unchanged). */
export const useDirectorSeed = (accountId: string | null | undefined, projectId: string | null | undefined): DirectorSeed | undefined => {
  const notes = useSyncExternalStore(notesStore.subscribe, () => directorNotesFor(accountId, projectId), () => EMPTY_NOTES);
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
