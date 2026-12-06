// "While it draws" (fn-premiere): every tap on the card is one free patch with Undo; Skip / Done only stamps the card;
// the kids card asks who the book is for and offers short title picks; nothing on the card shows a price or the Library.
// Synthetic docs only.
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComicDoc, FinishingCard as FinishingCardData, Msg } from '../../../shared/comic/doc';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { cardSettle } from '../../../shared/comic/settle';
import { makeFakeStudio, makeSampleDoc } from '../conversation/testing/fixtures';
import { CardRenderer } from '../conversation/cards/CardRenderer';
import { FinishingCard, kidsCardFor, shownIdeas, titleAskWaits, titleOps, TITLE_ASK } from './FinishingCard';

afterEach(cleanup);

const IDEAS: FinishingCardData = { type: 'finishing', id: 'card_fin', titles: ['The Recipe Thief', 'Market Dash', 'Saffron Sprint'], blurb: 'Maya has one hour and a stolen recipe.' };
const msgOf = (card: FinishingCardData): Msg => ({ id: 'm_fin', role: 'assistant', text: '', at: 1, cards: [card] });
const mount = (card: FinishingCardData, over: Parameters<typeof makeFakeStudio>[0] = {}) => {
  const studio = makeFakeStudio(over);
  render(<FinishingCard card={card} message={msgOf(card)} studio={studio} />);
  return studio;
};
const NO_MONEY = /\$|¢|% of|usage|Library|Publish/i;

describe('the grown-up card', () => {
  it('shows the ideas with Keep, and a pick renames the book with Undo', () => {
    const studio = mount(IDEAS);
    const card = screen.getByRole('region', { name: 'While it draws' });
    expect(card.textContent).not.toMatch(NO_MONEY);
    const keep = screen.getByRole('button', { name: 'Keep “Rooftop Heist”' });
    expect(keep.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Market Dash' }));
    expect(studio.patch).toHaveBeenCalledWith([{ op: 'brief', patch: { title: 'Market Dash' } }], { label: 'Change the title' });
    expect(screen.getByText('Title changed to “Market Dash”')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Undo/ })).toBeTruthy();
  });

  it('a cover with its own title is renamed too', () => {
    expect(titleOps({ cover: { title: 'Old' } as ComicDoc['cover'] }, 'New')).toEqual([
      { op: 'brief', patch: { title: 'New' } },
      { op: 'cover', patch: { title: 'New' } }
    ]);
    expect(titleOps({ cover: undefined as unknown as ComicDoc['cover'] }, 'New')).toEqual([{ op: 'brief', patch: { title: 'New' } }]);
  });

  it('each book page is one free patch; the back cover takes the suggested blurb', () => {
    const studio = mount(IDEAS);
    fireEvent.click(screen.getByRole('switch', { name: 'Title page' }));
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'book', patch: { titlePage: true } }], { label: 'Change book pages' });
    fireEvent.click(screen.getByRole('switch', { name: '“The End” page' }));
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'book', patch: { endPage: true } }], { label: 'Change book pages' });
    expect(screen.getByText('“Maya has one hour and a stolen recipe.”')).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'Back cover' }));
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'book', patch: { backCover: 'auto', blurb: 'Maya has one hour and a stolen recipe.' } }], { label: 'Change book pages' });
  });

  it('Meet the cast waits for a drawn sheet, then switches on', () => {
    mount(IDEAS);
    const off = screen.getByRole('switch', { name: 'Meet the cast' }) as HTMLButtonElement;
    expect(off.disabled).toBe(true);
    expect(screen.getByText('Shows once a cast member has a drawn sheet')).toBeTruthy();
    cleanup();
    const doc = makeSampleDoc();
    const sized = { ...doc, cast: doc.cast.map((c) => (c.sheet.asset ? { ...c, sheet: { ...c.sheet, asset: { ...c.sheet.asset, w: 1536, h: 1024 } } } : c)) };
    const studio = mount(IDEAS, { doc: sized });
    const on = screen.getByRole('switch', { name: 'Meet the cast' }) as HTMLButtonElement;
    expect(on.disabled).toBe(false);
    fireEvent.click(on);
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'book', patch: { castPage: true } }], { label: 'Change book pages' });
  });

  it('the dedication and the page turn are reader patches', () => {
    const studio = mount(IDEAS);
    const field = screen.getByLabelText('Inside cover');
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '  For Grandma, who told me stories ' } });
    fireEvent.blur(field);
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'reader', patch: { dedication: 'For Grandma, who told me stories' } }], { label: 'Change the dedication' });
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Page turn' })).getByRole('radio', { name: 'Paper' }));
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'reader', patch: { turn: 'paper', turnChosen: true } }], { label: 'Change page turn' });
  });

  it('without ideas (a plain Approve) it offers “Give me title ideas”, sent once to the Director', () => {
    const studio = mount({ type: 'finishing', id: 'card_plain' });
    fireEvent.click(screen.getByRole('button', { name: TITLE_ASK }));
    expect(studio.send).toHaveBeenCalledWith(TITLE_ASK);
    const asked = screen.getByRole('button', { name: 'Asked the Director' }) as HTMLButtonElement;
    expect(asked.disabled).toBe(true);
    fireEvent.click(asked);
    expect(studio.send).toHaveBeenCalledTimes(1);
  });

  it('Skip stamps the card; once something is picked it reads Done', () => {
    const studio = mount(IDEAS);
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(studio.act).toHaveBeenCalledWith({ type: 'skip_finishing', cardId: 'card_fin' });
    cleanup();
    const doc = makeSampleDoc();
    mount(IDEAS, { doc: { ...doc, book: { ...doc.book!, titlePage: true } } });
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
  });
});

