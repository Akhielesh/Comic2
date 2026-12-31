// @vitest-environment node
// The Library's layout rules (components/publicGallery.css), read from the stylesheet:
//  - every card's cover is one 2:3 frame: a landscape Studio Original no longer gets a 3:2 frame that lifts its title
//    150 px above its neighbours' (ux-app-library-originals-cards); its art is letterboxed inside (PublicGallery.tsx);
//  - the date sits below the title with a positive gap (it used to be pulled up into the title);
//  - "Start a comic like this" keeps its arrow on the end of its words;
//  - the search is one row at every width: the field shrinks, and below 360 px Search is the magnifier alone
//    (ux-app-library-search-wrap-320);
//  - the column keeps clear of a landscape phone's side safe areas (ux-app-safe-area-landscape), centred and capped at
//    1460 px, and with no insets it is the column it always was.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CSS = readFileSync(path.join(HERE, 'publicGallery.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Every rule for a selector, in order, with the media query it sits in ('' at the top level). */
const rules = (selector: string): Array<{ media: string; decls: Record<string, string> }> => {
  const out: Array<{ media: string; decls: Record<string, string> }> = [];
  const re = /(@media[^{]+)\{|([^{}]+)\{([^{}]*)\}|\}/g;
  const stack: string[] = [];
  for (let m = re.exec(CSS); m; m = re.exec(CSS)) {
    if (m[1]) stack.push(m[1].trim());
    else if (m[2] !== undefined) {
      const selectors = m[2].split(',').map((s) => s.trim());
      if (!selectors.includes(selector)) continue;
      const decls = Object.fromEntries(
        m[3]
          .split(';')
          .map((d) => /^\s*([\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(d))
          .filter((d): d is RegExpExecArray => !!d)
          .map((d) => [d[1], d[2].replace(/\s+/g, ' ')])
      );
      out.push({ media: stack[stack.length - 1] ?? '', decls });
    } else stack.pop();
  }
  return out;
};
const top = (selector: string) => Object.assign({}, ...rules(selector).filter((r) => r.media === '').map((r) => r.decls)) as Record<string, string>;
const inMedia = (selector: string, media: RegExp) => Object.assign({}, ...rules(selector).filter((r) => media.test(r.media)).map((r) => r.decls)) as Record<string, string>;

describe('Library cards line up', () => {
  it('every cover is the same 2:3 frame; nothing gives a landscape cover another ratio', () => {
    expect(top('.library-cover')['aspect-ratio']).toBe('2/3');
    expect(CSS).not.toMatch(/data-orientation=['"]landscape['"]\]\s*\{[^}]*aspect-ratio/);
    expect(CSS).not.toMatch(/aspect-ratio:\s*3\s*\/\s*2/);
  });

  it('the date sits below the title, never pulled up into it', () => {
    for (const rule of rules('.library-published')) expect(rule.decls['margin-top'] ?? '0', rule.media).not.toMatch(/^-/);
    expect(top('.library-published')['margin-top']).toBe('.25rem');
  });

  it('an Original’s facts are whole parts, its technique chip wraps inside itself, and the arrow stays on its words', () => {
    expect(top('.library-original-meta > span')['white-space']).toBe('nowrap');
    expect(top('.library-chip')['white-space']).toBe('normal');
    expect(top('.library-look-tail')['white-space']).toBe('nowrap');
  });

  it('a book\'s look actions are one row that wraps on a narrow card, each a 44 px target', () => {
    expect(top('.library-look-actions')).toMatchObject({ display: 'flex', 'flex-wrap': 'wrap' });
    expect(top('.library-look-action')['min-height']).toBe('44px');
  });

  it('a look action is a button that looks like one: an ink outline, no underline, a hover fill', () => {
    expect(top('.library-look-action')).toMatchObject({ border: '1px solid var(--ds-ink)', 'border-radius': 'var(--ds-radius-control)', 'text-decoration': 'none' });
    expect(top('.library-look-action:hover').background).toBe('var(--ds-hover)');
    expect(top('.library-look-actions').gap).toBe('.5rem');
  });
});

describe('the Library search at 320 px', () => {
  it('never wraps the form; the field shrinks and the submit does not', () => {
    for (const rule of rules('.library-search-form')) expect(rule.decls['flex-wrap'], rule.media || 'top level').toBeUndefined();
    expect(top('.library-search-field')['min-width']).toBe('0');
    expect(top('.library-search-form .library-search-submit')['flex-shrink']).toBe('0');
  });

  it('below 360 px Search is a 44 px magnifier: the label steps aside, the icon shows', () => {
    expect(top('.library-search-submit-icon').display).toBe('none');
    const narrow = /max-width:\s*359px/;
    expect(inMedia('.library-search-submit-icon', narrow).display).toBe('block');
    expect(inMedia('.library-search-submit-label', narrow).display).toBe('none');
    expect(inMedia('.library-search-form .library-search-submit', narrow).width).toBe('2.75rem');
    // A finger's target under touch, at every width.
    expect(inMedia('.library-search-form .library-search-submit', /pointer:\s*coarse/)['min-height']).toBe('2.75rem');
  });
});

describe('the Library column and the side safe areas', () => {
  const column = top('[data-comics-library] .library-content');
  /** The column the rule lays out in a container `w` px wide (the CSS, in numbers). */
  const layout = (w: number, insets: { left: number; right: number }) => {
    const g = Math.min(64, Math.max(20, 0.04 * w));
    const gl = Math.max(g, insets.left);
    const gr = Math.max(g, insets.right);
    const width = Math.min(1460, w - gl - gr);
    const left = Math.max(gl, (w - 1460 + gl - gr) / 2);
    return { left, right: w - left - width, width };
  };

  it('each side takes the wider of the page gutter and its own inset, capped at 1460 px', () => {
    expect(column['--library-gutter']).toBe('clamp(20px, 4vw, 64px)');
    expect(column['--library-gutter-left']).toBe('max(var(--library-gutter), var(--sa-left, 0px))');
    expect(column['--library-gutter-right']).toBe('max(var(--library-gutter), var(--sa-right, 0px))');
    expect(column.width).toBe('calc(100% - var(--library-gutter-left) - var(--library-gutter-right))');
    expect(column['max-width']).toBe('1460px');
    expect(column['margin-left']).toBe('max(var(--library-gutter-left), calc((100% - 1460px + var(--library-gutter-left) - var(--library-gutter-right)) / 2))');
    expect(column['margin-right']).toBe('auto');
    expect(CSS).not.toMatch(/2 \* clamp\(20px/);
  });

  it('a landscape iPhone (852 px, 59 px insets) keeps the column out of both bands', () => {
    expect(layout(852, { left: 59, right: 59 })).toEqual({ left: 59, right: 59, width: 734 });
  });

  it('with no insets it is the centred column it always was', () => {
    for (const w of [320, 360, 768, 1024, 1440, 1920, 2560]) {
      const g = Math.min(64, Math.max(20, 0.04 * w));
      const c = layout(w, { left: 0, right: 0 });
      expect(c.width).toBeCloseTo(Math.min(1460, w - 2 * g), 9);
      expect(c.left).toBeCloseTo(c.right, 9);
    }
  });

  it('uneven insets are each cleared', () => {
    for (const w of [568, 740, 852, 932, 1180]) {
      for (const insets of [{ left: 48, right: 0 }, { left: 0, right: 48 }, { left: 59, right: 21 }]) {
        const c = layout(w, insets);
        expect(c.left).toBeGreaterThanOrEqual(insets.left);
        expect(c.right).toBeGreaterThanOrEqual(insets.right - 1e-9);
      }
    }
  });
});

describe('the featured comic is the largest cover on the page', () => {
  /** A length of this stylesheet at a page width: px, vw, or a clamp of them. */
  const px = (value: string, width: number): number => {
    const clamp = /^clamp\((.+?), (.+?), (.+?)\)$/.exec(value);
    if (clamp) return Math.min(Math.max(px(clamp[1], width), px(clamp[2], width)), px(clamp[3], width));
    return /vw$/.test(value) ? (parseFloat(value) * width) / 100 : parseFloat(value);
  };
  /** The last declaration that applies at this width. */
  const at = (selector: string, prop: string, width: number): string | undefined =>
    rules(selector).filter(({ media }) => Array.from(media.matchAll(/\((min|max)-width: (\d+)px\)/g)).every(([, edge, limit]) => (edge === 'min' ? width >= +limit : width <= +limit))).map((rule) => rule.decls[prop]).filter(Boolean).pop();
  const columns = (value: string): number => +(/^repeat\((\d+),/.exec(value)?.[1] ?? 1);
  /** An all-2:3 grid cover's height: the column's share of the page, without the gaps (so never too small). */
  const gridCover = (width: number, perRow: number) => (Math.min(width - 2 * Math.min(Math.max(20, width * 0.04), 64), 1460) / perRow) * 1.5;

  it.each([[768], [820], [1023], [1024], [1280], [1440], [1920]])('at %i px, for every cover size', (width) => {
    const usual = px(at('.library-featured', '--featured-art', width)!, width);
    const large = px(at("[data-covers='large'] .library-featured", '--featured-art', width)!, width);
    const medium = columns(at('.library-grid', 'grid-template-columns', width)!);
    expect(usual).toBeGreaterThan(gridCover(width, medium) - 24);
    expect(large).toBeGreaterThan(gridCover(width, columns(at("[data-covers='large'] .library-grid", 'grid-template-columns', width)!)) - 40);
    expect(large).toBeGreaterThanOrEqual(usual);
  });

  it('its height is there before the picture, whatever the cover’s shape', () => {
    expect(top('.library-featured-frame')).toMatchObject({ height: 'var(--featured-art)', 'aspect-ratio': 'var(--featured-shape, 2/3)' });
  });
});

describe('a small Library fills its rows', () => {
  it('five and six comics are one row on a wide page, nine and ten two rows of five, seven rows of four on a tablet', () => {
    const wide = /min-width: 1024px/;
    const own = (count: number) => `[data-covers='medium'] .library-grid[data-count='${count}']`;
    const five = CSS.match(/\[data-covers='medium'\] \.library-grid:is\(([^)]*)\) \{ grid-template-columns: repeat\(5,/);
    expect(five?.[1].match(/\d+/g)).toEqual(['5', '9', '10']);
    expect(inMedia(own(6), wide)['grid-template-columns']).toMatch(/^repeat\(6,/);
    expect(inMedia(own(7), /max-width: 1023px/)['grid-template-columns']).toMatch(/^repeat\(4,/);
    // On a phone two to a row, as ever.
    expect(inMedia(own(7), /max-width: 639px/)['grid-template-columns']).toMatch(/^repeat\(2,/);
  });
});
