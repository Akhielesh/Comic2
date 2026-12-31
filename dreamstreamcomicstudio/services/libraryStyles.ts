// The art styles the Library names (components/PublicGallery.tsx; docs/features/public-library.md § The names of
// styles).
//
// A listing row carries its comic's style name and page count (state.styleCategory, state.studioPages, both written by
// the server from the published copy). Both are read here as words from a row: checked, capped, and left out when odd.
//
// A heading, a tile or a "Styles I like" chip is for everybody, so it only ever says a name the app itself knows: the
// looks of the style picker and the Studio Originals' techniques, matched ignoring case and spacing. A name somebody
// typed is at most that one card's own plain text. The names are listed here, apart from the picker's list, so that the
// Library never loads the looks' descriptions; libraryStyles.test.ts holds the two lists to the same names.
import { READ_PAGE_MAX } from '../shared/comic/reading';

/** The looks of the style picker (shared/comic/stylePresets.ts STYLE_PRESETS), by name. */
export const PICKER_STYLE_NAMES = [
  'Modern heroic', 'Noir ink', 'Ligne claire', 'Manga', 'Webtoon', 'Storybook watercolor', 'Painterly graphic novel',
  'Retro pop', 'Cozy anime', 'Indie riso', 'Cartoon strip', 'Dark fantasy', 'Ink + one colour', 'Modern mono wash',
  'Ink wash (sumi-e)', 'Indian miniature sci-fi', 'Woodcut / linocut', 'Dieselpunk deco', 'Brutalist graphic',
  'Dream-logic surreal', 'Chalk pastel noir', 'Retro-future poster', 'Mythic icon', 'Neon cyber'
] as const;

/** The Studio Originals' techniques (components/comicstudio/library/originalLooks.ts), by name. */
export const ORIGINAL_STYLE_NAMES = [
  'Ligne claire', 'Ink and wash', 'Gouache cartoon', 'Coastal risograph', 'Black-and-white manga',
  'Indian illustrated folktale', 'Pop-screenprint bubble comedy', 'Western travel poster', 'Botanical cut paper'
] as const;

/** Letter case and every kind of space count for nothing: "ligne  CLAIRE" is "Ligne claire". */
const plain = (name: string): string => name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const KNOWN: ReadonlyMap<string, string> = new Map([...PICKER_STYLE_NAMES, ...ORIGINAL_STYLE_NAMES].map((name) => [plain(name), name]));

/** The app's own spelling of a style it knows; nothing for any other name. */
export const knownStyle = (name: unknown): string | undefined => (typeof name === 'string' && name.length <= 200 ? KNOWN.get(plain(name)) : undefined);

/** The longest style name a card shows (the same as in the iPhone app). */
export const STYLE_NAME_MAX = 60;
/** Words only: letters, digits, spaces and the few marks a style's name carries. */
const NAME_SHAPE = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} +&/()',’.-]*$/u;
const LINK_LIKE = /\/\/|www\.|\w\.\w{2,}(?:\/|$)/i;

/**
 * The style a card may say: the app's own name when it knows it, else the row's words when they read as a name (one
 * short line of words, nothing like a link). Anything else says nothing.
 */
export function styleNameOf(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const known = knownStyle(raw);
  if (known) return known;
  const name = raw.replace(/\s+/g, ' ').trim();
  return name && name.length <= STYLE_NAME_MAX && NAME_SHAPE.test(name) && !LINK_LIKE.test(name) ? name : undefined;
}

/** A row's page count: a whole number from 1 to the longest comic a reader opens; anything else counts as not known. */
export const pageCountOf = (raw: unknown): number | undefined =>
  typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= READ_PAGE_MAX ? raw : undefined;
