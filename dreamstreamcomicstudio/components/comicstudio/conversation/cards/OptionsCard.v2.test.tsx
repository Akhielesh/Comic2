// ask_user v2 and Picked for you on screen (docs/features/live-agent.md § Asking, § Picked for you): sizes per screen at
// 320, 768 and 1440 (and right to left), the radiogroup and its keys, a free pick with Undo, "Recommended" and the
// consequence as words with no colour, "You decide" (never on a must-ask), "Not now", the rows and their keys, and the
// phone's 4-option cap with "Something else". Synthetic data only.
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Card, Msg } from '../../../../shared/comic/doc';
import { YOU_DECIDE } from '../../../../shared/comic/chipPolicy';
import { matchChoices } from '../../../../shared/comic/settle';
import { ToastHost, resetToastsForTests } from '../../../ds/Toast';
import { FormFactorProvider, formFactorFor } from '../../mobile/useFormFactor';
import { makeFakeStudio, makeSampleDoc } from '../testing/fixtures';
import { OptionsCard, capChoices, optionLayoutFor } from './OptionsCard';

type OptionsCardData = Extract<Card, { type: 'options' }>;

afterEach(() => {
  act(() => resetToastsForTests());
});

const SCREENS = {
  phone320: formFactorFor({ w: 320, h: 640, coarse: true }),
  phone390: formFactorFor({ w: 390, h: 844, coarse: true }),
  phoneSideways: formFactorFor({ w: 844, h: 390, coarse: true }),
  tablet768: formFactorFor({ w: 768, h: 1024, coarse: true }),
  desktop1440: formFactorFor({ w: 1440, h: 900 })
} as const;

const pagesChoice = (n: number) => ({
  id: `p${n}`,
  label: `${n} pages`,
  visual: { kind: 'pages' as const, count: n },
  action: { type: 'patch' as const, ops: [{ op: 'format' as const, patch: { pageCount: n } }] }
});

const pickedCard = (extra: Partial<OptionsCardData> = {}): OptionsCardData => ({
  type: 'options',
  id: 'pk1',
  question: 'I made it 6 pages.',
  about: 'pages',
  blocking: false,
  picked: 'p6',
  choices: [pagesChoice(4), pagesChoice(6), pagesChoice(8)],
  ...extra
});

const message = (card: Card): Msg => ({ id: 'm_dir', role: 'assistant', text: 'Here is the plan.', at: 1, cards: [card] });

const question = (extra: Partial<OptionsCardData> = {}): OptionsCardData => ({
  type: 'options',
  id: 'q1',
  question: 'Who is the hero?',
  allowCustom: true,
  choices: [
    { id: 'fox', label: 'The fox', consequence: 'Page 1 opens in the woods', recommended: true },
    { id: 'owl', label: 'The owl', consequence: 'Page 1 opens at night' },
    { id: 'cat', label: 'The cat', consequence: 'Page 1 opens on a roof' },
    { id: 'dog', label: 'The dog', consequence: 'Page 1 opens in a park' },
    { id: 'frog', label: 'The frog', consequence: 'Page 1 opens by a pond' }
  ],
  ...extra
});

const okAct = () => vi.fn(async () => ({ ok: true, gated: false, aborted: false, retryable: false }));

const renderAt = (ff: ReturnType<typeof formFactorFor>, card: OptionsCardData, opts: { dir?: 'rtl' | 'ltr'; studio?: ReturnType<typeof makeFakeStudio> } = {}) => {
  const studio = opts.studio ?? makeFakeStudio({ act: okAct() });
  const utils = render(
    <FormFactorProvider value={ff}>
      <div dir={opts.dir ?? 'ltr'}>
        <OptionsCard card={card} studio={studio} message={message(card)} />
      </div>
      <ToastHost />
    </FormFactorProvider>
  );
  return { studio, ...utils };
};

