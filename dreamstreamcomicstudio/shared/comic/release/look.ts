// A comic's release look (PUB-1): the cover's masthead preset, title colour, kicker and badge, and the link card's design,
// as one comparable value. The Director's design_release card stores the look before and after its change, and its Undo
// writes the before back (free client ops) while the comic still has the after; the Publish sheet's summary row reads
// the words. Pure.

import type { ComicDoc, CoverTitleStyle } from '../doc.js';
import type { DocOp } from '../ops.js';
import { clearThird, mastheadBox, mastheadPreset, isMastheadPreset, thirdOf, type MastheadPresetId } from '../lettering/masthead.js';
import { coverFaces } from '../lettering/coverTitle.js';
import { CARD_TEMPLATE_LABEL, CARD_TONE_LABEL, normalizeCoverBadge, normalizeKicker, normalizeReleaseCard, HEX6, type CoverBadge, type ReleaseCard } from './card.js';

export interface ReleaseLook {
  preset?: MastheadPresetId;
  titleColor?: string;
  kicker?: string;
  badge?: CoverBadge;
  card?: ReleaseCard;
}

/** The Director's design card: the look before and after one design_release, with its Undo. */
export interface ReleaseLookCard {
  type: 'release_look';
  id: string;
  before: ReleaseLook;
  after: ReleaseLook;
  /**
   * The cover's exact title style before the change (null: it had none). The look leaves out where the title sits, so
   * Undo writes this back as it was instead of working the place out again from the preset.
   */
  beforeTitleStyle?: CoverTitleStyle | null;
}

const sig = (v: unknown) => JSON.stringify(v ?? null);

/** A stored look, cleaned (unknown keys and malformed values dropped). */
export const normalizeReleaseLook = (raw: unknown): ReleaseLook => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: ReleaseLook = {};
  if (isMastheadPreset(r.preset)) out.preset = r.preset;
  if (typeof r.titleColor === 'string' && HEX6.test(r.titleColor)) out.titleColor = r.titleColor.toLowerCase();
  const kicker = normalizeKicker(r.kicker);
  if (kicker) out.kicker = kicker;
  const badge = normalizeCoverBadge(r.badge);
  if (badge) out.badge = badge;
  const card = normalizeReleaseCard(r.card);
  if (card) out.card = card;
  return out;
};

/** The look a comic has now. */
export const releaseLookOf = (doc: Pick<ComicDoc, 'cover' | 'release'>): ReleaseLook => {
  const ts = doc.cover?.titleStyle;
  return normalizeReleaseLook({
    preset: ts?.preset,
    titleColor: typeof ts?.title?.textColor === 'string' ? ts.title.textColor : undefined,
    kicker: doc.cover?.kicker,
    badge: doc.cover?.badge,
    card: doc.release?.card
  });
};

export const sameReleaseLook = (a: ReleaseLook, b: ReleaseLook): boolean => sig(normalizeReleaseLook(a)) === sig(normalizeReleaseLook(b));

/**
 * The free client ops that take a comic from its look to `look` (a cover patch and a release op, only for what differs).
 * A masthead preset change moves the title to the preset's own place in the third it already sits in; a title that was
 * never placed goes to the preset's own third, or the clearest third when a face sits there (clearThird).
 */
export function releaseLookOps(doc: Pick<ComicDoc, 'cover' | 'release'>, look: ReleaseLook): DocOp[] {
  const now = releaseLookOf(doc);
  const ops: DocOp[] = [];
  const patch: Record<string, unknown> = {};
  if (sig(now.kicker) !== sig(look.kicker)) patch.kicker = look.kicker ?? null;
  if (sig(now.badge) !== sig(look.badge)) patch.badge = look.badge ?? null;
  if (now.preset !== look.preset || now.titleColor !== look.titleColor) {
    const ts: CoverTitleStyle = { ...(doc.cover?.titleStyle || {}) };
    if (look.preset) ts.preset = look.preset;
    else delete ts.preset;
    if (now.preset !== look.preset) {
      // The preset's own place for the title, kept in the third the person chose.
      ts.box = mastheadBox(look.preset, ts.box ? thirdOf(ts.box) : clearThird(look.preset, doc.cover ? coverFaces(doc as Pick<ComicDoc, 'cover'>) : []));
    }
    const title = { ...(ts.title || {}) } as Record<string, unknown>;
    if (look.titleColor) title.textColor = look.titleColor;
    else delete title.textColor;
    if (Object.keys(title).length) ts.title = title as CoverTitleStyle['title'];
    else delete ts.title;
    patch.titleStyle = ts;
  }
  if (Object.keys(patch).length) ops.push({ op: 'cover', patch: patch as never });
  if (sig(now.card) !== sig(look.card)) ops.push({ op: 'release', card: look.card ?? null });
  return ops;
}

/**
 * The Undo of a release look card: the look before, with the cover's title style put back exactly as it was (null when
 * there was none), so the title returns to the place it had. A card stored without it falls back to the look alone.
 */
export function releaseLookUndoOps(doc: Pick<ComicDoc, 'cover' | 'release'>, card: Pick<ReleaseLookCard, 'before' | 'beforeTitleStyle'>): DocOp[] {
  const ops = releaseLookOps(doc, normalizeReleaseLook(card.before));
  if (card.beforeTitleStyle === undefined) return ops;
  const exact = card.beforeTitleStyle ?? null;
  const same = sig(doc.cover?.titleStyle ?? null) === sig(exact);
  const at = ops.findIndex((o) => o.op === 'cover');
  const patch: Record<string, unknown> = at >= 0 ? { ...(ops[at] as Extract<DocOp, { op: 'cover' }>).patch } : {};
  if (same) delete patch.titleStyle;
  else patch.titleStyle = exact;
  const rest = ops.filter((o) => o.op !== 'cover');
  return Object.keys(patch).length ? [{ op: 'cover', patch: patch as never }, ...rest] : rest;
}

/** "Poster card · Storybook title · “Book one” · No. 2" (what the summary row and the card's line say). */
export const releaseLookWords = (look: ReleaseLook): string => {
  const parts: string[] = [];
  if (look.card && look.card.template !== 'cover') parts.push(`${CARD_TEMPLATE_LABEL[look.card.template]} card${look.card.tone && look.card.tone !== 'art' ? ` on ${CARD_TONE_LABEL[look.card.tone].toLowerCase()}` : ''}`);
  if (look.preset && look.preset !== 'classic') parts.push(`${mastheadPreset(look.preset).label} title`);
  if (look.kicker) parts.push(`“${look.kicker}”`);
  if (look.badge) parts.push(look.badge.text);
  return parts.join(' · ');
};
