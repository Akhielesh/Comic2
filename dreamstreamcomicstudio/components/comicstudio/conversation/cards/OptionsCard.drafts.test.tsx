// Never lose a draft (G20; docs/features/composer-drafts.md): an options card's own typed answer outlives the card (the
// comic left and opened again, a reload), goes once it is sent, and comes back if the studio refuses it.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Card } from '../../../../shared/comic/doc';
import { OptionsCard } from './OptionsCard';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices } from '../testing/fixtures';
import { DraftOwnerContext, __reloadComposerDraftsForTests } from '../../../../services/composerDrafts';

type OptionsCardData = Extract<Card, { type: 'options' }>;
const card: OptionsCardData = {
  type: 'options',
  id: 'q_name',
  question: 'What should the cat be called?',
  choices: [
    { id: 'c1', label: 'Midnight' },
    { id: 'c2', label: 'Biscuit' }
  ],
  allowCustom: true
};
const answerBox = () => screen.getByRole('textbox', { name: 'Your own answer' }) as HTMLInputElement;
const openBox = () => fireEvent.click(screen.getByRole('button', { name: 'Something else' }));
const show = (studio = makeFakeStudio({ doc: makeSampleDoc() })) =>
  render(
    <DraftOwnerContext.Provider value="acct-card">
      <OptionsCard card={card} studio={studio} />
    </DraftOwnerContext.Provider>
  );

beforeEach(showDollarPrices);
afterEach(resetUsageStatus);

describe('an options card’s own answer', () => {
  it('comes back when the comic opens again and after a reload', () => {
    const first = show();
    openBox();
    fireEvent.change(answerBox(), { target: { value: 'Captain Whiskers' } });
    first.unmount();
    const second = show();
    expect(answerBox().value).toBe('Captain Whiskers');
    second.unmount();
    __reloadComposerDraftsForTests();
    show();
    expect(answerBox().value).toBe('Captain Whiskers');
  });

  it('goes when it is sent, and comes back if the studio refuses it', async () => {
    let answer: (v: unknown) => void = () => undefined;
    const studio = makeFakeStudio({ doc: makeSampleDoc(), send: vi.fn(() => new Promise((r) => (answer = r))) as never });
    const view = show(studio);
    openBox();
    fireEvent.change(answerBox(), { target: { value: 'Captain Whiskers' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send answer' }));
    expect(studio.send).toHaveBeenCalledWith('Captain Whiskers', { card: { id: 'q_name', custom: 'Captain Whiskers' } });
    view.unmount(); // the person left the comic while it was on its way
    await act(async () => answer('refused'));
    show(studio);
    expect(answerBox().value).toBe('Captain Whiskers');
  });
});
