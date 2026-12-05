// Text that an ILIKE filter (sent through PostgREST) matches literally.
//
// PostgreSQL reads `%` and `_` as wildcards and `\` as their escape; PostgREST also turns every
// `*` in a like/ilike value into `%` and offers no escape for it. So in a search `*` is dropped and
// the other three are escaped: `john_doe` finds john_doe, never johnXdoe, and `50%` finds "50%".
// An exact lookup (exactLikeLiteral) matches nothing for text holding `*` instead.

/** A piece of text an ILIKE pattern matches exactly (wrap it in `%…%` for a contains search). */
export const likeLiteral = (text: string): string =>
  text.replace(/\*/g, '').replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * The ILIKE value that matches exactly `text` (any case), or null when no value can: PostgREST reads
 * every `*` as a wildcard and has no escape for it, so text holding a `*` is matched by nothing
 * rather than by a different, shorter address. For exact lookups (an email), not searches.
 */
export const exactLikeLiteral = (text: string): string | null => (text.includes('*') ? null : likeLiteral(text));

/**
 * likeLiteral for a value written into an `.or()` filter string: commas, parentheses and double
 * quotes separate or group the filters there, so they are dropped from the search text first.
 */
export const orFilterLikeLiteral = (text: string): string => likeLiteral(text.replace(/[,()"]/g, ''));
