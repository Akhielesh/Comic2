/**
 * DeckStory v1: what a deck SAYS, slide by slide, with no positions, sizes or colours in it.
 *
 * A model (or a person) writes the content and the intent of each slide: the one thing it proves, and the points,
 * figures, steps, chart, table, quote or picture that prove it. `layoutStory` (layout.ts) picks the layout, fits the
 * words and answers a `Scene` per slide; the card draws that scene and the exports write the same scene, so what is
 * seen and what is downloaded cannot differ, and nothing can overlap.
 */
import type { CheckError, CheckOptions, CheckResult, Infer } from '../../contract/schema.js';
import { DECK_LIMITS } from '../../contract/deck.js';
import type { DeckSize } from '../../contract/deck.js';
import { check, s } from '../../schema/index.js';
import type { LookId } from './looks.js';
import { LOOK_IDS } from './looks.js';

export const STORY_LIMITS = {
  title: 160,
  /** The deck's argument in one line. */
  argues: 240,
  slides: 40,
  slideTitle: 200,
  say: 700,
  points: 12,
  point: 260,
  detail: 420,
  figures: 4,
  figureValue: 24,
  figureLabel: 120,
  sides: 4,
  sidePoints: 8,
  steps: 12,
  stepName: 100,
  when: 40,
  tableCols: 8,
  tableRows: 40,
  cell: 200,
  quote: 500,
  who: 120,
  alt: 240,
  search: 120,
  sourceName: 160,
  sources: 3,
  notes: DECK_LIMITS.notes,
  chartCategories: 24,
  chartSeries: 6,
  chartLabel: 80,
  unit: 16,
} as const;
const L = STORY_LIMITS;

/** What a slide is for. Left out, `kindOf` reads it from what the slide holds. */
export const SLIDE_KINDS = ['opening', 'section', 'statement', 'figures', 'comparison', 'columns', 'timeline', 'process', 'chart', 'table', 'quote', 'picture', 'points', 'closing'] as const;
export type SlideKind = (typeof SLIDE_KINDS)[number];

export interface StoryPoint {
  text: string;
  detail?: string;
}
export interface StoryFigure {
  value: string;
  label: string;
  note?: string;
}
export interface StorySide {
  name: string;
  points: string[];
}
export interface StoryStep {
  name: string;
  detail?: string;
  /** With a date or a time on every step it is a timeline, without it is a process. */
  when?: string;
}
export interface StoryChart {
  type: 'bar' | 'line' | 'share';
  labels: string[];
  series: { name: string; values: number[] }[];
  /** Put before each figure ("$") or after it ("%", " km"). */
  before?: string;
  after?: string;
  /** Bars only: the series add up to one bar. */
  stacked?: boolean;
  /** The label or the series the slide is about; the rest is drawn quietly. */
  highlight?: string;
  /** What the chart shows, in a sentence. */
  reading?: string;
}
export interface StoryTable {
  head: string[];
  rows: string[][];
}
export interface StoryQuote {
  text: string;
  who?: string;
}
export interface StoryPicture {
  /** What to look for, in a few words; the host finds a picture that may be reused. */
  search?: string;
  alt: string;
  /** Found by the host: never written by a model. */
  url?: string;
  thumb?: string;
  width?: number;
  height?: number;
  /** Who made it and under which licence, as it stands on the slide. */
  credit?: string;
  page?: string;
  /** Fills the slide, with the title on it. */
  full?: boolean;
}
export interface StorySource {
  name: string;
  url?: string;
}

export interface StorySlide {
  id: string;
  kind?: SlideKind;
  /** The one thing this slide proves. */
  title: string;
  say?: string;
  points?: StoryPoint[];
  figures?: StoryFigure[];
  sides?: StorySide[];
  steps?: StoryStep[];
  chart?: StoryChart;
  table?: StoryTable;
  quote?: StoryQuote;
  picture?: StoryPicture;
  sources?: StorySource[];
  /** What the speaker says. */
  notes?: string;
  /** Left out of the show and of the download, and kept in the deck. */
  hidden?: boolean;
}

export interface DeckStory {
  v: 1;
  title: string;
  /** What the deck argues, in one line. */
  argues?: string;
  size: DeckSize;
  look: LookId;
  slides: StorySlide[];
}

// ── What a model may write ──────────────────────────────────────────────────────────────────────────────────────

const line = (max: number, description?: string) => s.text({ max, min: 1, ...(description ? { description } : {}) });
const maybe = (max: number, description?: string) => s.optional(s.text({ max, ...(description ? { description } : {}) }));

