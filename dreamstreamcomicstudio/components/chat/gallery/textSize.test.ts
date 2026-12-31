// The smallest words of a card are 12 px (docs/design/widgets.md, WIDGET_CAPTION): marks on an axis, readouts beside a
// model, the head of a code block and the foot of a map as well.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const CHAT = path.resolve(__dirname, '..');

const filesIn = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const at = path.join(dir, e.name);
    return e.isDirectory() ? filesIn(at) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [at] : [];
  });

describe('the words of a card', () => {
  it('are never written under 12 px', () => {
    const files = [...['artifacts', 'map', 'files', 'library'].flatMap((d) => filesIn(path.join(CHAT, d))), path.join(CHAT, 'CodeBlock.tsx')];
    const small = files.flatMap((f) => {
      const text = fs.readFileSync(f, 'utf8');
      return [...text.matchAll(/text-\[(?:\d|1[01])(?:\.\d+)?px\]/g)].map((m) => `${path.relative(CHAT, f)}: ${m[0]}`);
    });
    expect(files.length).toBeGreaterThan(100);
    expect(small).toEqual([]);
  });

  it('have 12 px on the axes every chart of the kit shares', () => {
    const plot = fs.readFileSync(path.join(CHAT, 'artifacts/kit/plot.tsx'), 'utf8');
    const sizes = [...plot.matchAll(/fontSize="(\d+)"/g)].map((m) => Number(m[1]));
    expect(sizes.length).toBeGreaterThan(0);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
  });

  it('have 12 px at the foot of a map', () => {
    const css = fs.readFileSync(path.join(CHAT, 'map.css'), 'utf8');
    for (const part of ['leaflet-control-attribution', 'leaflet-control-scale-line']) {
      const rule = css.match(new RegExp(`\\.${part} \\{[^}]*font-size: ([\\d.]+)px`));
      expect(Number(rule?.[1]), part).toBeGreaterThanOrEqual(12);
    }
  });
});
