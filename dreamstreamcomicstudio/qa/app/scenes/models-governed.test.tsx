// ux-app-models-dollars-governed: the governed Models scene shows no $ or cents on any tab or in any dialog, offline.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const reads = vi.hoisted(() => ({ catalog: vi.fn(), speed: vi.fn(), showcase: vi.fn(), usage: vi.fn(), allowance: vi.fn() }));
vi.mock('../../../services/modelCatalog', async (original) => ({ ...await original<object>(), fetchModelCatalog: reads.catalog }));
vi.mock('../../../services/modelSpeed', async (original) => ({ ...await original<object>(), fetchModelSpeedReport: reads.speed }));
vi.mock('../../../services/modelShowcase', async (original) => ({ ...await original<object>(), fetchModelShowcase: reads.showcase }));
vi.mock('../../../services/modelUsageTrends', async (original) => ({ ...await original<object>(), fetchModelUsageMonthly: reads.usage }));
vi.mock('../../../services/usageAllowance', async (original) => ({ ...await original<object>(), refreshAllowanceStatus: reads.allowance, fetchAllowanceStatus: reads.allowance }));

import scene from './models-governed';
import adminScene from './models';

afterEach(() => { cleanup(); vi.clearAllMocks(); });

/** Dollars, cents or the currency code: what a governed person must never read. */
const MONEY = /\$|¢|\bUSD\b/;
const page = () => document.body.textContent ?? '';

describe('Models app QA scene, included usage', () => {
  it('image cards: relative to the Standard model with a share of usage; no provider cost, no $', () => {
    render(<scene.Scene />);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('article')).toHaveLength(5);
    expect(within(screen.getByRole('article', { name: 'Nano Banana 2.1' })).getByText('Baseline for comparison')).toBeTruthy();
    expect(within(screen.getByRole('article', { name: 'Nano Banana Pro' })).getByText('about 1.5× Nano Banana 2.1')).toBeTruthy();
    expect(screen.getAllByText(/of your usage per image$/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/provider cost/i)).toBeNull();
    expect(page()).not.toMatch(MONEY);
    fireEvent.change(screen.getByRole('combobox', { name: 'Image price resolution' }), { target: { value: '2K' } });
    expect(page()).not.toMatch(MONEY);
    for (const request of Object.values(reads)) expect(request).not.toHaveBeenCalled();
  });

  it('the image comparison and inspection dialogs carry no $', () => {
    render(<scene.Scene />);
    const boxes = screen.getAllByRole('checkbox');
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Compare outputs' }));
    expect(screen.getByRole('dialog', { name: 'Compare image outputs' })).toBeTruthy();
    expect(page()).not.toMatch(MONEY);
  });

  it('language models, a model’s detail and the three-way comparison carry no $', async () => {
    render(<scene.Scene />);
    fireEvent.click(screen.getByRole('tab', { name: 'Language models' }));
    const table = within(screen.getByRole('table'));
    expect(screen.getByText(/per 1M tokens, compared with /)).toBeTruthy();
    expect(table.getAllByText('Free').length).toBeGreaterThan(0);
    expect(table.getAllByText('Not reported').length).toBeGreaterThan(0);
    expect(page()).not.toMatch(MONEY);
    fireEvent.click(table.getByRole('button', { name: 'Details for QA OpenAI model' }));
    expect(screen.getByRole('dialog', { name: 'QA OpenAI model' })).toBeTruthy();
    expect(page()).not.toMatch(MONEY);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    for (const name of ['QA OpenAI model', 'QA Anthropic model', 'QA Qwen model']) fireEvent.click(table.getByLabelText(new RegExp(`Compare ${name} via`)));
    fireEvent.click(screen.getByRole('button', { name: 'Compare 3 models' }));
    expect(screen.getByRole('dialog', { name: 'Compare language models' })).toBeTruthy();
    expect(page()).not.toMatch(MONEY);
    for (const request of Object.values(reads)) expect(request).not.toHaveBeenCalled();
  });

  it('the admin scene of the same fixtures still reads in dollars (the two views differ only by the usage status)', () => {
    render(<adminScene.Scene />);
    expect(page()).toMatch(/\$0\.0\d/);
    expect(screen.getAllByText('Your provider cost').length).toBeGreaterThan(0);
  });
});
