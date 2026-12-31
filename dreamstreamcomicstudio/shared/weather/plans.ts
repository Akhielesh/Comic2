// The best hours for something outside, worked out from limits that are written down. Every limit is shown to the person
// with the answer, so they can disagree with it; a figure the forecast does not have is said, never assumed.
import type { WeatherHourly, WeatherPlanId } from '../../apiTypes.js';
import { feelsOf } from './reading.js';
import { moonAt, moonHeight, sunHeight } from './sky.js';
import { hourOf } from './time.js';

/** One hour with the moment it starts, so the sun can be placed. */
export interface PlanHour extends WeatherHourly {
  ms: number | null;
}
export interface PlanSay {
  temp(c: number): string;
  wind(kph: number): string;
  hour(hour: number): string;
}
interface Spot { lat: number; lng: number }

interface Limit {
  id: string;
  /** "rain under 30%". */
  words(say: PlanSay): string;
  /** What is wrong when it fails: "too windy". */
  miss: string;
  /** undefined: the forecast has no figure for it. */
  ok(h: PlanHour, spot: Spot | undefined): boolean | undefined;
}

const under = (v: number | undefined, most: number): boolean | undefined => (v === undefined ? undefined : v <= most);
const between = (v: number | undefined, lo: number, hi: number): boolean | undefined => (v === undefined ? undefined : v >= lo && v <= hi);
/** The middle of the hour, where the sun is on average. */
const middle = (h: PlanHour): number | null => (h.ms === null ? null : h.ms + 1_800_000);

const rain = (most: number): Limit => ({
  id: 'rain',
  words: () => `chance of rain ${most}% or less`,
  miss: 'too likely to rain',
  ok: (h) => (h.precipProb !== undefined ? h.precipProb <= most && (h.rainMm ?? 0) < 0.3 : h.rainMm !== undefined ? h.rainMm < 0.1 : undefined)
});
const feels = (lo: number, hi: number): Limit => ({
  id: 'temp',
  words: (say) => `feels like ${say.temp(lo)} to ${say.temp(hi)}`,
  miss: 'too warm or too cold',
  ok: (h) => between(feelsOf(h), lo, hi)
});
const gusts = (most: number): Limit => ({ id: 'wind', words: (say) => `gusts up to ${say.wind(most)}`, miss: 'too windy', ok: (h) => under(h.gustKph ?? h.windKph, most) });
const uv = (most: number): Limit => ({ id: 'uv', words: () => `UV index up to ${most}`, miss: 'the sun is too strong', ok: (h) => under(h.uv, most) });
const daylight: Limit = {
  id: 'light',
  words: () => 'daylight',
  miss: 'dark',
  ok: (h, spot) => {
    const ms = middle(h);
    return ms !== null && spot ? sunHeight(ms, spot.lat, spot.lng) > -1 : h.isDay;
  }
};

/** Nobody wants to be told that four in the morning is the best time. */
const awakeHours = (from: number, to: number): Limit => ({ id: 'hour', words: (say) => `between ${say.hour(from)} and ${say.hour(to)}`, miss: 'the middle of the night', ok: (h) => hourOf(h.time) >= from && hourOf(h.time) < to });

export interface Plan {
  id: WeatherPlanId;
  /** On the button: "A run". */
  label: string;
  /** In a sentence: "Best for a run". */
  goal: string;
  /** Hours in a row it takes. */
  least: number;
  limits: Limit[];
}

