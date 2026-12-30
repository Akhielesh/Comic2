import { describe, expect, it } from 'vitest';
import { CHIP_CAPS, chipPolicy, isBlockingCard } from './chipPolicy.js';
import type { Card, Gate, NextStep, WorkPlan } from './doc.js';

const chips = ['a', 'b', 'c', 'd', 'e', 'f'];
const gate = (status: Gate['status']): Gate => ({
  id: 'g1',
  action: { type: 'render_pages' } as Gate['action'],
  title: 'Draw',
  summary: '',
  estimateUsd: 0.1,
  imageCount: 1,
  model: 'm',
  createdAt: 1,
  status,
  reason: 'policy'
});
const plan = (status: WorkPlan['status']): WorkPlan => ({ id: 'wp1', kind: 'run', status, steps: [], createdAt: 1 });

describe('chipPolicy', () => {
  it('caps chips by voice, order kept', () => {
    expect(CHIP_CAPS).toEqual({ young: 2, simple: 2, balanced: 3, detailed: 4 });
    expect(chipPolicy(chips, { voice: 'young' })).toEqual(['a', 'b']);
    expect(chipPolicy(chips, { voice: 'simple' })).toEqual(['a', 'b']);
    expect(chipPolicy(chips, { voice: 'balanced' })).toEqual(['a', 'b', 'c']);
    expect(chipPolicy(chips, { voice: 'detailed' })).toEqual(['a', 'b', 'c', 'd']);
    expect(chipPolicy([], { voice: 'detailed' })).toEqual([]);
  });

  it('no chips under an open question', () => {
    const open: Card = { type: 'options', id: 'c1', question: 'Which?', choices: [{ id: 'o1', label: 'A' }] };
    expect(chipPolicy(chips, { voice: 'balanced', cards: [open] })).toEqual([]);
    expect(chipPolicy(chips, { voice: 'balanced', cards: [{ ...open, answered: ['o1'] }] })).toEqual(['a', 'b', 'c']);
  });

  it('beside the Approve of new pages only the way back to the plan they replaced (and Update the plan) shows', () => {
    const card: Card = { type: 'gate', id: 'c2', gateId: 'g1' };
    const back: NextStep = { label: 'Bring back the 12-page plan', action: { type: 'restore_plan', id: 'kp_1' }, usd: 0 };
    const update: NextStep = { label: 'Update the plan', action: { type: 'plan_pages', replaces: true, quotedUsd: 0.05, of: 'kp_1' }, usd: 0.05 };
    const steps: NextStep[] = [update, back, { label: 'Approve & draw all', action: { type: 'render_pages', quotedUsd: 1 }, usd: 1 }, { label: 'Plan the pages', action: { type: 'plan_pages' }, usd: 0.05 }, { label: 'Read it', client: { type: 'open_reader' } }];
    for (const voice of ['young', 'simple', 'balanced', 'detailed'] as const) expect(chipPolicy(steps, { voice, cards: [card], doc: { gate: gate('open') } })).toEqual([update, back]);
  });

  it('nothing else is offered while "Write the pages again" waits; once they were written again it blocks nothing', () => {
    const ask: Card = { type: 'notice', id: 'n1', tone: 'info', text: 'This writes all 12 pages again.', fixes: [{ label: 'Write the pages again', free: false, action: { type: 'plan_pages', replaces: true, quotedUsd: 0.2, of: '' } }] };
    expect(isBlockingCard(ask, { gate: null })).toBe(true);
    expect(chipPolicy(chips, { voice: 'balanced', cards: [ask], doc: { gate: null } })).toEqual([]);
    const kept = { id: 'kp_1', at: 5, pageCount: 12, castAdded: [], pages: [] };
    expect(isBlockingCard(ask, { gate: null, keptPlan: kept })).toBe(false);
    expect(chipPolicy(chips, { voice: 'balanced', cards: [ask], doc: { gate: null, keptPlan: kept } })).toHaveLength(3);
    // Any other notice is news, never a question.
    expect(isBlockingCard({ ...ask, fixes: [{ label: 'Take Bo out', free: true, action: { type: 'patch', ops: [] } }] }, { gate: null })).toBe(false);
  });

  it('no chips under an open Approve; a closed gate blocks nothing', () => {
    const card: Card = { type: 'gate', id: 'c2', gateId: 'g1' };
    expect(chipPolicy(chips, { voice: 'balanced', cards: [card], doc: { gate: gate('open') } })).toEqual([]);
    expect(chipPolicy(chips, { voice: 'balanced', cards: [card], doc: { gate: gate('approved') } })).toHaveLength(3);
    expect(chipPolicy(chips, { voice: 'balanced', cards: [card], doc: { gate: null } })).toHaveLength(3);
  });

  it('no chips under a plan of work waiting for its Approve', () => {
    const card: Card = { type: 'work_plan', id: 'c3', planId: 'wp1', kind: 'run', steps: [] };
    expect(chipPolicy(chips, { voice: 'detailed', cards: [card], doc: { gate: null, workPlan: plan('proposed') } })).toEqual([]);
    expect(chipPolicy(chips, { voice: 'detailed', cards: [card], doc: { gate: null, workPlan: plan('running') } })).toHaveLength(4);
    expect(chipPolicy(chips, { voice: 'detailed', cards: [{ ...card, closed: 'replaced' }], doc: { gate: null, workPlan: plan('proposed') } })).toHaveLength(4);
  });

  it('draft offers and conflicts block until answered', () => {
    expect(isBlockingCard({ type: 'draft_offer', id: 'd', idea: 'x' }, null)).toBe(true);
    expect(isBlockingCard({ type: 'draft_offer', id: 'd', idea: 'x', answer: 'not_now' }, null)).toBe(false);
    const conflict = { type: 'conflict', id: 'k', items: [{ resolved: undefined }] } as unknown as Card;
    expect(isBlockingCard(conflict, null)).toBe(true);
    expect(isBlockingCard({ type: 'recap', id: 'r' }, null)).toBe(false);
    expect(isBlockingCard(null, null)).toBe(false);
  });
});
