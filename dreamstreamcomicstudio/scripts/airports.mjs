// Writes server/src/data/airports.ts: every airport with scheduled flights, one short line each.
//
// Source: OurAirports (https://ourairports.com/data/), public domain. Run it again now and then to refresh the list:
//   curl -fsSLo /tmp/airports.csv https://davidmegginson.github.io/ourairports-data/airports.csv
//   node scripts/airports.mjs /tmp/airports.csv
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const [input] = process.argv.slice(2);
if (!input) {
  console.error('Usage: node scripts/airports.mjs <airports.csv>');
  process.exit(1);
}

/** CSV with quoted cells that may hold commas, quotes and line ends. */
const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
};

const [head, ...rows] = parseCsv(readFileSync(input, 'utf8'));
const at = Object.fromEntries(head.map((name, i) => [name, i]));
const clean = (s) => s.replace(/[|`\\$]/g, ' ').replace(/\s+/g, ' ').trim();
const SIZE = { large_airport: 'L', medium_airport: 'M' };

const lines = rows
  .filter((r) => r[at.scheduled_service] === 'yes' && /^[A-Z]{3}$/.test(r[at.iata_code]) && r[at.type] !== 'closed')
  .map((r) =>
    [
      r[at.iata_code],
      clean(r[at.name]),
      // "Paris (Roissy-en-France, Val-d'Oise)" is Paris.
      clean(r[at.municipality].replace(/\s*\(.*\)/, '')),
      r[at.iso_country],
      Number(r[at.latitude_deg]).toFixed(3),
      Number(r[at.longitude_deg]).toFixed(3),
      SIZE[r[at.type]] ?? 'S'
    ].join('|')
  )
  .sort();

const out = fileURLToPath(new URL('../server/src/data/airports.ts', import.meta.url));
writeFileSync(
  out,
  `// Made by scripts/airports.mjs from OurAirports (public domain). Do not edit by hand.\n` +
    `// iata|name|city|country|lat|lng|size (L large, M medium, S small or a heliport). Scheduled flights only.\n` +
    `export const AIRPORT_ROWS = \`${lines.join('\n')}\`;\n`
);
console.log(`${lines.length} airports`);
