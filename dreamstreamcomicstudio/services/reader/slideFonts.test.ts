import { afterEach, describe, expect, it } from 'vitest';
import { fontsNamed, genericOf, nearFonts } from './slideFonts';

afterEach(() => document.head.querySelectorAll('style').forEach((s) => s.remove()));

describe('typefaces a slide names', () => {
  it('are read from its parts, without the ones that stand for the theme', () => {
    expect(fontsNamed('<a:latin typeface="Calibri"/><a:latin typeface="+mn-lt"/><a:ea typeface="Yu Gothic"/><a:cs panose="0" typeface="Calibri"/><a:latin typeface="A &amp; B"/>')).toEqual(['Calibri', 'Yu Gothic', 'A & B']);
  });
  it('that nobody has end in a face of their kind', () => {
    expect(['Cambria', 'Consolas', 'Segoe UI', 'Some Old Roman', 'Fancy Mono', 'Noto Sans Serif Pro', 'Whatever'].map(genericOf)).toEqual(['serif', 'monospace', 'sans-serif', 'serif', 'monospace', 'sans-serif', 'sans-serif']);
  });
  it('whose name could end the rule it stands in are never written into one', async () => {
    const near = nearFonts();
    await near.add(['x";} body{display:none', 'a}b', '\\66 oo']);
    expect(near.rules).toBe('');
    expect(document.head.textContent).not.toContain('display:none');
    near.end();
  });
});
