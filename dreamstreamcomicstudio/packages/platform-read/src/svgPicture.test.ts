// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { READ_CAPS } from './caps.js';
import { drawingWords, rebuildSvg, repeatsIn } from './svgPicture.js';
import { xmlTree } from './xml.js';

const svg = (inner: string, more = ''): string => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10"${more}>${inner}</svg>`;
const repeats = (inner: string): number => repeatsIn(xmlTree(svg(inner)));
/** Every step stands for two of the one before. */
const doubled = (steps: number, link = 'href'): string =>
  `<defs><path id="a0" d="M0 0h1v1z"/>${Array.from({ length: steps }, (_, i) => `<g id="a${i + 1}"><use ${link}="#a${i}"/><use ${link}="#a${i}" x="1"/></g>`).join('')}</defs><use ${link}="#a${steps}"/>`;
const bytes = (words: string): Uint8Array => new TextEncoder().encode(words);
const read = (words: string): string => drawingWords(bytes(words), READ_CAPS);

describe('how often a drawing draws the same thing again', () => {
  it('counts what stands for something else, and what stands inside that', () => {
    expect(repeats('<path d="M0 0h1"/>'.repeat(500))).toBe(0);
    expect(repeats('<defs><path id="p" d="M0 0h1"/></defs>' + '<use href="#p"/>'.repeat(100))).toBe(100);
    expect(repeats(doubled(5))).toBeLessThan(2_000);
    expect(repeats(doubled(14))).toBeGreaterThan(300_000);
    expect(repeats(doubled(200, 'xlink:href'))).toBeGreaterThan(300_000);
    expect(repeats(doubled(3_000))).toBeGreaterThan(300_000);
  });
  it('is not held up by one that leads to itself, or to nothing', () => {
    expect(repeats('<g id="a"><use href="#b"/></g><g id="b"><use href="#a"/><use href="#gone"/></g>')).toBeLessThan(20);
  });
  it('counts masks, patterns and the signs along a line, wherever they are asked for', () => {
    const many = '<path d="M0 0h1"/>'.repeat(100);
    expect(repeats(`<mask id="m">${many}</mask>${'<rect mask="url(#m)" width="1" height="1"/>'.repeat(1_000)}`)).toBeGreaterThan(300_000);
    expect(repeats(`<mask id="m">${many}</mask>${'<rect style="mask: url(\'#m\')" width="1" height="1"/>'.repeat(1_000)}`)).toBeGreaterThan(300_000);
    expect(repeats(`<style>.x{mask:url(#m)}</style><mask id="m">${many}</mask>${'<rect class="y x" width="1" height="1"/>'.repeat(1_000)}`)).toBeGreaterThan(300_000);
    expect(repeats(`<style>.x{mask:url(#m)}</style><mask id="m">${many}</mask><rect class="x"/>${'<rect class="y" width="1" height="1"/>'.repeat(1_000)}`)).toBeLessThan(5_000);
    expect(repeats(`<marker id="k">${many}</marker><polyline marker-mid="url(#k)" points="${'1,2 '.repeat(2_000)}"/>`)).toBeGreaterThan(300_000);
    expect(repeats(`<marker id="k"><path d="M0 0"/></marker><polyline marker-end="url(#k)" points="${'1,2 '.repeat(2_000)}"/>`)).toBeLessThan(300_000);
    const steps = Array.from({ length: 30 }, (_, i) => `<pattern id="p${i + 1}" width="2" height="2">${`<rect fill="url(#p${i})" width="1" height="1"/>`.repeat(2)}</pattern>`).join('');
    expect(repeats(`<pattern id="p0"><rect/></pattern>${steps}<rect fill="url(#p30)"/>`)).toBeGreaterThan(300_000);
  });
  it('looks into a drawing that stands inside it', () => {
    const inner = `data:image/svg+xml;base64,${btoa(svg(doubled(16)))}`;
    expect(repeats(`<image href="${inner}"/>`)).toBeGreaterThan(300_000);
    expect(repeats(`<image href="data:image/svg+xml,${encodeURIComponent(svg(doubled(16)))}"/>`)).toBeGreaterThan(300_000);
    expect(repeats('<image href="data:image/png;base64,AAAA"/>'.repeat(50))).toBe(0);
  });
  it('leaves such a drawing out of a page, a book or a slide', () => {
    expect(rebuildSvg(xmlTree(svg(doubled(4))))).not.toBeNull();
    expect(rebuildSvg(xmlTree(svg(doubled(20))))).toBeNull();
  });
});

describe('a drawing as it is shown', () => {
  it('is what is written in it, styles and all', () => {
    const own = svg('<style>.a{fill:red}</style><path class="a" d="M0 0h1v1z"/><text>5 &lt; 6 &amp; 7</text>');
    expect(read(own)).toBe(own);
    expect(read(`<?xml version="1.0" encoding="UTF-8"?>\n<!-- Made by hand -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n${own}\n`)).toBe(`${own}\n`);
  });
  it('has the short names it gave to long ones written out', () => {
    const own = '<!DOCTYPE svg PUBLIC "x" "y" [\n\t<!ENTITY ns_svg "http://www.w3.org/2000/svg">\n\t<!ENTITY who \'He said "a" > b\'>\n<!-- ]> -->]>\n<svg xmlns="&ns_svg;" id="&who;"><path d="M0 0"/><desc>&amp; &gone;</desc></svg>';
    expect(read(own)).toBe('<svg xmlns="http://www.w3.org/2000/svg" id="He said &quot;a&quot; &gt; b"><path d="M0 0"/><desc>&amp; &gone;</desc></svg>');
  });
  it('is not opened when it would grow, or repeats itself without end', () => {
    const codeOf = (words: string): string => {
      try {
        read(words);
        return 'read';
      } catch (error) {
        return (error as { code: string }).code;
      }
    };
    expect(codeOf(`<!DOCTYPE svg [<!ENTITY a "<use href='#p'/><use href='#p'/>">]>${svg('<path id="p" d="M0 0"/>&a;')}`)).toBe('unsafe');
    expect(codeOf(`<!DOCTYPE svg [<!ENTITY a "&#60;use href='#p'/>">]>${svg('&a;')}`)).toBe('unsafe');
    expect(codeOf(`<!DOCTYPE svg [<!ENTITY % more SYSTEM "x"> %more;]>${svg('<path d="M0 0"/>')}`)).toBe('unsafe');
    expect(codeOf(`<!DOCTYPE svg [<!ENTITY a "${'x'.repeat(100_000)}">]>${svg(`<desc>${'&a;'.repeat(100_000)}</desc>`)}`)).toBe('too-large');
    expect(codeOf(svg(doubled(22)))).toBe('too-large');
    expect(codeOf('<svg xmlns="http://www.w3.org/2000/svg"><path>')).toBe('damaged');
    expect(codeOf('<!DOCTYPE svg [')).toBe('damaged');
  });
});
