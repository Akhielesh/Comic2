// The mood index in words: which band a figure is in, where it came from, and how the year was spread over the bands.
import type { SentimentGauge } from '../../../../apiTypes';

export interface Band {
  name: string;
  from: number;
  to: number;
  color: string;
}
/** The bands both indices publish. Orange and teal: neither is the red or the green of a price. */
export const BANDS: readonly Band[] = [
  { name: 'Extreme fear', from: 0, to: 25, color: 'var(--ds-hue-3)' },
  { name: 'Fear', from: 25, to: 45, color: 'color-mix(in srgb, var(--ds-hue-3) 60%, var(--ds-faint))' },
  { name: 'Neutral', from: 45, to: 56, color: 'var(--ds-muted)' },
  { name: 'Greed', from: 56, to: 76, color: 'color-mix(in srgb, var(--ds-hue-4) 60%, var(--ds-faint))' },
  { name: 'Extreme greed', from: 76, to: 101, color: 'var(--ds-hue-4)' }
];
export const bandOf = (score: number): Band => BANDS.find((b) => Math.round(score) < b.to) ?? BANDS[BANDS.length - 1];

const plain = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
/** The source's own word, else the band's. */
export const ratingOf = (g: Pick<SentimentGauge, 'rating' | 'score'>): string => (g.rating ? plain(g.rating) : bandOf(g.score).name);

/** "1 month before" is "a month before". Labels that are no span of time are left out. */
const spanOf = (label: string): string | undefined => (/(before|ago)$/i.test(label.trim()) ? label.trim().toLowerCase().replace(/^1 /, 'a ') : undefined);
export const fromWhere = (g: SentimentGauge): string => {
  const then = [...(g.previous ?? [])].reverse().find((p) => Number.isFinite(p.score) && spanOf(p.label));
  if (!then) return '';
  const by = Math.round(g.score) - Math.round(then.score);
  return Math.abs(by) < 3 ? `About where it was ${spanOf(then.label)}, ${Math.round(then.score)}.` : `${by > 0 ? 'Up' : 'Down'} from ${Math.round(then.score)} ${spanOf(then.label)}.`;
};

/** How much of the time was spent in each band. A figure counts until the next one, so days that were thinned out weigh what they stand for. */
export const bandShares = (days: readonly { date: string; score: number }[]): { band: Band; share: number }[] => {
  const spent = new Map<Band, number>();
  let all = 0;
  for (let i = 0; i + 1 < days.length; i += 1) {
    const span = (Date.parse(days[i + 1].date) - Date.parse(days[i].date)) / 86_400_000;
    if (!(span > 0) || !Number.isFinite(days[i].score)) continue;
    const band = bandOf(days[i].score);
    spent.set(band, (spent.get(band) ?? 0) + span);
    all += span;
  }
  return all ? BANDS.map((band) => ({ band, share: (spent.get(band) ?? 0) / all })) : [];
};
