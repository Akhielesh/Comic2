// Draws a contact sheet of one or more categories at 48, 24, 20 and 16 px, in light and dark, so you can look at an icon
// before you keep it:
//
//   node components/icons/tools/sheet.mjs food,travel out.png
//
// It needs a Chromium that Playwright can find, or its path in CHROMIUM_PATH.
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from '@playwright/test';

const [, , wanted = '', out = 'icons.png'] = process.argv;
const icons = join(dirname(fileURLToPath(import.meta.url)), '..');
const bundle = await build({
  stdin: { contents: "export { ICON_SETS } from './registry'; export { iconSvg } from './svg';", resolveDir: icons, loader: 'ts' },
  bundle: true,
  format: 'esm',
  write: false
});
const { ICON_SETS, iconSvg } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const asked = wanted.toLowerCase().split(',').filter(Boolean);
const sets = Object.entries(ICON_SETS).filter(([category]) => !asked.length || asked.some((word) => category.toLowerCase().includes(word)));
if (!sets.length) throw new Error(`No category matches "${wanted}". There are: ${Object.keys(ICON_SETS).join(', ')}`);

const sheet = sets
  .map(
    ([category, set]) =>
      `<h2>${category}</h2><main>${Object.keys(set)
        .map((name) => `<div><span>${[48, 24, 20, 16].map((size) => iconSvg(name, { size, tone: size === 48 })).join('')}</span>${name}</div>`)
        .join('')}</main>`
  )
  .join('');
const style = `body{margin:0;font:10px system-ui,sans-serif}section{padding:16px}h2{font-size:13px;margin:12px 0 8px}main{display:grid;grid-template-columns:repeat(8,1fr);gap:12px 6px}
div{text-align:center}span{display:flex;gap:8px;align-items:center;justify-content:center;height:54px}.light{background:Canvas;color:CanvasText;color-scheme:light}.dark{background:Canvas;color:CanvasText;color-scheme:dark}`;

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1240, height: 100 }, deviceScaleFactor: 2 });
await page.setContent(`<style>${style}</style><section class="light">${sheet}</section><section class="dark">${sheet}</section>`);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
console.log(`${basename(out)}: ${sets.map(([category, set]) => `${category} ${Object.keys(set).length}`).join(', ')}`);