export const StorySlideInputSchema = s.object({
  title: line(L.slideTitle, 'The one thing this slide proves, as a short sentence of at most about 12 words. Not a topic ("Costs") but the point ("Costs fell by a third").'),
  kind: s.optional(s.enum(SLIDE_KINDS, { description: 'Only when it matters; left out, it follows from what the slide holds. The first slide is the opening and the last the closing.' })),
  say: maybe(L.say, 'One or two sentences that support the title.'),
  points: s.optional(s.array(s.object({ text: line(L.point), detail: maybe(L.detail) }), { max: L.points, description: 'Three to five short points, each with a detail when it needs one.' })),
  figures: s.optional(
    s.array(s.object({ value: line(L.figureValue, 'As it should be read: "38%", "$4.2bn", "11 days".'), label: line(L.figureLabel), note: maybe(L.figureLabel) }), { max: L.figures, description: 'One to four figures that carry the slide.' }),
  ),
  sides: s.optional(s.array(s.object({ name: line(L.stepName), points: s.array(line(L.point), { max: L.sidePoints }) }), { max: L.sides, description: 'Two sides make a comparison, three or four make columns.' })),
  steps: s.optional(s.array(s.object({ name: line(L.stepName), detail: maybe(L.detail), when: maybe(L.when, 'A date or time. With it the steps are a timeline.') }), { max: L.steps })),
  chart: s.optional(
    s.object({
      type: s.enum(['bar', 'line', 'share'], { description: 'bar to compare, line for change over time, share for parts of one whole.' }),
      labels: s.array(line(L.chartLabel), { max: L.chartCategories, min: 1 }),
      series: s.array(s.object({ name: line(L.chartLabel), values: s.array(s.number(), { max: L.chartCategories }) }), { max: L.chartSeries, min: 1 }),
      before: maybe(L.unit, 'Put before each figure, like "$".'),
      after: maybe(L.unit, 'Put after each figure, like "%" or " km".'),
      stacked: s.optional(s.bool()),
      highlight: maybe(L.chartLabel, 'The label or series the slide is about; the rest is drawn quietly.'),
      reading: maybe(L.say, 'What the chart shows, in one sentence.'),
    }),
  ),
  table: s.optional(s.object({ head: s.array(s.text({ max: L.cell }), { max: L.tableCols, min: 1 }), rows: s.array(s.array(s.text({ max: L.cell }), { max: L.tableCols }), { max: L.tableRows }) })),
  quote: s.optional(s.object({ text: line(L.quote, 'Word for word, from a real source.'), who: maybe(L.who) })),
  picture: s.optional(
    s.object({
      search: line(L.search, 'What the picture shows, in two to five plain words ("offshore wind farm"). The app finds a free one and prints its credit.'),
      alt: line(L.alt, 'What is in it, for someone who cannot see it.'),
      full: s.optional(s.bool({ description: 'The picture fills the slide.' })),
    }),
  ),
  sources: s.optional(s.array(s.object({ name: line(L.sourceName), url: s.optional(s.link()) }), { max: L.sources, description: 'Where the figures and claims come from. Needed on every slide with a figure, a chart, a table or a quote.' })),
  notes: maybe(L.notes, 'What the speaker says: a few sentences that add to the slide and do not repeat it.'),
});

export const StoryInputSchema = s.object({
  title: line(L.title, 'The name of the deck, in a few words.'),
  argues: maybe(L.argues, 'What the whole deck argues, in one sentence.'),
  size: s.optional(s.enum(['16:9', '4:3'])),
  look: s.optional(s.enum(LOOK_IDS, { description: 'Left out, the app picks one that suits the subject. The person can change it.' })),
  slides: s.array(StorySlideInputSchema, { max: L.slides, min: 1 }),
  into: s.optional(
    s.object(
      {
        deck: line(L.title, 'The title of the deck these slides belong to, as the person wrote it.'),
        slide: s.int({ min: 1, max: 200, description: 'The number of the slide it takes the place of, or follows.' }),
        how: s.enum(['replace', 'after']),
      },
      { description: 'Only when the person asks to redo one slide or to add one to a deck they already have: then send just those slides.' },
    ),
  ),
});

export type StoryInput = Infer<typeof StoryInputSchema>;
export type StorySlideInput = Infer<typeof StorySlideInputSchema>;
export type StoryInto = NonNullable<StoryInput['into']>;

const err = (path: string, code: CheckError['code'], message: string): CheckError => ({ path, code, message });

