import { isOriginalSlug } from '../shared/comic/originals';
import { SLUG_RE } from '../shared/comic/publication';
import { READ_PAGE_MAX } from '../shared/comic/reading';
import type { ContentRating } from '../shared/comic/safety';

export interface LibraryRead {
  slug: string;
  page: number;
  lastPage: number;
  at: number;
}
const HISTORY_AGE = 30 * 24 * 60 * 60 * 1000;
const HISTORY_LIMIT = 24;
export const GUEST_LIBRARY_HISTORY_KEY = 'ds.library.reads.v1.guest';
export const LIBRARY_HISTORY_CHANGED = 'ds:library-history-changed';
/**
 * A member's Studio Originals positions in this tab, one key per account (never read by a guest or another account).
 * Synced progress (services/libraryReadingSync.ts) is the member's record. This holds only the places the account
 * could not save (an Original before server/sql/comic_reader_library_originals.sql is applied), each under the consent
 * epoch it was recorded in: the reader writes one only after the account confirmed sync is on, and the Library reads
 * only those of the account's current epoch, so a clear or opt-out on any device retires them. Once the account saves
 * a book, the tab holds no new place for it.
 */
export const MEMBER_ORIGINALS_HISTORY_PREFIX = 'ds.library.reads.v1.originals.';
/**
 * Whose tab history to read or write: a guest's (the default), or one signed-in account's Originals under one consent
 * epoch (a member scope without an epoch reads and writes nothing).
 */
export interface LibraryHistoryScope {
  owner?: string | null;
  epoch?: string | null;
}
const historyKey = (scope?: LibraryHistoryScope) =>
  scope?.owner ? MEMBER_ORIGINALS_HISTORY_PREFIX + scope.owner : GUEST_LIBRARY_HISTORY_KEY;
/** The consent epoch a stored row must carry for this scope: none for a guest, the scope's own for a member. */
const rowEpoch = (scope?: LibraryHistoryScope) => (scope?.owner ? scope.epoch || undefined : undefined);

function validRead(row: LibraryRead, now: number) {
  return (
    row &&
    typeof row.slug === 'string' &&
    SLUG_RE.test(row.slug) &&
    Number.isSafeInteger(row.page) &&
    Number.isSafeInteger(row.lastPage) &&
    row.page > 0 &&
    row.page <= row.lastPage &&
    row.lastPage <= READ_PAGE_MAX &&
    Number.isFinite(row.at) &&
    now >= row.at &&
    now - row.at < HISTORY_AGE
  );
}
export function libraryReads(now = Date.now(), scope?: LibraryHistoryScope): LibraryRead[] {
  const epoch = rowEpoch(scope);
  if (scope?.owner && !epoch) return [];
  try {
    const data = JSON.parse(window.sessionStorage.getItem(historyKey(scope)) ?? '[]');
    if (!Array.isArray(data)) return [];
    const seen = new Set<string>();
    return data
      .filter((row) => validRead(row, now) && (epoch === undefined || row.epoch === epoch))
      .map((row): LibraryRead => ({ slug: row.slug, page: row.page, lastPage: row.lastPage, at: row.at }))
      .sort((a, b) => b.at - a.at)
      .filter((row) => {
        if (seen.has(row.slug)) return false;
        seen.add(row.slug);
        return true;
      })
      .slice(0, HISTORY_LIMIT);
  } catch {
    return [];
  }
}
export function rememberLibraryPage(
  publication: { slug: string; visibility: 'unlisted' | 'public' },
  page: number,
  lastPage: number,
  scope?: LibraryHistoryScope
) {
  if (publication.visibility !== 'public') return;
  // A member's tab keeps only the Originals, and only under a confirmed consent epoch: their own publications'
  // positions are synced or not kept at all.
  const epoch = rowEpoch(scope);
  if (scope?.owner && (!epoch || !isOriginalSlug(publication.slug))) return;
  const at = Date.now();
  const next: LibraryRead & { epoch?: string } = { slug: publication.slug, page, lastPage, at, ...(epoch ? { epoch } : {}) };
  if (!validRead(next, at)) return;
  try {
    const old = libraryReads(at, scope);
    if (
      old[0]?.slug === next.slug &&
      old[0].page === page &&
      old[0].lastPage === lastPage &&
      at - old[0].at < 60_000
    )
      return;
    // Rows of an older epoch are dropped here: libraryReads already left them out.
    window.sessionStorage.setItem(
      historyKey(scope),
      JSON.stringify(
        [next, ...old.filter((row) => row.slug !== next.slug).map((row) => (epoch ? { ...row, epoch } : row))].slice(
          0,
          HISTORY_LIMIT
        )
      )
    );
    window.dispatchEvent(new Event(LIBRARY_HISTORY_CHANGED));
  } catch {
    /* Storage can be disabled while the reader stays usable. */
  }
}
export function clearLibraryReads(scope?: LibraryHistoryScope) {
  try {
    window.sessionStorage.removeItem(historyKey(scope));
    window.dispatchEvent(new Event(LIBRARY_HISTORY_CHANGED));
  } catch {
    /* Nothing stored. */
  }
}

/**
 * Synced positions and the tab's positions as one history: the newest position per comic, newest first, at most 24.
 * A position the account already synced at the same time or later wins over the tab's copy.
 */
