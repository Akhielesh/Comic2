// The Read step's data in the doc: the key that says a page is already read, what a read still has to do, and the
// normalizers that load stored readings (older docs have none; newer keys this build does not know are kept). Pure,
// and light: doc.ts loads it through book.ts, so nothing here imports the pixel library.
//
// A page's reading belongs to one original photo, one cleanup recipe and one reading model:
// readKeyOf(photo, model) = hash16(original sha ‖ recipe hash ‖ model). A resume reads again only the pages whose key
// changed (a new recipe after Fix corners, a retaken photo, another model), so a read is never paid for twice.

import { hashString } from '../hash.js';
import type { CastKind, CharacterLook } from '../doc.js';
import {
  JOIN_WHYS,
  LINE_KINDS,
  UNCLEAR_WHYS,
  type BookCheck,
  type BookName,
  type BookText,
  type Box1000,
  type CoverFigure,
  type CoverRead,
  type HandmadeBook,
  type HandmadePhoto,
  type JoinWhy,
  type LineKind,
  type LineQuote,
  type PageRead,
  type ReadLease,
  type ReadLine,
  type UnclearWord
} from './types.js';

/** Bounds of a stored reading (a 24-page book stays well inside the doc's size check). */
export const READ_LIMITS = {
  linesPerPage: 80,
  lineChars: 400,
  unclearPerLine: 12,
  alts: 4,
  quotesPerLine: 12,
  names: 40,
  nameChars: 40,
  figures: 12,
  objects: 16,
  objectChars: 40,
  titleChars: 120,
  bylineHashes: 8
} as const;

/** Text on the cover and the story pages is read this many photos at a time (comicTextCapacity runs them). */
export const READ_PARALLEL = 3;
/** A read's lease: renewed with every page; a lease that runs out reads as interrupted. */
export const READ_LEASE_MS = 10 * 60_000;

// A local list (not doc.ts CAST_KINDS): doc.ts loads this module through book.ts.
const CAST_KINDS: readonly CastKind[] = ['person', 'animal', 'creature', 'robot', 'toy', 'vehicle', 'object'];

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

/** 16 hex characters from two FNV passes (dependency-free; the same on the phone and the server). */
export const hash16 = (s: string): string => `${hashString(s)}${hashString(`\u0001${s}`)}`;

/** The salted hash of one name token of the cover's by-line (privacy.ts: the comic's id is the salt). */
export const nameTokenHash = (salt: string, token: string): string => hash16(`${salt}|${token}`);

/**
 * The key of a photo's reading by `model`. The original's fingerprint (or its path, which is unique) ‖ recipe ‖ model.
 * A photo whose original was removed has no key any more: nothing can read it again (readMatches keeps its reading).
 */
export const readKeyOf = (photo: Pick<HandmadePhoto, 'ref' | 'recipeHash'>, model: string): string =>
  photo.ref ? hash16(`${photo.ref.hash || photo.ref.path}|${photo.recipeHash}|${model}`) : '';

/**
 * A reading (of the page or of the cover) still belongs to this photo as it is: made from its original and recipe by
 * `model`, or kept as it was because the original was removed (the photo can no longer change, so neither can it).
 */
export const readMatches = (photo: Pick<HandmadePhoto, 'ref' | 'recipeHash'>, read: { key: string; model: string }): boolean =>
  !photo.ref || read.key === readKeyOf(photo, read.model);

/** A photo's reading is current: ready, and made from this photo and recipe (by the model that made it). */
export const readIsCurrent = (photo: HandmadePhoto): boolean => {
  const r = photo.read;
  return !!r && r.status === 'ready' && readMatches(photo, r);
};

/** The cover's reading is current for the photo that is the cover now. */
export const coverReadIsCurrent = (book: HandmadeBook): boolean => {
  const cover = book.coverPhotoId ? book.photos.find((p) => p.id === book.coverPhotoId) : undefined;
  return !!cover && !!book.cover && !book.cover.failed && book.cover.photoId === cover.id && readMatches(cover, book.cover);
};

/** The story's photos in order: pages and drawings (never the cover, a blank page or something else). */
export const storyPhotos = (book: HandmadeBook): HandmadePhoto[] => {
  const byId = new Map(book.photos.map((p) => [p.id, p]));
  const out: HandmadePhoto[] = [];
  for (const it of book.order) {
    if (!('photoId' in it)) continue;
    const p = byId.get(it.photoId);
    if (p && p.id !== book.coverPhotoId && (p.role === 'page' || p.role === 'drawing')) out.push(p);
  }
  return out;
};

/**
 * The family set the story order themselves: they moved a page from where the writing put it, or answered a suspected
 * missing page. "The family's order is final": a later read places nothing and asks nothing about the order then.
 */
