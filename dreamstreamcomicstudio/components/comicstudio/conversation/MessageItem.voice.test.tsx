// The reply in the creator's voice (docs/features/simple-creation.md): the shown sentences and More (a 44 px row on a
// phone, inline on wider screens), a draft still streaming folded the way the server will fold it, and the next-step
// chips: none under an open question, never more than the voice's cap.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Card, Msg, NextStep } from '../../../shared/comic/doc';
import type { StudioCaps } from '../../../shared/comic/capabilities';
import { fullReplyText, HEARD_LEADS, shapeReply } from '../../../shared/comic/voice';
import { DENSITY } from '../../chat/studioDesign';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { AssistantMessage, foldReply } from './MessageItem';
import { RecapCard } from './cards/RecapCard';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices } from './testing/fixtures';

beforeEach(() => {
  showDollarPrices();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
});

const PHONE = formFactorFor({ w: 390, h: 844, coarse: true });
const DESKTOP = formFactorFor({ w: 1440, h: 900, coarse: false });
const SIMPLE_ON = { simple: true } as Partial<StudioCaps> as StudioCaps;

const LONG =
  'Got it — Mia’s cape is red now. Page 2 is planned: the chase, then the rescue. I kept the night palette soft, with one warm lamp on the pier. The cat gets a panel of its own. The last panel is quiet, so the ending has room.';
const STEPS: NextStep[] = ['Draw page 2', 'Darker red', 'Add a sidekick', 'Change the look', 'Read it'].map((label) => ({ label, say: label }));

const reply = (extra: Partial<Msg> = {}): Msg => {
  const shaped = shapeReply(LONG, 2);
  return { id: 'a1', role: 'assistant', text: shaped.text, more: shaped.more, at: 1, ...extra };
};

const at = (ff: ReturnType<typeof formFactorFor>, el: React.ReactElement) => render(<FormFactorProvider value={ff}>{el}</FormFactorProvider>);

describe('foldReply', () => {
  it('a committed reply keeps its own split; a reply without one stays whole', () => {
    expect(foldReply('One. Two.', 'Three.', { shown: 1 })).toEqual({ text: 'One. Two.', more: 'Three.' });
    expect(foldReply('One. Two. Three. Four.', undefined, { shown: 1 })).toEqual({ text: 'One. Two. Three. Four.', more: '' });
  });

  it('a draft still streaming folds after the voice’s sentences, the way the server will (nothing lost)', () => {
    const folded = foldReply(LONG, undefined, { streaming: true, shown: 2 });
    expect(folded.text).toBe('Got it — Mia’s cape is red now. Page 2 is planned: the chase, then the rescue.');
    expect(fullReplyText(folded)).toBe(LONG);
  });

  it('the read-back of dictated words never counts toward the shown sentences, whichever lead the voice reads', () => {
    // Every lead the studio's heard lines use (server/src/comic/voice/lines): young, simple, balanced and detailed.
    for (const lead of HEARD_LEADS) {
      const heard = `${lead} “make the cape red”.\n\n`;
      const folded = foldReply(`${heard}${LONG}`, undefined, { streaming: true, shown: 2 });
      expect(folded.text.startsWith(heard), lead).toBe(true);
      expect(folded.text.slice(heard.length), lead).toBe('Got it — Mia’s cape is red now. Page 2 is planned: the chase, then the rescue.');
    }
    // A reply the model opens with "You said:" in its own words is not a read-back: it counts.
    expect(foldReply(`You said: make it red. ${LONG}`, undefined, { streaming: true, shown: 2 }).text).toBe('You said: make it red. Got it — Mia’s cape is red now.');
  });

  it('a side answer’s "Source:" line stays shown under the folded words, never behind More', () => {
    const answer = 'Giraffes are the tallest land animals. They can be over five metres tall. Their necks have seven bones, just like ours. They eat leaves from the tops of trees that no other animal can reach, and they sleep standing up.';
    const folded = foldReply(`${answer}\n\nSource: https://example.org/giraffe`, undefined, { streaming: true, shown: 2 });
    expect(folded.text).toBe('Giraffes are the tallest land animals. They can be over five metres tall.\n\nSource: https://example.org/giraffe');
    expect(folded.more).toBe('Their necks have seven bones, just like ours. They eat leaves from the tops of trees that no other animal can reach, and they sleep standing up.');
  });

  it('a question to the person, a price or a failure never waits behind More', () => {
    expect(foldReply('Done. Page 2 is planned. The cat gets a panel. Want it darker?', undefined, { streaming: true, shown: 1 }).more).toBe('');
    expect(foldReply('Done. The cover costs about $0.07.', undefined, { streaming: true, shown: 1 }).more).toBe('');
  });
});

