// Release design data (PUB-1; docs/features/publishing-releases.md): the cover's software extras (kicker, badge, where a
// cover cut from the book came from) and the link card (ComicDoc.release.card). Types, limits, normalizers and words.
// Pure, no network. doc.ts imports the normalizers (this file imports only types from doc.ts, so there is no cycle).
//
// Every field is optional and private to the owner's doc; the public snapshot copies only cover.kicker and cover.badge
// (server publication/snapshot.ts). A doc without them normalizes exactly as before.

import type { Box } from '../doc.js';
import { normalizeExtras, normalizePrint, type ReleaseExtras, type ReleasePrint } from './extras.js';

/** The six link-card designs. 'cover' is today's card, byte-identical (server ogImage.ts). */
export const CARD_TEMPLATES = ['cover', 'poster', 'panel', 'quote', 'issue', 'peek'] as const;
export type CardTemplate = (typeof CARD_TEMPLATES)[number];
/** The card's backdrop: the art blurred, paper, ink, or one colour taken from the art. */
export const CARD_TONES = ['art', 'paper', 'ink', 'colour'] as const;
export type CardTone = (typeof CARD_TONES)[number];

export const RELEASE_LIMITS = {
  /** The small line above the cover title ("A Moon Pirates story"). */
  kickerChars: 40,
  /** The cover badge ("No. 2", "Vol. 1"). */
  badgeChars: 12,
  /** The link card's one line. */
  lineChars: 40
} as const;

