import { describe, expect, it } from 'vitest';
import { inFormats, labelsAsOffice, namesFit, pieFits, stackedNames } from './slidesCharts';

const pie = () => ({ series: [{ type: 'pie', center: ['38%', '55%'] as [string, string], radius: '82%' }] });
const beside = { left: 310, right: 395, top: 190, bottom: 290, tall: true };

describe('a pie in its box', () => {
  it('is left alone where it fits', () => {
    expect(pieFits(pie(), 900, 480, null)).toBeNull();
  });
  it('is moved in from the edge', () => {
    const fits = pieFits(pie(), 403, 480, null)!;
    const r = fits.radius('82%') as number;
    expect(r).toBeCloseTo(403 * 0.41);
    expect(fits.center[0] - r).toBeCloseTo(4);
  });
  it('does not lie under its list of names', () => {
    const fits = pieFits(pie(), 403, 480, beside)!;
    const r = fits.radius('82%') as number;
    expect(fits.center[0] + r).toBeLessThanOrEqual(306.1);
    expect(fits.center[0] - r).toBeGreaterThanOrEqual(3.9);
  });
  it('stands above names in a row at the foot', () => {
    const fits = pieFits(pie(), 480, 300, { left: 100, right: 380, top: 260, bottom: 285, tall: false })!;
    expect(fits.center[1] + (fits.radius('82%') as number)).toBeLessThanOrEqual(256.1);
  });
  it('keeps the hole of a ring in proportion', () => {
    const [inner, outer] = pieFits({ series: [{ type: 'pie', center: ['39%', '54%'], radius: ['44%', '87%'] }] }, 403, 480, beside)!.radius(['44%', '87%']) as [number, number];
    expect(inner / outer).toBeCloseTo(44 / 87);
  });
  it('is not looked at among bars', () => {
    expect(pieFits({ series: [{ type: 'bar' }, { type: 'pie' }] }, 300, 300, null)).toBeNull();
  });
});

describe('what a chart writes', () => {
  it('is put into the formats of the file, in every label and axis', () => {
    const own = { series: [{ type: 'bar', label: { formatter: () => '26.10000000000' }, data: [1] }], yAxis: [{ axisLabel: { formatter: (v: number) => v.toFixed(12) } }] };
    const out = inFormats(own, ['General"%"', '"$"#,##0']) as unknown as typeof own;
    expect(out.series[0].label.formatter()).toBe('26.1%');
    expect(out.yAxis[0].axisLabel.formatter(1500)).toBe('$1,500');
    expect(inFormats(own, [])).toBeNull();
  });
  it('stands at the end of a bar, whichever way the bar goes', () => {
    const bars = (lying: boolean) => ({ yAxis: [{ type: lying ? 'category' : 'value' }], series: [{ type: 'bar', label: { show: true, position: 'top' }, data: [1, { value: -2, label: { show: true, position: 'insideTop' } }] }] });
    expect(labelsAsOffice(bars(false), [])?.[0].label?.position).toBe('outside');
    expect(labelsAsOffice(bars(true), [])?.[0].data?.[1]).toMatchObject({ label: { position: 'insideRight' } });
  });
  it('stands in a ring and outside a pie', () => {
    const round = (radius: string | [string, string]) => labelsAsOffice({ series: [{ type: 'pie', radius, label: { show: true, position: 'outside' } }] }, ['0.0%'])?.[0];
    expect(round(['50%', '90%'])).toMatchObject({ label: { position: 'inside' }, percentPrecision: 1 });
    expect(round('90%')?.label).toBeUndefined();
  });
});

describe('names under a chart', () => {
  const wide = (text: string): number => text.length * 10;
  it('are left alone where they fit', () => {
    expect(namesFit(['Jan', 'Feb'], 60, wide)).toBeNull();
  });
  it('are broken between words, else set at a slant', () => {
    expect(namesFit(['Jan 2026', 'Feb 2026'], 60, wide)).toMatchObject({ overflow: 'break' });
    expect(namesFit(['Archaeology', 'Botany'], 60, wide)).toMatchObject({ rotate: 45, interval: 0 });
  });
});

describe('the list of names beside a stack', () => {
  const stack = [{ type: 'bar', name: 'Yes', stack: 'a' }, { type: 'bar', name: 'No', stack: 'a' }];
  it('goes the way the stack does', () => {
    expect(stackedNames(stack, false, true)).toEqual(['No', 'Yes']);
    expect(stackedNames(stack, true, true)).toEqual(['Yes', 'No']);
    expect(stackedNames(stack, false, false)).toEqual(['Yes', 'No']);
    expect(stackedNames([{ type: 'bar', name: 'Yes' }, { type: 'bar', name: 'No' }], false, true)).toBeNull();
  });
});