describe('optionLayoutFor: sizes per screen', () => {
  it('88 px at 320, 104 px from 390, 128 px on a tablet, 160 px on a desktop; a phone held sideways shows 4 across', () => {
    expect(optionLayoutFor(SCREENS.phone320)).toMatchObject({ surface: 'phone', tilePx: 88, textCols: 1, cap: 4 });
    expect(optionLayoutFor(SCREENS.phone390)).toMatchObject({ surface: 'phone', tilePx: 104, textCols: 1, cap: 4 });
    expect(optionLayoutFor(SCREENS.phoneSideways)).toMatchObject({ surface: 'phone', tilePx: null, across: 4, textCols: 2, cap: 4 });
    expect(optionLayoutFor(SCREENS.tablet768)).toMatchObject({ surface: 'tablet', tilePx: 128, textCols: 2, cap: null });
    expect(optionLayoutFor(SCREENS.desktop1440)).toMatchObject({ surface: 'desktop', tilePx: 160, textCols: 3, cap: null });
  });

  it('capChoices keeps the order and always keeps the picked, the chosen and the Recommended one', () => {
    const five = question().choices;
    expect(capChoices(five, null, new Set()).map((c) => c.id)).toEqual(['fox', 'owl', 'cat', 'dog', 'frog']);
    expect(capChoices(five, 4, new Set()).map((c) => c.id)).toEqual(['fox', 'owl', 'cat', 'dog']);
    expect(capChoices(five, 4, new Set(['frog'])).map((c) => c.id)).toEqual(['fox', 'owl', 'cat', 'frog']);
  });
});

describe.each([
  ['320 (phone)', SCREENS.phone320, 88],
  ['768 (tablet)', SCREENS.tablet768, 128],
  ['1440 (desktop)', SCREENS.desktop1440, 160]
] as const)('a Picked card right to left at %s', (_name, ff, px) => {
  it('is a radiogroup: the picked tile is checked and says "Picked"; three tiles share one row, each at most the screen\'s width', () => {
    renderAt(ff, pickedCard(), { dir: 'rtl' });
    const group = screen.getByRole('radiogroup', { name: 'I made it 6 pages.' });
    // Three columns of at most the tile width: never 2 + 1, however narrow the chat column is.
    expect(group.className).toContain(`grid-cols-[repeat(3,minmax(0,${px}px))]`);
    expect(group.className).not.toContain('flex-wrap');
    const tiles = within(group).getAllByRole('radio');
    expect(tiles).toHaveLength(3);
    for (const t of tiles) {
      expect(t).toHaveAttribute('data-tile-px', String(px));
      expect(t.className).toContain('w-full');
      expect(t.className).not.toContain(`w-[${px}px]`);
      // Logical sides only, so the row mirrors right to left.
      expect(t.className).toContain('text-start');
      expect(t.className).not.toMatch(/\btext-left\b/);
    }
    const checked = within(group).getByRole('radio', { checked: true });
    expect(checked).toHaveAccessibleName(/6 pages.*Picked/);
    expect(within(checked).getByText('Picked')).toBeInTheDocument();
    // Only the checked tile takes Tab.
    expect(tiles.map((t) => t.tabIndex)).toEqual([-1, 0, -1]);
  });

  it('four tiles keep the screen\'s fixed width and wrap', () => {
    renderAt(ff, pickedCard({ choices: [pagesChoice(4), pagesChoice(6), pagesChoice(8), pagesChoice(10)] }), { dir: 'rtl' });
    const group = screen.getByRole('radiogroup', { name: 'I made it 6 pages.' });
    expect(group.className).toContain('flex-wrap');
    for (const t of within(group).getAllByRole('radio')) expect(t.className).toContain(`w-[${px}px]`);
  });

  it('arrow keys mirror right to left and only move focus (a pick is Enter, Space or a tap)', () => {
    const { studio } = renderAt(ff, pickedCard(), { dir: 'rtl' });
    const tiles = screen.getAllByRole('radio');
    tiles[1].focus();
    // Right to left, ArrowLeft goes on to the next tile.
    fireEvent.keyDown(tiles[1], { key: 'ArrowLeft' });
    expect(tiles[2]).toHaveFocus();
    fireEvent.keyDown(tiles[2], { key: 'ArrowRight' });
    expect(tiles[1]).toHaveFocus();
    fireEvent.keyDown(tiles[1], { key: 'Home' });
    expect(tiles[0]).toHaveFocus();
    fireEvent.keyDown(tiles[0], { key: 'End' });
    expect(tiles[2]).toHaveFocus();
    expect(studio.act).not.toHaveBeenCalled();
    expect(tiles[1]).toHaveAttribute('aria-checked', 'true');
  });
});

