// What the weather figures mean, in sentences. Every one of them is worked out here from the numbers it names, never
// written by a model, so it moves with the slider and can always be checked against the chart beside it.
import type { ClimateWeek, TripClimate, TripWhen } from '../../../shared/trip/types';
import { addDays, daysBetween, monthOf, weekOf, type ClimateView } from '../../../shared/trip/when';
import { formatDay, formatMinutes, formatMonth } from './format';
import { partOfMonth, rainWords } from './railModel';
import { degrees, gapIn, type TempUnit } from './temperature';

// ------------------------------------------------------------- packing ------

export interface PlaceWeather {
  /** Left out when the trip has one stop: the sentence then needs no name. */
  name?: string;
  view: ClimateView;
  /** Hours of light there on those days. */
  daylight: number;
}

export interface PackLine {
  key: 'night' | 'day' | 'rain' | 'sun' | 'layers';
  take: string;
  /** The figure it follows from. */
  because: string;
}

const NIGHTS: [number, string][] = [
  [0, 'A winter coat, a hat and gloves'],
  [7, 'A warm coat'],
  [13, 'A jacket for the evenings'],
  [18, 'A light layer for the evenings']
];
const DAYS: [number, string][] = [
  [30, 'Loose, light clothes and a hat'],
  [23, 'Summer clothes'],
  [15, 'Long sleeves and trousers'],
  [5, 'A sweater for the day'],
  [-Infinity, 'Thermal layers for the day']
];

/** One bag for the whole trip: the coldest night, the warmest day and the wettest stop decide what goes in it. */
export const packFor = (places: readonly PlaceWeather[], unit: TempUnit): PackLine[] => {
  if (!places.length) return [];
  const by = (pick: (p: PlaceWeather) => number, most: boolean) => places.reduce((a, b) => ((most ? pick(b) > pick(a) : pick(b) < pick(a)) ? b : a));
  const where = (p: PlaceWeather) => (p.name ? ` in ${p.name}` : '');
  const cold = by((p) => p.view.lowC.mid, false);
  const warm = by((p) => p.view.highC.mid, true);
  const wet = by((p) => p.view.wetShare, true);
  const wide = by((p) => p.view.highC.mid - p.view.lowC.mid, true);
  const light = by((p) => p.daylight, true);
  const out: PackLine[] = [];

  const night = NIGHTS.find(([limit]) => cold.view.lowC.mid <= limit);
  out.push(
    night
      ? { key: 'night', take: night[1], because: `nights${where(cold)} fall to about ${degrees(cold.view.lowC.mid, unit)}` }
      : { key: 'night', take: 'Nothing warm for the evenings', because: `nights stay around ${degrees(cold.view.lowC.mid, unit)}${where(cold)}` }
  );
  const day = DAYS.find(([limit]) => warm.view.highC.mid >= limit)!;
  out.push({ key: 'day', take: day[1], because: `days${where(warm)} reach about ${degrees(warm.view.highC.mid, unit)}` });

  const share = wet.view.wetShare;
  out.push({
    key: 'rain',
    take: share >= 0.5 ? 'A waterproof jacket and shoes that can get wet' : share >= 0.15 ? 'A rain jacket or an umbrella' : share >= 0.05 ? 'A small umbrella, most days unused' : 'No rain gear',
    because: `rain on ${rainWords(share)}${where(wet)}`
  });
  if (wide.view.highC.mid - wide.view.lowC.mid >= 12) {
    out.push({ key: 'layers', take: 'Layers you can take off', because: `the day is ${Math.round(gapIn(wide.view.highC.mid - wide.view.lowC.mid, unit))}° warmer than the night${where(wide)}` });
  }
  if (warm.view.highC.mid >= 20 && light.daylight >= 12) out.push({ key: 'sun', take: 'Sunscreen and sunglasses', because: `${formatMinutes(light.daylight * 60)} of daylight${where(light)}` });
  return out;
};

// ------------------------------------------------------------ analysis ------

/** The day in the middle of a climate week, in any year. */
const midOfWeek = (week: number): string => addDays('2027-01-01', week * 7 + 3);
const seasonOf = (week: number): string => {
  const day = midOfWeek(week);
  return `${partOfMonth(day)} ${formatMonth(monthOf(day))}`;
};

const mean = (list: readonly number[]) => list.reduce((a, b) => a + b, 0) / list.length;
const weeksOf = (when: TripWhen): number[] => [...new Set(Array.from({ length: when.nights + 1 }, (_, i) => weekOf(addDays(when.start, i))))];
/** Two weeks that differ by less than this feel the same. */
const SAME_C = 0.5;

/** Where a stay ranks among the 52 weeks: at one end of the year, on one side of it, or in its middle (null). */
const standing = (share: number, most: string, least: string): { end: boolean; word: string } | null => {
  if (share > 0.3 && share < 0.7) return null;
  const word = share <= 0.3 ? most : least;
  const end = share <= 0.1 || share >= 0.9;
  return { end, word: end ? word : word.replace(/est$/, 'er') };
};
const standsWords = (list: readonly ({ end: boolean; word: string } | null)[]): string | null => {
  const words = (end: boolean) => list.filter((s) => s?.end === end).map((s) => s!.word).join(' and ');
  const parts = [words(true) && `among the ${words(true)} weeks of the year`, words(false) && `in the ${words(false)} part of the year`].filter(Boolean);
  return parts.length ? parts.join(' and ') : null;
};

