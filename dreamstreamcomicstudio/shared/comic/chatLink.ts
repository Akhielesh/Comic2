// Chat and Comic Studio as one (dr-chatlink): where a comic stands, as Chat may read it.
//
// The projects row is the listing record the dashboard and Chat's DreamStream switch read. Every private save mirrors
// this small status onto it (server/src/comic/store.ts buildLegacyProjectState): the SH-A stage facts (counts and keys,
// stage.ts) and what waits on the person (attention.ts needsYouOf, its `why` key). Nothing else: no script, no
// conversation, no prices, no asset paths. A public row never carries it (anyone can read a public row's state).
//
// Pure and server-safe. A series or collection has no stages (workspaceActivity.ts) and gets no status.

import type { ComicDoc } from './doc.js';
import { needsYouOf, type NeedsWhy } from './attention.js';
import { readStageFacts, stageFacts, stageView, type StageFacts } from './stage.js';

export const NEEDS_WHY: readonly NeedsWhy[] = ['approval', 'question', 'credit', 'plan', 'style'];

/** The status mirrored onto a private projects row (`state.studioStatus`). */
export interface ComicStatusMirror {
  v: 1;
  stage: StageFacts;
  /** What the comic waits on the person for, or null. */
  needs: NeedsWhy | null;
}

/** The doc's status, or null for a series or collection (no stages) and for a doc that cannot be read. */
export function comicStatusOf(doc: ComicDoc | null | undefined): ComicStatusMirror | null {
  if (!doc || doc.set) return null;
  try {
    const stage = stageFacts(doc);
    // `young` and `payer` are studio-only details; the mirror keeps the facts a list reads (readStageFacts' shape).
    const facts = readStageFacts(stage);
    if (!facts) return null;
    return { v: 1, stage: facts, needs: needsYouOf(doc)?.why ?? null };
  } catch {
    return null;
  }
}

/** A stored status read back whole, or null: an older row without one, or anything malformed, never a guessed stage. */
export function readComicStatus(raw: unknown): ComicStatusMirror | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as { v?: unknown; stage?: unknown; needs?: unknown };
  if (value.v !== 1) return null;
  const stage = readStageFacts(value.stage);
  if (!stage) return null;
  const needs = typeof value.needs === 'string' && (NEEDS_WHY as readonly string[]).includes(value.needs) ? (value.needs as NeedsWhy) : null;
  return { v: 1, stage, needs };
}

/** What the comic waits on, in the studio's plain words (English chrome, decision 24). */
export const NEEDS_WORDS: Readonly<Record<NeedsWhy, string>> = {
  approval: 'Waiting for your OK',
  question: 'The Director asked you something',
  credit: 'Waiting for more allowance or a key',
  plan: 'The page plan waits for your OK',
  style: 'A look waits for you to pick it'
};

/** The status as words: the studio's own status line, and what it waits on (when anything). */
export function comicStatusWords(status: ComicStatusMirror): { word: string; progress: string; line: string; next: string; waiting: string | null } {
  const view = stageView(status.stage);
  return { word: view.word, progress: view.progress, line: view.line, next: view.next.label, waiting: status.needs ? NEEDS_WORDS[status.needs] : null };
}
