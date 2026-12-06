// ag-plan (kids-talk, owner decision): on DreamStream's allowance approvals cannot be turned off, and (KID-4) neither
// can a young creator's on any plan. Settings never offers "Never ask" there, and a comic that still stores it reads as "Ask for big spends only",
// the rule the server judges spends by (shared/comic/doc.ts confirmPolicyFor). An own key keeps all three choices.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { confirmPolicyFor, type ComicDoc } from '../../shared/comic/doc';
import { DEFAULT_CAPS } from '../../shared/comic/capabilities';
import { SettingsPanel } from './ComicStudio';
import { makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices } from './conversation/testing/fixtures';

afterEach(() => {
  cleanup();
  resetUsageStatus();
});

const docWith = (confirm: ComicDoc['settings']['confirm']): ComicDoc => {
  const doc = makeSampleDoc();
  return { ...doc, settings: { ...doc.settings, confirm } };
};

const radios = () => within(screen.getByRole('radiogroup', { name: 'Confirm spending' })).getAllByRole('radio');

describe('Settings · Before spending', () => {
  it('governed: no "Never ask", a stored "never" reads as big spends, and a note says why', () => {
    showUsagePrices(1);
    const patch = vi.fn();
    render(<SettingsPanel doc={docWith('never')} patch={patch} caps={{ ...DEFAULT_CAPS, usage: { governed: true, pctLeft: 80, exhausted: false, pctPerStandardPage: 1 } }} />);
    expect(radios().map((r) => r.getAttribute('data-confirm-option'))).toEqual(['always', 'big']);
    expect(screen.queryByText('Never ask')).toBeNull();
    expect(screen.getByRole('radio', { name: /Ask for big spends only/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('never-ask-unavailable').textContent).toMatch(/always asks before big steps/);
    // The checked row is already the effective one: pressing it patches nothing.
    fireEvent.click(screen.getByRole('radio', { name: /Ask for big spends only/ }));
    expect(patch).not.toHaveBeenCalled();
  });

  it('an own key keeps all three, "Never ask" included, and no note', () => {
    showDollarPrices();
    const patch = vi.fn();
    render(<SettingsPanel doc={docWith('never')} patch={patch} byok caps={{ ...DEFAULT_CAPS, byok: true }} />);
    expect(radios().map((r) => r.getAttribute('data-confirm-option'))).toEqual(['always', 'big', 'never']);
    expect(screen.getByRole('radio', { name: /Never ask/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByTestId('never-ask-unavailable')).toBeNull();
  });

  it('a young creator on an own key: no "Never ask" either (the server refuses it), a stored "never" reads as big spends', () => {
    showDollarPrices();
    const patch = vi.fn();
    render(<SettingsPanel doc={docWith('never')} patch={patch} byok caps={{ ...DEFAULT_CAPS, byok: true, youngCreator: true }} />);
    expect(radios().map((r) => r.getAttribute('data-confirm-option'))).toEqual(['always', 'big']);
    expect(screen.getByRole('radio', { name: /Ask for big spends only/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('never-ask-unavailable').textContent).toMatch(/^For a young creator Comic Studio always asks before big steps/);
  });

  it('confirmPolicyFor is the one rule both sides read', () => {
    expect(confirmPolicyFor({ confirm: 'never' }, true)).toBe('big');
    expect(confirmPolicyFor({ confirm: 'never' }, false)).toBe('never');
    expect(confirmPolicyFor({ confirm: 'always' }, true)).toBe('always');
    expect(confirmPolicyFor({ confirm: 'big' }, true)).toBe('big');
  });
});
