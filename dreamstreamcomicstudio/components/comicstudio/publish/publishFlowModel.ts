// The Publish sheet's model (PUB-1; docs/features/publishing-releases.md). Pure: who the sheet is for, the taps from
// opening Share to a live link, the one readiness line, the "Look · …" summary, the picture and line suggestions the
// designers offer, the link card's plan, and the free ops every design tap sends. The sheet, the designers and the
// Gallery all read it; nothing here spends or calls the network.

import type { ComicDoc, CoverTitleStyle } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import type { StudioCaps } from '../../../shared/comic/capabilities';
import type { PublicationOwnerView } from '../../../shared/comic/publication';
import { RELEASE_LIMITS, cleanLine, releaseCardOf, type CardCrop, type CardTemplate, type CardTone, type ReleaseCard } from '../../../shared/comic/release/card';
import { releaseLookOf, releaseLookOps, releaseLookWords, type ReleaseLook } from '../../../shared/comic/release/look';
import { cardInputOf, cardMeta, cardTemplateReady } from '../../../shared/comic/release/cardInput';
import { CARD_CROP_ASPECT, cardLayout, type CardLayoutPlan } from '../../../shared/comic/release/cardLayout';
import { cropPick, type CropPick } from '../../../shared/comic/release/cropPick';
import { quotePick } from '../../../shared/comic/release/quotePick';
import { copyFactsOf, passingCopy } from '../../../shared/comic/release/copyCheck';
import { mastheadBox, mastheadPreset, thirdOf, type CoverThird, type MastheadPresetId } from '../../../shared/comic/lettering/masthead';
import type { Measure } from '../../../shared/comic/lettering/layout';
import { comicTitle } from '../share/shareModel';

/** Who the sheet is for: a kid sees the simple form (big buttons, three pictures, no templates). */
export type PublishAudience = 'kid' | 'adult';
export const audienceOf = (caps: Pick<StudioCaps, 'simple' | 'youngCreator'> | null | undefined): PublishAudience => (caps?.simple || caps?.youngCreator ? 'kid' : 'adult');

/**
 * The taps from a closed sheet to a live link: a comic that opens on its family link (a kid's, a handmade book) needs
 * Share and Publish; any other comic needs Share, the link choice and Publish. The tests hold the sheet to these.
 */
export const publishTapPath = (preselectLink: boolean): string[] => (preselectLink ? ['Share', 'Publish'] : ['Share', 'Link only', 'Publish']);

/** "Look · Poster card · Storybook title", or what the comic has when nothing was designed. */
export const lookSummary = (doc: Pick<ComicDoc, 'cover' | 'release'>): string => {
  const words = releaseLookWords(releaseLookOf(doc));
  return `Look · ${words || 'As drawn · Cover card'}`;
};

/** The first row that is not ready (PublishPanel's readiness rows), or "Ready to publish". */
export const readinessLine = (rows: ReadonlyArray<{ ok: boolean | 'warn'; text: string }>): { text: string; ready: boolean; fix?: 'cover' | 'pages' } => {
  const row = rows.find((r) => r.ok !== true);
  if (!row) return { text: 'Ready to publish', ready: true };
  const fix = /cover/i.test(row.text) ? 'cover' : /page/i.test(row.text) ? 'pages' : undefined;
  return { text: row.text, ready: false, ...(fix ? { fix } : {}) };
};

const pageAspectOf = (doc: Pick<ComicDoc, 'format'>): number => {
  const [w, h] = String(doc.format?.pageAspect || '2:3').split(':').map(Number);
  return w > 0 && h > 0 ? w / h : 2 / 3;
};

/** Six (or `count`) parts of the book's own drawn pages for the link card's picture. */
export const cardCropChoices = (doc: Pick<ComicDoc, 'pages' | 'format'>, count = 6): CropPick[] => cropPick(doc, { aspect: CARD_CROP_ASPECT, count });
/** Parts of the book's pages shaped like its cover (the book's page shape), for "From a picture in the book". */
export const coverCropChoices = (doc: Pick<ComicDoc, 'pages' | 'format'>, count = 6): CropPick[] => cropPick(doc, { aspect: pageAspectOf(doc), count });
export const coverAspectOf = pageAspectOf;

/**
 * Up to three lines for the card, built from the story and passing the copy rules (a name from the book, no sales
 * words, nothing from the ending, ≤ 40): the lead's own lines first, then "Mira and the Lantern Market".
 */
export const lineSuggestions = (doc: ComicDoc, kids = false): string[] => {
  const facts = copyFactsOf(doc, { kids });
  const lead = doc.cast.find((c) => c.tier === 'lead')?.name;
  const other = doc.cast.find((c) => c.tier !== 'lead')?.name;
  const place = doc.places[0]?.name;
  const built = [
    ...quotePick(doc, 12).map((q) => q.text),
    lead && place ? `${lead} and the ${place.replace(/^the\s+/i, '')}` : '',
    lead && other ? `${lead} and ${other}` : '',
    doc.brief?.logline || ''
  ].filter(Boolean);
  return passingCopy(built, facts, { max: RELEASE_LIMITS.lineChars, needName: true, limit: 3 });
};

