import type { GoalMilestone, GoalTrackerArtifact } from '../../../../apiTypes';

// A goal as a line from its start to its date, and what was written down against it. Days are whole numbers (days since
// 1970) so that a clock change never moves a reading.

const KEY = 'ds.goal.v1';
const DAY = 86_400_000;

export interface GoalReading {
  day: string;
  value: number;
}
export interface GoalEntry {
  /** Milestone id to when it was ticked off (0 when that was not kept). */
  done: Record<string, number>;
  log: GoalReading[];
  /** What of the card's own data was taken in already, so that removing it here lasts. */
  took?: string[];
}
export const NO_ENTRY: GoalEntry = { done: {}, log: [] };

export const dayNumber = (iso: string | undefined): number | null => {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY) : null;
};
export const dayIso = (n: number): string => new Date(n * DAY).toISOString().slice(0, 10);
/** The day on this person's calendar. */
export const localDay = (at: number): string => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const readMap = (): Record<string, unknown> => {
  try {
    const map = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as unknown;
    return map && typeof map === 'object' && !Array.isArray(map) ? (map as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
/** Older cards kept only a list of the milestones that were ticked. */
export const loadGoal = (id: string): GoalEntry => {
  const raw = readMap()[id];
  if (Array.isArray(raw)) return { done: Object.fromEntries(raw.filter((v): v is string => typeof v === 'string').map((k) => [k, 0])), log: [] };
  if (!raw || typeof raw !== 'object') return NO_ENTRY;
  const { done, log, took } = raw as Partial<GoalEntry>;
  return {
    done: done && typeof done === 'object' ? Object.fromEntries(Object.entries(done).map(([k, at]) => [k, typeof at === 'number' ? at : 0])) : {},
    log: Array.isArray(log) ? log.filter((r) => dayNumber(r?.day) !== null && Number.isFinite(r?.value)).slice(-400) : [],
    took: Array.isArray(took) ? took.filter((t): t is string => typeof t === 'string') : []
  };
};
/** What was told in the chat joins what is kept here, once. What is written here for the same day stays. */
export const withTold = (entry: GoalEntry, g: GoalTrackerArtifact): GoalEntry => {
  const took = new Set(entry.took ?? []);
  const done = { ...entry.done };
  let log = [...entry.log];
  for (const m of g.milestones ?? []) {
    const day = dayNumber(m.doneOn);
    if (day === null || took.has(`m:${m.id}`)) continue;
    took.add(`m:${m.id}`);
    if (!(m.id in done)) done[m.id] = new Date(`${dayIso(day)}T12:00:00`).getTime();
  }
  for (const r of g.readings ?? []) {
    if (dayNumber(r?.day) === null || !Number.isFinite(r.value) || took.has(`r:${r.day}`)) continue;
    took.add(`r:${r.day}`);
    if (!log.some((x) => x.day === r.day)) log = withReading(log, { day: r.day, value: r.value });
  }
  return { done, log, took: [...took] };
};
export const saveGoal = (id: string, entry: GoalEntry): void => {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...readMap(), [id]: entry }));
  } catch {
    // Private mode: it is kept only as long as the page.
  }
};

/** One reading a day: the last one written down counts. */
export const withReading = (log: readonly GoalReading[], r: GoalReading): GoalReading[] => [...log.filter((x) => x.day !== r.day), r].sort((a, b) => a.day.localeCompare(b.day));

export interface PlanPoint {
  day: number;
  value: number;
  milestone?: GoalMilestone;
}
export interface GoalPlan {
  /** What the line counts: the metric, or how many steps are done. */
  by: 'metric' | 'steps';
  points: PlanPoint[];
  start: number;
  target: number;
  first: number;
  last: number;
}
/** The plan as a line, or null when there are not enough dates to draw one. */
export const planOf = (g: GoalTrackerArtifact): GoalPlan | null => {
  const first = dayNumber(g.startDate);
  if (first === null) return null;
  const due = (g.milestones ?? []).flatMap((m) => {
    const day = dayNumber(m.due);
    return day !== null && day > first ? [{ m, day }] : [];
  }).sort((a, b) => a.day - b.day);
  const { start, target } = g.metric ?? {};
  const end = dayNumber(g.targetDate) ?? due[due.length - 1]?.day ?? null;
  if (end === null || end <= first) return null;
  if (typeof start === 'number' && typeof target === 'number' && start !== target) {
    const up = target > start;
    let at = start;
    const between: PlanPoint[] = [];
    for (const { m, day } of due) {
      // A point that would turn the plan round is a slip in the plan, not a part of it.
      if (typeof m.value !== 'number' || day > end || (up ? m.value < at || m.value > target : m.value > at || m.value < target)) continue;
      if (day === end && m.value !== target) continue;
      at = m.value;
      between.push({ day, value: m.value, milestone: m });
    }
    const points: PlanPoint[] = [{ day: first, value: start }, ...between];
    if (points[points.length - 1].day < end) points.push({ day: end, value: target });
    return { by: 'metric', points, start, target, first, last: end };
  }
  if (due.length < 2 || due.length < (g.milestones ?? []).length) return null;
  const last = Math.max(end, due[due.length - 1].day);
  return { by: 'steps', points: [{ day: first, value: 0 }, ...due.map(({ m, day }, i) => ({ day, value: i + 1, milestone: m }))], start: 0, target: due.length, first, last };
};

