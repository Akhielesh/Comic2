// The plan card (docs/features/comic-studio-v4.md § One approval): one card with the pages, the price and one Approve;
// the breakdown the server posts beside it is never drawn twice; budget stops, redraws and handmade books keep GateCard.
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { splitHeldBack } from '../../../../shared/comic/pagePlanCheck';
import { emptyRender, type Card, type ComicDoc, type Gate, type Msg } from '../../../../shared/comic/doc';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices } from '../testing/fixtures';
import { COMPOSE_EVENT } from '../composerBus';
import { CardRenderer } from './CardRenderer';
import { isPlanApproval } from './PlanApprovalCard';

beforeEach(showDollarPrices);
afterEach(resetUsageStatus);

const gate = (over: Partial<Gate> = {}): Gate => ({
  id: 'gate_1', reason: 'plan_review', title: 'Draw 3 pages?', summary: '3 pages and the cover.', estimateUsd: 0.42, imageCount: 4, model: 'some/model',
  action: { type: 'render_pages', includeCover: true, pageIds: ['pg_1', 'pg_2', 'pg_3'] }, status: 'open', createdAt: 1, ...over
});
const planned = (g: Gate = gate(), over: Partial<ComicDoc> = {}): ComicDoc => {
  const doc = makeSampleDoc({ gate: g, ...over });
  return { ...doc, pages: doc.pages.map((p) => ({ ...p, render: emptyRender() })) };
};
const breakdown: Card = { type: 'breakdown', id: 'card_b', gateId: 'gate_1', view: 'plan' };
const gateCard: Card = { type: 'gate', id: 'card_g', gateId: 'gate_1' };
const message: Msg = { id: 'm', role: 'assistant', text: 'Here is the plan.', at: 1, cards: [breakdown, gateCard] };
const show = (doc: ComicDoc) => {
  const studio = makeFakeStudio({ doc });
  render(<>{message.cards!.map((c) => <CardRenderer key={c.id} card={c} message={message} studio={studio} />)}</>);
  return studio;
};

describe('the plan card', () => {
  it('shows every page with its idea, the price and one Approve, and the breakdown only once', async () => {
    const studio = show(planned());
    expect(screen.getAllByRole('region')).toHaveLength(1);
    expect(screen.getByText('Your plan: 3 pages')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Page \d, 2 panels\. / })).toHaveLength(3);
    const approve = screen.getAllByRole('button', { name: /Approve/ });
    expect(approve).toHaveLength(1);
    expect(approve[0]).toHaveTextContent('Approve and draw · $0.42');
    fireEvent.click(approve[0]);
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'approve_gate', gateId: 'gate_1' }));
    expect(studio.act).toHaveBeenCalledTimes(1);
  });

  it('Change something asks in the message box and leaves the approval waiting', () => {
    const heard = vi.fn();
    window.addEventListener(COMPOSE_EVENT, heard);
    const studio = show(planned());
    fireEvent.click(screen.getByRole('button', { name: 'Change something' }));
    window.removeEventListener(COMPOSE_EVENT, heard);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(studio.act).not.toHaveBeenCalled();
  });

  const LEFT_OUT = gate({ action: { type: 'render_pages', includeCover: true, pageIds: ['pg_1', 'pg_3'] } });

  it('marks a page left out because its words do not fit, and says it is not in the price', () => {
    const doc = planned(LEFT_OUT);
    const words = 'We have to cross the whole market before the bell, past every stall and every guard who knows my face. ';
    doc.pages = doc.pages.map((p) => (p.id === 'pg_2' ? { ...p, panels: p.panels.map((x) => ({ ...x, lines: [1, 2, 3, 4].map((i) => ({ id: `${x.id}_l${i}`, kind: 'speech' as const, text: words.repeat(3) })) })) } : p));
    expect(splitHeldBack(doc, ['pg_2']).heldBack).toHaveLength(1);
    show(doc);
    expect(screen.getByText('Too much text')).toBeInTheDocument();
    expect(screen.getByText(/1 page left out until the words fit/)).toBeInTheDocument();
    expect(screen.queryByText('Not in this price')).toBeNull();
  });

  it('a page that came after the price says so, and never that its words do not fit', () => {
    show(planned(LEFT_OUT));
    expect(screen.getByText('Not in this price')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Page 2, .* Not in this price\.$/ })).toBeInTheDocument();
    expect(screen.getByText(/1 page not in this price\. You can draw it after\./)).toBeInTheDocument();
    expect(screen.queryByText('Too much text')).toBeNull();
    expect(document.body.textContent).not.toMatch(/until the words fit/);
  });

  it('never shows a dollar to somebody on an included plan', () => {
    showUsagePrices();
    show(planned());
    expect(document.body.textContent).not.toMatch(/\$/);
    expect(screen.getByRole('button', { name: /Approve and draw/ })).toHaveTextContent('of your usage');
  });

  it('is only for a whole plan nothing was drawn from', () => {
    expect(isPlanApproval(planned(), 'gate_1')).toBe(true);
    expect(isPlanApproval(planned(gate({ reason: 'first_render' })), 'gate_1')).toBe(true);
    expect(isPlanApproval(planned(gate({ reason: 'budget' })), 'gate_1')).toBe(false);
    expect(isPlanApproval(planned(gate({ reason: 'redraw' })), 'gate_1')).toBe(false);
    expect(isPlanApproval(planned(gate({ action: { type: 'render_pages', pageIds: ['pg_2'] } })), 'gate_1')).toBe(false);
    expect(isPlanApproval(planned(gate({ action: { type: 'render_cover' } })), 'gate_1')).toBe(false);
    expect(isPlanApproval(makeSampleDoc({ gate: gate() }), 'gate_1')).toBe(false);
    expect(isPlanApproval(planned(), 'gate_older')).toBe(false);
  });

  it('says how the plan is paced; another pace is free to pick, and writing it again is its own priced button', async () => {
    const doc = planned();
    doc.format = { ...doc.format, kind: 'comic', storyShape: 'horror' };
    const studio = show(doc);
    fireEvent.keyDown(screen.getByRole('button', { name: /^Paced as Horror/ }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /^Slice of life/ }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'format', patch: { storyShape: 'slice', storyShapeBy: 'person' } }], { label: 'Pace: Slice of life' });
    expect(studio.act).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^Write the pages again this way/ })).toBeNull();
  });

  it('after another pace was picked, writing the pages again says its price and that it replaces them, and is sent once', async () => {
    const doc = planned();
    doc.format = { ...doc.format, kind: 'comic', storyShape: 'slice', storyShapeBy: 'person' };
    const studio = show({ ...doc, planInputHash: 'the plan before the pick' });
    const again = screen.getByRole('button', { name: /^Write the pages again this way · / });
    fireEvent.click(again);
    await waitFor(() => expect(studio.act).toHaveBeenCalledExactlyOnceWith({ type: 'plan_pages', replaces: true, quotedUsd: expect.any(Number), of: '' }));
  });

  it('a plan from before story shapes shows no pace', () => {
    show(planned());
    expect(screen.queryByText('Paced as')).toBeNull();
  });

  it('after Approve it keeps the pages and drops every button that could spend', () => {
    show(planned(gate({ status: 'approved' })));
    expect(screen.getByText('Approved. Drawing now.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull();
  });
});