export const familyOrdered = (book: HandmadeBook): boolean => {
  if (book.order.some((it) => 'gapId' in it && it.state !== 'suspected')) return true;
  const solved = book.solvedOrder;
  if (!solved?.length) return false;
  const rank = new Map(solved.map((id, i) => [id, i]));
  let last = -1;
  for (const p of storyPhotos(book)) {
    const r = rank.get(p.id);
    if (r === undefined) continue;
    if (r < last) return true;
    last = r;
  }
  return false;
};

/** Pages that read with no words at all and are pictures: a finished reading, never a failure. */
export const isPicturePage = (r: PageRead | undefined): boolean =>
  !!r && r.status === 'ready' && (r.kind === 'drawing' || r.kind === 'blank') && !r.lines.some((l) => l.kind !== 'break' && /[\p{L}\p{N}]/u.test(l.text));

// ── Normalizers ──────────────────────────────────────────────────────────────

const clip = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, max) : '');

/** A per-mille box [x, y, w, h], clamped onto the page; null when it is not one. */
export const normalizeBox = (v: unknown): Box1000 | null => {
  if (!Array.isArray(v) || v.length !== 4 || !v.every(finite)) return null;
  const x = Math.max(0, Math.min(1000, Math.round(v[0])));
  const y = Math.max(0, Math.min(1000, Math.round(v[1])));
  const w = Math.max(0, Math.min(1000 - x, Math.round(v[2])));
  const h = Math.max(0, Math.min(1000 - y, Math.round(v[3])));
  return w > 0 && h > 0 ? [x, y, w, h] : null;
};

const normalizeUnclear = (raw: unknown, len: number): UnclearWord | null => {
  if (!isObject(raw) || !finite(raw.start) || !finite(raw.end)) return null;
  const start = Math.max(0, Math.min(len, Math.floor(raw.start)));
  const end = Math.max(start, Math.min(len, Math.floor(raw.end)));
  if (end <= start) return null;
  const why = (UNCLEAR_WHYS as readonly unknown[]).includes(raw.why) ? (raw.why as UnclearWord['why']) : 'faint';
  const out: UnclearWord = { start, end, guess: clip(raw.guess, 60), why };
  const alts = Array.isArray(raw.alts) ? raw.alts.map((a) => clip(a, 60)).filter(Boolean).slice(0, READ_LIMITS.alts) : [];
  if (alts.length) out.alts = alts;
  return out;
};

const normalizeQuote = (raw: unknown, len: number): LineQuote | null => {
  if (!isObject(raw) || !finite(raw.start) || !finite(raw.end)) return null;
  const start = Math.max(0, Math.min(len, Math.floor(raw.start)));
  const end = Math.max(start, Math.min(len, Math.floor(raw.end)));
  const out: LineQuote = { start, end };
  if (typeof raw.speakerId === 'string' && SAFE_ID.test(raw.speakerId)) out.speakerId = raw.speakerId;
  if (raw.unsure === true) out.unsure = true;
  return out;
};

export const normalizeReadLine = (raw: unknown): ReadLine | null => {
  if (!isObject(raw) || typeof raw.id !== 'string' || !SAFE_ID.test(raw.id)) return null;
  const box = normalizeBox(raw.box);
  if (!box) return null;
  const text = clip(raw.text, READ_LIMITS.lineChars);
  const kind: LineKind = (LINE_KINDS as readonly unknown[]).includes(raw.kind) ? (raw.kind as LineKind) : 'text';
  const out: ReadLine = { ...(raw as unknown as ReadLine), id: raw.id, text, box, conf: finite(raw.conf) ? Math.min(1, Math.max(0, raw.conf)) : 0, kind };
  if (typeof raw.tidy === 'string' && raw.tidy.trim()) out.tidy = clip(raw.tidy, READ_LIMITS.lineChars);
  else delete out.tidy;
  for (const k of ['agree', 'edited', 'checked', 'breakAfter', 'story'] as const) {
    if (raw[k] === true) out[k] = true;
    else delete out[k];
  }
  if (raw.cut === 'start' || raw.cut === 'end') out.cut = raw.cut;
  else delete out.cut;
  const unclear = (Array.isArray(raw.unclear) ? raw.unclear : []).map((u) => normalizeUnclear(u, text.length)).filter((u): u is UnclearWord => !!u).slice(0, READ_LIMITS.unclearPerLine);
  if (unclear.length) out.unclear = unclear;
  else delete out.unclear;
  const quotes = (Array.isArray(raw.quotes) ? raw.quotes : []).map((q) => normalizeQuote(q, text.length)).filter((q): q is LineQuote => !!q).slice(0, READ_LIMITS.quotesPerLine);
  if (quotes.length) out.quotes = quotes;
  else delete out.quotes;
  return out;
};

