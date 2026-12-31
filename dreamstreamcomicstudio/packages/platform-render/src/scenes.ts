/**
 * Finished slides → PPTX. `layoutStory` (platform-core, models/deck) has already decided where everything stands, in
 * which face, size and colour; this file only writes it down with the vendored PptxGenJS, so the file shows what the
 * screen shows.
 *
 * - Everything stays what it is in PowerPoint: words are text, a table is a table, a chart is a chart with its figures
 *   behind "Edit Data", a title is the slide's title (outline, slide sorter and screen readers use it), the notes are
 *   the slide's notes, and a slide left out of the show is a hidden slide.
 * - Every object is named by its item's id, so a test can lay the boxes of the file beside the boxes of the screen.
 * - The look becomes the file's own theme (faces and colours), so what is added later matches.
 * - Pictures are `data:` images from the host, as in `renderPptx`: nothing here fetches or reads.
 */
import type { Box, DeckScenes, Scene, SceneChart, ScenePicture, SceneTable, SceneText } from '../../platform-core/src/models/deck/index.js';
import { FACE_NAMES, axisDecimals, mixInk, numberFormatCode } from '../../platform-core/src/models/deck/index.js';
import { isSafeHref } from '../../platform-core/src/schema/index.js';
import { RenderError } from './errors.js';
import type { ImageOptions, PreparedImage } from './images.js';
import { imagePreparer } from './images.js';
import { cleanText, hexOf } from './style.js';
import PptxGenJS from './vendor/pptxgenjs/pptxgen.es.js';
import type { ChartOptions, ChartSeriesData, Slide as PptSlide, TableCell, TextBoxOptions } from './vendor/pptxgenjs/pptxgen.es.js';

export interface SceneRenderOptions extends ImageOptions {
  /** Written as the file's author and company. */
  author?: string;
}

/** More slides than any deck here has; a file is refused before it is drawn. */
export const SCENE_MAX_SLIDES = 200;

const PT = 72;
const inch = (n: number): number => Math.round((n / PT) * 1000000) / 1000000;
const place = (box: Box): { x: number; y: number; w: number; h: number } => ({ x: inch(box[0]), y: inch(box[1]), w: inch(box[2]), h: inch(box[3]) });
const hex = (ink: string): string => hexOf(ink, '000000');
const nameOf = (id: string): string => cleanText(id).replace(/[^A-Za-z0-9 _.:~-]/g, '').slice(0, 80);
const words = (value: unknown, max = 4000): string => cleanText(value).slice(0, max);

const TITLE = 'Title';

const addText = (slide: PptSlide, item: SceneText, titled: boolean): void => {
  const value = words(item.text);
  if (!value) return;
  const base: TextBoxOptions = {
    ...place(item.box), margin: [0, 0, 0, 0], fontFace: FACE_NAMES[item.face], fontSize: item.size, bold: item.bold, color: hex(item.ink), align: item.align, valign: item.valign,
    lineSpacing: item.line, fit: 'none', objectName: nameOf(item.id), ...(item.rtl ? { rtlMode: true } : {}), ...(titled ? { placeholder: TITLE } : { isTextBox: true }),
  };
  const link = item.href && isSafeHref(item.href) ? { hyperlink: { url: item.href } } : {};
  // A link would take PowerPoint's own link colour; it keeps the colour of the words around it.
  slide.addText([{ text: value, options: { ...link, color: hex(item.ink), ...(item.rtl ? { rtlMode: true } : {}) } }], base);
};

const TURN = { br: {}, bl: { flipH: true }, tr: { flipV: true }, tl: { flipH: true, flipV: true } } as const;

const addTable = (slide: PptSlide, item: SceneTable): void => {
  const none = { type: 'none' as const };
  const rows = item.rows.map((row, ri): TableCell[] =>
    row.map((cell): TableCell => ({
      text: [{ text: words(cell.text), options: { lineSpacing: item.line, ...(cell.rtl ? { rtlMode: true } : {}) } }],
      options: {
        bold: cell.bold, color: hex(cell.ink), align: cell.align, valign: 'middle', fontFace: FACE_NAMES[item.face], fontSize: item.size,
        // Top, right, bottom, left; under one point the library reads inches, so the sides are given in inches.
        margin: [0, inch(item.pad[1]), 0, inch(item.pad[1])],
        border: [none, none, ri === 0 ? { type: 'solid', pt: 1.5, color: hex(item.headRule) } : { type: 'solid', pt: 0.75, color: hex(item.rule) }, none],
      },
    })),
  );
  if (!rows.length) return;
  slide.addTable(rows, { ...place(item.box), colW: item.cols.map(inch), rowH: item.heights.map(inch), headRow: true, autoPage: false, objectName: nameOf(item.id) });
};

