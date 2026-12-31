// What a board of numbers says: which moved, whether that is good, and which one to look at first. Pure.
import type { ChartArtifact, MetricBoardArtifact, MetricTile } from '../../../../apiTypes';
import type { StatusState } from '../../studioDesign';
import { compactNumber } from '../kit/format';
import { formatDatum, listWords, midSentence, percentText } from './figures';

export type Verdict = 'good' | 'watch' | 'bad' | 'none';

export interface Metric {
  id: string;
  label: string;
  value: string;
  /** The value is a figure and not a name, a version or a date in words. */
  counts: boolean;
  missing: boolean;
  /** "+12%", "-2.1", and both where both were given: "+5,120 (+6.5%)". */
  change: string;
  /** The change alone, short: the per cent when there is one. */
  short: string;
  percent: number | null;
  dir: 1 | -1 | 0;
  /** A change was given, even one of zero. */
  moved: boolean;
  verdict: Verdict;
  spark: number[];
  progress: { value: number; max: number } | null;
  chart?: ChartArtifact;
}

export const VERDICT_STATE: Record<Verdict, StatusState | undefined> = { good: 'healthy', watch: 'attention', bad: 'error', none: undefined };
/** The words of a state nobody gave a change for: a colour never stands alone. */
export const VERDICT_WORDS: Record<Verdict, string> = { good: 'On track', watch: 'Keep an eye on it', bad: 'Needs a look', none: '' };

const BLANK = /^(?:|[-–—]+|n\/?a|null|unknown|not (?:given|known))$/i;
const signed = (n: number, text: string): string => (n > 0 ? `+${text}` : n < 0 ? `-${text}` : text);

const verdictOf = (tile: MetricTile, move: number): Verdict => {
  if (tile.status === 'good') return 'good';
  if (tile.status === 'warn') return 'watch';
  if (tile.status === 'bad') return 'bad';
  // Without a word on which way is good a change takes no side: errors that rose by half are not good news.
  if (!move || !tile.goodWhen || tile.goodWhen === 'neutral') return 'none';
  return move > 0 === (tile.goodWhen === 'up') ? 'good' : 'bad';
};

export const readMetrics = (data: MetricBoardArtifact): Metric[] =>
  (Array.isArray(data.tiles) ? data.tiles : []).filter((t) => t && (t.label || t.chart)).map((tile, i) => {
    const raw = tile.value;
    const number = typeof raw === 'number' ? raw : null;
    const text = number !== null ? (Math.abs(number) >= 1_000_000 ? compactNumber(number) : number.toLocaleString(undefined, { maximumFractionDigits: 4 })) : String(raw ?? '').trim();
    const missing = number !== null ? !Number.isFinite(number) : BLANK.test(text);
    const unit = tile.unit?.trim() ?? '';
    const move = tile.delta ?? tile.deltaPercent;
    const percent = typeof tile.deltaPercent === 'number' && Number.isFinite(tile.deltaPercent) ? tile.deltaPercent : null;
    const by = typeof tile.delta === 'number' && Number.isFinite(tile.delta) ? signed(tile.delta, formatDatum(Math.abs(tile.delta))) : '';
    const share = percent === null ? '' : signed(percent, percentText(Math.abs(percent)));
    return {
      id: `metric:${i}`,
      label: tile.label || tile.chart?.title || `Number ${i + 1}`,
      value: missing ? 'Not given' : unit === '%' ? `${text}%` : /^[$€£¥₹₩]$/.test(unit) ? `${unit}${text}` : unit ? `${text} ${unit}` : text,
      counts: !missing && (number !== null || /^[^\p{L}\d]{0,3}[\d.,]+\s*(?:[%‰°]|[\p{L}/²³]{1,4})?$/u.test(text)),
      missing,
      change: by && share ? `${by} (${share})` : by || share,
      short: share || by,
      percent,
      dir: !move ? 0 : move > 0 ? 1 : -1,
      moved: Boolean(by || share),
      verdict: verdictOf(tile, move ?? 0),
      spark: (tile.spark ?? []).filter((v) => Number.isFinite(v)),
      progress: tile.progress && tile.progress.max > 0 && Number.isFinite(tile.progress.value) ? tile.progress : null,
      chart: tile.chart
    };
  });

