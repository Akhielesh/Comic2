// "Draft it for me" states what planning uses (docs/features/cost-optimization.md § Planning states its cost): the
// line under the help line, priced for the typed idea, in the person's words. Synthetic ideas only.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { formatUsd } from '../../shared/comic/models';
import { planUsd } from '../../shared/comic/priceBook';
import { normalizeAllowanceStatus, publishAllowanceStatus } from '../../services/usageAllowance';
import { ComicIdeaForm } from './ComicCreationWorkspace';
import { HOME_START_HELP } from './home/homeModel';
import { resetUsageStatus, showUsagePrices } from './conversation/testing/fixtures';

const noop = () => undefined;
const form = (idea: string) => (
  <ComicIdeaForm name="" idea={idea} pending={false} error={null} onName={noop} onIdea={noop} onStart={noop} onDraft={noop} onStartBlank={noop} onClassic={noop} onLibrary={noop} />
);
const field = () => screen.getByLabelText('Your comic idea or script');
const start = () => screen.getByRole('button', { name: /Draft it for me/ });

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
});
afterEach(() => {
  resetUsageStatus();
  vi.unstubAllGlobals();
});

describe('Draft it for me: planning states its cost', () => {
  it('says nothing about cost while the idea is empty', () => {
    render(form(''));
    expect(field()).toHaveAccessibleDescription(HOME_START_HELP);
    expect(screen.queryByText(/^Planning/)).toBeNull();
  });

  it('governed: what planning this idea uses as a share of the usage, never dollars', () => {
    showUsagePrices(1);
    const { container } = render(form('An 8 page comic about a lighthouse keeper and a vanished ship.'));
    expect(start()).toHaveAccessibleDescription(/^Planning 8 pages uses (?:about|less than) [\d.]+% of your usage\.$/);
    expect(field()).toHaveAccessibleDescription(new RegExp(`^${HOME_START_HELP.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} Planning 8 pages uses`));
    expect(container.textContent).not.toMatch(/\$|¢/);
  });

  it('a governed person whose share is not known yet still never sees dollars', () => {
    const { container } = render(form('A lighthouse keeper and a vanished ship.'));
    expect(start()).toHaveAccessibleDescription('Planning 6 pages uses a little of your usage.');
    expect(container.textContent).not.toMatch(/\$/);
  });

  it('own key (the platform allowance off, a key on file): a price, without the platform markup', () => {
    publishAllowanceStatus(normalizeAllowanceStatus({ enabled: true, governed: true, pctUsed: 10, pctLeft: 90, usePlatformAllowance: false, byokAvailable: true })!);
    render(form('A lighthouse keeper and a vanished ship.'));
    expect(start()).toHaveAccessibleDescription(`Planning 6 pages uses about ${formatUsd(planUsd(6, true))}.`);
  });

  it('the line is ink, not a colour, beside the button that spends', () => {
    showUsagePrices(1);
    render(form('A lighthouse keeper and a vanished ship.'));
    const line = document.getElementById(start().getAttribute('aria-describedby')!)!;
    expect(line.className).toContain('comic-idea-cost');
  });
});