describe('More', () => {
  it('on a phone: a full-width 44 px row that swaps for the rest of the reply', () => {
    at(PHONE, <AssistantMessage msg={reply()} studio={makeFakeStudio()} />);
    expect(screen.queryByText(/The cat gets a panel of its own/)).toBeNull();
    const more = screen.getByRole('button', { name: 'More' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    for (const cls of DENSITY.touch.split(/\s+/)) expect(more.className).toContain(cls);
    expect(more.className).toContain('w-full');
    fireEvent.click(more);
    expect(screen.getByText(/The cat gets a panel of its own/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
    // The button is gone, so focus moves to the words it opened (never dropped back to the top of the page).
    const words = document.querySelector('[data-reply-more]') as HTMLElement;
    expect(words).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).toBe(words);
  });

  it('on a desktop: inline, with More / Less that names what it opens', () => {
    at(DESKTOP, <AssistantMessage msg={reply()} studio={makeFakeStudio()} />);
    const more = screen.getByRole('button', { name: 'More' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(/The cat gets a panel of its own/)).toBeNull();
    fireEvent.click(more);
    const less = screen.getByRole('button', { name: 'Less' });
    expect(less).toHaveAttribute('aria-expanded', 'true');
    const region = document.getElementById(less.getAttribute('aria-controls')!)!;
    expect(region).not.toBeNull();
    expect(within(region).getByText(/The cat gets a panel of its own/)).toBeInTheDocument();
    // The shown sentences stay where they were; More only adds the rest under them.
    expect(screen.getByText(/Mia’s cape is red now/)).toBeInTheDocument();
  });

  it('a short reply has no More', () => {
    at(DESKTOP, <AssistantMessage msg={{ id: 'a1', role: 'assistant', text: 'Done — the cape is red.', at: 1 }} studio={makeFakeStudio()} />);
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });
});

describe('next-step chips', () => {
  const chips = () => within(screen.getByRole('group', { name: 'Next steps' })).getAllByRole('button');

  it('one main step and one quiet other: balanced shows two', () => {
    at(DESKTOP, <AssistantMessage msg={reply({ nextSteps: STEPS })} studio={makeFakeStudio({ caps: SIMPLE_ON })} showSuggestions />);
    expect(chips()).toHaveLength(2);
    // The first is the main one, the other is quiet; neither has a colour of its own.
    expect(chips().map((c) => c.dataset.step)).toEqual(['main', 'quiet']);
    for (const c of chips()) expect(c.className).not.toMatch(/accent|success|warning/);
  });

  it('capped by the voice: a comic set to Simple shows two', () => {
    const doc = makeSampleDoc({ settings: { ...makeSampleDoc().settings, voice: 'simple' } });
    at(DESKTOP, <AssistantMessage msg={reply({ nextSteps: STEPS })} studio={makeFakeStudio({ doc, caps: SIMPLE_ON })} showSuggestions />);
    expect(chips()).toHaveLength(2);
  });

  it('capped by the voice: Detailed shows two as well', () => {
    const doc = makeSampleDoc({ settings: { ...makeSampleDoc().settings, voice: 'detailed' } });
    at(DESKTOP, <AssistantMessage msg={reply({ nextSteps: STEPS })} studio={makeFakeStudio({ doc, caps: SIMPLE_ON })} showSuggestions />);
    expect(chips()).toHaveLength(2);
  });

  it('none under an open question: its options are the next step', () => {
    const question: Card = { type: 'options', id: 'q1', question: 'Which red?', choices: [{ id: 'c1', label: 'Bright red' }, { id: 'c2', label: 'Dark red' }] };
    at(DESKTOP, <AssistantMessage msg={reply({ cards: [question], nextSteps: STEPS })} studio={makeFakeStudio({ caps: SIMPLE_ON })} showSuggestions />);
    expect(screen.getByRole('button', { name: /Bright red/ })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Next steps' })).toBeNull();
  });

  it('an answered question blocks nothing', () => {
    const question: Card = { type: 'options', id: 'q1', question: 'Which red?', choices: [{ id: 'c1', label: 'Bright red' }], answered: ['c1'] };
    at(DESKTOP, <AssistantMessage msg={reply({ cards: [question], nextSteps: STEPS })} studio={makeFakeStudio({ caps: SIMPLE_ON })} showSuggestions />);
    expect(chips().length).toBeGreaterThan(0);
  });
});

describe('the recap card follows the voice', () => {
  const card = { type: 'recap' as const, id: 'card_rc' };

  it('balanced and detailed show it; simple and young never do', () => {
    const balanced = render(<RecapCard card={card} studio={makeFakeStudio({ caps: SIMPLE_ON })} />);
    expect(balanced.container.firstChild).not.toBeNull();
    balanced.unmount();
    const doc = makeSampleDoc({ settings: { ...makeSampleDoc().settings, voice: 'simple' } });
    const simple = render(<RecapCard card={card} studio={makeFakeStudio({ doc, caps: SIMPLE_ON })} />);
    expect(simple.container.firstChild).toBeNull();
    simple.unmount();
    const young = render(<RecapCard card={card} studio={makeFakeStudio({ caps: { simple: true, youngCreator: true } as Partial<StudioCaps> as StudioCaps })} />);
    expect(young.container.firstChild).toBeNull();
  });

  it('kill switch off: the recap shows as before, whatever the comic chose', () => {
    const doc = makeSampleDoc({ settings: { ...makeSampleDoc().settings, voice: 'simple' } });
    const { container } = render(<RecapCard card={card} studio={makeFakeStudio({ doc })} />);
    expect(container.firstChild).not.toBeNull();
  });
});
