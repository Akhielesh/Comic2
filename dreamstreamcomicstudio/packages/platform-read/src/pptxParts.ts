// What the drawing of slides is given of a file: the deck as words and places (pptxText.ts), and the washed parts of XML
// (wash.ts), slide by slide, so that the last slide of a thousand costs as much as the first.
//
//   openDeck(bytes, caps)              the words of every slide, and the parts that all slides share
//   slideParts(bytes, caps, slide)     one slide with its layout, master, theme, charts and drawings
//   deckPicture(bytes, caps, part)     one picture, with a type decided from its bytes
//   deckMedia(bytes, caps, part)       a film or a sound, as it is, for the reader of films and sounds
import { READ_CAPS, type ReadCaps } from './caps.js';
import { plainChart } from './chartPlain.js';
import { ReadRefusal } from './contract.js';
import { readDeck, slidesOf, type Deck } from './pptxText.js';
import { officeWash, type KeptPicture, type KeptRelation, type OfficeWash } from './wash.js';
import { openZip, type Zip } from './zip.js';

/** A part of XML with what it leads to. `kind` is the end of the relation that led to it. */
export interface DrawnPart {
  kind: string;
  name: string;
  xml: string;
  relations?: string;
  /** On a slide: how the numbers of its charts are written (chartPlain.ts). */
  formats?: string[];
}
export interface OpenedDeck {
  deck: Deck;
  /** The presentation itself first, then its table styles. */
  shared: DrawnPart[];
  /** Typefaces that came with it, by the name of their part. */
  fonts: Record<string, Uint8Array>;
  /** What is not shown, in plain words. */
  left: string[];
}

interface Opened {
  zip: Zip;
  wash: OfficeWash;
  slides: string[];
}
/** The jobs of one file come one after another with the same bytes. */
const opened = new WeakMap<Uint8Array, Opened>();
const open = (bytes: Uint8Array, caps: ReadCaps): Opened => {
  let own = opened.get(bytes);
  if (!own) {
    const zip = openZip(bytes, caps);
    const slides = slidesOf(zip, caps).parts.map((p) => p.part);
    own = { zip, wash: officeWash(zip, caps), slides };
    opened.set(bytes, own);
  }
  return own;
};

/** Two spaces in a row are kept by a space that does not give way: no renderer has to think of a way of its own. */
const words = (text: string, element: string): string => (element === 't' && text.includes('  ') ? text.replace(/ {2}/g, ' \u00a0') : text);
/** No browser draws these. What `deckPicture` makes of them is a picture every browser draws. */
const METAFILE = /\.(?:emf|wmf|emz|wmz|tiff?|pict?)$/i;
const FONTS_AT_MOST = 24 * 1024 * 1024;

/** A box of words that does not say where they stand has them at its top. The renderer guesses otherwise for a single line. */
const BOX_WITHOUT_ANCHOR = /(<p:cNvSpPr\b[^>]*\btxBox="(?:1|true)"(?:(?!<\/p:sp>)[\s\S])*?<a:bodyPr\b)(?![^>]*\banchor=)/g;

const partOf = ({ wash }: Opened, kind: string, name: string): DrawnPart | null => {
  let xml: string | undefined;
  try {
    xml = wash.xml(name, { words })?.replace(BOX_WITHOUT_ANCHOR, '$1 anchor="t"');
  } catch (error) {
    // A chart that is damaged does not take its slide with it.
    if (kind === 'slide' || kind === 'presentation' || !(error instanceof ReadRefusal) || error.code !== 'damaged') throw error;
  }
  if (xml === undefined) return null;
  // A picture is named by its part, whoever asks for it from wherever.
  const relations = wash.relations(name).length ? wash.relationsXml(name, (r) => (r.as === 'picture' ? `/${r.target}${METAFILE.test(r.target) ? '.png' : ''}` : undefined)) : undefined;
  return { kind, name, xml, ...(relations ? { relations } : {}) };
};

