#!/usr/bin/env node
// WOFF 1.0 → TrueType/OpenType (sfnt), with node:zlib only (PUB-1; server/assets/fonts/README.md). The server letters
// link cards and mastheads with the same faces the browser draws; those faces ship as @fontsource WOFF files, and
// Pango/fontconfig read sfnt. This undoes the WOFF wrapper exactly: each table is inflated when it was compressed, the
// tables are laid out 4-byte aligned behind a fresh sfnt header and table directory (tags in the order WOFF keeps them,
// ascending), and every table's bytes are the original's. No new dependency.
//
//   node scripts/fonts/woffToSfnt.mjs <in.woff> <out.ttf>
//   node scripts/fonts/woffToSfnt.mjs --vendor      converts the masthead faces into server/assets/fonts

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

/** Unwrap one WOFF 1.0 buffer into sfnt bytes (throws on anything that is not WOFF 1.0). */
export function woffToSfnt(woff) {
  if (woff.length < 44 || woff.readUInt32BE(0) !== 0x774f4646) throw new Error('not a WOFF 1.0 file');
  const flavor = woff.readUInt32BE(4);
  const numTables = woff.readUInt16BE(12);
  const tables = [];
  for (let i = 0; i < numTables; i += 1) {
    const at = 44 + i * 20;
    const tag = woff.readUInt32BE(at);
    const offset = woff.readUInt32BE(at + 4);
    const compLength = woff.readUInt32BE(at + 8);
    const origLength = woff.readUInt32BE(at + 12);
    const checksum = woff.readUInt32BE(at + 16);
    const raw = woff.subarray(offset, offset + compLength);
    const data = compLength < origLength ? zlib.inflateSync(raw) : Buffer.from(raw);
    if (data.length !== origLength) throw new Error(`table ${i}: inflated to ${data.length} bytes, expected ${origLength}`);
    tables.push({ tag, checksum, data });
  }
  let maxPow = 1;
  let entrySelector = 0;
  while (maxPow * 2 <= numTables) {
    maxPow *= 2;
    entrySelector += 1;
  }
  const searchRange = maxPow * 16;
  const header = Buffer.alloc(12 + numTables * 16);
  header.writeUInt32BE(flavor, 0);
  header.writeUInt16BE(numTables, 4);
  header.writeUInt16BE(searchRange, 6);
  header.writeUInt16BE(entrySelector, 8);
  header.writeUInt16BE(numTables * 16 - searchRange, 10);
  const bodies = [];
  let offset = header.length;
  tables.forEach((t, i) => {
    const rec = 12 + i * 16;
    header.writeUInt32BE(t.tag, rec);
    header.writeUInt32BE(t.checksum, rec + 4);
    header.writeUInt32BE(offset, rec + 8);
    header.writeUInt32BE(t.data.length, rec + 12);
    const pad = (4 - (t.data.length % 4)) % 4;
    bodies.push(t.data, Buffer.alloc(pad));
    offset += t.data.length + pad;
  });
  return Buffer.concat([header, ...bodies]);
}

/** The masthead and card faces the server draws, from the @fontsource packages the client already ships (latin). */
export const VENDOR_FACES = [
  ['luckiest-guy', 'luckiest-guy-latin-400-normal.woff', 'LuckiestGuy-Regular.ttf'],
  ['lilita-one', 'lilita-one-latin-400-normal.woff', 'LilitaOne-Regular.ttf'],
  ['fredoka', 'fredoka-latin-700-normal.woff', 'Fredoka-Bold.ttf'],
  ['kalam', 'kalam-latin-700-normal.woff', 'Kalam-Bold.ttf'],
  ['cinzel', 'cinzel-latin-700-normal.woff', 'Cinzel-Bold.ttf'],
  ['atkinson-hyperlegible', 'atkinson-hyperlegible-latin-700-normal.woff', 'AtkinsonHyperlegible-Bold.ttf'],
  ['bowlby-one-sc', 'bowlby-one-sc-latin-400-normal.woff', 'BowlbyOneSC-Regular.ttf'],
  ['bungee', 'bungee-latin-400-normal.woff', 'Bungee-Regular.ttf']
];

const main = () => {
  const args = process.argv.slice(2);
  if (args[0] === '--vendor') {
    const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
    const out = path.join(app, 'server/assets/fonts');
    for (const [pkg, file, ttf] of VENDOR_FACES) {
      const src = path.join(app, 'node_modules/@fontsource', pkg, 'files', file);
      const bytes = woffToSfnt(fs.readFileSync(src));
      fs.writeFileSync(path.join(out, ttf), bytes);
      const version = JSON.parse(fs.readFileSync(path.join(app, 'node_modules/@fontsource', pkg, 'package.json'), 'utf8')).version;
      console.log(`| ${ttf} | @fontsource/${pkg}@${version} ${file} | ${bytes.length} | ${crypto.createHash('sha256').update(bytes).digest('hex')} |`);
    }
    return;
  }
  if (args.length !== 2) {
    console.error('usage: woffToSfnt.mjs <in.woff> <out.ttf> | --vendor');
    process.exit(2);
  }
  fs.writeFileSync(args[1], woffToSfnt(fs.readFileSync(args[0])));
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