const size = (m: Metric): number => (m.percent === null ? 0 : Math.abs(m.percent));
/** "up 50%", "down 2.1". */
export const moveWords = (m: Metric): string => (!m.moved ? '' : m.dir === 0 ? 'unchanged' : `${m.dir > 0 ? 'up' : 'down'} ${m.short.replace(/^[+-]/, '')}`);

const allOf = (n: number): string => (n === 2 ? 'Both' : `All ${n}`);

/** The board in one or two sentences: what needs a look first, then how the rest did. */
export const tellMetrics = (metrics: readonly Metric[]): string => {
  const judged = metrics.filter((m) => m.verdict !== 'none');
  const bad = judged.filter((m) => m.verdict === 'bad').sort((a, b) => size(b) - size(a));
  const watch = judged.filter((m) => m.verdict === 'watch');
  const good = judged.filter((m) => m.verdict === 'good');
  if (judged.length) {
    const parts: string[] = [];
    if (bad.length) {
      // Said without a verb: a label may be one thing or many ("Errors", "Pages that failed to load").
      const names = listWords(bad.slice(0, 3).map((m) => midSentence(m.label)));
      const [first] = bad;
      parts.push(`Worth a look: ${names}${bad.length > 3 ? `, and ${bad.length - 3} more` : bad.length === 1 && first.moved && first.dir ? `, ${moveWords(first)}` : ''}.`);
    }
    if (watch.length && !bad.length) parts.push(`Keep an eye on ${listWords(watch.slice(0, 3).map((m) => midSentence(m.label)))}.`);
    if (good.length) {
      const improved = good.every((m) => m.moved && m.dir !== 0);
      const rest = bad.length + watch.length > 0;
      const best = [...good].filter((m) => m.moved && m.dir).sort((a, b) => size(b) - size(a))[0];
      if (good.length === 1) parts.push(improved ? `${good[0].label} got better, ${moveWords(good[0])}.` : `On track: ${midSentence(good[0].label)}.`);
      else if (!rest && judged.length === metrics.length) parts.push(improved ? `${allOf(good.length)} got better.${best && size(best) ? ` ${best.label} moved the most, ${moveWords(best)}.` : ''}` : `${allOf(good.length)} are on track.`);
      else {
        const who = rest && good.length + bad.length + watch.length === metrics.length ? `The other ${good.length}` : `${good.length} others`;
        parts.push(`${rest ? who : good.length} ${improved ? 'got better' : 'are on track'}.`);
      }
    }
    return parts.join(' ');
  }
  const movers = metrics.filter((m) => m.moved && m.dir !== 0);
  if (movers.length > 1) {
    const up = movers.filter((m) => m.dir > 0).length;
    const down = movers.filter((m) => m.dir < 0).length;
    const most = [...movers].sort((a, b) => size(b) - size(a))[0];
    const count = up && down ? `${up} went up and ${down} went down.` : up ? `${up === metrics.length ? allOf(up) : up} went up.` : `${down === metrics.length ? allOf(down) : down} went down.`;
    return `${count}${size(most) ? ` ${most.label} moved the most, ${moveWords(most)}.` : ''}`;
  }
  if (movers.length === 1) return `${movers[0].label} went ${moveWords(movers[0])}.`;
  if (metrics.some((m) => m.moved)) return 'Nothing changed.';
  const goals = metrics.filter((m) => m.progress);
  if (goals.length > 1) {
    const share = (m: Metric) => m.progress!.value / m.progress!.max;
    const order = [...goals].sort((a, b) => share(b) - share(a));
    return `Furthest along: ${midSentence(order[0].label)}, ${percentText(share(order[0]) * 100)}. Least: ${midSentence(order[order.length - 1].label)}, ${percentText(share(order[order.length - 1]) * 100)}.`;
  }
  return '';
};

/** The trail of a number as a chart of its own. It carries no dates, so it says only which reading is which. */
export const trailChart = (m: Metric, unit?: string): ChartArtifact => ({
  variant: 'line',
  title: m.label,
  unit,
  series: [{ name: m.label, points: m.spark.map((y, i) => ({ x: i === m.spark.length - 1 ? 'latest' : `${m.spark.length - 1 - i} before`, y })) }]
});
