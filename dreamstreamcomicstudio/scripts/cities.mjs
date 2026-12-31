// Writes server/src/data/cities.ts: cities of 100,000 people and more, and every capital, one short line each.
//
// Source: GeoNames (https://www.geonames.org), CC BY 4.0, by way of the all-the-cities package. Run it again now and then:
//   mkdir /tmp/cities && cd /tmp/cities && npm init -y && npm install --ignore-scripts all-the-cities@3
//   node scripts/cities.mjs /tmp/cities
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [folder] = process.argv.slice(2);
if (!folder) {
  console.error('Usage: node scripts/cities.mjs <folder with all-the-cities installed>');
  process.exit(1);
}
const cities = createRequire(join(resolve(folder), 'package.json'))('all-the-cities');
const LEAST = 100_000;

const clean = (s) => s.replace(/[|`\\$]/g, ' ').replace(/’/g, "'").replace(/\s+/g, ' ').trim();
// PPLX is a part of a city: "Brooklyn" is not one more New York. PPLH and the like are gone.
const lines = cities
  .filter((c) => (c.population >= LEAST || c.featureCode === 'PPLC') && !/^PPL[XHQW]$/.test(c.featureCode) && /^[A-Z]{2}$/.test(c.country))
  .map((c) => {
    const [lng, lat] = c.loc.coordinates;
    // Thousands are enough to tell the larger of two namesakes.
    return [clean(c.name), c.country, c.country === 'US' ? c.adminCode : '', lat.toFixed(2), lng.toFixed(2), Math.round(c.population / 1000)].join('|');
  })
  .sort();

const out = fileURLToPath(new URL('../server/src/data/cities.ts', import.meta.url));
writeFileSync(
  out,
  `// Made by scripts/cities.mjs from GeoNames (https://www.geonames.org), CC BY 4.0. Do not edit by hand.\n` +
    `// name|country|US state|lat|lng|people in thousands. Cities of 100,000 and more, and every capital.\n` +
    `export const CITY_ROWS = \`${lines.join('\n')}\`;\n`
);
console.log(`${lines.length} cities`);
