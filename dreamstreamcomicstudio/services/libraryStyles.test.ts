// @vitest-environment node
// The styles the Library may name (services/libraryStyles.ts): the app's own list and nothing a row made up.
import { describe, expect, it } from 'vitest';
import { originalLook } from '../components/comicstudio/library/originalLooks';
import { ORIGINAL_SLUGS, PUBLISHABLE_ORIGINAL_KEYS } from '../shared/comic/originals';
import { READ_PAGE_MAX } from '../shared/comic/reading';
import { STYLE_PRESETS } from '../shared/comic/stylePresets';
import { knownStyle, ORIGINAL_STYLE_NAMES, pageCountOf, PICKER_STYLE_NAMES, STYLE_NAME_MAX, styleNameOf } from './libraryStyles';

describe('the styles the Library knows', () => {
  it('are the picker’s looks and the Originals’ techniques, to the letter', () => {
    expect([...PICKER_STYLE_NAMES].sort()).toEqual(STYLE_PRESETS.map((preset) => preset.name).sort());
    const techniques = PUBLISHABLE_ORIGINAL_KEYS.map((key) => originalLook(ORIGINAL_SLUGS[key])?.label).filter((label): label is string => !!label);
    expect(techniques).toHaveLength(PUBLISHABLE_ORIGINAL_KEYS.length);
    expect([...ORIGINAL_STYLE_NAMES].sort()).toEqual([...new Set(techniques)].sort());
  });

  it('match ignoring case and spacing, and answer in the app’s own spelling', () => {
    for (const name of ['Ligne claire', 'LIGNE CLAIRE', '  ligne   claire ', 'ligneclaire', 'Ligne\u00a0claire']) expect(knownStyle(name), name).toBe('Ligne claire');
    expect(knownStyle('ink wash (SUMI-E)')).toBe('Ink wash (sumi-e)');
  });

  it('never know a name somebody typed', () => {
    for (const name of ['Ligne clair', 'My cousin’s crayons', '', '   ', 'Manga!', 'x'.repeat(500), 7, null, undefined, {}, ['Manga']]) expect(knownStyle(name)).toBeUndefined();
  });
});

describe('a row’s own words', () => {
  it('a typed style name is one short line of words, or it is left out', () => {
    expect(styleNameOf('Crayon on  old maps')).toBe('Crayon on old maps');
    expect(styleNameOf('手描き水彩')).toBe('手描き水彩');
    expect(styleNameOf('manga')).toBe('Manga');
    for (const odd of ['', '  ', 'x'.repeat(STYLE_NAME_MAX + 1), 'see https://a.test', 'www.a.test', 'shop.example', 'a@b', '<b>ink</b>', '{"a":1}', '!!!', 4, null, undefined, { name: 'Manga' }]) {
      expect(styleNameOf(odd), JSON.stringify(odd)).toBeUndefined();
    }
  });

  it('a page count is a whole number a reader could open', () => {
    expect(pageCountOf(1)).toBe(1);
    expect(pageCountOf(READ_PAGE_MAX)).toBe(READ_PAGE_MAX);
    for (const odd of [0, -3, 2.5, READ_PAGE_MAX + 1, NaN, Infinity, '12', null, undefined, [12], true]) expect(pageCountOf(odd)).toBeUndefined();
  });
});
