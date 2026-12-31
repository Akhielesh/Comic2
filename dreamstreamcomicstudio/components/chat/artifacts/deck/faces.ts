// The faces of the deck looks on the screen. IBM Plex Sans and Space Grotesk come with the app's own stylesheet; the
// other four are files the app already ships, loaded when a deck that wears them is drawn. A letter those files do not
// have falls to the reader's own font.
import dela400 from '@fontsource/dela-gothic-one/files/dela-gothic-one-latin-400-normal.woff2?url';
import atkinson400 from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-normal.woff2?url';
import atkinson700 from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-700-normal.woff2?url';
import fredoka600 from '@fontsource/fredoka/files/fredoka-latin-600-normal.woff2?url';
import ultra400 from '@fontsource/ultra/files/ultra-latin-400-normal.woff2?url';
import { FACE_NAMES, LOOKS, type FaceId, type LookId } from '../../../../packages/platform-core/src/models/deck';

const REST = 'ui-sans-serif, system-ui, sans-serif';

/** The CSS family of a face, with what stands in while it loads. */
export const FACE_CSS: Record<FaceId, string> = {
  grotesk: `"Space Grotesk", "IBM Plex Sans", ${REST}`,
  plex: `"IBM Plex Sans", ${REST}`,
  fredoka: `"Deck Fredoka", "Space Grotesk", ${REST}`,
  atkinson: `"Deck Atkinson Hyperlegible", "IBM Plex Sans", ${REST}`,
  dela: `"Deck Dela Gothic One", "Space Grotesk", ${REST}`,
  ultra: `"Deck Ultra", Georgia, serif`,
};

const FILES: Partial<Record<FaceId, { weight: string; url: string }[]>> = {
  fredoka: [{ weight: '600', url: fredoka600 }],
  atkinson: [{ weight: '400', url: atkinson400 }, { weight: '700', url: atkinson700 }],
  dela: [{ weight: '400', url: dela400 }],
  ultra: [{ weight: '400', url: ultra400 }],
};

const asked = new Set<FaceId>();

/** Load what a look needs. Safe to call often, and does nothing where there is no page. */
export const loadLookFaces = (look: LookId): void => {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined' || !document.fonts) return;
  for (const face of [LOOKS[look].display.face, LOOKS[look].body]) {
    if (asked.has(face)) continue;
    asked.add(face);
    for (const f of FILES[face] ?? []) {
      const file = new FontFace(`Deck ${FACE_NAMES[face]}`, `url(${f.url}) format("woff2")`, { weight: f.weight, style: 'normal', display: 'swap' });
      document.fonts.add(file);
      // A file that does not arrive leaves the stand-in, which the layout has room for.
      file.load().catch(() => asked.delete(face));
    }
  }
};
