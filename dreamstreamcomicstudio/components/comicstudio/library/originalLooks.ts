import { collectionEdition, isPublishableOriginal, originalKeyForSlug, originalStoryPages, type OriginalKey } from '../../../shared/comic/originals';
import type { AspectRatio, LayoutFamilyId } from '../../../shared/comic/doc';

const techniques: Partial<Record<OriginalKey, [string, string]>> = {
  orchard: ['Ligne claire', 'Fine, unbroken ink contours, flat turquoise and ochre colours, three cinematic tiers per page.'],
  fox: ['Ink and wash', 'Brush ink on warm paper, loose watercolour washes, generous pauses between scenes.'],
  'table-nine': ['Gouache cartoon', 'Mid-century gouache, bold halftone shadows and expressive comic timing.'],
  harbor: ['Coastal risograph', 'Ultramarine and marigold risograph layers, two panoramic panels on each page.'],
  margin: ['Black-and-white manga', 'Black ink and screentone, expressive close-ups and right-to-left panel order.'],
  parrots: ['Indian illustrated folktale', 'Fine ink and mineral watercolour with woven border motifs and captions beneath the artwork.'],
  'hat-shop': ['Pop-screenprint bubble comedy', 'Hand-cut paper silhouettes and chunky block-letter signs in tomato, flamingo pink, chartreuse and cobalt on cream. Use expressive speech balloons and a two-beat visual gag per page.'],
  'glass-hills': ['Western travel poster', 'Cartographic details, cut-block silhouettes and broad panoramic views in an ochre and indigo palette.'],
  'night-atlas': ['Botanical cut paper', 'Layered hand-cut silhouettes and cyanotype botanical prints, using indigo, black and ivory.']
};

/**
 * Each Original's page layouts (LAY-1; page-compositions.md): its layout family and its exact page shape, as measured
 * from its pages (shared/comic/composition/__fixtures__/originals.json). The draft reads both lines
 * (shared/comic/composition/draftLines.ts).
 */
const layouts: Partial<Record<OriginalKey, { family: LayoutFamilyId; shape: AspectRatio }>> = {
  orchard: { family: 'editorial', shape: '2:3' },
  fox: { family: 'quiet', shape: '2:3' },
  'table-nine': { family: 'classic', shape: '2:3' },
  harbor: { family: 'cinematic', shape: '4:5' },
  margin: { family: 'manga', shape: '3:4' },
  parrots: { family: 'picturebook', shape: '2:3' },
  'hat-shop': { family: 'classic', shape: '3:4' },
  'glass-hills': { family: 'cinematic', shape: '3:2' },
  'night-atlas': { family: 'quiet', shape: '3:2' }
};

export function originalLook(slug: string) {
  const key = originalKeyForSlug(slug);
  if (!key || !isPublishableOriginal(key)) return;
  const technique = techniques[key];
  if (!technique) return;
  const edition = collectionEdition(key);
  const orientation = edition?.orientation ?? 'portrait';
  const rtl = edition?.readingDirection === 'rtl';
  const format = rtl ? 'Portrait · Right to left' : orientation === 'landscape' ? 'Landscape' : 'Portrait';
  const layout = layouts[key];
  return {
    label: technique[0], format, landscape: orientation === 'landscape', rtl,
    brief:
      `Format: ${originalStoryPages(key)}-page ${rtl ? 'manga' : 'comic'}, ${orientation}, ${rtl ? 'right to left' : 'left to right'}.\n` +
      `Art direction: ${technique[0]}. ${technique[1]}` +
      (layout ? `\nLayout: ${layout.family}\nPage shape: ${layout.shape}` : '')
  };
}

/** A generated line's label: "Format", "Art direction", "Page shape"… (a short run of words, then a colon and a space). */
const LINE_LABEL = /^\s*(\p{L}[\p{L} ]{0,31}?)\s*:\s/u;
const labelOf = (line: string): string | undefined => LINE_LABEL.exec(line)?.[1].toLowerCase();

/**
 * The idea with a look's brief written into it. Each of the brief's labelled lines ("Format: …", "Art direction: …", and
 * any label a later look adds) replaces the idea's line with the same label, wherever it sits, so picking a second
 * "Start a comic like this" swaps the first look's lines instead of stacking another pair under them. The person's own
 * lines stay as they are, and the brief goes at the end after a blank line. Applying the same brief again changes nothing.
 */
