#!/usr/bin/env node
/**
 * Draws every icon file of the four marks from their one source, shared/brand/marks.ts (docs/design/brand.md):
 *
 *   npm run gen:icons
 *
 * Into public/ (the names never change: installed apps, e-mails already sent and other sites ask for them):
 *   *-mark.svg, stream-studio.svg   the tab icons; a rule inside swaps tile and glyph on a dark device
 *   *-192.png, *-512.png            "any" icons and the picture in e-mails: a dark tile with a thin grey edge, so it
 *                                   still has a shape on a black page
 *   *-maskable-512.png              Android masks: the tile fills the square, the glyph stays in the 80% safe circle
 *   *apple-touch-180.png            iOS Home Screen: the tile fills the square (iOS rounds it, and paints clear black)
 *   stream-badge-96.png             the glyph alone, for the notification badge (phones use only its outline)
 *
 * And into docs/design/brand/ the plain drawings in one ink, for whoever redraws a mark elsewhere (the iOS app).
 *
 * Then it works out MARK_REV from the drawings and writes it wherever an icon is named (REV_FILES), so a new drawing is
 * a new address for every cache at once, and puts the marks into the two pages' splashes, painted before any script.
 * The link cards are drawn by scripts/og-cards.mjs, from the same source.
 * Node 22.18+ (it reads the TypeScript source directly); sharp is already a dependency (Apache-2.0).
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { markGlyph, markPath, MARK_TILE } from '../shared/brand/marks.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Ink and paper: index.css, Atlas light and dark. */
export const INK = '#0a0a0a';
export const PAPER = '#fafafa';
/** What keeps a dark tile visible on a black page: a thin edge, or, where the phone cuts the edge off, a lighter plate. */
export const EDGE = '#4a4a4a';
export const PLATE = '#1c1c1c';

