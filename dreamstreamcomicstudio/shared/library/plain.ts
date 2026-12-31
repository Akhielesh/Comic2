// Words from a person, a page or a file, as the database can hold them.

/** No NUL and no half characters (an emoji cut in two), at most `max` long, and cut on a whole character. */
export const storable = (words: string, max: number): string =>
  words
    // eslint-disable-next-line no-control-regex
    .replace(/\p{Surrogate}|\u0000/gu, '')
    .slice(0, max)
    .replace(/[\uD800-\uDBFF]$/, '');