/**
 * What a person would want to be told about the weather there and then: how their dates stand in the year, how unusual a
 * cold or a hot day would be, and what two weeks later would change. Each sentence stands on its own.
 */
export const climateStory = (past: TripClimate, view: ClimateView, when: TripWhen, place: string, unit: TempUnit): string[] => {
  const weeks = [...past.weeks].sort((a, b) => a.week - b.week);
  const mine = weeks.filter((w) => weeksOf(when).includes(w.week));
  if (weeks.length < 40 || !mine.length) return [];
  const t = (c: number) => degrees(c, unit);
  const pick = (of: (w: ClimateWeek) => number, most: boolean) => weeks.reduce((a, b) => ((most ? of(b) > of(a) : of(b) < of(a)) ? b : a));
  const warmest = pick((w) => w.highC.mid, true);
  const coldest = pick((w) => w.highC.mid, false);
  const driest = pick((w) => w.wet, false);
  const wettest = pick((w) => w.wet, true);
  const out: string[] = [];

  // Where these dates stand in the year.
  const high = mean(mine.map((w) => w.highC.mid));
  const wet = mean(mine.map((w) => w.wet));
  const share = (above: (w: ClimateWeek) => boolean) => weeks.filter(above).length / weeks.length;
  const flat = warmest.highC.mid - coldest.highC.mid < 3;
  if (flat) {
    const [least, most] = [t(coldest.highC.mid), t(warmest.highC.mid)];
    out.push(least === most ? `${place} is as warm all year, with a usual high of ${most}.` : `${place} is about as warm all year: the usual high moves only between ${least} and ${most}.`);
  }
  else out.push(`${place} is warmest in ${seasonOf(warmest.week)}, with a usual high of ${t(warmest.highC.mid)}, and coldest in ${seasonOf(coldest.week)} (${t(coldest.highC.mid)}).`);
  const seasons = wettest.wet - driest.wet >= 0.1;
  const stands = standsWords([flat ? null : standing(share((w) => w.highC.mid > high), 'warmest', 'coldest'), seasons ? standing(share((w) => w.wet < wet), 'driest', 'wettest') : null]);
  if (stands) out.push(`Your dates are ${stands}.`);
  if (seasons) out.push(`It is driest in ${seasonOf(driest.week)}, with rain on ${rainWords(driest.wet)}, and wettest in ${seasonOf(wettest.week)}, with rain on ${rainWords(wettest.wet)}.`);

  // How unusual a cold or a hot day would be. Over several weeks the outer edges are the edges of the outermost week, so
  // a day beyond them is rarer than one in ten.
  const low = Math.min(...mine.map((w) => w.highC.low));
  const top = Math.max(...mine.map((w) => w.highC.high));
  const often = mine.length > 1 ? 'Fewer than 1 day in 10' : 'About 1 day in 10';
  out.push(`${often} at this time of year has a high below ${t(low)}, and as few go above ${t(top)}.`);

  // Two weeks later, where that really changes something.
  const later = weeks.filter((w) => weeksOf({ start: addDays(when.start, 14), nights: when.nights }).includes(w.week));
  if (later.length && view.from === 'history') {
    const warmer = mean(later.map((w) => w.highC.mid)) - high;
    const wetter = mean(later.map((w) => w.wet)) - wet;
    const parts = [
      Math.abs(warmer) >= SAME_C * 2 && Math.round(gapIn(Math.abs(warmer), unit)) > 0 ? `${Math.round(gapIn(Math.abs(warmer), unit))}° ${warmer > 0 ? 'warmer' : 'cooler'}` : null,
      Math.abs(wetter) >= 0.05 ? (wetter > 0 ? 'wetter' : 'drier') : null
    ].filter(Boolean);
    out.push(parts.length ? `Two weeks later is usually ${parts.join(' and ')}.` : 'Two weeks later is usually much the same.');
  }
  return out;
};

/** A week of the year by its first day, for the reading on the year's curve: "Week of May 14". */
export const weekWords = (week: number): string => `Week of ${formatDay(addDays('2027-01-01', week * 7), 'long')}`;

/** Where a day stands in the year, 0 to 1, on the curve's 52 weeks. */
export const placeInYear = (day: string): number => Math.min(1, daysBetween(`${day.slice(0, 4)}-01-01`, day) / 364);

/** The WMO code behind the words a forecast day carries, for its picture. Null when the words are not among them. */
export const codeOfWords = (text: string | undefined): number | null => {
  const t = (text ?? '').toLowerCase();
  const rules: [RegExp, number][] = [
    [/thunder/, 95], [/hail|sleet/, 85], [/snow/, 73], [/drizzle/, 53], [/rain|shower/, 63], [/fog|mist/, 45],
    [/overcast/, 3], [/partly/, 2], [/mainly clear/, 1], [/clear|sunny/, 0], [/cloud/, 3]
  ];
  return rules.find(([re]) => re.test(t))?.[1] ?? null;
};
