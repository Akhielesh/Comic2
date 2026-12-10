// What a link card shows, from the doc (PUB-1): the client's previews and the server's card read the SAME choices, so
// the tile the person picks is the card people see. Pure; the caller supplies the words it owns (the title in the card's
// language, the meta line, the rating chip) and whether the cover goes out with the publication.

import type { ComicDoc } from '../doc.js';
import { mastheadPreset } from '../lettering/masthead.js';
import { HEX6, issueNumeralOf, releaseCardOf, type ReleaseCard } from './card.js';
import { CARD_CROP_ASPECT, PEEK_ASPECT, type CardInput, type CardSource } from './cardLayout.js';
import { cardCropOf, cropPick } from './cropPick.js';
import { quotePick } from './quotePick.js';

export interface CardWords {
  /** The title in the card's language. */
  title: string;
  /** "Comic · 8 pages". */
  meta: string;
  /** "Rated PG" (absent until the publication has a rating). */
  chip?: string;
  lang: string;
  /** The art's own dominant colour (the server's OG theme colour). */
  themeColor?: string;
  /** The cover goes out with the publication (it has art and passed the check). */
  hasCover: boolean;
  /** The comic's description (its one-line story): the Cover card draws it under the title, as the server's card does. */
  description?: string;
}

const KIND_LABEL: Record<string, string> = { comic: 'Comic', manga: 'Manga', webtoon: 'Webtoon', strip: 'Comic strip', storybook: 'Storybook' };
/** "Comic · 8 pages" (the server card's own meta words). */
export const cardMeta = (doc: Pick<ComicDoc, 'format'>, pageCount: number): string =>
  `${KIND_LABEL[doc.format?.kind as string] || 'Comic'} · ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}`;

/** The quoted line a card shows: the person's pick when it is still a spoken line of the book, else the strongest. */
export const cardQuoteOf = (doc: Pick<ComicDoc, 'pages' | 'cast'>, card: Pick<ReleaseCard, 'quoteLineId'>): { lineId: string; text: string; speaker?: string } | undefined => {
  if (card.quoteLineId) {
    for (const page of doc.pages)
      for (const panel of page.panels)
        for (const line of panel.lines)
          if (line.id === card.quoteLineId && line.text?.trim()) {
            const speaker = doc.cast.find((c) => c.id === line.speakerId)?.name;
            return { lineId: line.id, text: line.text.trim(), ...(speaker ? { speaker } : {}) };
          }
  }
  const best = quotePick(doc, 1)[0];
  return best ? { lineId: best.lineId, text: best.text, ...(best.speaker ? { speaker: best.speaker } : {}) } : undefined;
};

/** The three Peek inside pictures (strongest, distinct, never from the end). */
export const peekSourcesOf = (doc: Pick<ComicDoc, 'pages' | 'format'>): CardSource[] =>
  cropPick(doc, { aspect: PEEK_ASPECT, count: 3 }).map((c) => ({ kind: 'page', pageId: c.pageId, box: c.box }));

/** The card input for a doc's (or a proposed) card design. */
export function cardInputOf(doc: ComicDoc, words: CardWords, card: ReleaseCard = releaseCardOf(doc)): CardInput {
  const preset = mastheadPreset(doc.cover?.titleStyle?.preset);
  const crop = cardCropOf(doc, card.crop, CARD_CROP_ASPECT);
  const hero: CardSource | undefined = crop ? { kind: 'page', pageId: crop.pageId, box: crop.box } : words.hasCover ? { kind: 'cover' } : undefined;
  const quote = card.template === 'quote' ? cardQuoteOf(doc, card) : undefined;
  const tone = card.tone ?? 'art';
  // The Colour tone always draws a colour from the art's own palette (the same on the client and the server), never a
  // colour only one side knows.
  const swatch = card.swatch ?? (tone === 'colour' ? (doc.style?.palette ?? []).find((c) => typeof c === 'string' && HEX6.test(c))?.toLowerCase() : undefined);
  // Today's Cover card shows the comic's description under the title; every other design shows the person's line.
  const line = card.template === 'cover' ? words.description : card.line;
  return {
    template: card.template,
    tone,
    ...(swatch ? { swatch } : {}),
    ...(words.themeColor ? { themeColor: words.themeColor } : {}),
    title: words.title,
    titleFont: preset.title.font,
    titleCase: preset.title.textCase,
    ...(line ? { line } : {}),
    ...(quote ? { quote: { text: quote.text, ...(quote.speaker ? { speaker: quote.speaker } : {}) } } : {}),
    ...(card.template === 'issue' ? { numeral: issueNumeralOf(doc.cover?.badge) } : {}),
    meta: words.meta,
    ...(words.chip ? { chip: words.chip } : {}),
    lang: words.lang,
    ...(hero ? { hero } : {}),
    hasCover: words.hasCover,
    ...(card.template === 'peek' ? { peeks: peekSourcesOf(doc) } : {})
  };
}

/**
 * The card people will see: the chosen design when this comic can draw it, else today's Cover card (what the server
 * draws in its place), with the reason the chosen one can't be drawn yet.
 */
export function drawnCardOf(doc: ComicDoc, card: ReleaseCard = releaseCardOf(doc)): { card: ReleaseCard; why?: string } {
  if (card.template === 'cover') return { card };
  const ready = cardTemplateReady(doc, card.template);
  return ready.ok ? { card } : { card: { template: 'cover' }, ...(ready.why ? { why: ready.why } : {}) };
}

/** Whether a design can be drawn for this doc: Issue needs a badge number, Quote a line, Peek inside three pictures. */
export function cardTemplateReady(doc: ComicDoc, template: ReleaseCard['template']): { ok: boolean; why?: string } {
  if (template === 'issue' && !issueNumeralOf(doc.cover?.badge)) return { ok: false, why: 'Add a badge with a number (No. 2) on the cover first.' };
  if (template === 'quote' && !cardQuoteOf(doc, {})) return { ok: false, why: 'Needs a spoken line from the first part of the story.' };
  if (template === 'peek' && peekSourcesOf(doc).length < 3) return { ok: false, why: 'Needs three drawn panels from the first part of the story.' };
  if ((template === 'panel' || template === 'poster') && !cardCropOf(doc, undefined, CARD_CROP_ASPECT) && !doc.cover?.render?.asset) return { ok: false, why: 'Needs a drawn page or a cover.' };
  return { ok: true };
}
