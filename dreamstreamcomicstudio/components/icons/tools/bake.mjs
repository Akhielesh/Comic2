// Writes ../drawings.ts from the drawings in ../set. Run it after you add or change an icon:
//
//   node components/icons/tools/bake.mjs
//
// registry.test.ts fails while the two differ.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const icons = join(dirname(fileURLToPath(import.meta.url)), '..');
const bundle = await build({
  stdin: { contents: "export { drawingsFile } from './tools/drawingsFile'; export { SOURCES } from './set';", resolveDir: icons, loader: 'ts' },
  bundle: true,
  format: 'esm',
  write: false
});
const { drawingsFile, SOURCES } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
writeFileSync(join(icons, 'drawings.ts'), drawingsFile(SOURCES));
const count = Object.values(SOURCES).reduce((sum, set) => sum + Object.keys(set).length, 0);
console.log(`${count} icons written to components/icons/drawings.ts`);