/** The share of the square a full-bleed maskable glyph is drawn at: its farthest corner is then inside the safe circle. */
export const MASKABLE_SCALE = 0.9;

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${body}</svg>\n`;
const glyph = (mark, fill, size) => `<path fill="${fill}" fill-rule="evenodd" d="${markGlyph(mark, size)}"/>`;

/** A tab icon is 16 to 32 px, so the comic mark takes its small drawing. */
export const tabIcon = (mark) =>
  svg(
    `<style>.tile{fill:${INK}}.glyph{fill:${PAPER}}@media (prefers-color-scheme:dark){.tile{fill:${PAPER}}.glyph{fill:${INK}}}</style>` +
      `<path class="tile" d="${MARK_TILE}"/><path class="glyph" fill-rule="evenodd" d="${markGlyph(mark, 16)}"/>`
  );
const tile = (mark) =>
  svg(`<rect width="64" height="64" rx="16" fill="${EDGE}"/><rect x="1" y="1" width="62" height="62" rx="15" fill="${INK}"/>${glyph(mark, PAPER)}`);
const fullBleed = (mark, scale = 1) => {
  const at = (32 * (1 - scale)).toFixed(2);
  return svg(`<rect width="64" height="64" fill="${PLATE}"/><g transform="translate(${at} ${at}) scale(${scale})">${glyph(mark, PAPER)}</g>`);
};
/** Only the shape counts here: the glyph, white on nothing, nearly to the edges. */
const badge = (mark) => svg(`<g transform="translate(32 32) scale(1.35) translate(-32 -32)">${glyph(mark, '#ffffff')}</g>`);

/**
 * Every file: its address, its drawing, and its size when it is a PNG.
 * @type {Array<[string, string, number?]>}
 */
export const ICON_FILES = [
  ['icons/dreamstream-mark.svg', tabIcon('main')],
  ['icons/app-192.png', tile('main'), 192],
  ['icons/app-512.png', tile('main'), 512],
  ['icons/app-maskable-512.png', fullBleed('main', MASKABLE_SCALE), 512],
  ['icons/apple-touch-180.png', fullBleed('main'), 180],
  ['icons/chat-mark.svg', tabIcon('chat')],
  ['icons/chat-192.png', tile('chat'), 192],
  ['icons/comics-mark.svg', tabIcon('comic')],
  ['icons/comics-192.png', tile('comic'), 192],
  ['icons/comics-512.png', tile('comic'), 512],
  ['icons/comics-maskable-512.png', fullBleed('comic', MASKABLE_SCALE), 512],
  ['icons/comics-apple-touch-180.png', fullBleed('comic'), 180],
  ['stream-studio.svg', tabIcon('stream')],
  ['icons/stream-192.png', tile('stream'), 192],
  ['icons/stream-512.png', tile('stream'), 512],
  ['icons/stream-maskable-512.png', fullBleed('stream', MASKABLE_SCALE), 512],
  ['icons/stream-apple-touch-180.png', fullBleed('stream'), 180],
  ['icons/stream-badge-96.png', badge('stream'), 96]
];

/**
 * The plain drawings: one path in the ink of the page, the glyph a hole.
 * @type {Array<[string, string]>}
 */
export const SOURCE_FILES = [
  ['main.svg', 'main'],
  ['chat.svg', 'chat'],
  ['comic.svg', 'comic'],
  ['comic-small.svg', 'comic', 16],
  ['stream.svg', 'stream']
].map(([file, mark, size]) => [file, svg(`<path fill="currentColor" fill-rule="evenodd" d="${markPath(mark, size)}"/>`)]);

/** A short name for the whole set of drawings. */
export const markRev = () => createHash('sha256').update(JSON.stringify(ICON_FILES)).digest('hex').slice(0, 8);

/** The files outside the program that name an icon, each with `?v=MARK_REV`. */
export const REV_FILES = ['index.html', 'live.html', 'public/app.webmanifest', 'public/comics.webmanifest', 'public/live.webmanifest', 'public/stream.webmanifest', 'public/live-sw.js'];
/** An icon's address in one of them, with or without its revision. */
export const ICON_REF = /(["'])(\/(?:icons\/[\w-]+\.(?:png|svg)|stream-studio\.svg))(\?v=\w+)?\1/g;

/** A splash's mark, up to its path: `<svg width="44" … data-mark="main"><path … d="` */
export const SPLASH_MARK = /(<svg\b[^>]*\bwidth="(\d+)"[^>]*\bdata-mark="(\w+)"[^>]*><path\b[^>]*\bd=")[^"]*"/g;

export const renderPng = (drawing, size) =>
  sharp(Buffer.from(drawing), { density: (72 * size) / 64 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();

async function main() {
  await mkdir(path.join(ROOT, 'public/icons'), { recursive: true });
  for (const [file, drawing, size] of ICON_FILES) {
    const buf = size ? await renderPng(drawing, size) : Buffer.from(drawing);
    await writeFile(path.join(ROOT, 'public', file), buf);
    console.log(`public/${file}  ${size ? `${size}x${size}  ` : ''}${buf.length} B`);
  }
  await mkdir(path.join(ROOT, 'docs/design/brand'), { recursive: true });
  for (const [file, drawing] of SOURCE_FILES) await writeFile(path.join(ROOT, 'docs/design/brand', file), drawing);
  const rev = markRev();
  const rewrite = async (rel, change) => {
    const file = path.join(ROOT, rel);
    const before = await readFile(file, 'utf8');
    const after = change(before);
    if (after !== before) await writeFile(file, after);
  };
  await rewrite('shared/brand/icons.ts', (s) => s.replace(/(MARK_REV = ')\w+(')/, `$1${rev}$2`));
  for (const rel of REV_FILES) await rewrite(rel, (s) => s.replace(ICON_REF, `$1$2?v=${rev}$1`).replace(SPLASH_MARK, (_, head, size, mark) => `${head}${markPath(mark, Number(size))}"`));
  console.log(`MARK_REV ${rev}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
