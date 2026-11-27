// The cast of a handmade book: who the child drew, who is only in the words, and the things the story names. Pure.
//
//   Figures   a figure on the cover the family named ("Who's this?") is that cast member: the build crops it and adopts
//             the crop as their sheet (artSource 'artwork'), so no sheet is ever drawn for them.
//   Picks     a figure or a thing boxed on another photo, or a drawing snapped for someone: the same treatment.
//   Words     a person named at least twice in the story (or who speaks) with no drawing is a support character whose
//             look comes from the story's own words; they are drawn the way the cover draws people (NB-4).
//   Props     a thing drawn on the cover whose name the story uses becomes a prop (kind object), adopted the same way.

import type { CastKind, Character, CharacterLook, ComicDoc } from '../doc.js';
import { normalizeBox } from './reading.js';
import { NARRATOR_ID, nameTokensOf } from './reading.js';
import type { SourceBook } from './source.js';
import type { BookBuild, BookName, CoverFigure, HandmadeBook, HandmadePick } from './types.js';

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Picks a book holds, at most. */
export const PICKS_MAX = 24;

/** The cast id of a name found in the words (n_mia → hm_mia): the same on every device, so a chip names one character. */
export const castIdOfName = (nameId: string): string => `hm_${nameId.replace(/^n_/, '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 56) || 'someone'}`;

/** The pick a family's snapped drawing for the look uses (one a book: a new snap replaces it). */
export const LOOK_PICK_ID = 'pick_look';

/** The cast id of a thing drawn on the cover (a prop). */
export const propIdOf = (objectId: string): string => `hm_obj_${objectId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 52)}`;

export const normalizePick = (raw: unknown): HandmadePick | null => {
  if (!isObject(raw) || typeof raw.id !== 'string' || !SAFE_ID.test(raw.id) || typeof raw.photoId !== 'string' || !SAFE_ID.test(raw.photoId)) return null;
  const box = normalizeBox(raw.box);
  if (!box) return null;
  const out: HandmadePick = { id: raw.id, photoId: raw.photoId, box, kind: raw.kind === 'prop' ? 'prop' : raw.kind === 'look' ? 'look' : 'figure' };
  if (out.kind !== 'look' && typeof raw.characterId === 'string' && SAFE_ID.test(raw.characterId)) out.characterId = raw.characterId;
  if (typeof raw.cropPath === 'string' && raw.cropPath) out.cropPath = raw.cropPath;
  return out;
};

