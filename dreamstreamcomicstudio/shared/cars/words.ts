// What the car chooser says: one set of sentences for the card, for a board's one line and for the answer in the chat, so
// they never disagree. What an agency did not list is said to be not listed, and what could not be read is said to be
// that. Neither ever turns into a zero.

import type { CarChooserArtifact, CarFuel, CarFuelUse, CarItem, CarSourceId } from '../../apiTypes.js';
import { listOf } from '../recalls/words.js';
import { byCost, dollars, FUEL_NAMES, isPlugIn, leadFuel, milesWords, movePrices, percent, USUAL_CITY, usualMiles, type CarUse, type Driving, type Runner, type Typed } from './cost.js';
import { carName, shortNames } from './names.js';
import { economyUnit, powerUnit, shownDistance, shownEconomy, shownPower, unitsFor, US_UNITS, type Units } from './units.js';
import { isCounted, partGroup, topParts, verdictWords } from './years.js';

export const SOURCES: Record<CarSourceId, { name: string; covers: string; url: string }> = {
  use: { name: 'FuelEconomy.gov', covers: 'fuel use', url: 'https://www.fueleconomy.gov/' },
  crash: { name: 'NHTSA', covers: 'crash tests', url: 'https://www.nhtsa.gov/ratings' },
  recalls: { name: 'NHTSA', covers: 'recalls', url: 'https://www.nhtsa.gov/recalls' },
  reports: { name: 'NHTSA', covers: 'owner reports', url: 'https://www.nhtsa.gov/report-a-safety-problem' }
};

export const checkOf = (car: CarItem, source: CarSourceId) => car.checks.find((c) => c.source === source);

/** Each car's short name, by its id. */
export const namesOf = (cars: readonly CarItem[]): Record<string, string> => {
  const names = shortNames(cars);
  return Object.fromEntries(cars.map((c, i) => [c.id, names[i]]));
};
export const fullName = (car: CarItem): string => `${carName(car)}${car.version ? ` ${car.version}` : ''}`;

// ------------------------------------------------------------ driving ---

/** The fuel the price slider stands for. A car whose fuel nobody lists is taken to burn regular gas. */
export const fuelLed = (d: Pick<CarChooserArtifact, 'cars'>, typed: Readonly<Record<string, Typed | undefined>> = {}): CarFuel | null =>
  leadFuel(runnersOf(d.cars, typed).map((r) => r.use));

/** Where the sliders start: what the person said, else the official test's own figures and today's prices. */
export const startDriving = (d: CarChooserArtifact): Driving => {
  const lead = fuelLed(d);
  const said = d.driving;
  return {
    miles: said.miles ?? usualMiles(unitsFor(d)),
    city: said.city ?? USUAL_CITY,
    fuel: said.fuel !== undefined && lead ? movePrices(d.prices.fuel, lead, said.fuel) : d.prices.fuel,
    ...((said.power ?? d.prices.power) !== undefined ? { power: said.power ?? d.prices.power } : {})
  };
};
/** What the sums use of a car: the official figures, and what was typed only where there are none. */
export const useOf = (car: CarItem, typed?: Typed): CarUse => {
  if (car.use?.mpg || car.use?.kwh) return car.use;
  const flat = (n: number) => ({ city: 0, highway: 0, combined: n });
  return { ...(typed?.mpg ? { mpg: flat(typed.mpg), fuel: 'regular' as const } : {}), ...(typed?.kwh ? { kwh: flat(typed.kwh) } : {}) };
};
export const runnersOf = (cars: readonly CarItem[], typed: Readonly<Record<string, Typed | undefined>> = {}): Runner[] =>
  cars.map((c) => ({ id: c.id, use: useOf(c, typed[c.id]), ...(typed[c.id] ? { typed: typed[c.id] } : {}) }));

// --------------------------------------------------------------- one car ---