const addChart = (slide: PptSlide, item: SceneChart): void => {
  const [, , w, h] = item.box;
  if (!item.labels.length || !item.series.length || w <= 0 || h <= 0) return;
  const labels = item.labels.map((l) => words(l, 200));
  const data = item.series.map((s, i): ChartSeriesData => ({ name: words(s.name, 200) || `${i + 1}`, labels, values: s.values.map((v) => (isFinite(v) ? v : 0)) }));
  const part = (n: number, of: number): number => Math.max(0, Math.min(1, Math.round((n / of) * 100000) / 100000));
  const face = FACE_NAMES[item.face];
  const told = item.series.map((s) => `${item.series.length > 1 ? `${s.name}: ` : ''}${item.labels.map((l, i) => `${l} ${s.values[i]}`).join(', ')}`).join('. ');
  const base: ChartOptions = {
    ...place(item.box), layout: { x: part(item.plot[0], w), y: part(item.plot[1], h), w: part(item.plot[2], w), h: part(item.plot[3], h) },
    showTitle: false, showLegend: false, showPercent: false, showLabel: false, chartArea: { roundedCorners: false }, altText: words(told, 1500), objectName: nameOf(item.id),
  };
  if (item.type === 'share') {
    slide.addChart('doughnut', data.slice(0, 1), { ...base, showValue: false, holeSize: 62, chartColors: (item.inks || []).map(hex), dataBorder: { pt: 1.5, color: hex(item.paper) } });
    return;
  }
  const inks = item.inks || [];
  const varied = inks.some((c) => c !== inks[0]);
  const common: ChartOptions = {
    ...base,
    // One colour for each bar only where a bar stands out; otherwise one for the series, so it can be changed in one go.
    chartColors: varied ? inks.map(hex) : item.series.map((s) => hex(s.ink)),
    showValue: item.showValues, dataLabelFormatCode: numberFormatCode(item.number), dataLabelColor: hex(item.ink), dataLabelFontFace: face, dataLabelFontSize: item.size, dataLabelFontBold: true,
    valAxisMinVal: item.axis.min, valAxisMaxVal: item.axis.max, valAxisMajorUnit: item.axis.step, valAxisHidden: !item.showAxis, valAxisLineShow: false, valAxisMajorTickMark: 'none',
    valAxisLabelFormatCode: numberFormatCode(item.number, axisDecimals(item.axis.step, item.number)), valAxisLabelColor: hex(item.soft), valAxisLabelFontFace: face, valAxisLabelFontSize: item.size,
    valGridLine: item.showAxis ? { color: hex(item.rule), size: 0.75, style: 'solid' } : { style: 'none' }, catGridLine: { style: 'none' },
    catAxisLabelColor: hex(item.across ? item.ink : item.soft), catAxisLabelFontFace: face, catAxisLabelFontSize: item.size, catAxisLabelPos: 'low', catAxisMajorTickMark: 'none',
    catAxisLineShow: !item.across, catAxisLineColor: hex(item.soft), catAxisLineSize: 0.75, ...(item.every > 1 ? { catAxisLabelFrequency: item.every } : {}),
  };
  if (item.type === 'line') {
    slide.addChart('line', data, { ...common, lineSize: 2.5, lineDataSymbol: 'circle', lineDataSymbolSize: 7, lineDataSymbolLineSize: 1.25, lineDataSymbolLineColor: hex(item.paper), dataLabelPosition: 't' });
    return;
  }
  slide.addChart('bar', data, {
    ...common, barDir: item.across ? 'bar' : 'col', barGrouping: item.stacked ? 'stacked' : 'clustered', barGapWidthPct: Math.round(item.gap * 100), ...(item.across ? { catAxisOrientation: 'maxMin' as const } : {}),
  });
};

const addPicture = (slide: PptSlide, item: ScenePicture, img: PreparedImage): void => {
  const b = place(item.box);
  const more = { altText: words(item.alt, 500), objectName: nameOf(item.id) };
  if (!img.width || !img.height) {
    slide.addImage({ data: img.dataUri, ...b, ...more });
    return;
  }
  // The whole picture is in the file, cut to its box from the middle, so the cut can still be changed in PowerPoint.
  const scale = Math.max(b.w / img.width, b.h / img.height);
  slide.addImage({ data: img.dataUri, x: b.x, y: b.y, w: img.width * scale, h: img.height * scale, sizing: { type: 'cover', w: b.w, h: b.h }, ...more });
};

/** The number of a slide as PowerPoint's own number, which stays right when slides are moved. */
const isPlainNumber = (item: SceneText): boolean => item.id === 'number' && /^\d+$/.test(item.text);

