// How much there is in JSON text, counted in its bytes before anything is made of it. A few kilobytes of packed text can
// hold millions of empty lists, and each of them takes far more memory once it is an object than it does as two letters.

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const COMMA = 0x2c;
const LIST = 0x5b;
const RECORD = 0x7b;

/** Strings, lists, records and commas between them. Counting ends at the first one above `most`. */
export const jsonParts = (bytes: Uint8Array, most: number): number => {
  let parts = 0;
  for (let i = 0; i < bytes.length && parts <= most; i += 1) {
    const byte = bytes[i];
    if (byte === COMMA || byte === LIST || byte === RECORD) parts += 1;
    if (byte !== QUOTE) continue;
    parts += 1;
    // On to the quote that ends the string: what stands in it is one thing, however long.
    for (let open = true; open; ) {
      i = bytes.indexOf(QUOTE, i + 1);
      // It never ends: not JSON, and whoever parses it says so.
      if (i < 0) return parts;
      let slashes = 0;
      while (bytes[i - 1 - slashes] === BACKSLASH) slashes += 1;
      open = slashes % 2 === 1;
    }
  }
  return parts;
};

/** More than any page of ours sends: the longest chat, a comic with all its pages and a data set are far below it. */
export const MAX_BODY_PARTS = 1_000_000;

/** For `express.json({ verify })`, which hands over the bytes of a request, unpacked, before they are parsed. */
export const refuseCrowdedBody = (_req: unknown, _res: unknown, body: Uint8Array, encoding = 'utf-8'): void => {
  // The signs that are counted are bytes of UTF-8, which is all a browser sends.
  if (!/^utf-?8$/i.test(encoding)) throw Object.assign(new Error('Send this as UTF-8 text.'), { status: 415, publicCode: 'UNSUPPORTED_MEDIA_TYPE' });
  if (jsonParts(body, MAX_BODY_PARTS) <= MAX_BODY_PARTS) return;
  throw Object.assign(new Error('This is too much to send at once. Send less of it, or in several pieces.'), { status: 413, publicCode: 'PAYLOAD_TOO_LARGE' });
};
