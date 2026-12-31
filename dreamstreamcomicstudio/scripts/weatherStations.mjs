// Writes server/src/data/weatherStations.ts: weather stations with a long daily record, one short line each. Meteostat
// has no "nearest station" call, so the climate backup looks here.
//
// Source: https://github.com/meteostat/weather-stations (CC BY 4.0). Run it again now and then:
//   curl -fsSLo /tmp/stations.db https://github.com/meteostat/weather-stations/raw/main/stations.db
//   node scripts/weatherStations.mjs /tmp/stations.db
import { writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const [input] = process.argv.slice(2);
if (!input) {
  console.error('Usage: node scripts/weatherStations.mjs <stations.db>');
  process.exit(1);
}

// Highs, lows and rain since 2011 or earlier, still reporting, and at least two days in five filled in. How many of
// the wanted years are really there is counted again when the files are read.
const rows = new DatabaseSync(input, { readOnly: true })
  .prepare(
    `SELECT s.id, s.latitude AS lat, s.longitude AS lng, s.elevation AS up, s.country, n.name
     FROM stations s
     JOIN inventory i ON i.station = s.id AND i.provider = 'daily' AND i.parameter IN ('tmax', 'tmin', 'prcp')
     LEFT JOIN names n ON n.station = s.id AND n.language = 'en'
     WHERE s.elevation IS NOT NULL
     GROUP BY s.id
     HAVING count(*) = 3 AND min(i.completeness) >= 40 AND max(i.start) <= '2011-01-01' AND min(i.end) >= '2025-01-01'
     ORDER BY s.id`
  )
  .all();
const clean = (s) => (s ?? '').replace(/[|`\\$]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 32).trim();
const lines = rows.map((r) => [r.id, r.lat.toFixed(2), r.lng.toFixed(2), Math.round(r.up), clean(r.name)].join('|'));

writeFileSync(
  fileURLToPath(new URL('../server/src/data/weatherStations.ts', import.meta.url)),
  `// Made by scripts/weatherStations.mjs from the Meteostat station list (CC BY 4.0,\n` +
    `// https://github.com/meteostat/weather-stations). Do not edit by hand. id|lat|lng|metres above the sea|name\n` +
    `export const STATION_ROWS = \`${lines.join('\n')}\`;\n`
);
console.log(`${lines.length} stations`);