/** What the plan has on a day. Steps fall due on their day; a metric is read along the line. */
export const planAt = (plan: GoalPlan, day: number): number => {
  const p = plan.points;
  if (plan.by === 'steps') return p.filter((x) => x.day <= day).length - (day >= plan.first ? 1 : 0);
  if (day <= p[0].day) return p[0].value;
  for (let i = 1; i < p.length; i += 1) if (day <= p[i].day) return p[i - 1].value + ((p[i].value - p[i - 1].value) * (day - p[i - 1].day)) / (p[i].day - p[i - 1].day);
  return p[p.length - 1].value;
};
/** The day by which the plan has this much. */
export const planDay = (plan: GoalPlan, value: number): number => {
  const p = plan.points;
  const sign = plan.target > plan.start ? 1 : -1;
  if ((value - plan.start) * sign <= 0) return plan.first;
  for (let i = 1; i < p.length; i += 1) {
    if ((p[i].value - value) * sign < 0) continue;
    const step = p[i].value - p[i - 1].value;
    return step ? p[i - 1].day + ((value - p[i - 1].value) / step) * (p[i].day - p[i - 1].day) : p[i - 1].day;
  }
  return plan.last;
};

/** What really happened, as points on the same scale: the readings, or each step on the day it was ticked. */
export const actualOf = (plan: GoalPlan, entry: GoalEntry, today: number): PlanPoint[] => {
  if (plan.by === 'metric') return [{ day: plan.first, value: plan.start }, ...entry.log.map((r) => ({ day: dayNumber(r.day)!, value: r.value })).filter((r) => r.day > plan.first || (r.day === plan.first && r.value !== plan.start))];
  const known = plan.points.flatMap((p) => (p.milestone && p.milestone.id in entry.done ? [entry.done[p.milestone.id]] : []));
  const timed = known.filter(Boolean).map((at) => dayNumber(localDay(at))!).sort((a, b) => a - b);
  const out: PlanPoint[] = [{ day: plan.first, value: 0 }];
  // Without a day for some of them only the count of today is true.
  if (timed.length === known.length) timed.forEach((day, i) => out.push({ day: Math.max(plan.first, day), value: i + 1 }));
  else out.push({ day: today, value: known.length });
  return out;
};

export interface Pace {
  value: number;
  day: number;
  /** What the plan had on that day. */
  planned: number;
  /** Days before the plan (minus: after it). */
  days: number;
  state: 'ahead' | 'on' | 'behind' | 'there';
  /** The day it is reached if it goes on like this, or null when that cannot be said. */
  reach: number | null;
}
/** Where one is against the plan. Null while nothing has been written down. */
export const paceOf = (plan: GoalPlan, entry: GoalEntry, today: number): Pace | null => {
  const actual = actualOf(plan, entry, today);
  if (plan.by === 'steps') {
    const value = actual[actual.length - 1].value;
    const planned = planAt(plan, today);
    const at = value >= plan.target ? 'there' : value > planned ? 'ahead' : value < planned ? 'behind' : 'on';
    const waits = plan.points[value + 1];
    return { value, day: today, planned, days: at === 'behind' && waits ? waits.day - today : 0, state: at, reach: null };
  }
  if (!entry.log.length) return null;
  const { value, day } = actual[actual.length - 1];
  const sign = plan.target > plan.start ? 1 : -1;
  const days = Math.round(planDay(plan, value) - day);
  const there = (value - plan.target) * sign >= 0;
  const gained = (value - plan.start) * sign;
  const spent = day - plan.first;
  const need = (plan.target - value) * sign;
  const more = gained > 0 && spent >= 7 ? Math.ceil((need * spent) / gained) : null;
  const span = plan.last - plan.first;
  const slack = Math.max(1, Math.round(span * 0.02));
  return { value, day, planned: planAt(plan, day), days, state: there ? 'there' : Math.abs(days) <= slack ? 'on' : days > 0 ? 'ahead' : 'behind', reach: there || more === null || more > span * 3 ? null : day + more };
};

const MONEY = /^[$€£¥₹]$/;
const CODE = /^(usd|eur|gbp|jpy|inr|cad|aud|chf)$/i;
export const isMoney = (unit?: string): boolean => !!unit && (MONEY.test(unit.trim()) || CODE.test(unit.trim()) || /dollar|euro|pound|rupee|yen|franc/i.test(unit));
/** "5.2 km", "$1,200", "45%", "3 of 7 steps" is said elsewhere. */
export const amount = (value: number, unit?: string): string => {
  const n = value.toLocaleString(undefined, { maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 1 });
  const u = unit?.trim();
  if (!u) return n;
  if (MONEY.test(u)) return value < 0 ? `-${u}${n.replace('-', '')}` : `${u}${n}`;
  return u === '%' ? `${n}%` : `${n} ${u}`;
};
/** "9 days", "2 weeks", "3 months": as one would say it. */
export const daysText = (n: number): string => {
  const d = Math.abs(Math.round(n));
  if (d < 14) return `${d} day${d === 1 ? '' : 's'}`;
  if (d < 70) return `${Math.round(d / 7)} weeks`;
  return `${Math.round(d / 30.4)} months`;
};