const titleOf = (scene: Scene): SceneText | undefined => scene.items.filter((i): i is SceneText => i.kind === 'text' && i.role === 'title')[0];

/** Finished slides → the bytes of a `.pptx` file. Throws `RenderError` as `renderPptx` does. */
export const renderScenes = async (deck: DeckScenes, opts: SceneRenderOptions = {}): Promise<Uint8Array> => {
  if (!deck || !Array.isArray(deck.scenes) || !deck.scenes.length) throw new RenderError('invalid', 'This deck has no slides.');
  if (deck.scenes.length > SCENE_MAX_SLIDES) throw new RenderError('too-large', `A deck has at most ${SCENE_MAX_SLIDES} slides.`);
  const prepare = imagePreparer(opts);
  const line = (v: unknown, max: number): string => words(v, max).replace(/[\r\n\t]+/g, ' ').trim();
  try {
    const pptx = new PptxGenJS();
    pptx.layout = deck.height > 420 ? 'LAYOUT_4x3' : 'LAYOUT_16x9';
    const title = line(deck.title, 300) || 'Untitled deck';
    pptx.title = title;
    pptx.subject = title;
    pptx.author = line(opts.author, 100) || 'DreamStream';
    pptx.company = pptx.author;
    const { paper, ink, accent, soft, panel, series } = deck.inks;
    const six = [0, 1, 2, 3, 4, 5].map((i) => hex(series[i % series.length] || accent));
    pptx.theme = {
      headFontFace: FACE_NAMES[deck.faces.display], bodyFontFace: FACE_NAMES[deck.faces.body],
      colors: { dk1: hex(ink), lt1: hex(paper), dk2: hex(soft), lt2: hex(panel), accent1: six[0], accent2: six[1], accent3: six[2], accent4: six[3], accent5: six[4], accent6: six[5], hlink: hex(accent), folHlink: hex(mixInk(accent, soft, 0.5)) },
    };
    const at = { x: inch(48), y: inch(36), w: inch(deck.width - 96), h: inch(60) };
    pptx.defineSlideMaster({
      title: 'Slide', background: { color: hex(paper) },
      objects: [{ placeholder: { options: { name: TITLE, type: 'title', ...at, margin: [0, 0, 0, 0], fontFace: FACE_NAMES[deck.faces.display], fontSize: 28, color: hex(ink), align: deck.rtl ? 'right' : 'left', valign: 'top' }, text: 'Title' } }],
    });
    pptx.defineSlideMaster({ title: 'Without a title', background: { color: hex(paper) }, objects: [] });
    for (const scene of deck.scenes) {
      const named = titleOf(scene);
      const slide = pptx.addSlide({ masterName: named && named.text ? 'Slide' : 'Without a title' });
      slide.background = { color: hex(scene.paper) };
      if (scene.hidden) slide.hidden = true;
      const ordered = scene.items.filter((i) => i.layer === 'back').concat(scene.items.filter((i) => i.layer === 'front'));
      for (const item of ordered) {
        if (item.kind === 'text' && isPlainNumber(item)) {
          slide.slideNumber = { ...place(item.box), fontFace: FACE_NAMES[item.face], fontSize: item.size, color: hex(item.ink), align: item.align, valign: 'bottom', margin: 0 };
          continue;
        }
        switch (item.kind) {
          case 'text': addText(slide, item, item === named); break;
          case 'shape':
            slide.addShape(item.shape === 'quarter' ? 'pieWedge' : item.shape === 'round' ? 'roundRect' : item.shape, {
              ...place(item.box), fill: { color: hex(item.fill) }, ...(item.shape === 'quarter' && item.corner ? TURN[item.corner] : {}), ...(item.shape === 'round' ? { rectRadius: inch(item.radius || 6) } : {}), objectName: nameOf(item.id),
            });
            break;
          case 'picture': addPicture(slide, item, await prepare({ kind: 'asset', id: item.url }, `Slide ${scene.number}`)); break;
          case 'table': addTable(slide, item); break;
          case 'chart': addChart(slide, item); break;
          default: break;
        }
      }
      const notes = words(scene.notes, 8000);
      if (notes) slide.addNotes(notes);
    }
    const out = await pptx.write({ outputType: 'uint8array', compression: true });
    if (!(out instanceof Uint8Array)) throw new RenderError('invalid', 'The presentation could not be written.');
    return out;
  } catch (err) {
    if (err instanceof RenderError) throw err;
    const e = err as { code?: unknown; message?: unknown } | null;
    if (e && e.code === 'blocked') throw new RenderError('blocked', typeof e.message === 'string' ? e.message : 'blocked');
    throw err;
  }
};
