// The teaser link card (PUB-5; docs/features/publishing-releases.md § Out on Friday): what a scheduled link previews
// with until it comes out. "COMING SOON", the title in the cover's own face, "Out Fri 5 Dec · 6:00 pm GMT" in the owner's
// zone, and the rating, over the published cover. The layout is the shared pure teaserCardLayout (the same geometry
// family as the six card designs) painted by ogTemplates.ts renderTemplateCard: sharp + Pango, $0, no model.
//
// One card per published language (the title is the edition's; the time and the chrome are English, owner decision 24).
// The file name hashes the plan and the cover's path, so an unchanged teaser is reused and a moved release is a new file.
// Every card is a nicety: one that fails is logged and left out, and the share head then shows the comic's own card.

import type { ShareCard } from '../../../../shared/comic/publication.js';
import type { ContentRating } from '../../../../shared/comic/safety.js';
import { mastheadPreset } from '../../../../shared/comic/lettering/masthead.js';
import type { MastheadPresetId } from '../../../../shared/comic/lettering/masthead.js';
import { estimateMeasure } from '../../../../shared/comic/lettering/layout.js';
import { teaserCardLayout } from '../../../../shared/comic/release/cardLayout.js';
import { teaserLine } from '../../../../shared/comic/release/schedule.js';
import { logger } from '../../lib/logger.js';
import { ratingMeta, scriptsCovered } from './ogImage.js';
import { renderTemplateCard, templateOgHash } from './ogTemplates.js';
import { cleanText, ogPath } from './snapshot.js';

export type TeaserCards = NonNullable<ShareCard['ogTeaser']>;

export interface TeaserOgInput {
  languages: readonly string[];
  /** The title readers of each language get (the edition's own). */
  titleFor(lang: string): string;
  /** The original's language and title (drawn instead of a script the vendored faces lack). */
  sourceLang: string;
  sourceTitle: string;
  /** The cover's masthead preset (its face and case). */
  preset?: MastheadPresetId | string;
  /** "Comic · 8 pages", "Magazine · 4 stories". */
  meta: string;
  rating?: ContentRating;
  releaseAt: number;
  /** The owner's IANA zone (the card names the time the way they meant it). */
  tz: string;
  assetKey: string;
  themeColor?: string;
  /** The published cover's path under pub/<key>/ (absent: no cover on the card). */
  coverPath?: string;
  /** Reads the cover once, only when a card is drawn. */
  readCover(): Promise<Buffer | null>;
  /** The teaser cards the live link already has (an unchanged one is reused, never drawn again). */
  previous?: TeaserCards;
  put(path: string, jpeg: Buffer): Promise<void>;
  render?: typeof renderTemplateCard;
  /** For the logs. */
  projectId?: string;
}

/** The teaser cards for every language, and the files this call wrote (the caller removes them if its publish fails). */
export async function buildTeaserOg(a: TeaserOgInput): Promise<{ ogTeaser: TeaserCards; written: string[] }> {
  const preset = mastheadPreset(a.preset as MastheadPresetId | undefined);
  const when = teaserLine(a.releaseAt, a.tz);
  const chip = ratingMeta(a.rating) || undefined;
  const ogTeaser: TeaserCards = {};
  const written: string[] = [];
  let cover: Promise<Buffer | null> | null = null;
  for (const lang of a.languages) {
    try {
      const own = cleanText(a.titleFor(lang), 90) || a.sourceTitle;
      const drawable = scriptsCovered(own);
      const title = drawable ? own : a.sourceTitle;
      const plan = teaserCardLayout(
        { title, titleFont: preset.title.font, titleCase: preset.title.textCase, when, meta: a.meta, ...(chip ? { chip } : {}), lang: drawable ? lang : a.sourceLang, hasCover: !!a.coverPath, ...(a.themeColor ? { themeColor: a.themeColor } : {}) },
        estimateMeasure
      );
      const path = ogPath(a.assetKey, lang, templateOgHash(plan, a.coverPath ? { cover: a.coverPath } : {}));
      const alt = cleanText(`Coming soon: ${own}. ${when}`, 200);
      if (a.previous?.[lang]?.path !== path) {
        if (a.coverPath && !cover) cover = a.readCover().catch(() => null);
        const pictures = new Map<string, Buffer | null>([['cover', cover ? await cover : null]]);
        const out = await (a.render ?? renderTemplateCard)(plan, pictures);
        await a.put(path, out.jpeg);
        written.push(path);
      }
      ogTeaser[lang] = { path, w: 1200, h: 630, alt };
    } catch (err) {
      logger.warn('comic_og_teaser_failed', { projectId: a.projectId, lang, message: (err as Error)?.message });
    }
  }
  return { ogTeaser, written };
}

/** The teaser files a card names (cleanup, a new link's copies). */
export const teaserPathsOf = (card: unknown): string[] => {
  const t = card && typeof card === 'object' ? (card as { ogTeaser?: unknown }).ogTeaser : undefined;
  if (!t || typeof t !== 'object' || Array.isArray(t)) return [];
  return Object.values(t as Record<string, unknown>)
    .map((o) => (o && typeof o === 'object' ? (o as { path?: unknown }).path : undefined))
    .filter((p): p is string => typeof p === 'string');
};
