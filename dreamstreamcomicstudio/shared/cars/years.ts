// What owners reported to the safety agency, by part and by model year: the counts behind "which years to avoid".
//
// Two things keep a count honest. Older cars have had longer to collect reports, so years are compared by reports for each
// year on the road. And how many were sold is published by nobody here, so a popular year can look worse than it is: that
// is said beside every comparison, and a year only stands out when it is far from the others.

import type { CarYear } from '../../apiTypes.js';

export interface PartGroup { id: string; label: string; /** In a sentence. */ say: string }
/** Groups of parts, and the words of the agency's own list that belong to each. The first that fits a piece takes it. */
const GROUPS: readonly (PartGroup & { re: RegExp })[] = [
  { id: 'stability', label: 'Stability control', say: 'stability control', re: /stability|traction control/ },
  { id: 'assist', label: 'Driver assistance', say: 'driver assistance', re: /collision avoidance|lane departure|back ?over|adaptive|automatic emergency/ },
  { id: 'brakes', label: 'Brakes', say: 'the brakes', re: /brake/ },
  { id: 'transmission', label: 'Transmission', say: 'the transmission', re: /power ?train|transmission|clutch|drive ?line/ },
  { id: 'hybrid', label: 'Hybrid or battery drive', say: 'the hybrid or battery drive', re: /hybrid|propulsion battery|high voltage/ },
  { id: 'fuel', label: 'Fuel system', say: 'the fuel system', re: /fuel/ },
  { id: 'engine', label: 'Engine', say: 'the engine', re: /engine/ },
  { id: 'speed', label: 'Speed control', say: 'speed control', re: /speed control|accelerator/ },
  { id: 'lights', label: 'Lights', say: 'the lights', re: /lighting|lamps?/ },
  { id: 'electrical', label: 'Electrical', say: 'the electrical system', re: /electric|communication/ },
  { id: 'steering', label: 'Steering', say: 'the steering', re: /steering/ },
  { id: 'airbags', label: 'Air bags', say: 'the air bags', re: /air ?bag/ },
  { id: 'suspension', label: 'Suspension', say: 'the suspension', re: /suspension/ },
  { id: 'wheels', label: 'Wheels and tires', say: 'the wheels and tires', re: /wheel|tire/ },
  { id: 'glass', label: 'Windows and wipers', say: 'the windows and wipers', re: /visibility|windshield|wiper|glass/ },
  { id: 'seats', label: 'Seats and belts', say: 'the seats and belts', re: /seat/ },
  { id: 'body', label: 'Body and doors', say: 'the body and doors', re: /structure|latch|lock|body|door|paint/ }
];
export const OTHER_PART: PartGroup = { id: 'other', label: 'Other or not named', say: 'other parts' };
const BY_ID = new Map<string, PartGroup>([...GROUPS, OTHER_PART].map((g) => [g.id, g]));
export const partGroup = (id: string): PartGroup => BY_ID.get(id) ?? OTHER_PART;

/**
 * The groups a report names. The agency joins several with commas and also has commas inside one ("SERVICE BRAKES,
 * HYDRAULIC"), so the pieces are read one by one and a piece that says nothing alone is left to its neighbour.
 */
export const partsIn = (components: string): string[] => {
  const pieces = components.toLowerCase().split(/[,;|]/).map((s) => s.trim()).filter(Boolean);
  const found = new Set<string>();
  for (const piece of pieces) {
    const group = GROUPS.find((g) => g.re.test(piece));
    if (group) found.add(group.id);
  }
  return found.size ? [...found] : [OTHER_PART.id];
};

export const isCounted = (y: CarYear): boolean => y.state === 'ok' || y.state === 'part';

/** Years on the road by now. A model year reaches the shops the autumn before it. */
export const yearsOut = (year: number, now: Date): number => Math.max(0, now.getFullYear() + now.getMonth() / 12 - (year - 0.25));
/** Reports for each year on the road. Null for a car too new to say. */
export const reportRate = (y: CarYear, now: Date): number | null => {
  const out = yearsOut(y.year, now);
  return isCounted(y) && out >= 1 ? y.total / out : null;
};

