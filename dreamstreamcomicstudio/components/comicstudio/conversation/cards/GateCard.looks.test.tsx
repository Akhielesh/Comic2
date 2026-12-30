// GateCard on looks (stylepick SC-0; docs/features/comic-studio-v4.md § Choosing a look): "Page 1 in 4 looks" names the
// looks with their pictures and lets each be swapped before Approve, at the same price. Its reason line: every look waits for Approve, usually
// as a small 'policy' gate under the spend threshold. That gate says looks are drawn only after Approve, never "the
// up-to-date price" (a re-quote's words) and never a price word, for dollar and usage readers alike. Over the
// threshold, and under "check before every spend", the setting is named as before.

import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Gate } from '../../../../shared/comic/doc';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices } from '../testing/fixtures';
import { CardRenderer } from './CardRenderer';
import { gateReasonCopy } from './GateCard';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities';
import { pageLooksOf } from '../../../../shared/comic/pageLooks';
import { STYLE_PRESETS, getStylePreset } from '../../../../shared/comic/stylePresets';
import { costFormat } from '../cost';

beforeEach(showDollarPrices);
afterEach(resetUsageStatus);

const LOOKS_LINE = 'Nothing is drawn or spent until you approve.';

const looksGate: Gate = {
  id: 'gate_1',
  action: { type: 'render_style_options', count: 3 },
  title: 'Draw 3 looks picked for your story?',
  summary: '3 looks picked for your story on Nano Banana 2.1 (1K) · ≈ $0.12.',
  estimateUsd: 0.12,
  imageCount: 3,
  model: 'Nano Banana 2.1',
  createdAt: 1,
  status: 'open',
  reason: 'policy'
};

const bigPolicy = (settings: Partial<ReturnType<typeof makeSampleDoc>['settings']> = {}) =>
  makeSampleDoc({ settings: { ...makeSampleDoc().settings, confirm: 'big', bigSpendUsd: 0.5, ...settings } });

describe('GateCard reason line for looks', () => {
  it('a small policy gate for looks says they are drawn only after Approve (no price words)', () => {
    const doc = bigPolicy();
    expect(gateReasonCopy(looksGate, doc)).toBe(LOOKS_LINE);
    expect(gateReasonCopy({ ...looksGate, estimateUsd: 0.5 }, doc)).toBe(LOOKS_LINE);
    expect(LOOKS_LINE).not.toMatch(/\$|price|cost|usage/i);
  });

  it('other small policy gates keep the re-quote line; big gates and "always" name the setting', () => {
    const doc = bigPolicy();
    expect(gateReasonCopy({ ...looksGate, action: { type: 'render_cover' } }, doc)).toBe('Here’s the up-to-date price first — nothing is spent until you approve.');
    expect(gateReasonCopy({ ...looksGate, estimateUsd: 0.84 }, doc)).toMatch(/check before spends over \$0\.50/);
    expect(gateReasonCopy(looksGate, bigPolicy({ confirm: 'always' }))).toBe('You asked me to check before every spend.');
    expect(gateReasonCopy({ ...looksGate, reason: 'no_intent' }, doc)).toMatch(/didn’t ask me to draw/);
  });

  it('renders the looks line on the live card, for a governed reader too', () => {
    const card = { type: 'gate' as const, id: 'card_g', gateId: 'gate_1' };
    const { unmount } = render(<CardRenderer card={card} studio={makeFakeStudio({ doc: { ...bigPolicy(), gate: looksGate } })} />);
    expect(screen.getByText(LOOKS_LINE)).toBeInTheDocument();
    unmount();
    showUsagePrices();
    render(<CardRenderer card={card} studio={makeFakeStudio({ doc: { ...bigPolicy(), gate: looksGate } })} />);
    expect(screen.getByText(LOOKS_LINE)).toBeInTheDocument();
  });
});

// ag-plan: a governed person's comic stored on "never ask" asks like "big spends only" (confirmPolicyFor), so its gate
// over the threshold names the setting they see in Settings, not the re-quote line.
describe('GateCard reason line under a governed stored "never"', () => {
  it('a gate over the threshold reads as the bigger-spends check, with no dollars', () => {
    const doc = bigPolicy({ confirm: 'never' });
    const shares = costFormat({ governed: true, pctPerUsd: 10 });
    const over = { ...looksGate, action: { type: 'render_cover' as const }, estimateUsd: 0.84 };
    expect(gateReasonCopy(over, doc, shares)).toBe('You asked me to check before bigger spends.');
    // An own key's "never ask" is the person's own choice: no threshold words (it gated for another reason).
    expect(gateReasonCopy(over, doc)).toBe('Here’s the up-to-date price first — nothing is spent until you approve.');
  });
});

