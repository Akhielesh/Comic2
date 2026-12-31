import { describe, expect, it } from 'vitest';
import { readSizes, sizeFit, sizesIn, sizesOf } from './options';

describe('the size someone named', () => {
  it.each([
    ['a king mattress, medium firm', ['bed:king']],
    ['a full review of quiet fans', []],
    ['twin XL sheets', ['bed:twin xl']],
    ['phone with 256 GB', ['gb:256']],
    ['2TB drive', ['gb:2000']],
    ['65" tv', ['in:65']],
    ['a 14-inch laptop with 16GB', ['gb:16', 'in:14']],
    ['running shoes size 10', ['size:10']],
    ['3 in 1 charger', []],
    ['dishwasher under 700', []]
  ])('%s', (text, sizes) => expect(sizesIn(text)).toEqual(sizes));
  it('reads an option by its parts', () => {
    expect([sizesOf('King / Medium'), sizesOf('10 / Black'), sizesOf('Black'), sizesOf(undefined)]).toEqual([['bed:king', 'size:m'], ['size:10'], [], []]);
  });
  it('knows another size from one that is not said', () => {
    const fit = (option: string | undefined, title: string, ...want: string[]) => sizeFit({ option }, title, want);
    expect([fit('Twin', 'Acme Mattress', 'bed:king'), fit('King', 'Acme Mattress', 'bed:king'), fit(undefined, 'Acme Mattress', 'bed:king')]).toEqual(['other', 'same', 'silent']);
    expect(fit('Black', 'Acme Phone 512GB', 'gb:256')).toBe('other');
    expect(fit(undefined, 'Acme Dishwasher 23.5 inch', 'in:24')).toBe('same');
  });
  it('takes only sizes back from a saved card', () => expect(readSizes(['bed:king', 'x', 4, 'gb:<b>', 'in:65'])).toEqual(['bed:king', 'in:65']));
  it('stays quick on a long text', () => {
    const start = performance.now();
    for (const c of ['1', ' ', '"', 'a', '1 ', 'size ']) sizesIn(c.repeat(100_000));
    expect(performance.now() - start).toBeLessThan(300);
  });
});
