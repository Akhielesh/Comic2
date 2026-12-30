import { describe, expect, it } from 'vitest';
import { CHIP_CAPS, chipPolicy, isBlockingCard } from './chipPolicy.js';
import type { Card, Gate, WorkPlan } from './doc.js';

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
  it('one main step and one quiet other in every voice, order kept', () => {
    expect(CHIP_CAPS).toEqual({ young: 2, simple: 2, balanced: 2, detailed: 2 });
    expect(chipPolicy(chips, { voice: 'young' })).toEqual(['a', 'b']);
    expect(chipPolicy(chips, { voice: 'simple' })).toEqual(['a', 'b']);
    expect(chipPolicy(chips, { voice: 'balanced' })).toEqual(['a', 'b']);
    expect(chipPolicy(chips, { voice: 'detailed' })).toEqual(['a', 'b']);
    expect(chipPolicy([], { voice: 'detailed' })).toEqual([]);
  });

  it('no chips under an open question', () => {
    const open: Card = { type: 'options', id: 'c1', question: 'Which?', choices: [{ id: 'o1', label: 'A' }] };
    expect(chipPolicy(chips, { voice: 'balanced', cards: [open] })).toEqual([]);
    expect(chipPolicy(chips, { voice: 'balanced', cards: [{ ...open, answered: ['o1'] }] })).toEqual(['a', 'b']);
  });

  it('no chips under an open Approve; a closed gate blocks nothing', () => {
    const card: Card = { type: 'gate', id: 'c2', gateId: 'g1' };
    expect(chipPolicy(chips, { voice: 'balanced', cards: [card], doc: { gate: gate('open') } })).toEqual([]);
    expect(chipPolicy(chips, { voice: 'balanced', cards: [card], doc: { gate: gate('approved') } })).toHaveLength(2);
    expect(chipPolicy(chips, { voice: 'balanced', cards: [card], doc: { gate: null } })).toHaveLength(2);
  });

  it('no chips under a plan of work waiting for its Approve', () => {
    const card: Card = { type: 'work_plan', id: 'c3', planId: 'wp1', kind: 'run', steps: [] };
    expect(chipPolicy(chips, { voice: 'detailed', cards: [card], doc: { gate: null, workPlan: plan('proposed') } })).toEqual([]);
    expect(chipPolicy(chips, { voice: 'detailed', cards: [card], doc: { gate: null, workPlan: plan('running') } })).toHaveLength(2);
    expect(chipPolicy(chips, { voice: 'detailed', cards: [{ ...card, closed: 'replaced' }], doc: { gate: null, workPlan: plan('proposed') } })).toHaveLength(2);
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
