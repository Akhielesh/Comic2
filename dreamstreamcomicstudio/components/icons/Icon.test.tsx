import type { LucideIcon } from 'lucide-react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import * as Kit from '../chat/artifacts/kit/DomainIcons';
import { boundsOf } from './draw';
import { Icon, iconComponent, PinIcon } from './Icon';
import { ICON_NAMES, ICONS, type IconName } from './registry';
import { iconSvg, inPin, layersOf, pinSvg, strokeFor } from './svg';

describe('<Icon>', () => {
  it('is decoration unless it is given words', () => {
    expect(html(<Icon name="train" />)).toContain('aria-hidden="true"');
    const named = html(<Icon name="train" title="Train" />);
    expect(named).toContain('role="img"');
    expect(named).toContain('aria-label="Train"');
    expect(named).toContain('<title>Train</title>');
    expect(named).not.toContain('aria-hidden');
    expect(html(<Icon name="train" aria-label="Train" />)).toMatch(/role="img".*aria-label="Train"/);
  });

  it('takes the colour of the text, a size, and a class that can win over the size', () => {
    const drawn = html(<Icon name="hotel" size={16} className="h-5 w-5 text-ds-muted" />);
    expect(drawn).toContain('stroke="currentColor"');
    expect(drawn).toContain('width="16" height="16"');
    expect(drawn).toContain('class="h-5 w-5 text-ds-muted"');
    // No inline size: a class could not win over one.
    expect(drawn).toContain('style="flex-shrink:0"');
  });

  it('keeps one line, thinner only when it is drawn large', () => {
    expect([12, 16, 20, 24, '1em', undefined].map(strokeFor)).toEqual([1.75, 1.75, 1.75, 1.75, 1.75, 1.75]);
    expect([32, '40px', 48].map(strokeFor)).toEqual([1.5, 1.5, 1.25]);
    expect(html(<Icon name="hotel" strokeWidth={2} />)).toContain('stroke-width="2"');
  });

  it('draws every icon, plain, toned and crossed out', () => {
    for (const name of ICON_NAMES) {
      for (const props of [{}, { tone: true }, { off: true }, { motion: 'working' as const }]) {
        const drawn = html(<Icon name={name} {...props} />);
        expect(drawn, name).toMatch(/ d="M/);
        expect(drawn, name).not.toMatch(/NaN|undefined|Infinity/);
      }
    }
  }, 30_000);

  it('renders nothing for a name it does not know', () => {
    expect(html(<Icon name={'nothing-like-it' as IconName} />)).toBe('');
    expect(html(<Icon name={null as unknown as IconName} />)).toBe('');
  });

  it('moves only when asked', () => {
    expect(html(<Icon name="rain" />)).not.toContain('icon-move');
    expect(html(<Icon name="rain" motion="working" />)).toMatch(/data-icon-motion="working".*class="icon-move icon-fall"/);
    expect(html(<Icon name="rain" motion="hover" />)).toContain('data-icon-motion="hover"');
    // An icon with nothing to move, and one that is crossed out, stay still.
    expect(html(<Icon name="hotel" motion="working" />)).not.toContain('data-icon-motion');
    expect(html(<Icon name="rain" off motion="working" />)).not.toContain('icon-move');
  });

  it('has one animation for each kind of motion, and none under reduced motion', () => {
    const css = readFileSync(join(process.cwd(), 'components/icons/icons.css'), 'utf8');
    const kinds = new Set(ICON_NAMES.map((name) => ICONS[name].move?.as).filter(Boolean));
    for (const kind of kinds) expect(css, kind).toContain(`.icon-${kind} {`);
    for (const [, used] of css.matchAll(/--icon-move: (icon-[a-z]+)/g)) expect(css).toContain(`@keyframes ${used} {`);
    // Every rule that starts an animation sits inside a "no preference" block.
    const outside = css.replace(/@media \(prefers-reduced-motion: no-preference\)[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
    expect(outside).not.toMatch(/animation:/);
  });

  it('stands where an older icon component stood', () => {
    const icons: Record<string, LucideIcon> = { stay: iconComponent('hotel') };
    const Stay = icons.stay;
    expect(html(<Stay className="h-4 w-4" />)).toContain('data-icon="hotel"');
    expect(iconComponent('hotel')).toBe(iconComponent('hotel'));
  });
});

describe('crossed out', () => {
  it('leaves room round the slash and adds it once', () => {
    const plain = layersOf('pets');
    const off = layersOf('pets', true);
    expect(off?.line).not.toBe(plain?.line);
    expect(layersOf('pets', true)).toBe(off);
    const { x0, y0, x1, y1 } = boundsOf(off?.line ?? '');
    expect(Math.min(x0, y0)).toBeGreaterThan(1.9);
    expect(Math.max(x1, y1)).toBeLessThan(22.1);
  });
});

describe('icons as text', () => {
  it('writes an SVG that stands on its own', () => {
    const svg = iconSvg('egg', { size: 20, tone: true, title: 'No gluten & "safe"' });
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="20" height="20"/);
    expect(svg).toContain('aria-label="No gluten &amp; &quot;safe&quot;"');
    expect(svg).toContain('fill-opacity');
    expect(iconSvg('nothing-like-it' as IconName)).toBe('');
  });

  it('puts any icon inside a pin, clear of its edge', () => {
    for (const name of ICON_NAMES) {
      const inside = inPin(name);
      const { x0, y0, x1, y1 } = boundsOf(`${inside?.line}${inside?.solid}`);
      expect(x0, name).toBeGreaterThan(8);
      expect(x1, name).toBeLessThan(24);
      expect(y0, name).toBeGreaterThan(8);
      expect(y1, name).toBeLessThan(24);
    }
    expect(pinSvg('hotel', { size: 32, color: 'var(--ds-hue-1-solid)' })).toMatch(/width="26" height="32".*fill:var\(--ds-hue-1-solid\)/);
    expect(html(<PinIcon name="hotel" title="Hotel" />)).toContain('aria-label="Hotel"');
  });

  it('cannot be broken out of by a colour from outside', () => {
    expect(pinSvg('hotel', { color: '"><script>' })).not.toContain('<script>');
  });
});

describe('the names the chat kit used before', () => {
  it('still draws every one of them', () => {
    const components = Object.entries(Kit).filter(([name]) => /^Icon[A-Z]/.test(name)) as Array<[string, React.FC<Kit.IconProps>]>;
    expect(components.length).toBe(82);
    for (const [name, Drawn] of components) {
      const drawn = html(<Drawn size={18} className="x" />);
      expect(drawn, name).toMatch(/width="18".*role="img".*aria-label="[^"]+"/);
    }
    expect(Kit.DOMAIN_ICONS).toHaveLength(82);
    expect(Kit.DOMAIN_ICONS.every((icon) => components.some(([, Drawn]) => Drawn === icon.Icon))).toBe(true);
  });
});