export function withLookBrief(idea: string, brief: string): string {
  const next = brief.trim();
  if (!next) return idea;
  const labels = new Set(next.split('\n').map(labelOf).filter((label): label is string => !!label));
  const lines = idea.split('\n');
  const kept = labels.size ? lines.filter((line) => !labels.has(labelOf(line) ?? '')) : lines;
  // A brief without labels is added once.
  if (!labels.size && idea.includes(next)) return idea;
  const base = (kept.length < lines.length ? kept.join('\n').replace(/\n{3,}/g, '\n\n') : idea).trimEnd();
  return base ? `${base}\n\n${next}` : next;
}

const pendingKey = 'comicstudio.library-look.v1';
/** Only the public edition identifier crosses the sign-in round trip in this tab. */
export function rememberOriginalLook(slug?: string) {
  try {
    if (slug && originalLook(slug)) sessionStorage.setItem(pendingKey, JSON.stringify({ slug, at: Date.now() }));
    else sessionStorage.removeItem(pendingKey);
  } catch { /* The current page still holds the selection in memory. */ }
}
export function pendingOriginalLook(): string | undefined {
  const url = new URL(window.location.href);
  const incoming = url.pathname === '/' && url.searchParams.get('view') === 'dashboard' ? url.searchParams.get('look') : null;
  if (incoming && originalLook(incoming)) return incoming;
  try {
    const saved = JSON.parse(sessionStorage.getItem(pendingKey) ?? 'null');
    const age = Date.now() - saved?.at;
    if (typeof saved?.slug === 'string' && originalLook(saved.slug) && age >= 0 && age < 30 * 60_000) return saved.slug;
    sessionStorage.removeItem(pendingKey);
  } catch { /* An unavailable or expired selection simply opens the ordinary form. */ }
}

/**
 * A published Original's look actions, as one row on its Library card and on its End card (STY-5; LAY-5 adds "Use this
 * page design" to the same row). "Start a comic like this" opens New comic led by the look; "Use this look" (signed in)
 * offers New comic or one of the person's comics. The buttons' names say the book.
 */
export const LOOK_ACTIONS = {
  start: 'Start a comic like this',
  use: 'Use this look',
  startLabel: (title: string) => `Start a comic like ${title}`,
  useLabel: (title: string) => `Use the look of ${title}`
} as const;

/** The app addresses the End card's look actions lead to (the reader's page is its own document: full navigations). */
export function lookActionHrefs(slug: string): { start: string; use: string } {
  const s = encodeURIComponent(slug);
  return { start: `/?view=dashboard&look=${s}`, use: `/?view=gallery&uselook=${s}` };
}

/** A published Original's key for its slug ("DSOriginalWest001" → "glass-hills"); undefined for a held or unknown book. */
export function publishedOriginalKey(slug: string): OriginalKey | undefined {
  const key = originalKeyForSlug(slug);
  return key && isPublishableOriginal(key) ? key : undefined;
}

/**
 * The real look "Start a comic like this" carries into the new comic (`styleSource`, STY-5): sent only while the idea
 * still holds that look's Art direction line, so a person who deleted it (or wrote another) starts without it.
 */
export function lookStyleSource(slug: string | undefined, idea: string | undefined): { kind: 'original'; key: OriginalKey } | undefined {
  if (!slug || !idea) return undefined;
  const key = publishedOriginalKey(slug);
  const art = originalLook(slug)?.brief.split('\n').find((line) => line.startsWith('Art direction:'));
  return key && art && idea.split('\n').some((line) => line.trim() === art) ? { kind: 'original', key } : undefined;
}

/**
 * The look a new comic is created with (`styleSource`): the Full form's and Make my comic's alike, so "Start a comic like
 * this" carries the real look whichever way the person starts. Not for a handmade book (its look is its own pages), nor
 * for Make my comic with drawings of their own (those lead its look, KID-4's "Like your drawing").
 */
export function createStyleSource(
  slug: string | undefined,
  idea: string | undefined,
  start?: 'handmade' | 'simple',
  drawings = 0
): { kind: 'original'; key: OriginalKey } | undefined {
  if (start === 'handmade' || (start === 'simple' && drawings > 0)) return undefined;
  return lookStyleSource(slug, idea);
}

/** The Original whose "Use this look" an End card link asked for (`/?view=gallery&uselook=<slug>`), read once. */
export function pendingUseLook(): string | undefined {
  try {
    const url = new URL(window.location.href);
    const slug = url.searchParams.get('uselook');
    if (!slug) return undefined;
    url.searchParams.delete('uselook');
    window.history.replaceState(window.history.state, '', url);
    return originalLook(slug) ? slug : undefined;
  } catch {
    return undefined;
  }
}