const PLANS: Record<WeatherPlanId, Plan> = {
  walk: { id: 'walk', label: 'A walk', goal: 'a walk', least: 1, limits: [rain(30), feels(5, 27), gusts(45), uv(6), daylight] },
  run: { id: 'run', label: 'A run', goal: 'a run', least: 1, limits: [rain(30), feels(2, 20), gusts(40), uv(5), awakeHours(6, 22)] },
  cycle: { id: 'cycle', label: 'Cycling', goal: 'cycling', least: 1, limits: [rain(25), feels(6, 28), gusts(35), daylight] },
  outside: { id: 'outside', label: 'Eating outside', goal: 'eating outside', least: 2, limits: [rain(20), feels(17, 29), gusts(30), awakeHours(8, 23)] },
  washing: {
    id: 'washing',
    label: 'Drying washing',
    goal: 'drying washing outside',
    least: 3,
    limits: [rain(20), { id: 'humidity', words: () => 'humidity under 70%', miss: 'too damp', ok: (h) => under(h.humidity, 69.9) }, { id: 'temp', words: (say) => `${say.temp(8)} or warmer`, miss: 'too cold', ok: (h) => h.tempC >= 8 }, gusts(50), daylight]
  },
  photos: {
    id: 'photos',
    label: 'Photographs',
    goal: 'photographs',
    least: 1,
    limits: [
      { id: 'light', words: () => 'the sun low, up to 10 degrees high', miss: 'the sun is too high or gone', ok: (h, spot) => { const ms = middle(h); return ms !== null && spot ? between(sunHeight(ms, spot.lat, spot.lng), -5, 10) : undefined; } },
      { id: 'cloud', words: () => 'cloud over less than 80% of the sky', miss: 'too much cloud', ok: (h) => under(h.cloud, 80) },
      rain(30)
    ]
  },
  stars: {
    id: 'stars',
    label: 'Stargazing',
    goal: 'stargazing',
    least: 1,
    limits: [
      { id: 'dark', words: () => 'the sun at least 12 degrees down', miss: 'not dark', ok: (h, spot) => { const ms = middle(h); return ms !== null && spot ? sunHeight(ms, spot.lat, spot.lng) <= -12 : undefined; } },
      { id: 'cloud', words: () => 'cloud over less than 30% of the sky', miss: 'too much cloud', ok: (h) => under(h.cloud, 30) },
      { id: 'moon', words: () => 'the moon down, or less than half lit', miss: 'a bright moon', ok: (h, spot) => { const ms = middle(h); return ms !== null && spot ? moonAt(ms).lit < 0.5 || moonHeight(ms, spot.lat, spot.lng) < 0 : undefined; } }
    ]
  }
};
export const PLAN_IDS = Object.keys(PLANS) as WeatherPlanId[];
export const isPlan = (v: unknown): v is WeatherPlanId => typeof v === 'string' && Object.prototype.hasOwnProperty.call(PLANS, v);
export const planOf = (id: WeatherPlanId): Plan => PLANS[id];

export interface PlanAnswer {
  plan: Plan;
  /** Hours in a row that pass every limit the forecast has a figure for, the first one first. `to` is not included. */
  windows: { from: number; to: number }[];
  /** Limits the forecast says nothing about in these hours. */
  unknown: Limit[];
  /** When nothing passes: the hour that fails the fewest limits, and which. */
  nearest?: { at: number; fails: Limit[] };
}

export const bestHours = (id: WeatherPlanId, hours: readonly PlanHour[], spot?: Spot): PlanAnswer => {
  const plan = PLANS[id];
  const unknown = plan.limits.filter((l) => hours.length > 0 && hours.every((h) => l.ok(h, spot) === undefined));
  const known = plan.limits.filter((l) => !unknown.includes(l));
  const fails = hours.map((h) => known.filter((l) => l.ok(h, spot) !== true));
  const windows: { from: number; to: number }[] = [];
  if (known.length) {
    fails.forEach((f, i) => {
      if (f.length) return;
      const last = windows[windows.length - 1];
      if (last && last.to === i) last.to = i + 1;
      else windows.push({ from: i, to: i + 1 });
    });
  }
  const long = windows.filter((w) => w.to - w.from >= plan.least);
  if (long.length || !known.length || !hours.length) return { plan, windows: long, unknown };
  let at = 0;
  // People are asleep at four in the morning: a near miss there helps nobody, except for the stars.
  const awake = (i: number) => id === 'stars' || (hourOf(hours[i].time) >= 7 && hourOf(hours[i].time) < 22);
  fails.forEach((f, i) => {
    if (Number(awake(i)) > Number(awake(at)) || (awake(i) === awake(at) && f.length < fails[at].length)) at = i;
  });
  return { plan, windows: [], unknown, nearest: { at, fails: fails[at] } };
};