export const normalizePageRead = (raw: unknown): PageRead | undefined => {
  if (!isObject(raw) || typeof raw.key !== 'string' || !raw.key || typeof raw.model !== 'string') return undefined;
  const status = raw.status === 'ready' || raw.status === 'failed' || raw.status === 'unreadable' ? raw.status : 'failed';
  const kind = ['story', 'cover', 'drawing', 'blank', 'other'].includes(raw.kind as string) ? (raw.kind as PageRead['kind']) : 'story';
  const seen = new Set<string>();
  const lines: ReadLine[] = [];
  for (const l of Array.isArray(raw.lines) ? raw.lines : []) {
    const line = normalizeReadLine(l);
    if (!line || seen.has(line.id) || lines.length >= READ_LIMITS.linesPerPage) continue;
    seen.add(line.id);
    lines.push(line);
  }
  const out: PageRead = { ...(raw as unknown as PageRead), key: raw.key.slice(0, 64), status, model: raw.model.slice(0, 120), kind, startsMid: raw.startsMid === true, endsMid: raw.endsMid === true, lines };
  if (typeof raw.pageNumberSeen === 'string' && raw.pageNumberSeen.trim()) out.pageNumberSeen = clip(raw.pageNumberSeen, 8);
  else delete out.pageNumberSeen;
  if (raw.why === 'blurry' || raw.why === 'dark' || raw.why === 'no_text' || raw.why === 'error') out.why = raw.why;
  else delete out.why;
  return out;
};

const LOOK_KEYS: readonly (keyof CharacterLook)[] = ['summary', 'age', 'gender', 'build', 'face', 'hair', 'eyes', 'skin', 'outfit', 'palette', 'props', 'marks', 'species', 'markings'];

const normalizeFigure = (raw: unknown): CoverFigure | null => {
  if (!isObject(raw) || typeof raw.id !== 'string' || !SAFE_ID.test(raw.id)) return null;
  const box = normalizeBox(raw.box);
  if (!box) return null;
  const kind: CastKind = (CAST_KINDS as readonly unknown[]).includes(raw.kind) ? (raw.kind as CastKind) : 'person';
  const look: Partial<CharacterLook> = {};
  if (isObject(raw.look)) for (const k of LOOK_KEYS) if (typeof raw.look[k] === 'string' && (raw.look[k] as string).trim()) look[k] = clip(raw.look[k], 160);
  const out: CoverFigure = { id: raw.id, box, kind, look, palette: (Array.isArray(raw.palette) ? raw.palette : []).filter(isHex).slice(0, 8) };
  if (typeof raw.characterId === 'string' && SAFE_ID.test(raw.characterId)) out.characterId = raw.characterId;
  if (typeof raw.cropPath === 'string' && raw.cropPath) out.cropPath = raw.cropPath;
  return out;
};

export const normalizeCoverRead = (raw: unknown): CoverRead | undefined => {
  if (!isObject(raw) || typeof raw.key !== 'string' || typeof raw.model !== 'string' || typeof raw.photoId !== 'string' || !SAFE_ID.test(raw.photoId)) return undefined;
  const out: CoverRead = { key: raw.key.slice(0, 64), model: raw.model.slice(0, 120), photoId: raw.photoId, figures: [], objects: [], ...(raw.failed === true ? { failed: true as const } : {}) };
  if (isObject(raw.title)) {
    const box = normalizeBox(raw.title.box);
    const text = clip(raw.title.text, READ_LIMITS.titleChars).trim();
    if (box && text) out.title = { box, text };
  }
  if (isObject(raw.byline)) {
    const box = normalizeBox(raw.byline.box);
    const tokenHashes = (Array.isArray(raw.byline.tokenHashes) ? raw.byline.tokenHashes : []).filter((h): h is string => typeof h === 'string' && /^[0-9a-f]{16}$/.test(h)).slice(0, READ_LIMITS.bylineHashes);
    if (box) out.byline = { box, tokenHashes };
  }
  const ids = new Set<string>();
  for (const f of Array.isArray(raw.figures) ? raw.figures : []) {
    const fig = normalizeFigure(f);
    if (fig && !ids.has(fig.id) && out.figures.length < READ_LIMITS.figures) {
      ids.add(fig.id);
      out.figures.push(fig);
    }
  }
  for (const o of Array.isArray(raw.objects) ? raw.objects : []) {
    if (!isObject(o) || typeof o.id !== 'string' || !SAFE_ID.test(o.id) || ids.has(o.id) || out.objects.length >= READ_LIMITS.objects) continue;
    const box = normalizeBox(o.box);
    const name = clip(o.name, READ_LIMITS.objectChars).trim();
    if (!box || !name) continue;
    ids.add(o.id);
    out.objects.push({ id: o.id, box, name, ...(typeof o.cropPath === 'string' && o.cropPath ? { cropPath: o.cropPath } : {}) });
  }
  return out;
};

