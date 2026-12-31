// Writes server/src/data/holidays.ts: the national public holidays of each country for a few years, one line each.
//
// Source: date-holidays (https://github.com/commenthol/date-holidays), data CC BY-SA 4.0. It works holidays out from
// rules. The package and what it needs are 45 MB, so the backend carries only this table. Run it again each year:
//   mkdir /tmp/holidays && cd /tmp/holidays && npm init -y && npm install date-holidays@4
//   node scripts/holidays.mjs /tmp/holidays 2027
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [folder, first] = process.argv.slice(2);
const from = Number(first);
if (!folder || !(from > 2000)) {
  console.error('Usage: node scripts/holidays.mjs <folder with date-holidays installed> <first year>');
  process.exit(1);
}
const Holidays = createRequire(join(resolve(folder), 'package.json'))('date-holidays');
const YEARS = Array.from({ length: 4 }, (_, i) => from + i);

/** Days some people have off, not the country. */
const SOME_PEOPLE = /^(women|youth|children|military|only for|for muslim|for all persons)/i;
/** Months of the Islamic calendar: the day is set when the moon is seen, so a worked out date can be a day or two off. */
const BY_THE_MOON = /\b(Muharram|Safar|Rabi|Jumada|Rajab|Shaban|Ramadan|Shawwal|Dhu al)\b/i;
/**
 * A feast that follows the moon but is written in the list as one fixed day: last year's day, copied. It would be
 * wrong every other year, so it is left out and the country is marked as incomplete.
 */
const MOVES = /poya|\beid\b|\bid[- ]?ul|milad|deepavali|diwali|siva ?ra|shivra|buddha|vesak|janmashtami|durga|dussehra|\bholi\b|navami|thaipusam/i;

const clean = (s) => s.replace(/[|`\\$=;~+,/!]/g, ' ').replace(/’/g, "'").replace(/\s+/g, ' ').trim();
const nameOf = (h) => {
  const hour = Number(h.date.slice(11, 13));
  const name = clean(h.name.replace(/\s*\(substitute day\)/i, ''));
  return `${name}${/substitute day/i.test(h.name) ? ' (day off instead)' : ''}${hour ? ` (from ${h.date.slice(11, 16)})` : ''}`;
};

const lines = [];
for (const code of Object.keys(new Holidays().getCountries('en')).sort()) {
  const list = new Holidays(code);
  list.setLanguages(['en']);
  let left = false;
  /** name -> year -> "MMDD" or "MMDD+2" (two days more), several joined by a comma. */
  const names = new Map();
  const byYear = new Map();
  for (const year of YEARS) {
    const days = [];
    for (const h of list.getHolidays(year, 'en')) {
      if (h.type !== 'public' || SOME_PEOPLE.test(h.note ?? '')) continue;
      if (MOVES.test(h.name) && /^\d\d-\d\d/.test(h.rule)) {
        left = true;
        continue;
      }
      // A day written down year by year is only in the list for the years somebody has filled in.
      if (/^\d{4}-/.test(h.rule)) byYear.set(h.name, (byYear.get(h.name) ?? 0) + 1);
      const hours = (h.end - h.start) / 3_600_000;
      const length = Math.max(1, Math.ceil((Number(h.date.slice(11, 13)) + hours - 1.5) / 24));
      const start = Date.parse(`${h.date.slice(0, 10)}T00:00:00Z`);
      days.push({ name: nameOf(h) + (BY_THE_MOON.test(h.rule) ? '~' : ''), start, end: start + (length - 1) * 86_400_000 });
    }
    days.sort((a, b) => a.start - b.start);
    for (const d of days) {
      const of = names.get(d.name) ?? names.set(d.name, new Map()).get(d.name);
      const runs = of.get(year) ?? of.set(year, []).get(year);
      const last = runs[runs.length - 1];
      if (last && d.start <= last.end + 86_400_000) last.end = Math.max(last.end, d.end);
      else runs.push({ start: d.start, end: d.end });
    }
  }
  if (!names.size) continue;
  if ([...byYear.values()].some((n) => n < YEARS.length)) left = true;
  const mmdd = (t) => new Date(t).toISOString().slice(5, 10).replace('-', '');
  const cells = [...names].map(([name, of]) => {
    const perYear = YEARS.map((y) => (of.get(y) ?? []).map((r) => mmdd(r.start) + (r.end > r.start ? `+${(r.end - r.start) / 86_400_000}` : '')).join(','));
    return `${name}=${new Set(perYear).size === 1 ? perYear[0] : perYear.join('/')}`;
  });
  lines.push(`${code}${left ? '!' : ''}|${cells.join('|')}`);
}

writeFileSync(
  fileURLToPath(new URL('../server/src/data/holidays.ts', import.meta.url)),
  `// Made by scripts/holidays.mjs from date-holidays. This table is licensed CC BY-SA 4.0, like its source\n` +
    `// (https://github.com/commenthol/date-holidays). Do not edit by hand.\n` +
    `// country|name=MMDD in every year, or one per year split by "/"; "+2" is two days more; a "~" after the name: the day\n` +
    `// follows the moon and can move by a day or two; a "!" after the country: some days are missing in some years.\n` +
    `export const HOLIDAY_YEARS = ${JSON.stringify(YEARS)};\n` +
    `export const HOLIDAY_ROWS = \`${lines.join('\n')}\`;\n`
);
console.log(`${lines.length} countries, ${YEARS[0]} to ${YEARS[YEARS.length - 1]}`);