describe('a Picked card: a free pick with Undo', () => {
  it('left to right, ArrowRight goes on to the next tile', () => {
    renderAt(SCREENS.desktop1440, pickedCard());
    const tiles = screen.getAllByRole('radio');
    tiles[1].focus();
    fireEvent.keyDown(tiles[1], { key: 'ArrowRight' });
    expect(tiles[2]).toHaveFocus();
  });

  it('a tap applies at once with pick_option (no message, no model), then "Picked “X”." with Undo puts the old one back', async () => {
    const { studio } = renderAt(SCREENS.phone390, pickedCard());
    fireEvent.click(screen.getByRole('radio', { name: /8 pages/ }));
    // The check moves at once.
    expect(screen.getByRole('radio', { name: /8 pages/ })).toHaveAttribute('aria-checked', 'true');
    expect(studio.act).toHaveBeenCalledWith({ type: 'pick_option', msgId: 'm_dir', cardId: 'pk1', optionId: 'p8' });
    expect(studio.send).not.toHaveBeenCalled();
    const undo = await screen.findByRole('button', { name: 'Undo' });
    expect(screen.getByText('Picked “8 pages”.')).toBeInTheDocument();
    fireEvent.click(undo);
    await waitFor(() => expect(studio.act).toHaveBeenLastCalledWith({ type: 'pick_option', msgId: 'm_dir', cardId: 'pk1', optionId: 'p6' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: /6 pages/ })).toHaveAttribute('aria-checked', 'true'));
    // Undo lands focus on the tile it restored.
    await waitFor(() => expect(screen.getByRole('radio', { name: /6 pages/ })).toHaveFocus());
  });

  it('Enter picks the focused tile', async () => {
    const { studio } = renderAt(SCREENS.desktop1440, pickedCard());
    const four = screen.getByRole('radio', { name: /4 pages/ });
    four.focus();
    fireEvent.click(four); // a button's Enter is a click
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith(expect.objectContaining({ optionId: 'p4' })));
  });

  it('a refused pick (the chat moved on) puts the check back and shows no Undo', async () => {
    const studio = makeFakeStudio({ act: vi.fn(async () => ({ ok: false, gated: false, aborted: false, retryable: false, error: 'That choice was replaced' })) });
    renderAt(SCREENS.desktop1440, pickedCard(), { studio });
    fireEvent.click(screen.getByRole('radio', { name: /4 pages/ }));
    await waitFor(() => expect(screen.getByRole('radio', { name: /6 pages/ })).toHaveAttribute('aria-checked', 'true'));
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('a pick the comic no longer holds (an Undo on the reply’s receipt) checks no tile; a tap applies it again', async () => {
    // The Director made it 6 pages; the receipt's Undo put the comic back to 4. The card's stamp still says 6.
    const studio = makeFakeStudio({ act: okAct(), doc: makeSampleDoc({ format: { ...makeSampleDoc().format, pageCount: 4 } }) });
    renderAt(SCREENS.desktop1440, pickedCard(), { studio });
    const tiles = screen.getAllByRole('radio');
    expect(tiles.map((t) => t.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false']);
    expect(screen.queryByText('Picked')).toBeNull();
    // The 6 pages tile is no longer "already picked": a tap applies it again (free, no Undo toast: nothing was checked).
    fireEvent.click(screen.getByRole('radio', { name: /6 pages/ }));
    expect(screen.getByRole('radio', { name: /6 pages/ })).toHaveAttribute('aria-checked', 'true');
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'pick_option', msgId: 'm_dir', cardId: 'pk1', optionId: 'p6' }));
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('a tile with no free change of its own sends its words to the Director instead', () => {
    const card = pickedCard({ choices: [pagesChoice(6), { id: 'other', label: 'Make it a poem', reply: 'Make it a poem instead' }] });
    const { studio } = renderAt(SCREENS.desktop1440, card);
    fireEvent.click(screen.getByRole('radio', { name: /Make it a poem/ }));
    expect(studio.send).toHaveBeenCalledWith('Make it a poem instead');
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('waits while the Director is busy: a tap does nothing, and the tiles stay focusable', () => {
    const { studio } = renderAt(SCREENS.desktop1440, pickedCard(), { studio: makeFakeStudio({ act: okAct(), messageBusy: true }) });
    for (const t of screen.getAllByRole('radio')) {
      expect(t).toHaveAttribute('aria-disabled', 'true');
      expect(t).not.toBeDisabled();
    }
    const four = screen.getByRole('radio', { name: /4 pages/ });
    four.focus();
    fireEvent.click(four);
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.send).not.toHaveBeenCalled();
    expect(four).toHaveFocus();
    expect(screen.getByRole('radio', { name: /6 pages/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('keyboard focus stays on the picked tile while the pick applies and after it lands', async () => {
    let land: (v: { ok: boolean; gated: boolean; aborted: boolean; retryable: boolean }) => void = () => undefined;
    const pickAct = vi.fn(() => new Promise<{ ok: boolean; gated: boolean; aborted: boolean; retryable: boolean }>((resolve) => (land = resolve)));
    renderAt(SCREENS.phone390, pickedCard(), { studio: makeFakeStudio({ act: pickAct }) });
    const eight = screen.getByRole('radio', { name: /8 pages/ });
    eight.focus();
    fireEvent.click(eight); // Space on a focused button is a click
    // Applying: every tile waits (aria-disabled), none is disabled, so focus never drops to the page.
    expect(eight).toHaveAttribute('aria-disabled', 'true');
    expect(eight).toHaveFocus();
    expect(eight).toHaveAttribute('aria-checked', 'true');
    await act(async () => land({ ok: true, gated: false, aborted: false, retryable: false }));
    await waitFor(() => expect(eight).not.toHaveAttribute('aria-disabled'));
    expect(eight).toHaveFocus();
    expect(eight).toHaveAccessibleName(/8 pages.*Picked/);
  });

  it('a text Picked card sits in a container, so three options go three across once the card is wide', () => {
    const card = pickedCard({ choices: [0, 1, 2].map((i) => ({ ...pagesChoice(4 + i * 2), visual: undefined })) });
    renderAt(SCREENS.desktop1440, card);
    const group = screen.getByRole('radiogroup', { name: 'I made it 6 pages.' });
    expect(group.className).toContain('[@container(min-width:36rem)]:grid-cols-3');
    expect(group.parentElement!.className).toContain('[container-type:inline-size]');
  });

  it('a drawing tile shows the child\'s own drawing, edge to edge', () => {
    const card = pickedCard({
      about: 'drawing',
      picked: 'style',
      choices: [
        { id: 'style', label: 'Draw like this', visual: { kind: 'drawing', path: 'u/x/p/refs/drawing.webp' }, action: { type: 'patch', ops: [] } as never },
        { id: 'lead', label: 'Make it the hero', visual: { kind: 'drawing', path: 'u/x/p/refs/drawing.webp' }, action: { type: 'patch', ops: [] } as never }
      ]
    });
    const studio = makeFakeStudio({ act: okAct(), urlFor: vi.fn(() => 'https://cdn.test/u/x/p/refs/drawing.webp') });
    renderAt(SCREENS.tablet768, card, { studio });
    const img = screen.getByRole('radio', { name: /Draw like this/ }).querySelector('img[data-visual="drawing"]');
    expect(img).toHaveAttribute('src', 'https://cdn.test/u/x/p/refs/drawing.webp');
    expect(studio.urlFor).toHaveBeenCalledWith('u/x/p/refs/drawing.webp', { width: 320 });
  });
});

describe('a question (ask_user v2)', () => {
  it('shows each consequence and the word "Recommended" in ink or muted ink: no colour beside them', () => {
    renderAt(SCREENS.desktop1440, question({ choices: [...question().choices.slice(0, 2), { id: 'paid', label: 'Draw 3 looks', consequence: 'Three style pictures · about 12 credits' }] }));
    const fox = screen.getByRole('button', { name: /The fox/ });
    expect(within(fox).getByText('Recommended')).toBeInTheDocument();
    expect(screen.getAllByText('Recommended')).toHaveLength(1);
    const price = screen.getByText('Three style pictures · about 12 credits');
    expect(price.className).toContain('text-[var(--ds-muted)]');
    for (const el of [price, within(fox).getByText('Recommended'), screen.getByText('Page 1 opens in the woods')]) {
      // No hue, accent, spark or status ink on the words or on anything beside them in the option.
      const scope = el.closest('button')!;
      expect(scope.outerHTML).not.toMatch(/ds-hue|ds-accent|ds-spark|ds-success|ds-warning|ds-danger|ds-info|ds-art|text-(red|green|amber|blue)-/);
    }
  });

  it('picture choices with words are rows on a phone (picture, name, what it means), tiles on a wider screen; names alone stay tiles', () => {
    const looks = question({
      choices: [
        { id: 'noir', label: 'Noir ink', consequence: 'Black and white, hard shadows.', recommended: true, visual: { kind: 'preset', presetId: 'noir-ink' } },
        { id: 'line', label: 'Ligne claire', consequence: 'Even lines, flat colour.', visual: { kind: 'preset', presetId: 'ligne-claire' } }
      ]
    });
    const phone = renderAt(SCREENS.phone320, looks);
    expect(phone.container.querySelectorAll('[data-option-tile]')).toHaveLength(0);
    const row = screen.getByRole('button', { name: /Noir ink/ });
    expect(row).toHaveAttribute('data-option-text', 'noir');
    expect(row.querySelector('img')).not.toBeNull();
    expect(within(row).getByText('Recommended')).toBeInTheDocument();
    fireEvent.click(row);
    expect(phone.studio.send).toHaveBeenCalledWith(expect.any(String), { card: expect.objectContaining({ choiceIds: ['noir'] }) });
    phone.unmount();
    const desktop = renderAt(SCREENS.desktop1440, looks);
    expect(desktop.container.querySelectorAll('[data-option-tile]')).toHaveLength(2);
    desktop.unmount();
    const names = renderAt(SCREENS.phone320, question({ choices: looks.choices.map(({ id, label, visual }) => ({ id, label, visual })) }));
    expect(names.container.querySelectorAll('[data-option-tile]')).toHaveLength(2);
  });

  it('text choices are rows edge to edge on every screen (4 at most on a phone); the card’s width puts what each means beside it', () => {
    for (const [ff, count] of [[SCREENS.phone320, 4], [SCREENS.tablet768, 5], [SCREENS.desktop1440, 5]] as const) {
      const { unmount } = renderAt(ff, question());
      const group = screen.getByRole('group', { name: 'Choices' });
      const rows = within(group).getAllByRole('button');
      expect(rows).toHaveLength(count);
      // The rows are the card's own (hairlines between them), never boxes in a grid with empty cells.
      expect(group.className).toContain('divide-y');
      expect(group.className).toContain('[container-type:inline-size]');
      expect(group.className).not.toMatch(/\bgrid\b|gap-/);
      for (const b of rows) {
        expect(b.className).toContain('w-full');
        expect(b.className).toContain('min-h-11');
        expect(b.className).not.toMatch(/\bborder\b|rounded/);
        expect(b.querySelector('[data-consequence]')!.parentElement!.className).toContain('[@container(min-width:32rem)]:grid');
      }
      unmount();
    }
  });

  it('choices whose names say it all are short buttons side by side', () => {
    renderAt(SCREENS.desktop1440, question({ choices: [{ id: 'y', label: 'Yes' }, { id: 'n', label: 'No' }] }));
    const group = screen.getByRole('group', { name: 'Choices' });
    expect(group.className).toContain('flex-wrap');
    for (const b of within(group).getAllByRole('button')) expect(b.className.split(' ')).not.toContain('w-full');
  });

  it('keys: arrows move between the choices, and a number picks one; the message box’s keys are never taken', () => {
    const { studio } = renderAt(SCREENS.desktop1440, question());
    const rows = within(screen.getByRole('group', { name: 'Choices' })).getAllByRole('button');
    expect(rows.map((r) => r.querySelector('[data-choice-number]')!.textContent)).toEqual(['1', '2', '3', '4', '5']);
    rows[0].focus();
    fireEvent.keyDown(rows[0], { key: 'ArrowDown' });
    expect(rows[1]).toHaveFocus();
    fireEvent.keyDown(rows[1], { key: 'End' });
    expect(rows[4]).toHaveFocus();
    fireEvent.keyDown(rows[4], { key: 'ArrowDown' });
    expect(rows[0]).toHaveFocus();
    fireEvent.keyDown(rows[0], { key: '1', ctrlKey: true });
    fireEvent.keyDown(document.body, { key: '2' });
    fireEvent.keyDown(rows[0], { key: '9' });
    expect(studio.send).not.toHaveBeenCalled();
    fireEvent.keyDown(rows[0], { key: '3' });
    expect(studio.send).toHaveBeenCalledWith('The cat', { card: { id: 'q1', choiceIds: ['cat'] } });
  });

  it('"Not now" is on every live question, a must-ask included: free, no message, and it works while the Director is busy', async () => {
    for (const card of [question(), question({ about: 'photo_person', allowCustom: false, choices: [{ id: 'y', label: 'Yes' }, { id: 'n', label: 'No' }] })]) {
      const { studio, unmount } = renderAt(SCREENS.phone390, card, { studio: makeFakeStudio({ act: okAct(), messageBusy: true }) });
      const notNow = screen.getByRole('button', { name: 'Not now' });
      expect(notNow).toBeEnabled();
      expect(notNow.className).toContain('coarse:min-h-11');
      await act(async () => void fireEvent.click(notNow));
      expect(studio.act).toHaveBeenCalledWith({ type: 'close_question', cardId: 'q1' });
      expect(studio.send).not.toHaveBeenCalled();
      unmount();
    }
  });

  it('right to left at 320, 768 and 1440 the words start at the right edge (logical sides)', () => {
    for (const ff of [SCREENS.phone320, SCREENS.tablet768, SCREENS.desktop1440]) {
      const { unmount } = renderAt(ff, question(), { dir: 'rtl' });
      for (const b of within(screen.getByRole('group', { name: 'Choices' })).getAllByRole('button')) {
        expect(b.className).toContain('text-start');
        expect(b.className).not.toMatch(/\btext-left\b|\bleft-|\bright-/);
      }
      unmount();
    }
  });

  it('a phone keeps the Recommended one in its 4 even when it comes last', () => {
    const choices = question().choices.map((c) => ({ ...c, recommended: undefined }));
    choices[4] = { ...choices[4], recommended: true };
    renderAt(SCREENS.phone320, question({ choices }));
    const labels = within(screen.getByRole('group', { name: 'Choices' }))
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(labels).toHaveLength(4);
    expect(labels.some((l) => l?.includes('The frog'))).toBe(true);
  });

  it('a choice has the number a typed answer means, also when a phone leaves one out', () => {
    const choices = question().choices.map((c, i) => ({ ...c, recommended: i === 4 || undefined }));
    // In rows, and as pictures.
    const pictured = choices.map((c) => ({ ...c, consequence: undefined, recommended: c.recommended, visual: { kind: 'pages' as const, count: 4 } }));
    for (const card of [question({ choices }), question({ choices: pictured as never })]) {
      const { studio, unmount } = renderAt(SCREENS.phone320, card);
      const group = screen.getByRole('group', { name: 'Choices' });
      const shown = within(group).getAllByRole('button');
      expect(shown).toHaveLength(4);
      for (const b of shown) {
        const label = choices.find((c) => b.textContent?.includes(c.label))!.label;
        const n = b.getAttribute('aria-keyshortcuts')!;
        expect(choices[Number(n) - 1].label).toBe(label);
        expect(matchChoices(card, n)).toEqual([choices.find((c) => c.label === label)!.id]);
        if (b.querySelector('[data-choice-number]')) expect(b.querySelector('[data-choice-number]')).toHaveTextContent(n);
      }
      // The keys mean the same: 4 is the one left out, 5 the last one shown.
      fireEvent.keyDown(group, { key: '4' });
      expect(studio.send).not.toHaveBeenCalled();
      fireEvent.keyDown(group, { key: '5' });
      expect(studio.send).toHaveBeenCalledWith('The frog', { card: { id: 'q1', choiceIds: ['frog'] } });
      unmount();
    }
  });

  it('"You decide" hands the choice to the Director (no card named) and the card says so', async () => {
    const { studio } = renderAt(SCREENS.desktop1440, question());
    fireEvent.click(screen.getByRole('button', { name: YOU_DECIDE }));
    expect(studio.send).toHaveBeenCalledWith(YOU_DECIDE, undefined);
    expect(await screen.findByText('You let the Director pick.')).toBeInTheDocument();
    for (const b of within(screen.getByRole('group', { name: 'Choices' })).getAllByRole('button')) expect(b).toBeDisabled();
  });

  it('a must-ask never offers "You decide" (who is in a photo, which edit wins, who says a line)', () => {
    for (const about of ['photo_person', 'contradiction', 'dialogue_target']) {
      const { unmount } = renderAt(SCREENS.desktop1440, question({ about }));
      expect(screen.queryByRole('button', { name: YOU_DECIDE })).toBeNull();
      unmount();
    }
  });

  it('a Picked card never offers "You decide"', () => {
    renderAt(SCREENS.desktop1440, pickedCard());
    expect(screen.queryByRole('button', { name: YOU_DECIDE })).toBeNull();
  });

  it('the own-answer box waits behind "Something else" on every screen, takes the focus, and Escape puts it away', async () => {
    for (const ff of [SCREENS.phone320, SCREENS.tablet768, SCREENS.desktop1440]) {
      const { unmount } = renderAt(ff, question());
      expect(screen.queryByRole('textbox', { name: 'Your own answer' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Something else' }));
      const box = screen.getByRole('textbox', { name: 'Your own answer' });
      await waitFor(() => expect(box).toHaveFocus());
      expect(screen.queryByRole('button', { name: 'Something else' })).toBeNull();
      // Words in it are never thrown away by Escape.
      fireEvent.change(box, { target: { value: 'A heron' } });
      fireEvent.keyDown(box, { key: 'Escape' });
      expect(screen.getByRole('textbox', { name: 'Your own answer' })).toHaveValue('A heron');
      fireEvent.change(box, { target: { value: '' } });
      fireEvent.keyDown(box, { key: 'Escape' });
      expect(screen.queryByRole('textbox', { name: 'Your own answer' })).toBeNull();
      await waitFor(() => expect(screen.getByRole('button', { name: 'Something else' })).toHaveFocus());
      unmount();
    }
  });

  it('a tap on a choice still answers this card by name', () => {
    const { studio } = renderAt(SCREENS.phone390, question());
    fireEvent.click(screen.getByRole('button', { name: /The owl/ }));
    expect(studio.send).toHaveBeenCalledWith('The owl', { card: { id: 'q1', choiceIds: ['owl'] } });
  });
});