const middleOf = (all: readonly number[]): number => {
  const s = [...all].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export interface YearVerdict {
  /** Years far above the middle one, the worst first. */
  stand: number[];
  /** How many times the middle year the worst one is, to one half. */
  times?: number;
  /** few: too few years or reports to compare. even: no year stands out. some: `stand` does. */
  state: 'few' | 'even' | 'some';
}
/** Fewer than this in a year says nothing about it. */
export const ENOUGH_REPORTS = 15;
const FAR = 1.6;

/** Which years stand out for one part, or for all of them together. */
export const yearVerdict = (years: readonly CarYear[], now: Date, part?: string): YearVerdict => {
  const rated = years.flatMap((y) => {
    const n = part ? (y.parts[part] ?? 0) : y.total;
    const rate = reportRate({ ...y, total: n }, now);
    return rate === null ? [] : [{ year: y.year, n, rate }];
  });
  if (rated.length < 3 || rated.reduce((s, r) => s + r.n, 0) < ENOUGH_REPORTS * 2) return { stand: [], state: 'few' };
  const middle = middleOf(rated.map((r) => r.rate));
  const stand = rated.filter((r) => r.n >= ENOUGH_REPORTS && r.rate >= Math.max(middle * FAR, 1)).sort((a, b) => b.rate - a.rate);
  if (!stand.length) return { stand: [], state: 'even' };
  return { stand: stand.map((r) => r.year), state: 'some', ...(middle > 0 ? { times: Math.round((stand[0].rate / middle) * 2) / 2 } : {}) };
};

export interface GridRow { part: PartGroup; counts: (number | null)[]; total: number }
export interface YearGrid { years: CarYear[]; rows: GridRow[]; max: number; reports: number }
/** Parts down, model years across, the part with the most reports first. A year that was not read holds null, never zero. */
export const gridOf = (years: readonly CarYear[], most = 7): YearGrid => {
  const list = [...years].sort((a, b) => a.year - b.year);
  const total = new Map<string, number>();
  for (const y of list) if (isCounted(y)) for (const [p, n] of Object.entries(y.parts)) total.set(p, (total.get(p) ?? 0) + n);
  const rows = [...total.entries()]
    .filter(([, n]) => n > 0)
    // "Other" is the rest, wherever its count puts it.
    .sort((a, b) => Number(a[0] === OTHER_PART.id) - Number(b[0] === OTHER_PART.id) || b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, most)
    .map(([p, n]) => ({ part: partGroup(p), total: n, counts: list.map((y) => (isCounted(y) ? (y.parts[p] ?? 0) : null)) }));
  return { years: list, rows, max: Math.max(1, ...rows.flatMap((r) => r.counts.map((c) => c ?? 0))), reports: list.reduce((s, y) => s + (isCounted(y) ? y.total : 0), 0) };
};
/** 0 to `steps`, 0 only for none. By the square root, so that one loud cell does not make all the others look alike. */
export const stepOf = (n: number, max: number, steps = 6): number => (n <= 0 ? 0 : Math.min(steps, Math.max(1, Math.ceil(Math.sqrt(n / max) * steps))));

/** The part named most across these years, "other" left out. */
export const topParts = (years: readonly CarYear[], most = 2): GridRow[] => gridOf(years, 99).rows.filter((r) => r.part.id !== OTHER_PART.id).slice(0, most);

/** "2016 to 2018 and 2020". */
export const yearList = (years: readonly number[]): string => {
  const all = [...new Set(years)].sort((a, b) => a - b);
  const runs: [number, number][] = [];
  for (const y of all) {
    const last = runs[runs.length - 1];
    if (last && last[1] === y - 1) last[1] = y;
    else runs.push([y, y]);
  }
  const said = runs.flatMap(([a, b]) => (a === b ? [String(a)] : b === a + 1 ? [String(a), String(b)] : [`${a} to ${b}`]));
  return said.length < 2 ? (said[0] ?? '') : `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}`;
};
const times = (n: number | undefined): string => (!n || n < 1.5 ? 'more than' : n >= 10 ? 'over 10 times' : n === 2 ? 'twice' : `${n} times`);

export const SOLD_UNKNOWN = 'How many were sold each year is not known, so a popular year can look worse than it is.';

/** What the grid says in one sentence. It speaks of reports, never of how good a car is. */
export const verdictWords = (years: readonly CarYear[], now: Date, part?: string): string => {
  const counted = years.filter(isCounted);
  if (!counted.length) return 'Owner reports could not be read just now.';
  const v = yearVerdict(years, now, part);
  const about = part ? ` about ${partGroup(part).say}` : '';
  const span = yearList(counted.map((y) => y.year));
  if (v.state === 'few') {
    const n = counted.reduce((s, y) => s + (part ? (y.parts[part] ?? 0) : y.total), 0);
    return n ? `${n.toLocaleString('en-US')} owner ${n === 1 ? 'report' : 'reports'}${about} for ${span}: too few to compare the years.` : `No owner reports${about} are listed for ${span}.`;
  }
  if (v.state === 'even') return `Among ${span}, no year stands out${part ? ` for ${partGroup(part).say}` : ''}.`;
  const [first] = v.stand;
  const rest = v.stand.slice(1);
  return `${first} has the most owner reports${about} for its age, ${times(v.times)} a typical year${rest.length ? `. ${yearList(rest)} ${rest.length === 1 ? 'is' : 'are'} high too` : ''}.`;
};
