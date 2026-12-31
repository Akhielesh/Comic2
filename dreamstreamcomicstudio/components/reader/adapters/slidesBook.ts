// An open file of slides. Its words are all here from the start; what is needed to draw a slide comes from the worker when
// the slide is near, washed (packages/platform-read/src/wash.ts), and is put together here for the renderer slide by slide.
import type { MediaResolver, PptxFiles, PresentationData, SlideRendererOptions } from '@aiden0z/pptx-renderer';
import type { DrawnPart } from '../../../packages/platform-read/src/pptxParts';
import { deckOutline, pieceSays, slideSays, type Deck, type SlideBox, type SlideText } from '../../../packages/platform-read/src/pptxText';
import { atToPlace } from '../../../services/reader/place';
import { around, findIn, fold, type Folded } from '../../../services/reader/pdfFind';
import type { ReaderClient } from '../../../services/reader/readerClient';
import { fontsNamed, nearFonts, type NearFonts } from '../../../services/reader/slideFonts';
import type { FindHit, OpenFile, OutlineItem, ReaderPlace } from '../../../services/reader/types';

export type Engine = typeof import('@aiden0z/pptx-renderer');
export type Charts = NonNullable<SlideRendererOptions['chartInstances']>;

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
/** What stands for a slide that has not come yet. */
const BLANK = `${HEAD}<p:sld ${P}><p:cSld><p:spTree/></p:cSld></p:sld>`;
const relsName = (part: string): string => part.replace(/([^/]*)$/, '_rels/$1.rels');
/** Pictures nobody looks at any more are let go of above this. */
const PICTURES_AT_MOST = { large: 160 * 1024 * 1024, small: 40 * 1024 * 1024 };
/** What stands for a picture that cannot be shown; slidesDraw.ts puts words in its place. */
export const NO_PICTURE = 'none.svg';
const NOTHING = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
const EMPTY = new Uint8Array(0);

const packageOf = (parts: readonly DrawnPart[], base: Pick<PptxFiles, 'presentation' | 'presentationRels'>): PptxFiles => {
  const files: PptxFiles = {
    contentTypes: '', ...base,
    slides: new Map(), slideRels: new Map(), slideLayouts: new Map(), slideLayoutRels: new Map(), slideMasters: new Map(), slideMasterRels: new Map(), themes: new Map(), themeOverrides: new Map(), media: new Map(), fonts: new Map(),
    charts: new Map(), chartRels: new Map(), chartStyles: new Map(), chartColors: new Map(), diagramDrawings: new Map()
  };
  const place: Record<string, [Map<string, string> | undefined, Map<string, string>?]> = {
    slide: [files.slides, files.slideRels],
    slideLayout: [files.slideLayouts, files.slideLayoutRels],
    slideMaster: [files.slideMasters, files.slideMasterRels],
    theme: [files.themes],
    themeOverride: [files.themeOverrides],
    chart: [files.charts, files.chartRels],
    chartStyle: [files.chartStyles],
    chartColorStyle: [files.chartColors],
    diagramDrawing: [files.diagramDrawings],
    diagramLayout: [files.diagramDrawings]
  };
  for (const { kind, name, xml, relations } of parts) {
    const [own, links] = place[kind] ?? [];
    own?.set(name, xml);
    if (relations) links?.set(relsName(name), relations);
  }
  return files;
};
interface Searched {
  text: string;
  /** Where the speaker's notes begin in it. */
  notes: number;
  folded: Folded;
}
const add = <K, V>(to: Map<K, V> | undefined, from: ReadonlyMap<K, V> | undefined): void => {
  if (to) for (const [key, value] of from ?? []) if (!to.has(key)) to.set(key, value);
};

export class SlideBook {
  readonly count: number;
  readonly fonts: NearFonts = nearFonts();
  /** Addresses of the pictures in use, by their name in the package; the renderer writes them here. */
  readonly pictures = new Map<string, string>();
  readonly charts: Charts = new Set();
  /** Slides being drawn now: no picture is let go of under them. */
  drawing = 0;
  private films = new Map<string, string>();
  private sizes = new Map<string, number>();
  private show: PresentationData | null = null;
  private have = new Set<string>();
  private coming = new Map<number, Promise<boolean>>();
  private here = new Set<number>();
  private known = new Map<string, Searched>();
  private over = false;
  private written = new Map<number, readonly string[]>();

  constructor(
    readonly file: OpenFile,
    readonly deck: Deck,
    readonly left: readonly string[],
    readonly engine: Engine | null,
    private client: ReaderClient,
    private shared: DrawnPart[],
    private typefaces: Record<string, Uint8Array>,
    readonly small: boolean
  ) {
    this.count = deck.slides.length;
  }

