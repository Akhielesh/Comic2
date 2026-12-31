// What one drawn page asks for, in the comic's own words (docs/features/comic-studio-v4.md § One calm reply). Pure and
// free: it reads the notes the page's own check stored when it was drawn, never a picture and never a model. A note set
// aside is not a reason, and a page whose check belongs to an older drawing has none.

import type { ComicDoc, Page } from './doc.js';
import { savedReviewNotes } from './reviewNotes.js';

export interface PageReason {
  /** The note as part of a sentence: "the boat has nobody steering it" (no full stop, no panel number). */
  text: string;
  /** panel.n, when the note is about one panel. */
  panel?: number;
  /** The note it came from (ReviewNote.id). */
  noteId: string;
  /** A note the check called serious. */
  major: boolean;
  /** A safety note: it is told, never offered as something to fix here. */
  readOnly?: boolean;
}

const PANEL_AT = /^Panel (\d{1,2})\s*[·:]\s*/;

/** A note's first sentence, ready to follow a colon: lower case unless it opens with a name or "I". */
export function noteClause(text: string, names: readonly string[] = []): string {
  const first = text.trim().replace(PANEL_AT, '').split(/(?<=[.!?])\s/u)[0]?.replace(/[.!\s]+$/u, '') ?? '';
  const word = first.match(/^[\p{L}\p{M}'’]+/u)?.[0] ?? '';
  if (!word || word === 'I' || (word.length > 1 && word === word.toUpperCase())) return first;
  const bare = word.replace(/['’]s$/u, '').toLowerCase();
  const named = names.some((n) => n.trim().toLowerCase().split(/\s+/u).includes(bare)) && !/^(?:the|a|an|his|her|their|its)$/.test(bare);
  return named ? first : first[0].toLowerCase() + first.slice(1);
}

/** The one thing this drawn page's check says about it, the most serious first; null when nothing is left to say. */
export function pageReason(doc: ComicDoc, page: Page): PageReason | null {
  const live = savedReviewNotes(doc, page).filter((n) => !n.dismissed);
  if (!live.length) return null;
  const findings = Array.isArray(page.render.qc?.findings) ? page.render.qc.findings : [];
  const majorOf = (id: string): boolean => findings.some((f) => f?.id === id && f.severity === 'major');
  const note = live.find((n) => n.issueIndex === undefined && majorOf(n.id)) ?? live[0];
  const names = [...(doc.cast ?? []).map((c) => c.name), ...(doc.places ?? []).map((p) => p.name)].filter((n): n is string => typeof n === 'string');
  const text = noteClause(note.text, names);
  if (!text) return null;
  const at = Number(note.text.match(PANEL_AT)?.[1] ?? 0);
  return {
    text,
    ...(at && page.panels.some((p) => p.n === at) ? { panel: at } : {}),
    noteId: note.id,
    major: note.issueIndex === undefined && majorOf(note.id),
    ...(note.readOnly ? { readOnly: true } : {})
  };
}
