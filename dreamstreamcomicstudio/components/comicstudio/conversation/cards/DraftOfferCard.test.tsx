// fx-draft (code-recent-you-decide-draft): the chat's offer to draft the whole comic starts the writer only on a tap, and
// reads the live doc so a stale card never starts a second plan.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, type DraftOfferCard as DraftOfferCardData } from '../../../../shared/comic/doc';
import { goldenBook } from '../../../../shared/comic/handmade/__fixtures__/synthStory';
import { HANDMADE_DRAFT_WAIT } from '../../../../shared/comic/handmade/step';
import { makeFakeStudio, makeSampleDoc } from '../testing/fixtures';
import { DraftOfferCard, draftOfferBlock } from './DraftOfferCard';
import { CardRenderer } from './CardRenderer';

const card: DraftOfferCardData = { type: 'draft_offer', id: 'card_offer', idea: 'A fox carries letters across a river.' };
const empty = (patch: Partial<ReturnType<typeof createEmptyDoc>> = {}) => ({ ...createEmptyDoc('p-offer', 'Untitled comic', 1), rev: 4, ...patch });

describe('DraftOfferCard', () => {
  it('sends the offer’s idea, the displayed revision and its id only when Draft the whole comic is pressed', async () => {
    const studio = makeFakeStudio({ doc: empty() });
    render(<DraftOfferCard card={card} studio={studio} />);
    expect(studio.act).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Draft the whole comic' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'start_director_draft', idea: card.idea, expectedRev: 4, offerId: 'card_offer' }));
    expect(studio.send).not.toHaveBeenCalled();
  });

  it('Not now sends the free decline and nothing else', async () => {
    const studio = makeFakeStudio({ doc: empty() });
    render(<DraftOfferCard card={card} studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'decline_draft_offer', cardId: 'card_offer' }));
    expect(studio.act).toHaveBeenCalledTimes(1);
  });

  it('on a hands-on comic it says so and confirms the switch with the tap', async () => {
    const studio = makeFakeStudio({ doc: empty({ directorDraft: { status: 'hands_on', idea: 'x' } }) });
    render(<DraftOfferCard card={card} studio={studio} />);
    expect(screen.getByText(/You switched to hands-on/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Switch and draft' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith(expect.objectContaining({ type: 'start_director_draft', confirmSwitch: true })));
  });

  // Handmade Books: the draft of a book is its storyboard (every word kept, in order), and only of confirmed words.
  it('on a handmade book it offers the storyboard once the words are confirmed, and nothing before', async () => {
    const confirmed = makeFakeStudio({ doc: empty({ handmade: goldenBook() }) });
    const { unmount } = render(<DraftOfferCard card={card} studio={confirmed} />);
    expect(screen.queryByRole('button', { name: 'Draft the whole comic' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Make the storyboard' }));
    await waitFor(() => expect(confirmed.act).toHaveBeenCalledWith({ type: 'start_director_draft', idea: card.idea, expectedRev: 4, offerId: 'card_offer' }));
    unmount();
    const unconfirmed = makeFakeStudio({ doc: empty({ handmade: { ...goldenBook(), text: { spelling: 'as_written', tags: 'keep', words: 0 } } }) });
    render(<DraftOfferCard card={card} studio={unconfirmed} />);
    expect(screen.queryByRole('button', { name: 'Make the storyboard' })).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(HANDMADE_DRAFT_WAIT);
    expect(unconfirmed.act).not.toHaveBeenCalled();
  });

  // The server's claim refuses these too (planBlock.ts storyboardBlock): a live button would only answer with a refusal.
  it('on a handmade book it waits again once the words change after Confirm, or when no words are left', () => {
    const book = goldenBook();
    const changed = { ...book, text: { ...book.text!, hash: 'not-these-words' } };
    const emptied = { ...book, photos: book.photos.map((p) => (p.read ? { ...p, read: { ...p.read, lines: [] } } : p)) };
    for (const handmade of [changed, emptied]) {
      const studio = makeFakeStudio({ doc: empty({ handmade }) });
      expect(draftOfferBlock(studio)).toBe(HANDMADE_DRAFT_WAIT);
      const { unmount } = render(<DraftOfferCard card={card} studio={studio} />);
      expect(screen.queryByRole('button', { name: 'Make the storyboard' })).toBeNull();
      expect(screen.getByRole('status')).toHaveTextContent(HANDMADE_DRAFT_WAIT);
      unmount();
    }
    expect(draftOfferBlock(makeFakeStudio({ doc: empty({ handmade: book }) }))).toBeNull();
  });

  it('a card with no idea of its own drafts the saved script', async () => {
    const doc = empty();
    doc.source = { ...doc.source, script: 'PAGE 1. The keeper lights the lamp.' };
    const studio = makeFakeStudio({ doc });
    render(<DraftOfferCard card={{ ...card, idea: '' }} studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Draft the whole comic' }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith(expect.objectContaining({ idea: 'PAGE 1. The keeper lights the lamp.' })));
  });

  it.each([
    ['planning', empty({ directorDraft: { status: 'planning', idea: 'x' } }), /The Director is drafting/],
    ['a plan exists', makeSampleDoc(), /has a page plan now/],
    // Every page deleted after a plan: the server would refuse the draft, so the card never offers one.
    ['a reviewed draft lost its pages', empty({ directorDraft: { status: 'review', idea: 'x' }, planStatus: 'draft' }), /no longer has pages/],
    ['a planned comic lost its pages', empty({ planStatus: 'draft' }), /page plan has no pages left/]
  ])('offers nothing while %s', (_label, doc, line) => {
    const studio = makeFakeStudio({ doc });
    render(<DraftOfferCard card={card} studio={studio} />);
    expect(screen.queryByRole('button', { name: 'Draft the whole comic' })).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent(line);
  });

  // With settled cards off (SETTLED_CARDS, the kill switch) every card renders live: an answered offer must still offer
  // nothing, or one tap from earlier in the chat would start a paid writer run the creator had declined.
  it.each([
    ['draft', 'You asked the Director for a full draft'],
    ['not_now', 'Not now']
  ] as const)('an offer answered %s reads its answer and offers no button, even with settled cards off', (answer, line) => {
    const studio = makeFakeStudio({ doc: empty() });
    render(<CardRenderer card={{ ...card, answer }} studio={studio} />);
    expect(screen.getByRole('status')).toHaveTextContent(line);
    expect(screen.queryByRole('button')).toBeNull();
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('shows a refusal in words and stays answerable', async () => {
    const studio = makeFakeStudio({ doc: empty() });
    vi.mocked(studio.act).mockResolvedValueOnce({ ok: false, aborted: false, retryable: false, error: 'This comic changed. Reopen it before starting a draft.' } as never);
    render(<DraftOfferCard card={card} studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Draft the whole comic' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This comic changed');
    expect(screen.getByRole('button', { name: 'Draft the whole comic' })).toBeTruthy();
  });

  it('is a built-in card of the conversation', () => {
    const studio = makeFakeStudio({ doc: empty() });
    render(<CardRenderer card={card} studio={studio} />);
    expect(screen.getByRole('region', { name: 'Draft the whole comic' })).toBeTruthy();
  });
});
