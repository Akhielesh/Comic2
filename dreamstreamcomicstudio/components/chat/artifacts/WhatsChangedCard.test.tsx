// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WhatsChangedArtifact } from '../../../apiTypes';
import { readChanges } from './data/changesModel';
import { DensityProvider } from './kit';
import { WhatsChangedCard } from './WhatsChangedCard';

afterEach(cleanup);
const data: WhatsChangedArtifact = {
  since: 'since yesterday',
  changes: [
    { kind: 'metric', title: 'Chance of rain', before: '60%', after: '20%', weight: 1, at: '2026-03-02T09:00:00Z' },
    { kind: 'event', title: 'The flight leaves later', before: '9:40', after: '10:15', weight: 3, at: '2026-03-02T07:00:00Z', source: 'The airline' },
    { kind: 'price', title: 'The hotel', deltaPercent: -12.1, weight: 2, at: '2026-03-02T08:00:00Z' },
    { kind: 'price', title: 'Fuel +4.2%', deltaPercent: 4.2, weight: 1 },
    { title: '', weight: 3 }
  ]
};
const titles = () => screen.getAllByRole('listitem').map((li) => li.querySelector('p')?.textContent);

describe('WhatsChangedCard', () => {
  it('leads with the biggest change, then the next ones, and counts the rest', () => {
    render(<DensityProvider value="compact"><WhatsChangedCard data={data} /></DensityProvider>);
    expect(screen.getByText('The flight leaves later')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('4 changes since yesterday')).toBeTruthy();
    expect(screen.getByText('1 more in the full view')).toBeTruthy();
  });

  it('does not say a figure twice when the title has it', () => {
    const [, , , fuel] = readChanges(data);
    expect([fuel.title, fuel.move]).toEqual(['Fuel +4.2%', null]);
    expect(readChanges(data)[1].move?.short).toBe('-12%');
  });

  it('shows before and after, and can be put in the order things happened', () => {
    render(<WhatsChangedCard data={data} />);
    expect(screen.getByText('9:40')).toBeTruthy();
    expect(screen.getByText('10:15')).toBeTruthy();
    expect(titles().slice(0, 2)).toEqual(['The flight leaves later', 'The hotel']);
    fireEvent.click(screen.getByRole('radio', { name: 'Newest first' }));
    expect(titles().slice(0, 3)).toEqual(['Chance of rain', 'The hotel', 'The flight leaves later']);
  });

  it('says that nothing changed, and that nobody was named', () => {
    const { unmount } = render(<WhatsChangedCard data={{ since: 'since yesterday', changes: [] }} />);
    expect(screen.getByText('Nothing changed since yesterday.')).toBeTruthy();
    unmount();
    render(<WhatsChangedCard data={{ changes: [{ title: 'One thing' }] }} />);
    expect(screen.getByText('No source was named for these changes')).toBeTruthy();
  });

  it('puts the question to look again in the message box', () => {
    const heard = vi.fn();
    window.addEventListener('dreamstream:compose', heard);
    render(<WhatsChangedCard data={data} />);
    fireEvent.click(screen.getByRole('button', { name: 'Look again' }));
    expect((heard.mock.calls[0][0] as CustomEvent<{ text: string }>).detail.text).toBe('What changed since you last looked?');
    window.removeEventListener('dreamstream:compose', heard);
  });
});
