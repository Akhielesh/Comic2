// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { GenerativeUIArtifact } from '../../../apiTypes';
import { DensityProvider } from './kit';
import { GenerativeUICard } from './GenerativeUICard';

afterEach(cleanup);
const side = (title: string, price: string) => ({ kind: 'section' as const, title, children: [{ kind: 'keyValue' as const, items: [{ label: 'Price', value: price }, { label: 'Colour', value: 'Red' }] }] });
const data: GenerativeUIArtifact = { title: 'Two bikes', root: { kind: 'stack', children: [{ kind: 'callout', text: 'Take the light one.' }, { kind: 'grid', columns: 2, children: [side('Ridge', '€900'), side('Feather', '€1,200')] }] } };

describe('GenerativeUICard', () => {
  it('gives its conclusion and the comparison in a glance', () => {
    render(<DensityProvider value="compact"><GenerativeUICard data={data} /></DensityProvider>);
    expect(screen.getByText('Take the light one.')).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Two bikes' });
    expect([...table.querySelectorAll('thead th')].map((t) => t.textContent)).toEqual(['Ridge', 'Feather']);
    expect(screen.getByRole('rowheader', { name: 'Price' }).parentElement?.textContent).toBe('Price€900€1,200');
  });

  it('dims the other columns while one is pointed at', () => {
    render(<GenerativeUICard data={data} />);
    const cell = (text: string) => screen.getByText(text).closest('td')!;
    fireEvent.pointerEnter(cell('€1,200'), { pointerType: 'mouse' });
    expect(cell('€900').className).toContain('opacity-60');
    expect(cell('€1,200').className).not.toContain('opacity-60');
  });

  it('says that a part could not be drawn, in words', () => {
    render(<GenerativeUICard data={{ root: { kind: 'stack', children: [{ kind: 'metric' } as never, { kind: 'text', text: 'Still here.' }] } }} />);
    expect(screen.getByText('This part could not be drawn.')).toBeTruthy();
    expect(screen.getByText('Still here.')).toBeTruthy();
  });
});