/** "34 mpg", "26 kWh per 100 miles". */
export const useWords = (use: Pick<CarFuelUse, 'mpg' | 'kwh' | 'mixes'> | undefined, u: Units = US_UNITS): string | null => {
  if (!use) return null;
  const mpg = use.mpg ? `${shownEconomy(Math.round(use.mpg.combined), u)} ${economyUnit(u)}` : '';
  const kwh = use.kwh ? `${shownPower(Math.round(use.kwh.combined), u)} ${powerUnit(u)}` : '';
  if (!mpg && !kwh) return null;
  return isPlugIn(use) ? `${mpg} on gas, ${kwh} on power${use.mixes ? ' with some gas' : ''}` : mpg || kwh;
};
/** The rest of the official figures, for a peek or a second line. */
export const useDetail = (use: CarFuelUse | undefined, u: Units = US_UNITS): string => {
  if (!use) return '';
  const e = use.mpg ?? use.kwh;
  const show = (n: number) => (use.mpg ? shownEconomy(Math.round(n), u) : shownPower(Math.round(n), u));
  const far = (n: number) => `${Math.round(shownDistance(n, u))} ${u.km ? 'km' : 'miles'}`;
  return [
    e && e.city > 0 && e.highway > 0 ? `${show(e.city)} in town, ${show(e.highway)} on the highway` : '',
    use.electricMiles ? `${far(use.electricMiles)} on electricity${use.mixes ? ' with some gas' : ''}` : use.kwh && use.range ? `${far(use.range)} on a full battery` : '',
    use.fuel ? FUEL_NAMES[use.fuel] : use.mpg ? (use.fuelName ?? '') : ''
  ].filter(Boolean).map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join('. ');
};

/** Crash stars in words. */
export const crashWords = (car: CarItem): string => {
  if (car.crash?.overall) return `${car.crash.overall} of 5 stars${car.crash.testedAs ? ` for the ${car.crash.testedAs}` : ''}`;
  if (car.crash) return 'Tested in part, no overall stars';
  return checkOf(car, 'crash')?.state === 'missed' ? 'Could not check just now' : 'Not rated';
};

/** What the recalls tell an owner to do at once, in the agency's words: each said once, and not driving it first. */
export const urgentWords = (car: CarItem): string => {
  const said = (car.recalls ?? []).flatMap((r) => (typeof r?.urgent === 'string' ? r.urgent.match(/[^.]+\./g) ?? [r.urgent] : []).map((x) => x.trim())).filter(Boolean);
  return [...new Set(said)].sort((a, b) => Number(/not drive/i.test(b)) - Number(/not drive/i.test(a))).join(' ');
};

export const recallWords = (car: CarItem): string => {
  const n = car.recalls?.length ?? 0;
  const state = checkOf(car, 'recalls')?.state;
  if (n) return `${state === 'part' ? 'At least ' : ''}${n} ${n === 1 ? 'recall' : 'recalls'}`;
  // Nothing in half an answer is not "none".
  if (state === 'part') return 'Only checked in part';
  if (state === 'missed' || state === undefined) return 'Could not check just now';
  return state === 'none' ? 'Name not on the list' : 'None listed';
};

/** The model year's own reports. */
export const ownYear = (car: CarItem) => car.years.find((y) => y.year === car.year);
export const reportWords = (car: CarItem): string => {
  const y = ownYear(car);
  if (!y || y.state === 'missed') return 'Could not check just now';
  if (y.state === 'none') return 'Not listed';
  if (!y.total) return y.state === 'part' ? 'None in what came' : 'None yet';
  return `${y.state === 'part' ? 'At least ' : ''}${y.total.toLocaleString('en-US')} ${y.total === 1 ? 'report' : 'reports'}`;
};

