// The nine composition families and the book's variety (LAY-1; docs/features/page-compositions.md): their names, the
// pacing line the writer reads, the defaults a new comic gets by kind and audience, and which families a variety lets
// the Director use. Pure.

import { LAYOUT_FAMILY_IDS, type AspectRatio, type ComicDoc, type ComicKind, type Format, type LayoutFamilyId, type LayoutVariety } from '../doc.js';

export interface LayoutFamily {
  id: LayoutFamilyId;
  name: string;
  /** One plain sentence: what pages in this family feel like. */
  blurb: string;
  /** The writer's pacing line (composition mode). */
  pacing: string;
}

export const LAYOUT_FAMILIES: Readonly<Record<LayoutFamilyId, LayoutFamily>> = {
  classic: { id: 'classic', name: 'Classic', blurb: 'Steady rows of big panels.', pacing: 'steady rows; two to four big panels a page' },
  editorial: { id: 'editorial', name: 'Editorial', blurb: 'Clean tiers with room for words, like an illustrated magazine.', pacing: 'two or three clean tiers a page, words beside the pictures' },
  manga: { id: 'manga', name: 'Manga', blurb: 'Tall panels beside stacks and quick slices.', pacing: 'tall panels beside stacks, quick slices, one big panel for each turn' },
  cinematic: { id: 'cinematic', name: 'Cinematic', blurb: 'Wide views, letterbox strips and one big reveal.', pacing: 'open scenes on a wide view; one big reveal per scene; thin strips for quiet beats' },
  action: { id: 'action', name: 'Action', blurb: 'Quick cuts that build to a big hit.', pacing: 'quick cuts that build to one big impact; few words in fast panels' },
  quiet: { id: 'quiet', name: 'Quiet', blurb: 'Few panels and room to breathe.', pacing: 'few panels, wide breathing room, long holds' },
  picturebook: { id: 'picturebook', name: 'Picture book', blurb: 'One or two big pictures a page.', pacing: 'one or two big pictures a page with room for the words' },
  webtoon: { id: 'webtoon', name: 'Webtoon', blurb: 'A vertical scroll with long beats and pauses.', pacing: 'a vertical scroll: short beats, then long drops for reveals' },
  strip: { id: 'strip', name: 'Strip', blurb: 'Three or four beats in a row.', pacing: 'three or four beats in a row, punchline last' }
};

export const VARIETY_WORDS: Readonly<Record<LayoutVariety, { name: string; blurb: string }>> = {
  steady: { name: 'Steady', blurb: 'One family, varied gently' },
  varied: { name: 'Varied', blurb: 'This family and Classic' },
  bold: { name: 'Bold', blurb: 'Any family that fits the moment' }
};

/** The family and variety a new comic starts with (not for imports or handmade books: they stay classic). */
export const defaultLayoutFormat = (kind: ComicKind, kids: boolean): { layoutFamily: LayoutFamilyId; layoutVariety: LayoutVariety } => {
  if (kind === 'storybook' || kids) return { layoutFamily: kind === 'webtoon' ? 'webtoon' : kind === 'strip' ? 'strip' : 'picturebook', layoutVariety: 'steady' };
  if (kind === 'manga') return { layoutFamily: 'manga', layoutVariety: 'varied' };
  if (kind === 'webtoon') return { layoutFamily: 'webtoon', layoutVariety: 'varied' };
  if (kind === 'strip') return { layoutFamily: 'strip', layoutVariety: 'steady' };
  return { layoutFamily: 'cinematic', layoutVariety: 'varied' };
};

/** Whether the comic still has the family and variety its kind started it with: nobody chose others. */
export const hasStartingFamily = (format: Pick<Format, 'kind' | 'layoutFamily' | 'layoutVariety'>): boolean =>
  [false, true].some((kids) => {
    const d = defaultLayoutFormat(format.kind, kids);
    return format.layoutFamily === d.layoutFamily && (format.layoutVariety ?? 'varied') === d.layoutVariety;
  });

/** Composed pages are on: the book has a family and is not a handmade book (handmade keeps its own look). */
export const isComposed = (doc: Pick<ComicDoc, 'format'> & { handmade?: unknown }): boolean => !!doc.format?.layoutFamily && !doc.handmade;

/** The families the Director picks from: steady stays in one, varied adds Classic, bold uses any. */
export const familiesFor = (family: LayoutFamilyId, variety: LayoutVariety = 'varied'): LayoutFamilyId[] =>
  variety === 'steady' ? [family] : variety === 'varied' ? (family === 'classic' ? ['classic'] : [family, 'classic']) : [family, ...LAYOUT_FAMILY_IDS.filter((f) => f !== family)];

/** Kids stay in these families (and their own strip or webtoon family: kidsFamiliesFor). */
export const KIDS_FAMILIES: readonly LayoutFamilyId[] = ['picturebook', 'quiet', 'classic'];

/**
 * The families a kids book may use: Picture book, Quiet and Classic, and for a strip or a webtoon its own family first
 * (one calm row, a calm scroll), so the family a kids strip or webtoon starts with is one the kids sheet and tools offer.
 * The energy cap (COMPOSE_LIMITS.kidsEnergy) keeps every one of them calm.
 */
export const kidsFamiliesFor = (kind: ComicKind | undefined): readonly LayoutFamilyId[] =>
  kind === 'strip' ? ['strip', ...KIDS_FAMILIES] : kind === 'webtoon' ? ['webtoon', ...KIDS_FAMILIES] : KIDS_FAMILIES;

/**
 * Composed pages are on for this person (owner decisions 12 and 22): composed pages are drawn into their cells (LAY-2),
 * can be laid out by hand (LAY-3) and wear a page design (LAY-4). COMIC_COMPOSED_PAGES (off | admins | all;
 * capabilities.ts) decides, through caps.composedPages.
 */
export const composedPagesOn = (caps: { composedPages?: boolean } | null | undefined): boolean => caps?.composedPages === true;

/**
 * Page layouts are on for this person: their new comics start with a layout family, the Director lays each page out for
 * its moment, and layouts can be picked and shuffled. Free and drawn from plain rows as ever (COMIC_COMPOSED_LAYOUTS,
 * everyone by default); composedPagesOn adds drawing into cells and brings these with it.
 */
export const composedLayoutsOn = (caps: { composedLayouts?: boolean; composedPages?: boolean } | null | undefined): boolean =>
  caps?.composedLayouts === true || composedPagesOn(caps);

/** A page aspect ("2:3") as width / height. */
export const aspectValue = (a: AspectRatio | string | undefined): number => {
  const m = /^(\d+):(\d+)$/.exec(a ?? '');
  return m && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : 2 / 3;
};

/** The book's layout family and variety words ("Cinematic, varied"). */
export const familyWords = (format: Pick<Format, 'layoutFamily' | 'layoutVariety'>): string | undefined => {
  if (!format.layoutFamily) return undefined;
  const fam = LAYOUT_FAMILIES[format.layoutFamily].name;
  return `${fam}, ${VARIETY_WORDS[format.layoutVariety ?? 'varied'].name.toLowerCase()}`;
};