/** The card's words: the title, "Comic · 6 pages", the rating chip once the publication has one. */
export const cardWordsFor = (doc: ComicDoc, view: Pick<PublicationOwnerView, 'rating'> | null | undefined, opts: { themeColor?: string } = {}) => {
  const drawn = doc.pages.filter((p) => !!p.render?.asset?.path).length;
  return {
    title: comicTitle(doc),
    meta: cardMeta(doc, drawn || doc.pages.length),
    ...(view?.rating ? { chip: `Rated ${view.rating}` } : {}),
    lang: doc.format?.language || 'en',
    ...(opts.themeColor ? { themeColor: opts.themeColor } : {}),
    hasCover: !!doc.cover?.render?.asset?.path
  };
};

/** The card's plan for a design (the same plan the server paints), with the injected measure. */
export const cardPlanFor = (doc: ComicDoc, view: Pick<PublicationOwnerView, 'rating'> | null | undefined, card: ReleaseCard, measure: Measure, opts: { themeColor?: string } = {}): CardLayoutPlan =>
  cardLayout(cardInputOf(doc, cardWordsFor(doc, view, opts), card), measure);

/** Whether each design can be drawn for this comic, with the reason it cannot. */
export const templateStates = (doc: ComicDoc): Record<CardTemplate, { ok: boolean; why?: string }> => ({
  cover: { ok: true },
  poster: cardTemplateReady(doc, 'poster'),
  panel: cardTemplateReady(doc, 'panel'),
  quote: cardTemplateReady(doc, 'quote'),
  issue: cardTemplateReady(doc, 'issue'),
  peek: cardTemplateReady(doc, 'peek')
});

// ── Free ops: every tap in the designers is a client patch (Undo in the studio's toast) ─────────────────────────

const lookWith = (doc: Pick<ComicDoc, 'cover' | 'release'>, patch: Partial<ReleaseLook>): DocOp[] => releaseLookOps(doc, { ...releaseLookOf(doc), ...patch });

export const presetOps = (doc: Pick<ComicDoc, 'cover' | 'release'>, preset: MastheadPresetId): DocOp[] => lookWith(doc, { preset: preset === 'classic' ? undefined : preset });
export const titleColourOps = (doc: Pick<ComicDoc, 'cover' | 'release'>, hex: string | undefined): DocOp[] => lookWith(doc, { titleColor: hex?.toLowerCase() });

/** The title moves to a third (the preset's own place in it): the person's choice, never a free drag. */
export const thirdOps = (doc: Pick<ComicDoc, 'cover'>, third: CoverThird): DocOp[] => {
  const ts: CoverTitleStyle = { ...(doc.cover?.titleStyle || {}) };
  ts.box = mastheadBox(ts.preset, third);
  return [{ op: 'cover', patch: { titleStyle: ts } }];
};
export const thirdNow = (doc: Pick<ComicDoc, 'cover'>): CoverThird => (doc.cover?.titleStyle?.box ? thirdOf(doc.cover.titleStyle.box) : mastheadPreset(doc.cover?.titleStyle?.preset).third);

export const kickerOps = (doc: Pick<ComicDoc, 'cover'>, text: string): DocOp[] => {
  const k = cleanLine(text, RELEASE_LIMITS.kickerChars);
  return (doc.cover?.kicker ?? '') === k ? [] : [{ op: 'cover', patch: { kicker: k || null } as never }];
};
export const badgeOps = (doc: Pick<ComicDoc, 'cover'>, text: string): DocOp[] => {
  const b = cleanLine(text, RELEASE_LIMITS.badgeChars);
  return (doc.cover?.badge?.text ?? '') === b ? [] : [{ op: 'cover', patch: { badge: b ? { kind: 'text', text: b } : null } as never }];
};

/** The card with one change; back to today's Cover card stores nothing. */
export const cardOps = (doc: Pick<ComicDoc, 'release'>, change: Partial<ReleaseCard>): DocOp[] => {
  const next: ReleaseCard = { ...releaseCardOf(doc), ...change };
  for (const k of Object.keys(next) as (keyof ReleaseCard)[]) if (next[k] === undefined) delete next[k];
  const plain = next.template === 'cover' && !next.line && !next.tone && !next.crop && !next.quoteLineId && !next.swatch;
  return [{ op: 'release', card: plain ? null : next }];
};
export const templateOps = (doc: Pick<ComicDoc, 'release'>, template: CardTemplate) => cardOps(doc, { template });
export const toneOps = (doc: Pick<ComicDoc, 'release'>, tone: CardTone, swatch?: string) => cardOps(doc, { tone, swatch: tone === 'colour' ? swatch : undefined });
export const cropOps = (doc: Pick<ComicDoc, 'release'>, crop: CardCrop | undefined) => cardOps(doc, { crop });
export const lineOps = (doc: Pick<ComicDoc, 'release'>, line: string) => cardOps(doc, { line: cleanLine(line, RELEASE_LIMITS.lineChars) || undefined });

/**
 * A kid's "Pick your favourite picture": the card becomes the Panel design with that picture. With no cover yet the same
 * picture also becomes the cover (free), so the link never shows a blank.
 */
export const favouritePictureOps = (doc: Pick<ComicDoc, 'release'>, pick: Pick<CropPick, 'pageId' | 'box'>): DocOp[] => cardOps(doc, { template: 'panel', crop: { pageId: pick.pageId, box: pick.box } });