/** What to ask a seller, from what the agencies list for this very model and year. Nothing general is added. */
export const sellerQuestions = (car: CarItem): string[] => {
  const recalls = car.recalls ?? [];
  const own = ownYear(car);
  const parts = own && isCounted(own) && own.total >= 5 ? topParts([own], 2).map((r) => partGroup(r.part.id).say) : [];
  const about = [...new Set(recalls.slice(0, 2).map((r) => r.title.replace(/[:,].*$/, '').toLowerCase()))];
  return [
    recalls.length === 1
      ? `Was the recall done (${about[0]})? Is there a receipt from the dealer?`
      : recalls.length
        ? `Were ${recalls.length === 2 ? `both recalls done (${listOf(about)})` : `all ${recalls.length} recalls done, the newest first (${listOf(about)})`}? Is there a receipt from the dealer?`
        : '',
    parts.length ? `Was anything repaired on ${listOf(parts)}? Owners report ${parts.length === 1 ? 'it' : 'these'} most.` : '',
    car.use && isPlugIn(car.use) ? 'How far does it go on electricity now, on a full charge?' : car.use?.kwh ? 'How far does it go now on a full charge?' : ''
  ].filter(Boolean);
};

// -------------------------------------------------------------- together ---

export interface Lead { say: string; /** The cheapest to run. */ first?: string; tie?: boolean }
/** Closer than this is the same: the official figures are rounded to a whole mpg. */
const SAME = 0.03;

/** Which costs least to run, for this driving. */
export const costWords = (cars: readonly CarItem[], d: Driving, typed: Readonly<Record<string, Typed | undefined>> = {}, u: Units = US_UNITS): Lead => {
  const names = namesOf(cars);
  const money = (n: number) => dollars(n, u);
  const order = byCost(runnersOf(cars, typed), d);
  const own = Object.values(typed).some((t) => t?.yearly);
  const run = own ? 'a year, with what you added' : 'a year to run';
  if (!order.length) {
    const used = runnersOf(cars, typed).some((r) => r.use.mpg || r.use.kwh);
    if (used) return { say: 'Type what you pay for fuel or power to see what a year costs.' };
    const lost = cars.some((c) => checkOf(c, 'use')?.state === 'missed');
    return { say: lost ? 'FuelEconomy.gov did not answer about fuel use, so there is no yearly cost yet.' : 'No official fuel use was found, so there is no yearly cost yet.' };
  }
  const [first, second] = order;
  if (cars.length === 1) return { say: `The ${names[first.id]} costs about ${money(first.cost)} ${run}.`, first: first.id };
  if (!second) return { say: `The ${names[first.id]} costs about ${money(first.cost)} ${run}. ${cars.length === 2 ? 'The other has' : 'The others have'} no yearly cost yet.`, first: first.id };
  if (second.cost - first.cost <= first.cost * SAME)
    return { say: `The ${names[first.id]} and the ${names[second.id]} cost about the same: ${money(first.cost)} and ${money(second.cost)} ${run}.`, first: first.id, tie: true };
  return { say: `The ${names[first.id]} costs least: about ${money(first.cost)} ${run}, ${money(second.cost - first.cost)} less than the ${names[second.id]}.`, first: first.id };
};

/** Yearly costs typed for some of the cars only: the others look cheaper than they are. */
export const unevenWords = (cars: readonly CarItem[], typed: Readonly<Record<string, Typed | undefined>>): string | null => {
  const bare = cars.filter((c) => !typed[c.id]?.yearly);
  if (cars.length < 2 || !bare.length || bare.length === cars.length) return null;
  const names = namesOf(cars);
  return `No insurance, tax or repairs are typed for the ${listOf(bare.map((c) => names[c.id]))}, so ${bare.length === 1 ? 'it looks cheaper than it is' : 'they look cheaper than they are'}.`;
};

export const drivingWords = (d: Driving, u: Units = US_UNITS): string => `${milesWords(d.miles, u)} a year, ${percent(d.city)} in town`;

