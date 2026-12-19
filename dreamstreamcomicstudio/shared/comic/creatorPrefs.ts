// Creator preferences (dr-chatlink): the defaults a person keeps for their next comics, saved ONLY when they tap
// "Remember for my next comics" (Comic settings), as memory rows (product 'comic_studio', kinds 'style' and
// 'preference'; server/src/services/userMemory.ts). The Director reads them once per turn as a CREATOR PREFERENCES
// block of at most 600 characters (time-boxed, fail-open) and starts a new comic on them, saying so.
//
// What a row may hold: the look's name and preset, and the book's format (kind, page shape, reading direction, colour,
// lettering language). Never a voice (how the Director talks is KID-1's account setting), an age or audience, a rating,
// the story, the cast or anyone's name. Not offered to young creators (owner decision 6). Pure and server-safe.

import type { ComicDoc } from './doc.js';
import { languageName } from '../appLanguage.js';

export const CREATOR_PREFS_PRODUCT = 'comic_studio';
export const CREATOR_PREF_KINDS = ['style', 'preference'] as const;
export type CreatorPrefKind = (typeof CREATOR_PREF_KINDS)[number];
export interface CreatorPrefItem {
  kind: CreatorPrefKind;
  content: string;
}

/** The whole CREATOR PREFERENCES block, header included. */
export const CREATOR_PREFS_BLOCK_MAX = 600;
const LOOK_NAME_MAX = 80;
const PRESET_ID = /^[a-z0-9][a-z0-9_-]{0,47}$/i;

const KIND_WORDS: Readonly<Record<string, string>> = { comic: 'comic book', manga: 'manga', webtoon: 'webtoon', strip: 'comic strip', storybook: 'storybook' };
const COLOR_WORDS: Readonly<Record<string, string>> = { color: 'full colour', bw: 'black and white', limited: 'limited colour' };

const clip = (value: unknown, max: number): string => {
  const s = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
};

/** What "Remember for my next comics" saves from this comic: its look and its format, nothing else. */
export function creatorPreferenceItems(doc: Pick<ComicDoc, 'style' | 'format'> | null | undefined): CreatorPrefItem[] {
  const out: CreatorPrefItem[] = [];
  const name = clip(doc?.style?.name, LOOK_NAME_MAX);
  const preset = typeof doc?.style?.presetId === 'string' && PRESET_ID.test(doc.style.presetId) ? doc.style.presetId : '';
  if (doc?.style && doc.style.status !== 'empty' && (name || preset)) {
    out.push({ kind: 'style', content: `Comic look: ${name || preset}${preset && name ? ` (preset ${preset})` : ''}` });
  }
  const f = doc?.format;
  if (f && KIND_WORDS[f.kind]) {
    const parts = [
      KIND_WORDS[f.kind],
      typeof f.pageAspect === 'string' && /^\d{1,2}:\d{1,2}$/.test(f.pageAspect) ? `${f.pageAspect} pages` : '',
      f.readingDirection === 'rtl' ? 'read right to left' : 'read left to right',
      COLOR_WORDS[f.colorMode] ?? '',
      f.lettering === 'in_art' ? 'lettering painted in' : 'lettering on top',
      `lettered in ${languageName(f.language || 'en')}`
    ].filter(Boolean);
    out.push({ kind: 'preference', content: `Comic format: ${parts.join(' · ')}` });
  }
  return out;
}

/** True for a stored row this block may read (the person's own comic preferences, nothing else). */
export const isCreatorPrefRow = (row: { product?: unknown; kind?: unknown; content?: unknown }): boolean =>
  row?.product === CREATOR_PREFS_PRODUCT && (CREATOR_PREF_KINDS as readonly unknown[]).includes(row.kind) && typeof row.content === 'string' && row.content.trim().length > 0;

const HEADER =
  'CREATOR PREFERENCES (defaults this person saved with "Remember for my next comics"; their words in this comic always win). On a comic with no look or format chosen yet, start from these with the free tools and say so in one line:';

/**
 * Whether the block can still change anything on this comic (the header's condition): while it has no look yet, or no
 * page planned yet (a plan settles the format). Once it has both, the Director's turn reads no preferences and its
 * prompt carries no block. A missing style or page list (an older comic) counts as not chosen.
 */
export const creatorPrefsCanApply = (doc: Pick<ComicDoc, 'style' | 'pages'> | null | undefined): boolean =>
  !doc?.style || doc.style.status === 'empty' || !(Array.isArray(doc.pages) && doc.pages.length > 0);

/** The Director's block from the stored rows: at most CREATOR_PREFS_BLOCK_MAX characters, or null when nothing fits. */
export function creatorPreferencesBlock(rows: readonly { product?: unknown; kind?: unknown; content?: unknown }[]): string | null {
  const lines: string[] = [];
  let used = HEADER.length;
  for (const row of rows) {
    if (!isCreatorPrefRow(row)) continue;
    const line = `\n- ${clip(row.content, 200)}`;
    if (used + line.length > CREATOR_PREFS_BLOCK_MAX) break;
    if (lines.includes(line)) continue;
    lines.push(line);
    used += line.length;
  }
  return lines.length ? HEADER + lines.join('') : null;
}
