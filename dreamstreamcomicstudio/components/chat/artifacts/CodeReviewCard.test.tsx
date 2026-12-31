// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { CodeReviewArtifact } from '../../../apiTypes';
import { CodeReviewCard } from './CodeReviewCard';
import { byFile, changePage, readFindings, reviewText, targetWords, tellReview } from './data/reviewModel';
import { DensityProvider } from './kit';

afterEach(cleanup);
const review: CodeReviewArtifact = {
  target: 'https://github.com/acme/shop/pull/12',
  verdict: 'request-changes',
  findings: [
    { severity: 'minor', title: 'A name says too little', file: 'b.ts' },
    { severity: 'critical', title: 'The price is rounded twice', file: 'a.ts', line: 7, suggestion: 'return round(price)' },
    { severity: 'odd' as never, title: 'Something else' }
  ],
  stats: { files: 2, additions: 1200, deletions: 3 }
};

describe('CodeReviewCard', () => {
  it('says whether it may go in and how much there is to do', () => {
    expect(tellReview(review, readFindings(review))).toBe('Not ready yet: 1 thing that must be fixed and 2 small things.');
    expect(tellReview({ verdict: 'approve', findings: [] }, [])).toBe('Ready to go in. Nothing was found that needs a change.');
    const nit = { verdict: 'approve-with-nits' as const, findings: [{ severity: 'nit' as const, title: 'x' }] };
    expect(tellReview(nit, readFindings(nit))).toBe('Ready to go in, with 1 small thing.');
  });

  it('puts the heaviest first, by file too, and names a pull request in words', () => {
    const findings = readFindings(review);
    expect(findings.map((f) => f.severity)).toEqual(['critical', 'minor', 'nit']);
    expect(byFile(findings).map((g) => g.file)).toEqual(['a.ts', 'b.ts', 'Not in one file']);
    expect(targetWords(review.target!)).toBe('acme/shop, pull request 12');
    expect([changePage(review.target), changePage('https://example.com/x')]).toEqual(['https://github.com/acme/shop/pull/12/files', null]);
    expect(reviewText(review, findings)).toContain('- The price is rounded twice (a.ts:7)');
  });

  it('gives the first thing to do in a glance', () => {
    render(<DensityProvider value="compact"><CodeReviewCard data={review} /></DensityProvider>);
    expect(screen.getByText(/The price is rounded twice/)).toBeTruthy();
    expect(screen.queryByText(/A name says too little/)).toBeNull();
    expect(screen.getByText('2 files, 1,200 lines added, 3 removed')).toBeTruthy();
  });

  it('ticks off what is dealt with, opens a suggested change, and sorts by file', () => {
    render(<CodeReviewCard data={review} />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Dealt with: The price is rounded twice' }));
    expect(screen.getByText('1 of 3 dealt with. The bar shows what is left.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Suggested change' }));
    expect(screen.getByText('return round(price)')).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'By file' }));
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toContain('Not in one file');
  });
});
