// The site header's key pill: a missing key is said only when it matters (the person's usage no longer pays for drawing).

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));

import { __resetAllowanceStore, normalizeAllowanceStatus, publishAllowanceStatus } from '../services/usageAllowance';
import { TokenAvailabilityPill } from './TokenAvailabilityPill';

const publish = (raw: Record<string, unknown>) => act(() => publishAllowanceStatus(normalizeAllowanceStatus({ pctUsed: 20, pctLeft: 80, ...raw })!));

beforeEach(() => {
  window.localStorage.clear();
  __resetAllowanceStore();
});
afterEach(() => {
  cleanup();
  __resetAllowanceStore();
});

describe('TokenAvailabilityPill with no key of your own', () => {
  it('says nothing before the usage is known, while it covers drawing, and for an account with no limit', () => {
    const { container } = render(<TokenAvailabilityPill />);
    expect(container).toBeEmptyDOMElement();
    publish({});
    expect(container).toBeEmptyDOMElement();
    publish({ governed: false });
    expect(container).toBeEmptyDOMElement();
  });

  it('says so once the usage has run out or is turned off, and not when a saved key takes over', () => {
    const { container } = render(<TokenAvailabilityPill />);
    publish({ pctUsed: 100, pctLeft: 0 });
    expect(screen.getByText('No API key')).toBeInTheDocument();
    publish({ usePlatformAllowance: false });
    expect(screen.getByText('No API key')).toBeInTheDocument();
    publish({ pctUsed: 100, pctLeft: 0, byokAvailable: true });
    expect(container).toBeEmptyDOMElement();
  });
});