export const normalizePicks = (raw: unknown, photoIds: ReadonlySet<string>): HandmadePick[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: HandmadePick[] = [];
  for (const r of raw) {
    const p = normalizePick(r);
    if (!p || seen.has(p.id) || !photoIds.has(p.photoId) || out.length >= PICKS_MAX) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out.length ? out : undefined;
};

/** Bound lines waiting for a confirm (line id → its lettered text); undefined when none. */
export const normalizeRefill = (raw: unknown): Record<string, string> | undefined => {
  if (!isObject(raw)) return undefined;
  const out: Record<string, string> = {};
  let n = 0;
  for (const [id, text] of Object.entries(raw)) {
    if (n >= 600 || !SAFE_ID.test(id) || typeof text !== 'string') continue;
    out[id] = text.slice(0, 2000);
    n += 1;
  }
  return n ? out : undefined;
};

export const normalizeBuild = (raw: unknown): BookBuild | undefined => {
  if (!isObject(raw) || typeof raw.at !== 'number' || !Number.isFinite(raw.at) || typeof raw.hash !== 'string') return undefined;
  return {
    at: raw.at,
    hash: raw.hash.slice(0, 32),
    ...(typeof raw.board === 'string' && raw.board ? { board: raw.board } : {}),
    ...(typeof raw.boardKey === 'string' && raw.boardKey ? { boardKey: raw.boardKey.slice(0, 32) } : {})
  };
};

// ── Who is in the story ──────────────────────────────────────────────────────

/** How often each name's words appear in the story (a name counts once per mention), and who speaks. */
export const nameMentions = (src: SourceBook, names: readonly BookName[]): Map<string, { mentions: number; speaks: number }> => {
  const out = new Map<string, { mentions: number; speaks: number }>();
  const firstToken = new Map<string, string>();
  for (const n of names) {
    const t = nameTokensOf(n.name)[0];
    if (t) firstToken.set(t, n.id);
    out.set(n.id, { mentions: 0, speaks: 0 });
  }
  for (const tok of src.tokens) {
    const t = nameTokensOf(tok)[0];
    const id = t ? firstToken.get(t) : undefined;
    if (id) out.get(id)!.mentions += 1;
  }
  for (const scene of src.scenes) for (const g of scene.segments) if (g.kind === 'speech' && g.speakerId && out.has(g.speakerId)) out.get(g.speakerId)!.speaks += 1;
  return out;
};

const LOOK_WORDS = /\b(hair|ponytail|braid|plait|curl|curly|dress|skirt|shirt|top|jumper|sweater|coat|hat|cap|shoes|boots|glasses|tall|short|little|big|small|tiny|old|young|baby|eyes|ears|tail|fur|bushy|spots|spotty|stripes|stripy|wings|wore|wears|wearing|red|blue|green|yellow|pink|purple|orange|brown|black|white|gr[ae]y|blond|blonde|ginger)\b/i;

/** The story's own words about a person (up to two sentences that name them and say how they look), as a look. */
export const textLookOf = (src: SourceBook, name: string): CharacterLook => {
  const key = nameTokensOf(name)[0];
  const said: string[] = [];
  for (const s of src.sentences) {
    if (said.length >= 2) break;
    const words = src.tokens.slice(s.from, s.to);
    if (!key || !words.some((w) => nameTokensOf(w)[0] === key)) continue;
    const text = words.join(' ');
    if (LOOK_WORDS.test(text)) said.push(text.slice(0, 160));
  }
  return { summary: said.length ? `In the story: ${said.join(' ')}`.slice(0, 300) : 'Drawn the way the cover draws people.' };
};

/** A thing's name appears in the story's words ("car", "the flag"). */
export const storyNames = (src: SourceBook, thing: string): boolean => {
  const words = thing.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
  if (!words.length) return false;
  const tokens = new Set(src.tokens.map((t) => t.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')));
  const head = words[words.length - 1].replace(/[^\p{L}\p{N}]/gu, '');
  return tokens.has(head) || tokens.has(`${head}s`) || (head.endsWith('s') && tokens.has(head.slice(0, -1)));
};

/** Where a cast member's drawing comes from: a cover figure, a pick, or nothing yet (drawn like the cover). */
export type CastDrawing = { from: 'cover'; figure: CoverFigure } | { from: 'pick'; pick: HandmadePick } | { from: 'words' };

export interface CastEntry {
  characterId: string;
  name: string;
  kind: CastKind;
  drawing: CastDrawing;
  /** The look from the cover read (a figure) or the story's own words (a name only in the text). */
  look: CharacterLook;
  /** A name only in the words, made a support character by the build. */
  fromWords?: boolean;
}

/**
 * The cast the book makes: every named figure and pick (its drawing), every recurring name in the words with no drawing
 * yet, and the props the story names. A drawing on a pick wins over none; the cover's wins over a pick of the same person.
 */
export function castPlanOf(doc: Pick<ComicDoc, 'cast'>, book: HandmadeBook, src: SourceBook): CastEntry[] {
  const out = new Map<string, CastEntry>();
  const nameOf = (id: string) => doc.cast.find((c) => c.id === id)?.name ?? (book.names ?? []).find((n) => castIdOfName(n.id) === id)?.name ?? '';
  for (const f of book.cover?.figures ?? []) {
    if (!f.characterId) continue;
    const name = nameOf(f.characterId);
    if (!name) continue;
    out.set(f.characterId, { characterId: f.characterId, name, kind: f.kind, drawing: { from: 'cover', figure: f }, look: { summary: '', ...f.look } });
  }
  // The latest pick of each person wins ("Pick another" replaces the one before); the cards keep the picks' order.
  const latest = new Map<string, string>();
  for (const p of book.picks ?? []) if (p.kind !== 'look' && p.characterId) latest.set(p.characterId, p.id);
  for (const p of book.picks ?? []) {
    if (p.kind === 'look' || !p.characterId || latest.get(p.characterId) !== p.id || out.has(p.characterId)) continue;
    const name = nameOf(p.characterId);
    if (!name) continue;
    out.set(p.characterId, { characterId: p.characterId, name, kind: p.kind === 'prop' ? 'object' : 'person', drawing: { from: 'pick', pick: p }, look: { summary: '' } });
  }
  const mentions = nameMentions(src, book.names ?? []);
  for (const n of book.names ?? []) {
    const id = castIdOfName(n.id);
    if (out.has(id)) continue;
    const m = mentions.get(n.id);
    const narrator = book.text?.narratorId === n.id;
    if (!narrator && (!m || (m.mentions < 2 && m.speaks < 1))) continue;
    out.set(id, { characterId: id, name: n.name, kind: 'person', drawing: { from: 'words' }, look: textLookOf(src, n.name), fromWords: true });
  }
  for (const o of book.cover?.objects ?? []) {
    const id = propIdOf(o.id);
    if (out.has(id) || !storyNames(src, o.name)) continue;
    const name = o.name.trim().replace(/^(?:a|an|the)\s+/i, '');
    out.set(id, { characterId: id, name: name.charAt(0).toUpperCase() + name.slice(1), kind: 'object', drawing: { from: 'cover', figure: { id: o.id, box: o.box, kind: 'object', look: {}, palette: [], ...(o.cropPath ? { cropPath: o.cropPath } : {}) } }, look: { summary: `The ${name}, drawn on the cover.` } });
  }
  return [...out.values()];
}

/** The cast id a source speaker id (a name id, or the narrator) letters as, when that cast member exists. */
export const speakerCastId = (doc: Pick<ComicDoc, 'cast'>, book: HandmadeBook, speakerId: string | undefined): string | undefined => {
  if (!speakerId) return undefined;
  const nameId = speakerId === NARRATOR_ID ? book.text?.narratorId : speakerId;
  if (!nameId) return undefined;
  const id = castIdOfName(nameId);
  return doc.cast.some((c) => c.id === id) ? id : undefined;
};

/** The cast members whose sheet is the artist's own drawing (adopted, never drawn). */
export const artworkCast = (cast: readonly Character[]): Character[] => cast.filter((c) => c.artSource === 'artwork');
