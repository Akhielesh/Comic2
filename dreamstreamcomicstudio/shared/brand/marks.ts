/**
 * The four DreamStream marks: the one place their shapes are written down (docs/design/brand.md).
 *
 * Every mark is a 64 x 64 rounded tile with a 40 x 40 glyph cut out of it, as one path filled by the even-odd rule: the
 * cut-out is a real hole, so the page shows through and one ink works in light, dark and Paper. No masks, so no ids that
 * could clash. The glyphs are one family: each takes its piece from the main D, and each holds the same round point
 * (radius 4).
 *
 *   main    DreamStream    a D: its bowl is a signal, its inside a speech balloon, the slanted cut a comic's gutter
 *   chat    Chat Studio    the balloon, filled; the point is a typing dot and the next two grow into a chart
 *   comic   Comic Studio   the same D cut into three panels, which make a laughing face; the points are its eyes
 *   stream  Stream Studio  the bowl and its mirror image around the point, sending both ways
 *
 * No React and no DOM: the app, Stream Studio, the server's link cards, the comics host's edge and the icon scripts all
 * read this file. live.html and index.html hold a copy (they are drawn before any script); tests/config/brandMarks.test.ts
 * keeps the copies, the icon files and the construction these outlines were made from equal to it.
 */
export type MarkId = 'main' | 'chat' | 'comic' | 'stream';

export const MARK_NAME: Readonly<Record<MarkId, string>> = {
  main: 'DreamStream Studio',
  chat: 'Chat Studio',
  comic: 'Comic Studio',
  stream: 'Stream Studio'
};

/** The side of every mark's square, in its own units. */
export const MARK_BOX = 64;

/** The tile: the whole box, corners of 16. */
export const MARK_TILE = 'M16 0H48A16 16 0 0 1 64 16V48A16 16 0 0 1 48 64H16A16 16 0 0 1 0 48V16A16 16 0 0 1 16 0Z';

/** The live point, where the main and the Stream mark share it. */
const POINT = 'M28 32A4 4 0 1 0 36 32A4 4 0 1 0 28 32Z';

/** Each glyph on its own, also an even-odd path. */
export const MARK_GLYPH: Readonly<Record<MarkId, string>> = {
  main: `M28.691 12H18A6 6 0 0 0 12 18V46A6 6 0 0 0 18 52H32A20 20 0 0 0 33.733 12.075L32.578 20.014A12 12 0 0 1 32 44H28L21.6 48.2A1 1 0 0 1 20 47.4V22A2 2 0 0 1 22 20H27.527Z${POINT}`,
  chat: 'M18 12H36A16 16 0 0 1 36 44H28L17.32 50.49A3.5 3.5 0 0 1 12 47.5V18A6 6 0 0 1 18 12ZM16 32A4 4 0 1 0 24 32A4 4 0 1 0 16 32ZM28 28A4 4 0 0 1 36 28V32A4 4 0 0 1 28 32ZM39 24A4 4 0 0 1 47 24V32A4 4 0 0 1 39 32Z',
  comic: 'M28.995 12H18A6 6 0 0 0 12 18V29.283L26.749 27.439ZM33.434 12.051A20 20 0 0 1 50.527 24.467L31.278 26.873ZM12 33.717L51.734 28.75A20 20 0 0 1 32 52H18A6 6 0 0 1 12 46ZM16 20A4 4 0 1 0 24 20A4 4 0 1 0 16 20ZM35.6 20A4 4 0 1 0 43.6 20A4 4 0 1 0 35.6 20ZM22.5 36H42A1.5 1.5 0 0 1 43.5 37.5C43.5 43.3 38.6 47.4 32.25 47.4S21 43.3 21 37.5A1.5 1.5 0 0 1 22.5 36Z',
  stream: `M43.29 15.49A20 20 0 0 1 43.29 48.51A2 2 0 0 1 40.4 47.79L38.51 44.23A2 2 0 0 1 39.09 41.68A12 12 0 0 0 39.09 22.32A2 2 0 0 1 38.51 19.77L40.4 16.21A2 2 0 0 1 43.29 15.49ZM20.71 15.49A20 20 0 0 0 20.71 48.51A2 2 0 0 0 23.6 47.79L25.49 44.23A2 2 0 0 0 24.91 41.68A12 12 0 0 1 24.91 22.32A2 2 0 0 0 25.49 19.77L23.6 16.21A2 2 0 0 0 20.71 15.49Z${POINT}`
};

/** The comic glyph for small sizes: one eye and a cut moved left, so the panels stay open. */
export const COMIC_GLYPH_SMALL =
  'M24.447 12H18A6 6 0 0 0 12 18V30.871L22.071 29.822ZM28.886 12H32A20 20 0 0 1 51.306 26.777L26.572 29.353ZM12 35.295L51.981 31.131A20 20 0 0 1 32 52H18A6 6 0 0 1 12 46ZM32 20A4 4 0 1 0 40 20A4 4 0 1 0 32 20ZM22.5 38H42A1.5 1.5 0 0 1 43.5 39.5C43.5 44.6 38.6 47.6 32.25 47.6S21 44.6 21 39.5A1.5 1.5 0 0 1 22.5 38Z';

/** At this size (CSS px) and below, the comic mark takes its small drawing. */
export const SMALL_MARK_MAX = 30;

export const markGlyph = (mark: MarkId, size = MARK_BOX): string => (mark === 'comic' && size <= SMALL_MARK_MAX ? COMIC_GLYPH_SMALL : MARK_GLYPH[mark]);

/** The whole mark, the glyph a hole in the tile: fill it with the page's ink, fill-rule evenodd. */
export const markPath = (mark: MarkId, size?: number): string => MARK_TILE + markGlyph(mark, size);

/**
 * A mark as an SVG file with both colours painted: for a place that is not a page of ours and may be any colour (an
 * icon, a link card). `size` is the drawn size in px; it also picks the comic mark's drawing.
 */
export const paintedMarkSvg = (mark: MarkId, { size, tile, glyph }: { size: number; tile: string; glyph: string }): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${MARK_BOX} ${MARK_BOX}" aria-hidden="true">` +
  `<path fill="${tile}" d="${MARK_TILE}"/><path fill="${glyph}" fill-rule="evenodd" d="${markGlyph(mark, size)}"/></svg>`;
