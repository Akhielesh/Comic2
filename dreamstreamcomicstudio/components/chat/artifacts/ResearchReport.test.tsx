// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ResearchReportArtifact } from '../../../apiTypes';
import { coversWords, minutesToRead, plainWords, readReport, reportText } from './data/reportModel';
import { DensityProvider } from './kit';
import { ResearchReport } from './ResearchReport';

afterEach(cleanup);
const older: ResearchReportArtifact = { topic: 'ferries', depth: 'standard', questions: ['What do they cost?', 'When do they run?'], sourceCount: 2, readCount: 1, sources: [{ title: 'Fares', url: 'https://a.example/fares' }, { title: 'Times', url: 'https://b.example/times' }] };
const full: ResearchReportArtifact = {
  ...older,
  sources: [{ ...older.sources[0], read: true }, { ...older.sources[1], read: false }],
  findings: [{ question: 'What do they cost?', sources: [1, 2] }, { question: 'When do they run?', sources: [] }, { question: 'Who runs them?', sources: [], unasked: true }],
  answer: 'Take the **morning** boat [1]. It costs 14 crowns [1][2]. Children pay half.',
  sections: [{ heading: 'Price', text: 'It costs 14 crowns [1].', cites: [1] }, { heading: 'Weather', text: 'Storms stop it.', cites: [9] }]
};

describe('what a report says about itself', () => {
  it('reads its answer without marks and Markdown', () => {
    expect(plainWords('Take the **morning** boat [1]. See [the page](https://x.example) [2, 3].\n- One')).toBe('Take the morning boat. See the page.\nOne');
    expect(readReport(full).say).toBe('Take the morning boat. It costs 14 crowns.');
    expect(coversWords(readReport(full))).toBe('Covers price and weather.');
  });

  it('counts minutes in words, or in characters where there are no spaces', () => {
    expect([minutesToRead('word '.repeat(660)), minutesToRead('短'.repeat(900)), minutesToRead('')]).toEqual([3, 2, 1]);
  });

  it('knows which part each source stands under and ignores a number no source has', () => {
    const r = readReport(full);
    expect(r.sources.map((s) => s.citedIn)).toEqual([[0], []]);
    expect(r.sections[1].cites).toEqual([]);
    expect(reportText(r)).toContain('2. [Times](https://b.example/times)');
  });

  it('does not claim an answer an older card never held', () => {
    expect(readReport(older).say).toBe('2 pages found on this, 1 read in full. The answer itself is in the words of the chat.');
    expect(coversWords(readReport(older))).toBe('What do they cost? When do they run?');
    expect(readReport({ ...older, sourceCount: 0, readCount: 0, sources: [] }).say).toBe('No pages were found on this, so there is no answer to give.');
  });
});

describe('ResearchReport', () => {
  it('gives the answer, what it covers and what it stands on in a glance', () => {
    render(<DensityProvider value="compact"><ResearchReport data={full} /></DensityProvider>);
    expect(screen.getByRole('heading', { name: 'Ferries' })).toBeTruthy();
    expect(screen.getByText('Take the morning boat. It costs 14 crowns.')).toBeTruthy();
    expect(screen.getByText('2 sources, 1 read in full')).toBeTruthy();
    expect(screen.getByText('1 min read')).toBeTruthy();
  });

  it('opens a part where it stands', () => {
    render(<ResearchReport data={full} />);
    const parts = screen.getByRole('region', { name: 'Parts' });
    const price = within(parts).getByRole('button', { name: /^Price/ });
    expect(price.textContent).toContain('1 source');
    fireEvent.click(price);
    expect(price.getAttribute('aria-expanded')).toBe('true');
    expect(within(parts).getByText(/It costs 14 crowns/)).toBeTruthy();
  });

  it('tells a question nothing was found for from one that was never searched', () => {
    render(<ResearchReport data={full} />);
    const asked = screen.getByRole('region', { name: 'What was asked' });
    expect(within(asked).getByText('No pages found')).toBeTruthy();
    expect(within(asked).getByText('Could not be searched, so it was not checked')).toBeTruthy();
    expect(within(asked).getByText('2 pages, 1 read in full')).toBeTruthy();
  });

  it('shows which parts rest on a source', () => {
    render(<ResearchReport data={full} />);
    const parts = screen.getByRole('region', { name: 'Parts' });
    fireEvent.focus(screen.getByRole('link', { name: 'Fares' }));
    expect(within(parts).getByRole('button', { name: /^Weather/ }).parentElement?.className).toContain('opacity-60');
    expect(within(parts).getByRole('button', { name: /^Price/ }).parentElement?.className).not.toContain('opacity-60');
  });
});
