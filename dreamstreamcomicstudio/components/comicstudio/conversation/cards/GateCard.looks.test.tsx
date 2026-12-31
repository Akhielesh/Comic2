// GateCard on looks (stylepick SC-0; docs/features/comic-studio-v4.md § Choosing a look): "Page 1 in 4 looks" is one
// sentence, the looks with their pictures (each can be swapped before Approve, at the same price) and the two buttons: the
// price is on Approve alone, and a reason and a large price come back only over the budget. The four stand in one row, two
// by two only on the narrowest phone. The reason line of small samples: every look waits for Approve, usually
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
import { hasLookArt } from '../../library/lookSources';
import { looksColumns } from './LooksInGate';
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
    expect(gateReasonCopy({ ...looksGate, action: { type: 'render_cover' } }, doc)).toBe('Nothing is spent until you approve.');
    expect(gateReasonCopy({ ...looksGate, estimateUsd: 0.84 }, doc)).toMatch(/check before spends over \$0\.50/);
    expect(gateReasonCopy(looksGate, bigPolicy({ confirm: 'always' }))).toBe('You asked me to check before every spend.');
    expect(gateReasonCopy({ ...looksGate, reason: 'no_intent' }, doc)).toMatch(/This is the price if you want it drawn/);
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
    expect(gateReasonCopy(over, doc)).toBe('Nothing is spent until you approve.');
  });
});

/**
 * How many columns a `grid-template-columns` of looksColumns makes in a box this wide (as the browser counts auto-fit).
 * The space between two tiles (gap-1.5) grows with the text, so the rule has to as well: its lengths are read in rem.
 */