/** What a source did not say, by name, and what still holds. Empty when everything came. */
export const missedWords = (d: CarChooserArtifact): string[] => {
  const names = namesOf(d.cars);
  const out: string[] = [];
  for (const source of ['use', 'crash', 'recalls', 'reports'] as const) {
    const missed = d.cars.filter((c) => checkOf(c, source)?.state === 'missed');
    if (!missed.length) continue;
    const who = missed.length === d.cars.length ? '' : ` for the ${listOf(missed.map((c) => names[c.id]))}`;
    out.push(`${SOURCES[source].name} did not answer about ${SOURCES[source].covers}${who}.`);
  }
  const half = d.cars.filter((c) => checkOf(c, 'recalls')?.state === 'part' && !c.recalls?.length);
  if (half.length) out.push(`${SOURCES.recalls.name} answered only in part about recalls for the ${listOf(half.map((c) => names[c.id]))}. Nothing was found in what came.`);
  for (const c of d.cars) {
    const use = checkOf(c, 'use');
    if (use?.state === 'none') out.push(`FuelEconomy.gov lists no ${fullName(c)}.`);
  }
  return [...out, ...(d.prices.missed ?? [])];
};

/** The same in a few words, for the small card. `said` is what each car's own row tells already. */
export const missedShort = (d: CarChooserArtifact, said: readonly CarSourceId[] = []): string | null => {
  const what = (['use', 'crash', 'recalls', 'reports'] as const).filter((s) => !said.includes(s) && d.cars.some((c) => checkOf(c, s)?.state === 'missed')).map((s) => SOURCES[s].covers);
  if (d.prices.missed?.length) what.push('gas prices');
  return what.length ? `Could not check ${listOf(what)} just now` : null;
};
/** Nothing at all came back. */
export const nothingCame = (d: CarChooserArtifact): boolean => d.cars.length > 0 && d.cars.every((c) => c.checks.every((k) => k.state === 'missed'));

/** One line for a board. No dollars: they follow the person's own driving, which stays on their device. */
export const boardWords = (d: CarChooserArtifact): string | null => {
  const [first] = d.cars;
  if (!first) return null;
  const names = namesOf(d.cars);
  if (d.cars.length === 1) return `${carName(first)}: ${[useWords(first.use, unitsFor(d)), first.crash?.overall ? `${first.crash.overall} of 5 stars` : null, first.recalls?.length ? recallWords(first) : null].filter(Boolean).join(', ') || 'no figures yet'}`;
  const lead = byCost(runnersOf(d.cars), startDriving(d))[0];
  return lead ? `The ${names[lead.id]} costs least to run of the ${d.cars.length}` : `${listOf(d.cars.map((c) => names[c.id]))} side by side`;
};

/** The figures for the model that writes the answer: short lines, each with its source. */
export const factLines = (d: CarChooserArtifact, now: Date): string[] => {
  const driving = startDriving(d);
  const u = unitsFor(d);
  const cost = new Map(byCost(runnersOf(d.cars), driving).map((c) => [c.id, c.cost]));
  return d.cars.map((c) => {
    const top = topParts(c.years.filter((y) => y.year === c.year), 2);
    return [
      `${fullName(c)}${c.yearOurs ? ' (no year was given: this is ours)' : ''}:`,
      c.use ? `fuel use ${useWords(c.use, u) ?? 'not listed'} for "${c.use.version}" (EPA).` : 'fuel use not available.',
      cost.has(c.id) ? `About ${dollars(cost.get(c.id)!, u)} a year at ${drivingWords(driving, u)}.` : 'No yearly cost.',
      `Crash tests: ${crashWords(c).toLowerCase()}.`,
      `Recalls: ${recallWords(c).toLowerCase()}${urgentWords(c) ? ` (a recall says: ${urgentWords(c)})` : ''}.`,
      `Owner reports for ${c.year}: ${reportWords(c).toLowerCase()}${top.length ? `, most about ${listOf(top.map((r) => r.part.say))}` : ''}.`,
      `Across model years: ${verdictWords(c.years, now)}`
    ].join(' ');
  });
};

/** The fuels these cars burn, each with its price, for a line under the sliders. */
export const fuelsOf = (cars: readonly CarItem[]): CarFuel[] => [...new Set(cars.flatMap((c) => (c.use?.mpg && c.use.fuel ? [c.use.fuel] : [])))];