export const openDeck = (bytes: Uint8Array, caps: ReadCaps = READ_CAPS, progress?: (done: number) => void): OpenedDeck => {
  const own = open(bytes, caps);
  const { zip, wash } = own;
  const deck = readDeck(zip, caps, progress);
  const main = wash.relations(wash.main);
  const fonts: Record<string, Uint8Array> = {};
  let size = 0;
  for (const r of main) if (r.as === 'font' && (size += zip.size(r.target)) <= FONTS_AT_MOST) fonts[r.target] = zip.bytes(r.target);
  const styles = main.find((r) => r.type === 'tableStyles');
  for (const slide of own.slides) wash.relations(slide);
  const shown = new Set(deck.slides.flatMap((s) => s.pieces.flatMap((p) => ((p.as === 'film' || p.as === 'sound') && p.part ? [p.part] : []))));
  return { deck, shared: [partOf(own, 'presentation', wash.main), styles ? partOf(own, 'tableStyles', styles.target) : null].filter((p) => p !== null), fonts, left: wash.left(shown) };
};

/** What a slide needs to be drawn, and what it leads on to. */
const NEEDED = new Set(['slideLayout', 'slideMaster', 'theme', 'themeOverride', 'chart', 'chartStyle', 'chartColorStyle', 'diagramDrawing', 'diagramLayout']);

/** `have`: parts that were handed over before and need not come again. */
export const slideParts = (bytes: Uint8Array, caps: ReadCaps, slide: number, have: readonly string[] = []): DrawnPart[] => {
  const own = open(bytes, caps);
  const name = own.slides[slide - 1];
  if (!name) return [];
  const out = new Map<string, DrawnPart>();
  const known = new Set(have);
  const go = (kind: string, part: string): void => {
    if (out.has(part) || known.has(part)) return;
    const drawn = partOf(own, kind, part);
    if (!drawn) return;
    out.set(part, drawn);
    // A master leads to all of its layouts and a layout to its master: only the way up is followed.
    for (const r of own.wash.relations(part)) if (r.as === 'xml' && NEEDED.has(r.type) && !(kind === 'slideMaster' && r.type === 'slideLayout')) go(r.type, r.target);
  };
  go('slide', name);
  const all = [...out.values()];
  // A drawing made from a list has pictures of its own, which are looked for among those of the slide.
  const itself = out.get(name) as DrawnPart;
  const formats: string[] = [];
  for (const chart of all) if (chart.kind === 'chart') chart.xml = plainChart(chart.xml, formats);
  if (formats.length) itself.formats = formats;
  for (const drawing of all.filter((p) => p.kind === 'diagramDrawing')) borrow(own.wash, itself, drawing, all.indexOf(drawing));
  return all;
};
const borrow = (wash: OfficeWash, slide: DrawnPart, drawing: DrawnPart, turn: number): void => {
  const pictures: KeptRelation[] = wash.relations(drawing.name).filter((r) => r.as === 'picture');
  if (!pictures.length || !drawing.relations) return;
  const ids = new Set(pictures.map((r) => r.id));
  const renamed = (id: string): string => `drawing${turn}-${id}`;
  drawing.xml = drawing.xml.replace(/(\s\w+:(?:embed|link|pict)=")([^"]+)"/g, (all, head: string, id: string) => (ids.has(id) ? `${head}${renamed(id)}"` : all));
  const rows = [...drawing.relations.matchAll(/<Relationship Id="([^"]+)"[^>]*\/>/g)].filter(([, id]) => ids.has(id)).map(([row, id]) => row.replace(`Id="${id}"`, `Id="${renamed(id)}"`));
  slide.relations = (slide.relations ?? '').replace('</Relationships>', `${rows.join('')}</Relationships>`);
};

export const deckPicture = (bytes: Uint8Array, caps: ReadCaps, part: string): KeptPicture | null => {
  const { wash, zip } = open(bytes, caps);
  const name = zip.has(part) ? part : part.replace(/\.png$/, '');
  return wash.picture(name);
};

/** Its bytes as they are: whoever plays it decides what it is, by its bytes. */
export const deckMedia = (bytes: Uint8Array, caps: ReadCaps, part: string): Uint8Array | null => {
  const { zip } = open(bytes, caps);
  return /(?:^|\/)media\/[^/]+$/.test(part) && zip.has(part) ? zip.bytes(part) : null;
};
