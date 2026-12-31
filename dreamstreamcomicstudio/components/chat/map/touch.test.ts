import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../../..');
const sheet = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The strongest rule of a sheet that says what a finger does on this element: its classes, and what it says. */
const strongest = (css: string, el: Element): { classes: number; says: string } =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .flatMap(([, selectors, body]) => {
      const says = [...body.matchAll(/(?:^|[;\s])touch-action:\s*([^;]+)/g)].pop()?.[1].trim();
      return says ? selectors.split(',').map((s) => s.trim()).filter((s) => el.matches(s)).map((s) => ({ classes: s.match(/\./g)?.length ?? 0, says })) : [];
    })
    .sort((a, b) => a.classes - b.classes)
    .pop() ?? { classes: 0, says: '' };

describe('a finger on a map in a page', () => {
  it('scrolls the page: the rule for it is stronger than the one the map library brings, which stops every scroll', () => {
    const el = document.createElement('div');
    el.className = 'ds-map leaflet-container leaflet-touch leaflet-touch-drag leaflet-touch-zoom ds-map-shared';
    const theirs = strongest(sheet('node_modules/leaflet/dist/leaflet.css'), el);
    const ours = strongest(sheet('components/chat/map.css'), el);
    expect(theirs.says).toBe('none');
    expect(ours.says).toBe('pan-x pan-y');
    expect(ours.classes).toBeGreaterThan(theirs.classes);
  });
});