/** The cover badge. PUB-1 writes its words; a series number (PUB-2) is a later kind. */
export interface CoverBadge {
  kind: 'text';
  text: string;
}
/** Where a cover cut from the book came from (the free "From a picture in the book"). Private provenance. */
export interface CoverSource {
  kind: 'page';
  pageId: string;
  /** The part of the page's drawing, 0..1 of the image. */
  box: Box;
  /**
   * What the cover was before (its Undo puts exactly that back): the picture (`path`, or `none` when the comic had no
   * cover), its lettering mode, its reader description, and whether they had chosen to keep it as it was.
   */
  prev?: { path?: string; none?: true; lettering?: 'in_art' | 'overlay'; readerAlt?: string; kept?: true };
}
/** A picture for the card: a part of one drawn page. */
export interface CardCrop {
  pageId: string;
  box: Box;
}
export interface ReleaseCard {
  template: CardTemplate;
  /** The picture the Poster, Panel and Quote designs use (default: the cover, else the strongest crop). */
  crop?: CardCrop;
  /** The quoted line (Quote design): a line id of this comic. */
  quoteLineId?: string;
  /** The card's one line (≤ 40). */
  line?: string;
  tone?: CardTone;
  /** The colour tone's colour, picked from the art (#rrggbb). */
  swatch?: string;
}
export interface ReleaseState {
  v: 1;
  card?: ReleaseCard;
  /** PUB-4: the Extras section the owner picked (release/extras.ts). */
  extras?: ReleaseExtras;
  /** PUB-4: the owner's last print choices (release/extras.ts, release/print.ts). */
  print?: ReleasePrint;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
export const HEX6 = /^#[0-9a-fA-F]{6}$/;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** One line of plain text: control characters and line breaks out, spaces squashed, trimmed, cut to `max` characters. */
export const cleanLine = (raw: unknown, max: number): string => {
  if (typeof raw !== 'string') return '';
  const chars = Array.from(
    raw
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001F\u007F\u2028\u2029]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
  return chars.slice(0, max).join('').trim();
};

/** A part of an image, 0..1, at least 4% on each side, clamped inside the image; else undefined. */
export const normalizeCropBox = (raw: unknown): Box | undefined => {
  if (!isObj(raw)) return undefined;
  const nums = ['x', 'y', 'w', 'h'].map((k) => raw[k]);
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
  const [x0, y0, w0, h0] = nums as number[];
  const x = clamp01(x0);
  const y = clamp01(y0);
  const w = Math.min(1 - x, Math.max(0, w0));
  const h = Math.min(1 - y, Math.max(0, h0));
  if (w < 0.04 || h < 0.04) return undefined;
  return { x: r4(x), y: r4(y), w: r4(w), h: r4(h) };
};

export const normalizeKicker = (raw: unknown): string | undefined => cleanLine(raw, RELEASE_LIMITS.kickerChars) || undefined;

export const normalizeCoverBadge = (raw: unknown): CoverBadge | undefined => {
  if (!isObj(raw) || raw.kind !== 'text') return undefined;
  const text = cleanLine(raw.text, RELEASE_LIMITS.badgeChars);
  return text ? { kind: 'text', text } : undefined;
};

export const normalizeCoverSource = (raw: unknown): CoverSource | undefined => {
  if (!isObj(raw) || raw.kind !== 'page' || typeof raw.pageId !== 'string' || !SAFE_ID.test(raw.pageId)) return undefined;
  const box = normalizeCropBox(raw.box);
  if (!box) return undefined;
  const out: CoverSource = { kind: 'page', pageId: raw.pageId, box };
  if (isObj(raw.prev)) {
    const prev: NonNullable<CoverSource['prev']> = {};
    if (typeof raw.prev.path === 'string' && raw.prev.path && raw.prev.path.length <= 512) prev.path = raw.prev.path;
    else if (raw.prev.none === true) prev.none = true;
    if (raw.prev.lettering === 'in_art' || raw.prev.lettering === 'overlay') prev.lettering = raw.prev.lettering;
    if (typeof raw.prev.readerAlt === 'string' && raw.prev.readerAlt.trim()) prev.readerAlt = raw.prev.readerAlt.slice(0, 1600);
    if (raw.prev.kept === true && prev.path) prev.kept = true;
    out.prev = prev;
  }
  return out;
};

const normalizeCrop = (raw: unknown): CardCrop | undefined => {
  if (!isObj(raw) || typeof raw.pageId !== 'string' || !SAFE_ID.test(raw.pageId)) return undefined;
  const box = normalizeCropBox(raw.box);
  return box ? { pageId: raw.pageId, box } : undefined;
};

/** A well-formed card (unknown keys dropped, text cleaned); undefined when malformed. */
export const normalizeReleaseCard = (raw: unknown): ReleaseCard | undefined => {
  if (!isObj(raw) || !(CARD_TEMPLATES as readonly unknown[]).includes(raw.template)) return undefined;
  const card: ReleaseCard = { template: raw.template as CardTemplate };
  const crop = normalizeCrop(raw.crop);
  if (crop) card.crop = crop;
  if (typeof raw.quoteLineId === 'string' && SAFE_ID.test(raw.quoteLineId)) card.quoteLineId = raw.quoteLineId;
  const line = cleanLine(raw.line, RELEASE_LIMITS.lineChars);
  if (line) card.line = line;
  if ((CARD_TONES as readonly unknown[]).includes(raw.tone)) card.tone = raw.tone as CardTone;
  if (typeof raw.swatch === 'string' && HEX6.test(raw.swatch)) card.swatch = raw.swatch.toLowerCase();
  return card;
};

/** ComicDoc.release: kept only when it holds something well formed (absent stays absent). */
export const normalizeRelease = (raw: unknown): ReleaseState | undefined => {
  if (!isObj(raw)) return undefined;
  const card = normalizeReleaseCard(raw.card);
  const extras = normalizeExtras(raw.extras);
  const print = normalizePrint(raw.print);
  if (!card && !extras && !print) return undefined;
  return { v: 1, ...(card ? { card } : {}), ...(extras ? { extras } : {}), ...(print ? { print } : {}) };
};

/** The release with one part set (or cleared with undefined); undefined when nothing is left. */
export const withReleasePart = <K extends 'card' | 'extras' | 'print'>(release: ReleaseState | undefined, key: K, value: ReleaseState[K] | undefined): ReleaseState | undefined => {
  const next: ReleaseState = { ...(release ?? { v: 1 }), v: 1 };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next.card || next.extras || next.print ? next : undefined;
};

/** The template's name, as the tiles and the summary row say it. */
export const CARD_TEMPLATE_LABEL: Record<CardTemplate, string> = {
  cover: 'Cover',
  poster: 'Poster',
  panel: 'Panel',
  quote: 'Quote',
  issue: 'Issue',
  peek: 'Peek inside'
};
export const CARD_TONE_LABEL: Record<CardTone, string> = { art: 'Art', paper: 'Paper', ink: 'Ink', colour: 'Colour' };

/** The card a comic has: its own design, else today's Cover card. */
export const releaseCardOf = (doc: { release?: ReleaseState }): ReleaseCard => doc.release?.card ?? { template: 'cover' };

/** The Issue design needs a number to draw: the badge's first number ("No. 2" → "2"), else undefined. */
export const issueNumeralOf = (badge: CoverBadge | undefined): string | undefined => {
  const m = badge?.text ? /\d{1,4}/.exec(badge.text) : null;
  return m ? m[0] : undefined;
};
