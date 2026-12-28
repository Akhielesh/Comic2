import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AllowanceStatus } from '../services/usageAllowance';

const account = vi.hoisted(() => ({ user: { id: 'u1' } as { id: string } | null }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: account.user }) }));
const usage = vi.hoisted(() => ({ answer: null as unknown }));
vi.mock('../services/usageAllowance', () => ({
  getLastAllowanceStatus: () => null,
  refreshAllowanceStatus: async () => usage.answer,
  subscribeAllowanceStatus: () => () => undefined
}));

import { ReadinessChecklist } from './ReadinessChecklist';

const status = (patch: Partial<AllowanceStatus> = {}): AllowanceStatus => ({
  enabled: true, governed: true, pctUsed: 10, pctLeft: 90, exhausted: false, crossed: [], resetsAt: null, friendlyUnits: null,
  usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: false, ...patch
});
const show = async () => {
  const view = render(<ReadinessChecklist />);
  await act(async () => undefined);
  return view;
};

beforeEach(() => {
  localStorage.clear();
  account.user = { id: 'u1' };
});

describe('Get set up', () => {
  it('stays away from a member who can already draw, and while that is not known', async () => {
    usage.answer = status();
    expect((await show()).container).toBeEmptyDOMElement();
    usage.answer = null; // offline
    expect((await show()).container).toBeEmptyDOMElement();
  });

  it('asks for a key only when nothing else can draw', async () => {
    usage.answer = status({ exhausted: true, pctUsed: 100, pctLeft: 0 });
    const used = await show();
    expect(screen.getByRole('button', { name: /Add key/ })).toBeInTheDocument();
    expect(screen.getByText(/^Your DreamStream usage is used up/)).toBeInTheDocument();
    used.unmount();
    usage.answer = status({ enabled: false });
    await show();
    expect(screen.getByRole('button', { name: /Add key/ })).toBeInTheDocument();
  });

  it('signed out it is one step: sign in', async () => {
    account.user = null;
    await show();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Sign in/ })).toBeInTheDocument();
  });
});