describe('the kids card', () => {
  const young = { ...DEFAULT_CAPS, youngCreator: true as const };

  it('asks who the book is for and offers short title picks; no prices, no Library, no book switches', () => {
    const card: FinishingCardData = { ...IDEAS, titles: ['The Day Maya Ran Very Fast', 'Maya Runs', 'Spicy Race'] };
    const studio = mount(card, { caps: young });
    const region = screen.getByRole('region', { name: 'While it draws' });
    expect(region.textContent).not.toMatch(NO_MONEY);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: /Keep/ })).toBeNull();
    // Every label four words or fewer.
    for (const el of within(region).getAllByRole('button')) expect(el.textContent!.trim().split(/\s+/).length, el.textContent!).toBeLessThanOrEqual(4);
    expect(screen.queryByRole('button', { name: 'The Day Maya Ran Very Fast' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Spicy Race' }));
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'brief', patch: { title: 'Spicy Race' } }], { label: 'Change the title' });
    const who = screen.getByLabelText('Who is it for?');
    fireEvent.focus(who);
    fireEvent.change(who, { target: { value: 'Grandma' } });
    fireEvent.blur(who);
    expect(studio.patch).toHaveBeenLastCalledWith([{ op: 'reader', patch: { dedication: 'For Grandma' } }], { label: 'Change the dedication' });
  });

  it('“Give me title ideas” works while the pages draw, and waits only for a Director turn', () => {
    // Make it! is running: its live work arrives on an attach stream, so the studio is busy the whole draw, but no
    // Director turn is in flight.
    const studio = mount({ type: 'finishing', id: 'card_kids' }, { caps: young, busy: true, messageBusy: false });
    expect(screen.getByText('Pick a title')).toBeTruthy();
    const chip = screen.getByRole('button', { name: TITLE_ASK }) as HTMLButtonElement;
    expect(chip.disabled).toBe(false);
    fireEvent.click(chip);
    expect(studio.send).toHaveBeenCalledWith(TITLE_ASK);
    cleanup();
    // A Director turn in flight: the chip waits (the composer's own rule).
    const turn = mount({ type: 'finishing', id: 'card_kids' }, { caps: young, busy: true, messageBusy: true });
    const waiting = screen.getByRole('button', { name: TITLE_ASK }) as HTMLButtonElement;
    expect(waiting.disabled).toBe(true);
    fireEvent.click(waiting);
    expect(turn.send).not.toHaveBeenCalled();
    // A studio with no turn flag at all (the Gallery's fake) falls back to `busy`.
    expect(titleAskWaits({ busy: true })).toBe(true);
    expect(titleAskWaits({ busy: false })).toBe(false);
    expect(titleAskWaits({ busy: true, messageBusy: false })).toBe(false);
  });

  it('applies to young creators and to young or simple voices', () => {
    expect(kidsCardFor(true, null, 'balanced')).toBe(true);
    expect(kidsCardFor(false, null, 'simple')).toBe(true);
    expect(kidsCardFor(false, null, 'young')).toBe(true);
    expect(kidsCardFor(false, null, 'balanced')).toBe(false);
    expect(shownIdeas({ titles: ['A Very Long Title For Kids', 'Kite Day', 'kite day', 7 as unknown as string] }, true)).toEqual(['Kite Day']);
  });
});

describe('in the conversation', () => {
  it('the registry renders it live, and settled it reads one line', () => {
    const doc = { ...makeSampleDoc(), conversation: [msgOf(IDEAS)] };
    const studio = makeFakeStudio({ doc });
    const { rerender } = render(<CardRenderer card={IDEAS} studio={studio} message={msgOf(IDEAS)} />);
    expect(screen.getByRole('region', { name: 'While it draws' })).toBeTruthy();
    const skipped = { ...IDEAS, skipped: true as const };
    const settled = { ...doc, conversation: [msgOf(skipped)] };
    const settle = cardSettle(settled, 0, skipped);
    expect(settle).toMatchObject({ state: 'settled', outcome: 'skipped' });
    rerender(<CardRenderer card={skipped} studio={makeFakeStudio({ doc: settled })} message={msgOf(skipped)} settle={settle} />);
    expect(screen.queryByRole('region', { name: 'While it draws' })).toBeNull();
    expect(screen.getByText(/Finishing touches · skipped/)).toBeTruthy();
  });
});
