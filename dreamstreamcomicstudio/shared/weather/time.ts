// The forecast writes the clock of the place without an offset ("2026-12-30T15:00"). Here it is turned into moments and
// back, so "now", the sun and a second place can stand on the same axis.

const HOUR_MS = 3_600_000;
const STAMP = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/;
const HAS_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/;

const formats = new Map<string, Intl.DateTimeFormat | null>();
const formatFor = (tz: string): Intl.DateTimeFormat | null => {
  if (!formats.has(tz)) {
    try {
      formats.set(tz, new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }));
    } catch {
      formats.set(tz, null);
    }
  }
  return formats.get(tz) ?? null;
};

/** The clock at a place at a moment: "2026-12-30T15:04". Null for a zone nobody knows. */
export const stampAt = (ms: number, tz: string | undefined): string | null => {
  const format = tz && Number.isFinite(ms) ? formatFor(tz) : null;
  if (!format) return null;
  const p = Object.fromEntries(format.formatToParts(ms).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};

/** How far the clock of a zone is from UTC at a moment, in minutes. */
export const offsetAt = (ms: number, tz: string | undefined): number | null => {
  const stamp = stampAt(ms, tz);
  return stamp === null ? null : Math.round((Date.parse(`${stamp}:00Z`) - Math.floor(ms / 60_000) * 60_000) / 60_000);
};

/** The moment at which a clock at the place shows `stamp`. Without a zone, by the sun at that longitude; without either, null. */
export const momentOf = (stamp: string, tz: string | undefined, lng?: number): number | null => {
  if (HAS_OFFSET.test(stamp)) {
    const ms = Date.parse(stamp);
    return Number.isNaN(ms) ? null : ms;
  }
  const m = STAMP.exec(stamp);
  if (!m) return null;
  const asUtc = Date.parse(`${m[1]}T${m[2]}:${m[3]}:00Z`);
  if (Number.isNaN(asUtc)) return null;
  const first = offsetAt(asUtc, tz);
  if (first === null) return lng === undefined ? null : asUtc - Math.round(lng / 15) * HOUR_MS;
  // Once more at the moment that gives: the clock may change between the two.
  return asUtc - (offsetAt(asUtc - first * 60_000, tz) ?? first) * 60_000;
};

export const hourOf = (stamp: string): number => Number(STAMP.exec(stamp)?.[2] ?? NaN);
export const minuteOf = (stamp: string): number => Number(STAMP.exec(stamp)?.[3] ?? NaN);
export const dayOf = (stamp: string): string => STAMP.exec(stamp)?.[1] ?? stamp.slice(0, 10);
/** The clock with minutes as part of the hour: 19.7 for 19:42. */
export const clockOf = (stamp: string): number => hourOf(stamp) + minuteOf(stamp) / 60;
/** Written with an offset, a time is a moment and not the clock of a place (cards saved before 2026). */
export const isMoment = (stamp: string): boolean => HAS_OFFSET.test(stamp);