const columnsAt = (rule: string, width: number, rootPx = 16): number => {
  const plain = /^repeat\((\d+), minmax\(0(?:px)?, 1fr\)\)$/.exec(rule);
  if (plain) return Number(plain[1]);
  const m = /^repeat\(auto-fit, minmax\(calc\(clamp\((.+), \(([\d.]+)rem - 100%\) \* (\d+), (.+)\)\), 1fr\)\)$/.exec(rule);
  if (!m) throw new Error(`not the looks' rule: ${rule}`);
  const len = (part: string): number => {
    const [, pct, size, unit] = /^([\d.]+)% - ([\d.]+)(px|rem)$/.exec(part)!;
    return (Number(pct) / 100) * width - Number(size) * (unit === 'rem' ? rootPx : 1);
  };
  const gap = 0.375 * rootPx;
  const least = Math.max(len(m[1]), Math.min((Number(m[2]) * rootPx - width) * Number(m[3]), len(m[4])));
  return Math.floor((width + gap) / (least + gap));
};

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
    expect(view.container.textContent).not.toContain('Nano Banana');
  });

  it('each of the four has a picture of the look, and the four on the tiles are the four in the approval', () => {
    const { looks } = show();
    const tiles = [...document.querySelectorAll<HTMLElement>('[data-gate-look]')];
    expect(tiles.map((t) => t.dataset.gateLook)).toEqual(looks.presetIds);
    for (const tile of tiles) {
      expect(hasLookArt(tile.dataset.gateLook!), tile.dataset.gateLook).toBe(true);
      expect(tile.querySelector('img'), tile.dataset.gateLook).not.toBeNull();
    }
  });

  it('an approval opened before the order of the looks changed shows and approves the four it was opened with', () => {
    const { doc } = pageDoc();
    const before = ['modern-heroic', 'dieselpunk', 'ligne-claire', 'webtoon-cel'];
    const studio = makeFakeStudio({ doc: { ...doc, gate: { ...doc.gate!, action: { type: 'render_style_options', pageId: 'pg_1', presetIds: before, quotedUsd: 0 } } } });
    render(<CardRenderer card={card} studio={studio} />);
    expect([...document.querySelectorAll<HTMLElement>('[data-gate-look]')].map((t) => t.dataset.gateLook)).toEqual(before);
    fireEvent.click(screen.getByRole('button', { name: /^Approve/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'approve_gate', gateId: 'gate_1' });
  });

  it.each([
    ['dollars', showDollarPrices, 'Approve · $0.36'],
    ['a share of the usage', showUsagePrices, /^Approve · ≈[\d.]+% of your usage$/]
  ])('the price is on Approve alone, and there is no reason line (%s)', (_name, prices, approve) => {
    prices();
    const { view } = show();
    const button = screen.getByRole('button', { name: approve });
    expect(screen.getByRole('button', { name: 'Not now' })).toBeInTheDocument();
    expect(view.container.textContent!.replace(button.textContent!, '')).not.toMatch(/[$¢%]|usage|pictures/);
    expect(view.container.textContent).not.toMatch(/until you approve|You asked me to check/);
    expect(screen.queryByText('Over budget')).toBeNull();
    expect(screen.queryByTestId('gate-usage-price')).toBeNull();
  });

  it.each([
    ['dollars', showDollarPrices, /past your \$0\.10 budget/],
    ['a share of the usage', showUsagePrices, /past the budget you set for it/]
  ])('over the budget the reason and the large price stay, with the looks (%s)', (_name, prices, reason) => {
    prices();
    const { doc } = pageDoc();
    const over = { ...doc, settings: { ...doc.settings, budgetUsd: 0.1 }, gate: { ...doc.gate!, reason: 'budget' as const } };
    const view = render(<CardRenderer card={card} studio={makeFakeStudio({ doc: over })} />);
    expect(screen.getByText('Over budget')).toBeInTheDocument();
    expect(screen.getByText(reason)).toBeInTheDocument();
    const approve = screen.getByRole('button', { name: /^Approve/ });
    expect(view.container.textContent!.replace(approve.textContent!, '')).toMatch(/≈ ?(\$\d|[\d.]+%)/);
    expect(screen.getByText('4 pictures')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'The looks' })).getAllByRole('button')).toHaveLength(4);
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

  it('stands in one row on a 390 px phone, and two by two only on a 320 px one', () => {
    show();
    const rule = screen.getByRole('list', { name: 'The looks' }).style.gridTemplateColumns;
    expect(rule).toBe(looksColumns(4));
    // The card's inside on a phone of that width (the gutters, the message's inset and the card's own padding are off it).
    expect(columnsAt(rule, 324)).toBe(4);
    expect(columnsAt(rule, 294)).toBe(4);
    expect(columnsAt(rule, 254)).toBe(2);
    // The desktop split, and a card opened wide.
    expect(columnsAt(rule, 317)).toBe(4);
    expect(columnsAt(rule, 640)).toBe(4);
    // Larger text asks for more room: two by two sooner, and at every size the row is whole or halved, never three and one.
    expect(columnsAt(rule, 324, 20)).toBe(2);
    expect(columnsAt(rule, 324, 24)).toBe(2);
    for (const root of [14, 16, 18, 20, 24, 32])
      for (let width = 230; width <= 900; width += 10) expect(columnsAt(rule, width, root), `${width} px, text ${root} px`).toBe(width < 17.5 * root ? 2 : 4);
    expect([2, 3, 5, 6].map((n) => columnsAt(looksColumns(n), 254))).toEqual([2, 3, 3, 3]);
  });

  it('with looks in the person’s own words beside the ready ones, the card names all of them instead of showing half', () => {
    const { doc, looks } = pageDoc();
    const summary = 'Page 1 in 4 looks: Noir ink, Webtoon, Ink dots and Soft wash · ≈ $0.36.';
    const directions = [
      { name: 'Ink dots', spec: 'Fine ink dots.' },
      { name: 'Soft wash', spec: 'Pale washes.' }
    ];
    const gate: Gate = { ...doc.gate!, summary, action: { type: 'render_style_options', pageId: looks.pageId, presetIds: ['noir-ink', 'webtoon-cel'], directions } };
    const studio = makeFakeStudio({ doc: { ...doc, gate } });
    render(<CardRenderer card={card} studio={studio} />);
    expect(screen.getByText(summary)).toBeInTheDocument();
    expect(screen.queryByText(/drawn 2 times/)).toBeNull();
    // A swap sends ready looks only, so it would drop the two in their words.
    expect(screen.queryByRole('list', { name: 'The looks' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Approve/ }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'approve_gate', gateId: 'gate_1' });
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