export function mergeLibraryReads(...lists: readonly (readonly LibraryRead[])[]): LibraryRead[] {
  const newest = new Map<string, LibraryRead>();
  for (const list of lists)
    for (const row of list) {
      const seen = newest.get(row.slug);
      if (!seen || row.at > seen.at) newest.set(row.slug, row);
    }
  return [...newest.values()].sort((a, b) => b.at - a.at).slice(0, HISTORY_LIMIT);
}

export interface DiscoveryComic {
  slug: string;
  title: string;
  overview: string;
  /**
   * A creator key the Library can know publicly, so picks prefer different creators. Only the Studio Originals have
   * one (they share one public byline); a member comic has none: the listing never carries who made it.
   */
  owner?: string;
  rating?: ContentRating;
  likes: number;
  publishedAt: number;
  liked: boolean;
}
export interface LibraryPick {
  slug: string;
  reason: string;
  resumePage?: number;
}
const filler = new Set(
  'the and for with from that this their they into over through when where will what who whose then than are has had have can out one her his she its you your new tale story comic chapter part volume book las los del una con para les des est une der die das und ein'.split(
    ' '
  )
);
function words(s: string) {
  const tokens =
    s
      .slice(0, 900)
      .toLowerCase()
      .normalize('NFKC')
      .match(/[\p{L}][\p{L}\p{M}'’-]{2,}/gu) ?? [];
  return new Set(tokens.filter((word) => !filler.has(word)));
}

/** Both seeds and candidates come from the same, currently revalidated public listing. Titles are never read from history. */
export function libraryPicks(
  catalog: DiscoveryComic[],
  reads: LibraryRead[],
  extraSeeds: DiscoveryComic[] = []
): LibraryPick[] {
  const visible = new Map<string, DiscoveryComic>();
  for (const item of [...catalog, ...extraSeeds])
    if (SLUG_RE.test(item.slug) && !visible.has(item.slug)) visible.set(item.slug, item);
  const positions = new Map(reads.map((r) => [r.slug, r]));
  const result: LibraryPick[] = [];
  const selected = new Set<string>();
  const usedOwners = new Set<string>();
  const usedRatings = new Set<ContentRating>();
  const add = (item: DiscoveryComic, reason: string, resumePage?: number) => {
    result.push({ slug: item.slug, reason, resumePage });
    selected.add(item.slug);
    if (item.owner) usedOwners.add(item.owner);
    if (item.rating) usedRatings.add(item.rating);
  };
  for (const read of reads) {
    const item = visible.get(read.slug);
    if (item && read.page < read.lastPage) {
      add(item, 'Continue from page ' + read.page, read.page);
      break;
    }
  }
  const candidates = [
    ...new Map(catalog.filter((c) => SLUG_RE.test(c.slug)).map((c) => [c.slug, c])).values()
  ].filter((c) => !positions.has(c.slug) && !c.liked);
  const seeds = [...visible.values()].filter((c) => c.liked || positions.has(c.slug));
  const keywords = new Map([...visible.values()].map((c) => [c.slug, words(c.title + ' ' + c.overview)]));
  const docFreq = new Map<string, number>();
  for (const set of keywords.values()) for (const word of set) docFreq.set(word, (docFreq.get(word) ?? 0) + 1);
  const matches = candidates
    .flatMap((item) => {
      let best: { item: DiscoveryComic; score: number; reason: string } | undefined;
      for (const seed of seeds) {
        let score = 0;
        for (const term of keywords.get(seed.slug)!) {
          const n = docFreq.get(term)!;
          if (keywords.get(item.slug)!.has(term) && n <= Math.max(2, visible.size / 2)) score += 1 / n;
        }
        if (score > 0 && (!best || score > best.score))
          best = {
            item,
            score,
            reason: 'Because you ' + (seed.liked ? 'liked' : 'read') + ' “' + seed.title + '”'
          };
      }
      return best ? [best] : [];
    })
    .sort((a, b) => b.score - a.score || b.item.likes - a.item.likes);
  for (const match of matches) {
    if (result.length === 3) break;
    if (!usedOwners.has(match.item.owner ?? '') || !result.some((r) => r.reason.startsWith('Because you')))
      add(match.item, match.reason);
  }
  // Balance a popular pick, a newer publication and other creators when available.
  for (const sort of ['popular', 'recent', 'variety'] as const) {
    if (result.length === 3) break;
    const available = candidates.filter((c) => !selected.has(c.slug));
    if (!available.length) break;
    const freshCreators = available.filter((c) => !c.owner || !usedOwners.has(c.owner));
    const creators = freshCreators.length ? freshCreators : available;
    const differentRatings =
      sort === 'variety' ? creators.filter((c) => c.rating && !usedRatings.has(c.rating)) : [];
    const pool = differentRatings.length ? differentRatings : creators;
    pool.sort((a, b) =>
      sort === 'recent'
        ? b.publishedAt - a.publishedAt || b.likes - a.likes
        : b.likes - a.likes || b.publishedAt - a.publishedAt
    );
    const item = pool[0];
    const reason =
      sort === 'popular' && item.likes > 0
        ? 'Liked by readers'
        : sort === 'recent' && item.publishedAt
          ? 'Published ' +
            new Date(item.publishedAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
          : '';
    add(item, reason);
  }
  return result;
}
