import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { boundsOf, pathOf, stepsOf } from './draw';
import { SOURCES } from './set';
import { drawingsFile } from './tools/drawingsFile';
import { LUCIDE_TO_ICON } from './lucideNames';
import { wordsFor, wordsOf } from './meaning';
import { ICON_NAMES, ICON_SETS, ICONS, isIconName, type IconName } from './registry';
import { ICON_CATEGORIES } from './types';
import { ICON_WORDS } from './words';

const drawnBy = (name: IconName): string => {
  const { line = '', solid = '', move } = ICONS[name];
  return line + solid + (move?.line ?? '') + (move?.solid ?? '');
};

describe('the icon registry', () => {
  it('is baked from the drawings as they are now (node components/icons/tools/bake.mjs)', () => {
    expect(readFileSync(join(process.cwd(), 'components/icons/drawings.ts'), 'utf8') === drawingsFile(SOURCES)).toBe(true);
  });

  it('has every category, and every icon in exactly one of them', () => {
    expect(Object.keys(ICON_SETS)).toEqual([...ICON_CATEGORIES]);
    const all = Object.values(ICON_SETS).flatMap((set) => Object.keys(set));
    expect(all.length).toBeGreaterThan(200);
    expect(new Set(all).size).toBe(all.length);
    expect([...ICON_NAMES].sort()).toEqual([...all].sort());
  });

  it('names icons in plain lower case words', () => {
    expect(ICON_NAMES.filter((name) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name))).toEqual([]);
    expect(isIconName('train')).toBe(true);
    expect(isIconName('constructor')).toBe(false);
    expect(isIconName(7)).toBe(false);
  });

  it('keeps every drawing on the grid, inside the margin and big enough to read', () => {
    const wrong: string[] = [];
    for (const name of ICON_NAMES) {
      const { x0, y0, x1, y1 } = boundsOf(drawnBy(name));
      if (x0 < 2.2 || y0 < 2 || x1 > 22.3 || y1 > 22) wrong.push(`${name} leaves the margin: ${[x0, y0, x1, y1].map((n) => n.toFixed(1)).join(' ')}`);
      if (Math.max(x1 - x0, y1 - y0) < 12) wrong.push(`${name} is too small`);
      if (Math.abs((x0 + x1) / 2 - 12) > 1.3 || Math.abs((y0 + y1) / 2 - 12) > 1.3) wrong.push(`${name} is off centre`);
    }
    expect(wrong).toEqual([]);
  });

  it('draws no icon twice', () => {
    const seen = new Map<string, string>();
    const twice: string[] = [];
    for (const name of ICON_NAMES) {
      const drawing = drawnBy(name);
      if (seen.has(drawing)) twice.push(`${name} = ${seen.get(drawing)}`);
      seen.set(drawing, name);
    }
    expect(twice).toEqual([]);
  });

  it('gives a moving icon something to move', () => {
    for (const name of ICON_NAMES) {
      const { move, line, solid } = ICONS[name];
      if (!move) continue;
      expect(move.line || move.solid || (move.whole && (line || solid)), name).toBeTruthy();
      expect(Boolean(move.dash), `${name}: only a line that runs has dashes`).toBe(move.as === 'run');
      // Otherwise its two-tone part would stay behind while the outline leaves.
      if (move.as === 'fly') expect(move.whole, `${name} flies as a whole`).toBe(true);
    }
  });

  it('is our own drawing: no shape of the older icon package is in it', () => {
    const folder = join(process.cwd(), 'node_modules/lucide-react/dist/esm/icons');
    /** A shape as absolute steps, so the same outline written another way is still the same. Lines alone prove nothing. */
    const shapes = (path: string): string[] =>
      pathOf(stepsOf(path))
        .split(/(?=M)/)
        .filter((shape) => (shape.match(/[LC]/g) ?? []).length >= 3 && shape.includes('C'))
        .map((shape) => shape.replace(/-?\d+(\.\d+)?/g, (n) => ` ${Number(n).toFixed(1)}`));
    const theirs = new Set<string>();
    for (const file of readdirSync(folder).filter((name) => name.endsWith('.js'))) {
      for (const [, path] of readFileSync(join(folder, file), 'utf8').matchAll(/\bd: "([^"]+)"/g)) {
        // Their arcs may run flags together ("a2 2 0 012 2"); those few are written apart here first.
        try {
          shapes(path).forEach((shape) => theirs.add(shape));
        } catch {
          // Not a path this reader knows; nothing of ours could equal it either.
        }
      }
    }
    expect(theirs.size).toBeGreaterThan(500);
    expect(ICON_NAMES.filter((name) => shapes(drawnBy(name)).some((shape) => theirs.has(shape)))).toEqual([]);
  }, 60_000);
});

describe('the words of the icons', () => {
  it('gives each word to one icon only', () => {
    const owner = new Map<string, string>();
    const claimed: string[] = [];
    // The names first: a name is always its own word, and "books" may stand beside "book".
    for (const name of ICON_NAMES) owner.set(wordsOf(name).join(' '), name);
    for (const name of ICON_NAMES) {
      for (const word of wordsFor(name)) {
        const key = wordsOf(word).join(' ');
        const other = owner.get(key);
        if (other) claimed.push(`"${word}": ${other} and ${name}`);
        else owner.set(key, name);
      }
    }
    expect(claimed).toEqual([]);
  });

  it('writes them plainly', () => {
    for (const [name, words] of Object.entries(ICON_WORDS)) {
      expect(words, name).toMatch(/^[a-z0-9][a-z0-9 ,'/-]*$/);
      expect(wordsFor(name as IconName).length, name).toBeGreaterThan(0);
    }
  });
});

describe('the list of older icons', () => {
  it('points at icons that exist, from names that exist', async () => {
    const older = (await import('lucide-react')) as unknown as Record<string, unknown>;
    expect(Object.keys(LUCIDE_TO_ICON).filter((name) => !older[name])).toEqual([]);
    expect(Object.values(LUCIDE_TO_ICON).filter((name) => !isIconName(name))).toEqual([]);
  });
});
