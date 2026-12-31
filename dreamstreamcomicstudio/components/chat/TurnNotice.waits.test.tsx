// @vitest-environment jsdom
// Two cards with a way forward of their own: a limit that ends by itself, and a picture no free model can see.
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../usage/useUsageAllowance', () => ({ useUsageAllowance: () => null }));

import { FailureNotice } from './TurnNotice';
import { classifyChatFailure } from '../../services/chatErrors';

const failed = (status: number, code: string, details?: unknown) => classifyChatFailure(Object.assign(new Error('Words from the server.'), { status, code, details }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('many requests in a short time', () => {
  it('counts down, and Retry works the moment it is over', () => {
    const onRetry = vi.fn();
    render(<FailureNotice failure={failed(429, 'RATE_LIMITED', { scope: 'text', retryAfterMs: 20_000 })} onRetry={onRetry} onAction={vi.fn()} canUseAuto />);
    const retry = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Retry' });
    expect(screen.getByText(/You can go on in 20 seconds\./)).toBeTruthy();
    expect(retry().disabled).toBe(true);
    // Another model would meet the same limit, so none is offered.
    expect(screen.getAllByRole('button')).toHaveLength(1);
    act(() => { vi.advanceTimersByTime(8_000); });
    expect(screen.getByText(/You can go on in 12 seconds\./)).toBeTruthy();
    act(() => { vi.advanceTimersByTime(12_000); });
    expect(screen.getByText(/You can go on now\./)).toBeTruthy();
    fireEvent.click(retry());
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('opened again later, the wait is over', () => {
    const failure = { ...failed(429, 'RATE_LIMITED', { scope: 'text', retryAfterMs: 20_000 }), retryAt: Date.now() - 1 };
    render(<FailureNotice failure={failure} onRetry={vi.fn()} />);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Retry' }).disabled).toBe(false);
  });
});

it('a picture no free model can see: one tap lets a paid model take this message', () => {
  const onAction = vi.fn();
  render(<FailureNotice failure={failed(400, 'NO_FREE_VISION_MODEL')} onRetry={vi.fn()} onAction={onAction} />);
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Allow a paid model for this message', 'Choose a model']);
  fireEvent.click(screen.getByRole('button', { name: 'Allow a paid model for this message' }));
  expect(onAction).toHaveBeenCalledWith('allow-paid');
});

it('DreamStream’s own key turned down is never told as the person’s', () => {
  render(<FailureNotice failure={failed(502, 'PROVIDER_KEY_REJECTED')} onRetry={vi.fn()} onAction={vi.fn()} canUseAuto />);
  expect(screen.getByText('The AI service refused this')).toBeTruthy();
  expect(screen.getByRole('status').textContent).not.toMatch(/\bkey\b/i);
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Retry with Auto', 'Choose a model', 'Retry']);
});