export const normalizeLease = (raw: unknown): ReadLease | undefined => {
  if (!isObject(raw) || !finite(raw.startedAt) || !finite(raw.leaseUntil) || typeof raw.model !== 'string') return undefined;
  const ids = Array.isArray(raw.photoIds) ? [...new Set(raw.photoIds.filter((id): id is string => typeof id === 'string' && SAFE_ID.test(id)))].slice(0, 30) : [];
  return { startedAt: raw.startedAt, leaseUntil: raw.leaseUntil, model: raw.model.slice(0, 120), ...(ids.length ? { photoIds: ids } : {}) };
};

/** The story order a read found (photo ids of this book, each once), or undefined. */
export const normalizeSolvedOrder = (raw: unknown, photoIds: ReadonlySet<string>): string[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const out = [...new Set(raw.filter((id): id is string => typeof id === 'string' && photoIds.has(id)))];
  return out.length ? out : undefined;
};

export const defaultBookText = (): BookText => ({ spelling: 'as_written', tags: 'keep', words: 0 });

export const normalizeBookText = (raw: unknown): BookText | undefined => {
  if (!isObject(raw)) return undefined;
  const out: BookText = {
    ...(raw as unknown as BookText),
    spelling: raw.spelling === 'tidy' ? 'tidy' : 'as_written',
    tags: raw.tags === 'drop' ? 'drop' : 'keep',
    words: finite(raw.words) && raw.words >= 0 ? Math.floor(raw.words) : 0
  };
  if (finite(raw.confirmedAt)) out.confirmedAt = raw.confirmedAt;
  else delete out.confirmedAt;
  if (typeof raw.narratorId === 'string' && SAFE_ID.test(raw.narratorId)) out.narratorId = raw.narratorId;
  else delete out.narratorId;
  if (typeof raw.hash === 'string' && raw.hash) out.hash = raw.hash.slice(0, 32);
  else delete out.hash;
  // The defaults with nothing confirmed are no choices at all (stored or not, the book reads the same).
  if (out.spelling === 'as_written' && out.tags === 'keep' && !out.narratorId && out.confirmedAt === undefined && !out.hash && !out.words) return undefined;
  return out;
};

export const normalizeNames = (raw: unknown): BookName[] | undefined => {
  if (!Array.isArray(raw)) return undefined;
  const ids = new Set<string>();
  const out: BookName[] = [];
  for (const n of raw) {
    if (!isObject(n) || typeof n.id !== 'string' || !SAFE_ID.test(n.id) || ids.has(n.id)) continue;
    const name = clip(n.name, READ_LIMITS.nameChars).trim();
    if (!name || out.length >= READ_LIMITS.names) continue;
    ids.add(n.id);
    out.push({ id: n.id, name });
  }
  return out;
};

export const normalizeJoins = (raw: unknown, photoIds: ReadonlySet<string>): Record<string, JoinWhy> | undefined => {
  if (!isObject(raw)) return undefined;
  const out: Record<string, JoinWhy> = {};
  for (const [k, v] of Object.entries(raw)) if (photoIds.has(k) && (JOIN_WHYS as readonly unknown[]).includes(v)) out[k] = v as JoinWhy;
  return out;
};

export const normalizeCheck = (raw: unknown): BookCheck | undefined => {
  if (!isObject(raw) || !finite(raw.at) || typeof raw.hash !== 'string') return undefined;
  const pagesOf = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).filter((n): n is number => finite(n) && n >= 0).map(Math.floor))].slice(0, 30);
  const blockedPages = pagesOf(raw.blockedPages);
  const finalPages = pagesOf(raw.finalPages).filter((n) => blockedPages.includes(n));
  return { blockedPages, ...(finalPages.length ? { finalPages } : {}), at: raw.at, hash: raw.hash.slice(0, 32), ...(raw.second === true ? { second: true as const } : {}) };
};

/** A name's id: lowercase letters and digits of the name (stable, so the same name read on two pages is one name). */
export const nameIdOf = (name: string): string => {
  const slug = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return slug ? `n_${slug}` : `n_${hash16(name).slice(0, 8)}`;
};

/**
 * A word's name tokens, the same on every side (the by-line's hashes, the cover's looks, the reader's description):
 * lowercase letters of any script with their marks taken off (accents, and the vowel signs of scripts that write them as
 * marks), split at anything that is not a letter, a possessive "'s" left off ("Zoë's" → "zoe", "Анна" → "анна").
 */
export const nameTokensOf = (text: string): string[] =>
  text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/['’]s(?!\p{L})/gu, '')
    .split(/[^\p{L}]+/u)
    .filter(Boolean);

/** The speaker id of the story's teller ("I"), when no name is picked. */
export const NARRATOR_ID = 'narrator';