/** Rules the schema cannot say: one value per chart label, and a chart, table or list that holds something. */
export const refineStoryInput = (input: StoryInput): CheckError[] => {
  const errors: CheckError[] = [];
  input.slides.forEach((slide, i) => {
    const at = `slides[${i}]`;
    if (slide.chart) {
      const n = slide.chart.labels.length;
      slide.chart.series.forEach((sr, j) => {
        if (sr.values.length !== n) errors.push(err(`${at}.chart.series[${j}].values`, sr.values.length > n ? 'too-many' : 'too-few', `must hold one value per label (${n})`));
      });
      if (slide.chart.type === 'share' && slide.chart.series.some((sr) => sr.values.some((v) => v < 0))) errors.push(err(`${at}.chart.series`, 'below-min', 'a share cannot be below 0'));
    }
  });
  return errors;
};

export const checkStoryInput = (value: unknown, options?: CheckOptions): CheckResult<StoryInput> => {
  const out = check(StoryInputSchema, value, options);
  if (out.ok === false) return out;
  const errors = refineStoryInput(out.value);
  return errors.length ? { ok: false, errors } : out;
};

// ── Reading a slide ─────────────────────────────────────────────────────────────────────────────────────────────

const has = (list: readonly unknown[] | undefined): boolean => !!list && list.length > 0;

/** What the slide is for, when nobody said: the strongest thing it holds decides. `place` is its position in the deck. */
export const kindOf = (slide: StorySlide, place?: { index: number; count: number }): SlideKind => {
  const holds = (kind: SlideKind): boolean => {
    switch (kind) {
      case 'figures': return has(slide.figures);
      case 'comparison': case 'columns': return has(slide.sides);
      case 'timeline': case 'process': return has(slide.steps);
      case 'chart': return !!slide.chart && has(slide.chart.labels) && has(slide.chart.series);
      case 'table': return !!slide.table && (has(slide.table.rows) || has(slide.table.head));
      case 'quote': return !!slide.quote && !!slide.quote.text;
      case 'picture': return !!slide.picture && !!slide.picture.url;
      case 'points': return has(slide.points);
      default: return true;
    }
  };
  if (slide.kind && holds(slide.kind)) {
    if (slide.kind === 'comparison' || slide.kind === 'columns') return (slide.sides || []).length === 2 ? 'comparison' : 'columns';
    return slide.kind;
  }
  if (holds('chart')) return 'chart';
  if (holds('table')) return 'table';
  if (holds('quote')) return 'quote';
  if (has(slide.sides)) return (slide.sides || []).length === 2 ? 'comparison' : 'columns';
  if (has(slide.steps)) return (slide.steps || []).every((x) => !!x.when) ? 'timeline' : 'process';
  if (holds('figures')) return 'figures';
  if (place && place.index === 0 && place.count > 1) return 'opening';
  // The last slide closes the deck, with what to do next when it is a few short lines.
  const list = slide.points || [];
  if (place && place.count > 2 && place.index === place.count - 1 && list.length <= 4 && !list.some((p) => p.detail)) return 'closing';
  if (holds('picture')) return 'picture';
  if (holds('points')) return 'points';
  return 'statement';
};

/** One slide in plain lines, for the message that asks to redo it and for someone who listens to it. */
export const slideInWords = (slide: StorySlide): string => {
  const out: string[] = [slide.title];
  if (slide.say) out.push(slide.say);
  (slide.points || []).forEach((p) => out.push(`- ${p.text}${p.detail ? `: ${p.detail}` : ''}`));
  (slide.figures || []).forEach((f) => out.push(`- ${f.value}, ${f.label}${f.note ? ` (${f.note})` : ''}`));
  (slide.sides || []).forEach((x) => out.push(`- ${x.name}: ${x.points.join('; ')}`));
  (slide.steps || []).forEach((x) => out.push(`- ${x.when ? `${x.when}: ` : ''}${x.name}${x.detail ? `. ${x.detail}` : ''}`));
  if (slide.quote) out.push(`"${slide.quote.text}"${slide.quote.who ? ` ${slide.quote.who}` : ''}`);
  const c = slide.chart;
  if (c) {
    c.series.forEach((sr) => out.push(`- ${sr.name}: ${c.labels.map((l, i) => `${l} ${c.before || ''}${sr.values[i]}${c.after || ''}`).join(', ')}`));
    if (c.reading) out.push(c.reading);
  }
  if (slide.table) {
    out.push(slide.table.head.join(' | '));
    slide.table.rows.forEach((r) => out.push(r.join(' | ')));
  }
  if (slide.picture) out.push(`Picture: ${slide.picture.alt}`);
  (slide.sources || []).forEach((x) => out.push(`Source: ${x.name}${x.url ? ` ${x.url}` : ''}`));
  return out.join('\n');
};