  slide(number: number): SlideText {
    return this.deck.slides[Math.min(this.count, Math.max(1, number)) - 1];
  }

  /* ---------------------------------------------------------------------------------------------- what is drawn */

  /** The show as the renderer knows it, with an empty slide wherever the real one has not come yet. */
  get presentation(): PresentationData {
    if (this.show) return this.show;
    const { engine } = this;
    if (!engine) throw new Error('no renderer');
    const [main, styles] = this.shared;
    const files = packageOf([], { presentation: main?.xml ?? '', presentationRels: main?.relations ?? '' });
    for (const s of this.deck.slides) files.slides.set(s.part, BLANK);
    files.fonts = new Map(Object.entries(this.typefaces));
    if (styles) files.tableStyles = styles.xml;
    files.mediaResolver = { resolve: (target) => this.picture(target) } satisfies MediaResolver;
    this.show = engine.buildPresentation(files, { lazySlides: true });
    return this.show;
  }
  /** Where a slide stands among those of the renderer. */
  private spot(number: number): number {
    const { part } = this.slide(number);
    return this.presentation.slides.findIndex((s) => s.slidePath === part);
  }
  numberAt(index: number): number {
    const part = this.presentation.slides[index]?.slidePath;
    return part ? this.deck.slides.findIndex((s) => s.part === part) + 1 : 0;
  }

  /** Bring what a slide is made of. False when there is nothing to draw it from. */
  bring(number: number): Promise<boolean> {
    if (this.here.has(number)) return Promise.resolve(true);
    const was = this.coming.get(number);
    if (was) return was;
    const own = this.fetch(number).finally(() => this.coming.delete(number));
    this.coming.set(number, own);
    return own;
  }
  private async fetch(number: number): Promise<boolean> {
    const parts = await this.client.run('slide-parts', { slide: number, have: [...this.have] });
    if (this.over || !this.engine) return false;
    const own = parts.find((p) => p.kind === 'slide');
    if (!own) return false;
    const all = this.presentation;
    const at = this.spot(number);
    if (at < 0) return false;
    const { index } = all.slides[at];
    const alone = this.engine.buildPresentation(
      packageOf(parts, {
        presentation: `${HEAD}<p:presentation ${P}><p:sldIdLst><p:sldId id="256" r:id="s"/></p:sldIdLst></p:presentation>`,
        presentationRels: `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="s" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="/${own.name}"/></Relationships>`
      }),
      { lazySlides: true }
    );
    const slide = alone.slides[0];
    if (!slide) return false;
    slide.index = index;
    all.slides[at] = slide;
    all.slideToLayout.set(index, slide.layoutIndex);
    add(all.layouts, alone.layouts);
    add(all.masters, alone.masters);
    add(all.themes, alone.themes);
    add(all.layoutToMaster, alone.layoutToMaster);
    add(all.masterToTheme, alone.masterToTheme);
    add(all.charts, alone.charts);
    add(all.chartThemes, alone.chartThemes);
    add(all.chartStyles, alone.chartStyles);
    add(all.chartColorStyles, alone.chartColorStyles);
    add(all.diagramDrawings, alone.diagramDrawings);
    for (const p of parts) if (p.kind !== 'slide') this.have.add(p.name);
    if (own.formats) this.written.set(number, own.formats);
    this.here.add(number);
    const named = parts.flatMap((p) => (p.kind === 'chartStyle' || p.kind === 'chartColorStyle' || p.kind === 'diagramLayout' ? [] : fontsNamed(p.xml)));
    await this.fonts.add(named.filter((n) => !all.embeddedFontFamilies?.has(n.toLowerCase())));
    return true;
  }
  /** How the numbers in the charts of a slide are written. */
  formats(number: number): readonly string[] {
    return this.written.get(number) ?? [];
  }
  slideData(number: number): PresentationData['slides'][number] | undefined {
    return this.presentation.slides[this.spot(number)];
  }

