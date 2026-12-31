// Counts where each icon is drawn and writes ../usage.json, which only the icon browser reads. Run it when you want
// fresh numbers; nothing depends on them being up to date:
//
//   node components/icons/tools/usage.mjs
//
// It reads names that are written out in the code. An icon picked from data (`iconFor(place.category)`) has no name to
// find, so the files that do that are listed on their own.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const icons = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = join(icons, '../..');
const bundle = await build({
  stdin: { contents: "export { isIconName } from './registry'; export { LUCIDE_TO_ICON } from './lucideNames';", resolveDir: icons, loader: 'ts' },
  bundle: true,
  format: 'esm',
  write: false
});
const { isIconName, LUCIDE_TO_ICON } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const SKIP = new Set(['node_modules', 'dist', 'dist-qa', 'icons', 'specimens']);
const walk = (path, out = []) => {
  if (statSync(path).isFile()) return /\.tsx?$/.test(path) && !/\.test\.tsx?$/.test(path) ? [...out, path] : out;
  for (const name of readdirSync(path).sort()) if (!SKIP.has(name) && !name.startsWith('.')) out = walk(join(path, name), out);
  return out;
};

const DOMAIN = 'components/chat/artifacts/kit/DomainIcons.tsx';
const SELF = new Set([DOMAIN, 'components/chat/IconsBrowser.tsx']);
const wrappers = Object.fromEntries(
  [...readFileSync(join(app, DOMAIN), 'utf8').matchAll(/export const (Icon\w+)[^\n]*? name="([^"]+)"/g)].map((m) => [m[1], m[2]])
);

const direct = {};
const older = {};
const byMeaning = [];
const add = (into, icon, file) => {
  const files = (into[icon] ??= []);
  if (!files.includes(file)) files.push(file);
};

for (const path of ['components', 'services', 'hooks', 'contexts', 'pages', 'App.tsx'].map((p) => join(app, p)).flatMap((p) => { try { return walk(p); } catch { return []; } })) {
  const file = relative(app, path);
  if (SELF.has(file)) continue;
  const text = readFileSync(path, 'utf8');
  if (/from '[^']*\/icons(\/\w+)?'/.test(text)) {
    for (const found of [
      ...text.matchAll(/<(?:Icon|PinIcon)\b[^>]*?\bname=\{?["']([\w-]+)["']/g),
      ...text.matchAll(/\b(?:iconComponent|iconSvg|pinSvg)\(\s*'([\w-]+)'/g),
      ...text.matchAll(/\b(?:icon|iconName)(?:=\{?|:\s*)["']([\w-]+)["']/g)
    ])
      if (isIconName(found[1])) add(direct, found[1], file);
    if (/\b(?:iconFor\w*|searchIcons)\(/.test(text)) byMeaning.push(file);
  }
  for (const [, names] of text.matchAll(/import \{([^}]*)\} from '[^']*\/kit(?:\/DomainIcons)?'/g))
    for (const name of names.split(',').map((n) => n.trim().split(/\s+/)[0])) if (wrappers[name]) add(direct, wrappers[name], file);
  for (const [, names] of text.matchAll(/import \{([^}]*)\} from 'lucide-react'/g))
    for (const name of names.split(',').map((n) => n.trim().replace(/^type\s+/, '').split(/\s+/)[0])) {
      const ours = Object.hasOwn(LUCIDE_TO_ICON, name) ? LUCIDE_TO_ICON[name] : undefined;
      if (ours) add(older, ours, file);
    }
}

// A file is written once and the lists point at it, so the numbers stay small to download.
const files = [];
const at = (file) => (files.includes(file) ? files.indexOf(file) : files.push(file) - 1);
const point = (lists) => Object.fromEntries(Object.keys(lists).sort().map((icon) => [icon, lists[icon].map(at)]));
const usage = { counted: new Date().toISOString().slice(0, 10), files, direct: point(direct), older: point(older), byMeaning: byMeaning.map(at) };
writeFileSync(join(icons, 'usage.json'), `${JSON.stringify(usage)}\n`);
console.log(`${Object.keys(direct).length} of our icons in use by name, ${byMeaning.length} files pick one by meaning, ${Object.keys(older).length} still drawn with the older set`);