describe('the approval of page 1 in four looks', () => {
  const card = { type: 'gate' as const, id: 'card_g', gateId: 'gate_1' };
  const pageDoc = () => {
    const doc = bigPolicy();
    doc.pages = doc.pages.map((p) => ({ ...p, render: { status: 'none', history: [] } }));
    doc.style = { status: 'empty', refs: [], options: [] };
    const looks = pageLooksOf(doc)!;
    const gate: Gate = { ...looksGate, action: { ...looks, quotedUsd: 0 }, title: 'Page 1 in 4 looks', summary: 'Page 1 in 4 looks: A, B, C and D · ≈ $0.36.', estimateUsd: 0.36, imageCount: 4 };
    return { doc: { ...doc, gate }, looks };
  };
  const show = (extra: Parameters<typeof makeFakeStudio>[0] = {}) => {
    const { doc, looks } = pageDoc();
    const studio = makeFakeStudio({ doc, ...extra });
    const view = render(<CardRenderer card={card} studio={studio} />);
    return { studio, looks, view };
  };
  const nameOf = (id: string) => getStylePreset(id)!.name;

  it('shows each look by name, says what the one they use becomes, and no model name', () => {
    const { looks, view } = show();
    const list = screen.getByRole('list', { name: 'The looks' });
    expect(within(list).getAllByRole('button')).toHaveLength(4);
    for (const id of looks.presetIds) expect(within(list).getByRole('button', { name: `${nameOf(id)} Swap` })).toBeInTheDocument();
    expect(screen.getByText("Page 1 drawn 4 times, once in each look. The one you use becomes page 1, so it isn't paid again.")).toBeInTheDocument();
    expect(view.container.textContent).toContain('4 pictures');
    expect(view.container.textContent).not.toContain('Nano Banana');
  });

  it('Approve as it stands is the plain approval', () => {
    const { studio } = show();
    fireEvent.click(screen.getByRole('button', { name: /^Approve/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'approve_gate', gateId: 'gate_1' });
  });

  it('a swap spends nothing by itself; Approve then draws the looks on the card at the price on the card', () => {
    const { studio, looks } = show();
    const [first] = looks.presetIds;
    fireEvent.click(document.querySelector(`[data-gate-look="${first}"]`)!);
    const picker = screen.getByRole('dialog', { name: `Instead of ${nameOf(first)}` });
    // None of the looks already on the card is offered twice.
    const offered = within(picker).getAllByRole('radio');
    expect(offered).toHaveLength(STYLE_PRESETS.length - 4);
    const into = STYLE_PRESETS.find((p) => !looks.presetIds.includes(p.id))!;
    fireEvent.click(within(picker).getByRole('radio', { name: into.name }));
    expect(studio.act).not.toHaveBeenCalled();
    expect(within(screen.getByRole('list', { name: 'The looks' })).getByText(into.name)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Approve/ }));
    expect(studio.act).toHaveBeenCalledTimes(1);
    expect(studio.act).toHaveBeenCalledWith({ type: 'render_style_options', pageId: 'pg_1', presetIds: [into.id, ...looks.presetIds.slice(1)], quotedUsd: 0.36 });
  });

  it('a young creator reads about drawing, a share of usage never reads dollars', () => {
    showUsagePrices();
    const { view } = show({ caps: { ...DEFAULT_CAPS, youngCreator: true } });
    expect(view.container.textContent).toContain("so it isn't drawn again.");
    expect(view.container.textContent).not.toMatch(/[$¢]|\bpaid\b/);
  });

  it('looks thought of for the story (no names yet), or a page that is gone, keep the plain card', () => {
    const { doc } = pageDoc();
    for (const action of [{ type: 'render_style_options' as const, count: 3 }, { ...doc.gate!.action, pageId: 'pg_gone' } as Gate['action']]) {
      const studio = makeFakeStudio({ doc: { ...doc, gate: { ...doc.gate!, action } } });
      const view = render(<CardRenderer card={card} studio={studio} />);
      expect(screen.queryByRole('list', { name: 'The looks' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /^Approve/ }));
      expect(studio.act).toHaveBeenCalledWith({ type: 'approve_gate', gateId: 'gate_1' });
      view.unmount();
    }
  });
});