  private async picture(target: string): Promise<{ mediaPath: string; data: Uint8Array }> {
    const part = target.replace(/^\/+/, '');
    for (const ending of ['png', 'jpg', 'gif', 'webp', 'svg', 'bmp', 'avif', 'jpeg']) {
      const mediaPath = `${part}.${ending}`;
      if (this.pictures.has(mediaPath)) return { mediaPath, data: EMPTY };
    }
    const found = await this.client.run('slide-picture', { part }).catch(() => null);
    if (!found || !/^(?:png|jpe?g|gif|webp|svg|bmp|avif)$/.test(found.ending)) return { mediaPath: NO_PICTURE, data: NOTHING };
    const mediaPath = `${part}.${found.ending}`;
    this.sizes.set(mediaPath, found.bytes.byteLength);
    return { mediaPath, data: found.bytes };
  }
  /** A picture for our own drawing of a slide. */
  async pictureUrl(part: string): Promise<string | null> {
    const { mediaPath, data } = await this.picture(part);
    if (mediaPath === NO_PICTURE || this.over) return null;
    const was = this.pictures.get(mediaPath);
    if (was) return was;
    const mime = mediaPath.endsWith('.svg') ? 'image/svg+xml' : `image/${mediaPath.split('.').pop()?.replace('jpg', 'jpeg')}`;
    const url = URL.createObjectURL(new Blob([data as BlobPart], { type: mime }));
    this.pictures.set(mediaPath, url);
    return url;
  }
  /** A film or a sound out of the file. Null when it is not in there. */
  async filmUrl(part: string, mime: string): Promise<string | null> {
    const was = this.films.get(part);
    if (was) return was;
    const bytes = await this.client.run('slide-media', { part });
    if (!bytes || this.over) return null;
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
    this.films.set(part, url);
    return url;
  }
  /** Let go of pictures no drawn slide shows (in the list, the show or on paper), when they take much room. */
  sweep(): void {
    if (this.drawing) return;
    let size = 0;
    for (const path of this.pictures.keys()) size += this.sizes.get(path) ?? 0;
    const most = this.small ? PICTURES_AT_MOST.small : PICTURES_AT_MOST.large;
    if (size <= most) return;
    const drawn = [...document.querySelectorAll('.slide-drawn')].map((el) => el.innerHTML).join('');
    for (const [path, url] of this.pictures) {
      if (size <= most) return;
      if (path === NO_PICTURE || drawn.includes(url)) continue;
      URL.revokeObjectURL(url);
      this.pictures.delete(path);
      size -= this.sizes.get(path) ?? 0;
    }
  }

  /* ---------------------------------------------------------------------------------------------- its words */

  /** A slide's words as find looks through them: as they stand there, without the signs of a list. */
  private searched(number: number, matchCase: boolean): Searched {
    const key = `${number}${matchCase ? 'c' : ''}`;
    let own = this.known.get(key);
    if (!own) {
      const { pieces, notes } = this.slide(number);
      const shown = pieces.map((p) => (p.as === 'words' ? p.lines.map((l) => l.text).join('\n') : pieceSays(p))).filter(Boolean).join('\n\n');
      const text = [shown, notes.map((l) => l.text).join('\n')].filter(Boolean).join('\n\n');
      own = { text, notes: notes.length ? shown.length : text.length, folded: fold(text, matchCase) };
      this.known.set(key, own);
    }
    return own;
  }
  async *find(query: string, { signal, matchCase }: { signal: AbortSignal; matchCase?: boolean }): AsyncGenerator<FindHit> {
    let since = performance.now();
    for (let number = 1; number <= this.count; number += 1) {
      if (performance.now() - since > 12) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        since = performance.now();
      }
      if (signal.aborted) return;
      const { text, notes, folded } = this.searched(number, matchCase ?? false);
      let n = 0;
      for (const span of findIn(folded, query, matchCase)) {
        yield { id: `s${number}-${(n += 1)}`, place: { in: 'slide', slide: number }, ...around(text, span), label: `Slide ${number}${span.from >= notes ? ', notes' : ''}` };
      }
    }
  }
  /** Where the picture, the chart or the film stands that has these words, for words that are not letters on the slide. */
  boxOf(number: number, words: string): SlideBox | null {
    const wanted = fold(words).text;
    return this.slide(number).pieces.find((p) => p.box && p.as !== 'words' && fold(pieceSays(p)).text.includes(wanted))?.box ?? null;
  }
  outline(): OutlineItem[] {
    return deckOutline(this.deck).flatMap(({ title, at, depth }) => {
      const place = atToPlace(at);
      return place ? [{ title, depth, place }] : [];
    });
  }
  wordsAt(place: ReaderPlace): string {
    return place.in === 'slide' && place.slide >= 1 && place.slide <= this.count ? slideSays(this.slide(place.slide)) : '';
  }

  close(): void {
    this.over = true;
    this.client.end();
    for (const chart of this.charts) chart.dispose();
    this.charts.clear();
    for (const url of [...this.pictures.values(), ...this.films.values()]) URL.revokeObjectURL(url);
    this.pictures.clear();
    this.films.clear();
    this.known.clear();
    this.fonts.end();
  }
}
