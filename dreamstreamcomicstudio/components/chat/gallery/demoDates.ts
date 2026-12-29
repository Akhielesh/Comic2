// Dates for the gallery's sample data, worked out from today so a sample trip is always ahead and a sample goal is
// never overdue. Every one is in the viewer's own time zone.

const pad = (n: number): string => String(n).padStart(2, '0');

const dayAt = (days: number, now: Date): Date => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);

const isoDay = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** A calendar day, `days` from today: "2027-01-09". */
export const relDay = (days: number, now = new Date()): string => isoDay(dayAt(days, now));

/** A wall-clock time on that day, with no offset, as flight and calendar feeds send it: "2027-01-09T09:15:00". */
export const relDate = (days: number, time: string, now = new Date()): string => `${relDay(days, now)}T${time}:00`;

/** A wall-clock time `hours` from now, to the nearest five minutes (a flight in the air right now). */
export const relHours = (hours: number, now = new Date()): string => {
  const at = new Date(Math.round((now.getTime() + hours * 3_600_000) / 300_000) * 300_000);
  return `${isoDay(at)}T${pad(at.getHours())}:${pad(at.getMinutes())}:00`;
};

/** The instant `minutes` ago. */
export const agoIso = (minutes: number, now = new Date()): string => new Date(now.getTime() - minutes * 60_000).toISOString();

/** The nth weekday from today, for things that never fall on a weekend. 0 is today, or the next weekday. */
export const relWorkday = (n: number, now = new Date()): string => {
  const step = n < 0 ? -1 : 1;
  let day = 0;
  let left = Math.abs(n);
  const weekend = (): boolean => [0, 6].includes(dayAt(day, now).getDay());
  if (left === 0) while (weekend()) day += 1;
  while (left > 0) {
    day += step;
    if (!weekend()) left -= 1;
  }
  return relDay(day, now);
};

/** "Jan 9". */
export const relLabel = (days: number, now = new Date()): string => {
  const d = dayAt(days, now);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
};

/** "Jan", `months` from this month. */
export const relMonth = (months: number, now = new Date()): string => MONTHS[(((now.getMonth() + months) % 12) + 12) % 12];

/** "Jan 2027", `months` from this month. */
export const relMonthYear = (months: number, now = new Date()): string =>
  `${relMonth(months, now)} ${new Date(now.getFullYear(), now.getMonth() + months, 1).getFullYear()}`;
