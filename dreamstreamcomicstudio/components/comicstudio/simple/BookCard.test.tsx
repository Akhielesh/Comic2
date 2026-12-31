// KID-4 (docs/features/simple-creation.md § The Book card): a Simple start's whole book on one card. The work_plan card
// shows it while the 'book' plan is offered; Look, Length, Characters and In your book are free pickers (a patch with an
// Undo), Approve ("Make it!") is the one Approve and sends the total it shows; a short balance offers the shorter book that
// fits and, for a young creator, "Ask a grown-up for more" (never a top-up). Synthetic data only.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('../../chat/DictationButton', () => ({
  DictationButton: () => (
    <button type="button" data-testid="mic">
      mock-mic
    </button>
  )
}));

import type { StudioCaps } from '../../../shared/comic/capabilities';
import { bookOf as bookSettings, emptyRender, type Character, type ComicDoc, type StyleOption, type WorkPlan, type WorkPlanCard as WorkPlanCardData, type WorkStep } from '../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { chosenLookId } from '../../../shared/comic/keptLook';
import { getStylePreset, rankPresets } from '../../../shared/comic/stylePresets';
import { stepLabel } from '../../../shared/comic/workPlan';
import { WorkPlanCard } from '../conversation/cards/WorkPlanCard';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices } from '../conversation/testing/fixtures';
import { makeUndoEntry, type UndoEntry } from '../useUndo';
import { BOOK_LENGTHS, minutesWords, pagesWords } from '../../../shared/comic/bookShape';
import { takeLooksAsked } from '../style/openLooks';
import { BookCard, charactersWords, drawingLookOps } from './BookCard';

const SIMPLE = { simple: true } as Partial<StudioCaps> as StudioCaps;
const YOUNG = {
  simple: true,
  youngCreator: true
} as Partial<StudioCaps> as StudioCaps;
/** A Length tile's name. */
const lengthWords = (n: number) => `${pagesWords(n)} · ${minutesWords(n)}`;
const NO_DOLLARS = /\$\s?\d/;

beforeEach(() => {
  window.localStorage.clear();
  showDollarPrices();
});
afterEach(() => {
  cleanup();
  resetUsageStatus();
});

const step = (id: string, kind: WorkStep['kind'], usd: number, extra: Partial<WorkStep> = {}): WorkStep => ({
  id,
  kind,
  label: stepLabel(kind, extra.count, 'book'),
  usd,
  status: 'todo',
  ...extra
});
const STEPS: WorkStep[] = [
  step('b_plan', 'plan', 0.02, { count: 4 }),
  step('b_sheets', 'sheets', 0.08, { count: 2 }),
  step('b_pages', 'pages', 0.32, { count: 4 }),
  step('b_cover', 'cover', 0.08)
];
const bookOf = (over: Partial<WorkPlan> = {}): WorkPlan => ({
  id: 'wp_book',
  kind: 'book',
  status: 'proposed',
  steps: STEPS,
  createdAt: 1,
  ...over
});
const cardOf = (plan: WorkPlan): WorkPlanCardData => ({
  type: 'work_plan',
  id: 'card_book',
  planId: plan.id,
  kind: plan.kind,
  steps: plan.steps
});
const friend = (id: string, name: string, tier: Character['tier']): Character => ({ ...makeSampleDoc().cast[0], id, name, tier, refs: [] });
/** The sample comic's Style with no drawn looks waiting (one that is still being drawn would hold the card back). */
const sampleStyle = (): ComicDoc['style'] => ({ ...makeSampleDoc().style, options: [] });
/** A new comic: a story, its cast and a look, no page written yet. */
const docWith = (plan: WorkPlan | undefined, over: Partial<ComicDoc> = {}): ComicDoc => {
  const base = makeSampleDoc();
  return {
    ...base,
    brief: {
      ...base.brief,
      title: 'Bo and the Moon Kite',
      logline: 'Bo builds a kite that flies to the moon.'
    },
    format: { ...base.format, pageCount: 4 },
    // A start draws no looks of its own; a book that has some is "the drawn looks in the Look picker" below.
    style: { ...sampleStyle(), presetId: 'watercolor-storybook', refs: [], options: [] },
    cast: [friend('c_bo', 'Bo', 'lead'), friend('c_pip', 'Pip', 'support')],
    pages: [],
    planStatus: 'none',
    workPlan: plan,
    ...over
  };
};

/**
 * The Book card on a studio that keeps its doc and its undo stack as useStudio does: a patch applies its ops and records
 * its own inverse (makeUndoEntry), Undo applies the newest inverse. `seen` reads the doc as it stands.
 */
const LiveBook: React.FC<{ start: ComicDoc; caps: StudioCaps; seen: { doc?: ComicDoc } }> = ({ start, caps, seen }) => {
  const [doc, setDoc] = React.useState(start);
  const stack = React.useRef<UndoEntry[]>([]);
  seen.doc = doc;
  const studio = makeFakeStudio({
    doc,
    byok: true,
    caps,
    canUndo: stack.current.length > 0,
    patch: vi.fn(async (ops: DocOp[], opts?: { label?: string }) => {
      setDoc((cur) => {
        const entry = makeUndoEntry(cur, ops, { origin: 'user', label: opts?.label, at: 1 });
        if (entry) stack.current.push(entry);
        return applyOps(cur, ops);
      });
    }),
    undo: vi.fn(() => {
      const entry = stack.current.pop();
      if (entry) setDoc((cur) => applyOps(cur, entry.inverse));
    })
  });
  return <BookCard plan={doc.workPlan!} studio={studio} pickerPresentation="popover" />;
};

const drawingRef = {
  id: 'r_1',
  path: 'u/x/p/drawing.webp',
  source: 'upload',
  at: 1,
  photo: false
} as never;

describe('Book card words', () => {
  it('a length reads its pages and its reading minutes', () => {
    expect(lengthWords(4)).toBe('4 pages · about 3 minutes');
  });
  it('characters read as the lead and how many more', () => {
    expect(charactersWords([])).toBe('None yet');
    expect(charactersWords([{ name: 'Bo', tier: 'lead' }])).toBe('Bo');
    expect(
      charactersWords([
        { name: 'Pip', tier: 'support' },
        { name: 'Bo', tier: 'lead' },
        { name: 'Zed', tier: 'support' }
      ])
    ).toBe('Bo + 2');
  });
});

describe('the drawn looks in the Look picker', () => {
  const drawnDoc = (over: Partial<ComicDoc> = {}): ComicDoc => {
    const doc = docWith(bookOf(), over);
    const look = (id: string, name: string, ready = true): StyleOption => ({
      id,
      name,
      spec: `${name} words`,
      ...(doc.pages[0] ? { pageId: doc.pages[0].id } : {}),
      render: ready ? { status: 'ready', history: [], asset: { path: `u/x/${id}.webp`, source: 'generated', at: 1 } } : { status: 'failed', history: [], error: 'busy' }
    });
    return { ...doc, style: { ...doc.style, presetId: undefined, lead: undefined, refs: [], status: 'drafted', options: [look('lk_1', 'Noir ink'), look('lk_2', 'Webtoon'), look('lk_3', 'Retro pop', false)] } };
  };
  const looksOf = (doc: ComicDoc, extra: Parameters<typeof makeFakeStudio>[0] = {}) => {
    const studio = makeFakeStudio({ doc, byok: true, ...extra });
    render(<BookCard plan={doc.workPlan!} studio={studio} pickerPresentation="popover" initialPicker="look" />);
    return { studio, tiles: within(screen.getByRole('radiogroup', { name: 'Looks' })).getAllByRole('radio') };
  };

  it('come first, the ones that came out; a tap is the look card’s own free choice, said on the card', async () => {
    const { studio, tiles } = looksOf(drawnDoc());
    expect(tiles.map((t) => t.getAttribute('data-picker-tile')).slice(0, 2)).toEqual(['lk_1', 'lk_2']);
    expect(tiles.some((t) => t.getAttribute('data-picker-tile') === 'lk_3')).toBe(false);
    fireEvent.click(tiles[1]);
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'lk_2' }));
    expect(await screen.findByText(/Your book now uses Webtoon/)).toBeInTheDocument();
  });

  const samples = (doc: ComicDoc) => rankPresets(doc, { withSampleArt: true });

  it('the drawn look the book uses is not offered again as the sample look of the same name', () => {
    const doc = drawnDoc();
    const [id] = samples(doc);
    const name = getStylePreset(id)!.name;
    const used = { ...doc, style: { ...doc.style, status: 'locked' as const, chosen: true, name, spec: doc.style.options[0].spec, options: [{ ...doc.style.options[0], name }, doc.style.options[1]] } };
    expect(chosenLookId(used)).toBe('lk_1');
    const { tiles } = looksOf(used);
    expect(tiles.map((t) => t.getAttribute('data-picker-tile'))).toEqual(['lk_1', 'lk_2', ...samples(used).filter((s) => s !== id)]);
    expect(tiles.filter((t) => t.getAttribute('aria-checked') === 'true')).toEqual([tiles[0]]);
  });

  const idsOf = (tiles: HTMLElement[]) => tiles.map((t) => t.getAttribute('data-picker-tile'));
  /** Written pages, the first `n` of them drawn. */
  const withDrawnPages = (n: number): Partial<ComicDoc> => ({
    planStatus: 'approved',
    pages: makeSampleDoc().pages.map((p, i) => ({ ...p, render: i < n ? { ...emptyRender(), status: 'ready' as const, asset: { path: `u/x/p/page_${i}.webp`, source: 'generated' as const, at: 1 } } : emptyRender() }))
  });

  it('every look is one list: four drawn ones, the drawing they brought, then all six sample looks', () => {
    const doc = drawnDoc();
    const ready = (id: string, name: string): StyleOption => ({ ...doc.style.options[0], id, name });
    const { tiles } = looksOf({
      ...doc,
      style: { ...doc.style, refs: [drawingRef], options: [...doc.style.options.slice(0, 2), ready('lk_4', 'Ligne claire'), ready('lk_5', 'Retro pop')] }
    });
    expect(samples(doc)).toHaveLength(6);
    expect(idsOf(tiles)).toEqual(['lk_1', 'lk_2', 'lk_4', 'lk_5', 'drawing', ...samples(doc)]);
    expect(tiles.filter((t) => t.getAttribute('aria-checked') === 'true')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Different ones' })).toBeNull();
    // Three in a row beside the card; two in a phone's sheet, where the pictures and names stay readable at 320 px.
    expect(tiles[0].parentElement!.style.gridTemplateColumns).toContain('repeat(3');
    cleanup();
    render(<BookCard plan={doc.workPlan!} studio={makeFakeStudio({ doc, byok: true })} pickerPresentation="sheet" initialPicker="look" />);
    expect(within(screen.getByRole('radiogroup', { name: 'Looks' })).getAllByRole('radio')[0].parentElement!.style.gridTemplateColumns).toContain('repeat(2');
  });

  it('"All looks" closes the picker and opens the Look tab; nothing is chosen', async () => {
    const { studio } = looksOf(drawnDoc());
    fireEvent.click(screen.getByRole('button', { name: 'All looks' }));
    expect(studio.setTab).toHaveBeenCalledTimes(1);
    expect(studio.setTab).toHaveBeenCalledWith('style');
    // The tab opens where the looks are, once.
    expect([takeLooksAsked(), takeLooksAsked()]).toEqual([true, false]);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Pick a look' })).toBeNull());
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.patch).not.toHaveBeenCalled();
    cleanup();
    // As the chat shows it, too.
    const doc = drawnDoc();
    const chat = makeFakeStudio({ doc, byok: true });
    render(<WorkPlanCard card={cardOf(bookOf())} studio={chat} />);
    fireEvent.click(screen.getByRole('button', { name: /^Look: / }));
    fireEvent.click(await screen.findByRole('button', { name: 'All looks' }));
    expect(chat.setTab).toHaveBeenCalledWith('style');
  });

  it('one the content check holds back, over the comic’s rating or failed, is not offered here, and never shown beside the rows', () => {
    const doc = drawnDoc();
    const [one, two] = doc.style.options;
    const held = (o: StyleOption, safety: NonNullable<StyleOption['render']['asset']>['safety']): StyleOption => ({ ...o, render: { ...o.render, asset: { ...o.render.asset!, safety } } });
    const over = held(one, { assessed: 'PG-13', by: 'check', at: 1 });
    const { tiles } = looksOf({
      ...doc,
      settings: { ...doc.settings, rating: 'G' },
      style: { ...doc.style, status: 'locked', name: over.name, spec: over.spec, board: over.render.asset, options: [over, held(two, { assessed: 'X', by: 'check', at: 1 }), doc.style.options[2]] }
    });
    expect(idsOf(tiles)).toEqual(samples(doc));
    expect(document.querySelector('[data-book-look-art]')).not.toBeNull();
    expect(document.querySelector('[data-book-look-art] img')?.getAttribute('src') ?? '').not.toContain('lk_1');
  });

  it('with pages drawn a tap asks once, in the same words as everywhere; Keep changes nothing and gives the tile the focus back', async () => {
    const { studio, tiles } = looksOf(drawnDoc(withDrawnPages(2)));
    for (const tile of [tiles[1], tiles.find((t) => t.getAttribute('data-picker-tile') === 'noir-ink')!]) {
      const name = tile.getAttribute('aria-label')!.split(' · ')[0];
      tile.focus();
      fireEvent.click(tile);
      const ask = await screen.findByRole('alertdialog', { name: `Switch to ${name}?` });
      expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
      expect(ask).toHaveTextContent(/2 pages .* out of date\. Nothing is (re)?drawn( again)? until you ask\./);
      fireEvent.click(within(ask).getByRole('button', { name: /^Keep / }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(tile).toHaveFocus();
    }
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.patch).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Pick a look' })).toBeInTheDocument();
  });

  it('Switch look applies it once, closes the picker and says so', async () => {
    const { studio, tiles } = looksOf(drawnDoc(withDrawnPages(1)));
    fireEvent.click(tiles[1]);
    fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Switch to Webtoon?' })).getByRole('button', { name: 'Switch look' }));
    expect(await screen.findByText(/Your book now uses Webtoon/)).toBeInTheDocument();
    expect(studio.act).toHaveBeenCalledTimes(1);
    expect(studio.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'lk_2' });
    expect(screen.queryByRole('dialog', { name: 'Pick a look' })).toBeNull();
    cleanup();
    // A sample look the same way: one patch, not one per question.
    const again = looksOf(drawnDoc(withDrawnPages(1)));
    fireEvent.click(again.tiles.find((t) => t.getAttribute('data-picker-tile') === 'noir-ink')!);
    fireEvent.click(within(await screen.findByRole('alertdialog', { name: 'Switch to Noir ink?' })).getByRole('button', { name: 'Switch look' }));
    await waitFor(() => expect(again.studio.patch).toHaveBeenCalledTimes(1));
    expect(again.studio.act).not.toHaveBeenCalled();
  });

  it('a question left open is gone when the picker is opened again', async () => {
    const { studio, tiles } = looksOf(drawnDoc(withDrawnPages(1)));
    fireEvent.click(tiles[1]);
    await screen.findByRole('alertdialog');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    if (!screen.queryByRole('dialog', { name: 'Pick a look' })) fireEvent.click(screen.getByRole('button', { name: /^Look: / }));
    await screen.findByRole('dialog', { name: 'Pick a look' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('with written pages and nothing drawn there is no question: it applies at once', async () => {
    const { studio, tiles } = looksOf(drawnDoc(withDrawnPages(0)));
    fireEvent.click(tiles[1]);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'lk_2' }));
  });

  it('a chosen drawn look and the drawing they brought are never both the look, and "Your drawing" takes the drawn look away', async () => {
    const doc = drawnDoc();
    const [one] = doc.style.options;
    const chosen: ComicDoc = { ...doc, style: { ...doc.style, refs: [drawingRef], status: 'locked', name: one.name, spec: one.spec, board: one.render.asset, chosen: true } };
    const { studio, tiles } = looksOf(chosen);
    expect(idsOf(tiles.filter((t) => t.getAttribute('aria-checked') === 'true'))).toEqual(['lk_1']);
    expect(screen.getByText('Noir ink', { selector: '[data-book-row="look"] *' })).toBeInTheDocument();
    fireEvent.click(tiles.find((t) => t.getAttribute('data-picker-tile') === 'drawing')!);
    await waitFor(() => expect(studio.patch).toHaveBeenCalledTimes(1));
    const after = applyOps(chosen, drawingLookOps(chosen));
    expect(after.style.status).toBe('empty');
    expect(after.style.board ?? undefined).toBeUndefined();
    expect(after.style.refs).toHaveLength(1);
    expect(after.style.options).toHaveLength(3);
  });

  it('while their drawings lead, a drawn look chosen before is offered again, not marked as the look', async () => {
    const doc = drawnDoc();
    const [one] = doc.style.options;
    const led: ComicDoc = { ...doc, style: { ...doc.style, refs: [drawingRef], lead: 'samples', strength: 'exact', status: 'locked', name: one.name, spec: one.spec, board: one.render.asset } };
    const { studio, tiles } = looksOf(led, { caps: { ...SIMPLE, styleSamples: true } as StudioCaps });
    expect(idsOf(tiles.filter((t) => t.getAttribute('aria-checked') === 'true'))).toEqual(['drawing']);
    fireEvent.click(tiles[0]);
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'pick_style', optionId: 'lk_1', switchFrom: 'samples' }));
  });

  it('a refused choice is never said to have happened', async () => {
    const act = vi.fn(async () => ({ ok: false, gated: false, aborted: false, retryable: false, error: 'That look is no longer available.' }));
    const { tiles } = looksOf(drawnDoc(), { act: act as never });
    fireEvent.click(tiles[0]);
    await waitFor(() => expect(act).toHaveBeenCalled());
    expect(screen.queryByText(/Your book now uses/)).toBeNull();
  });

  it('the chosen one shows its picture beside the rows and is checked', () => {
    const doc = drawnDoc();
    const [one] = doc.style.options;
    const { tiles } = looksOf({ ...doc, style: { ...doc.style, status: 'locked', name: one.name, spec: one.spec, board: one.render.asset, chosen: true } });
    expect(tiles[0]).toHaveAttribute('aria-checked', 'true');
    expect(document.querySelector('[data-book-look-art] img')).toHaveAttribute('src', expect.stringContaining('lk_1'));
  });
});

describe('Book card', () => {
  it('the work_plan card shows an offered book as the Book card: a picture of the look, three rows, what is in it, one Approve', () => {
    const studio = makeFakeStudio({ doc: docWith(bookOf({ left: { usd: 4.2 } })), byok: true, caps: YOUNG });
    render(<WorkPlanCard card={cardOf(bookOf({ left: { usd: 4.2 } }))} studio={studio} />);
    const card = screen.getByRole('region', { name: 'Your book' });
    expect(card.querySelector('[data-book-card]')).not.toBeNull();
    expect(within(card).getByText('Bo and the Moon Kite')).toBeInTheDocument();
    // The story is told in the chat, never again here.
    expect(within(card).queryByText('Bo builds a kite that flies to the moon.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Look: Storybook watercolor. Change' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Length: 4 pages. Change' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Characters: Bo + 1. Change' })).toBeInTheDocument();
    expect(card.querySelector('[data-book-look-art]')).toHaveAttribute('aria-hidden');
    expect(screen.getByTestId('book-parts-row')).toHaveTextContent('4 pages');
    // A young or simple voice reads Make it!, with the whole price on it, and nothing else says a total.
    const make = screen.getByRole('button', { name: /^Make it! · .*, the whole book$/ });
    expect(make).toHaveTextContent('Make it! · ≈ $0.50');
    expect(within(card).queryByText(/total/i)).toBeNull();
    // Under it, one small line: the look it is drawn in and what is left. It describes the button.
    const facts = screen.getByTestId('book-facts');
    expect(facts).toHaveTextContent('Drawn in Storybook watercolor · $4.20 left on your key.');
    expect(make).toHaveAttribute('aria-describedby', facts.id);
    // Six controls: Look, Length, Characters, Change, the Approve and Not now.
    expect(within(card).getAllByRole('button')).toHaveLength(6);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('the rows name themselves in their own words and are 44 px tall for a finger', () => {
    render(<WorkPlanCard card={cardOf(bookOf())} studio={makeFakeStudio({ doc: docWith(bookOf()), byok: true, caps: YOUNG })} />);
    const rows = Array.from(document.querySelectorAll('[data-book-row]'));
    expect(rows.map((r) => r.getAttribute('data-book-row'))).toEqual(['look', 'length', 'characters']);
    for (const row of rows) {
      // Voice control can say what the row shows: no written-out name over its own words.
      expect(row).not.toHaveAttribute('aria-label');
      expect((row.getAttribute('class') || '').split(/\s+/)).toContain('min-h-11');
    }
  });

  it('while a look or a question is still open the card is one line without a price or a button, and comes back by itself', () => {
    const looks = docWith(bookOf(), {
      conversation: [{ id: 'm1', role: 'assistant', text: '', at: 1, cards: [{ type: 'style_presets', id: 'sp1', presetIds: ['noir-ink', 'watercolor-storybook'] }] }]
    });
    const studio = makeFakeStudio({ doc: looks, byok: true, caps: SIMPLE });
    const view = render(<WorkPlanCard card={cardOf(bookOf())} studio={studio} />);
    const card = screen.getByRole('region', { name: 'Your book' });
    expect(card).toHaveTextContent('Your book waits for your look');
    expect(within(card).queryAllByRole('button')).toHaveLength(0);
    expect(card.textContent).not.toMatch(NO_DOLLARS);
    // The strip's "next" never lands on a card that has nothing to approve.
    expect(card).not.toHaveAttribute('data-approval-open');
    view.rerender(<WorkPlanCard card={cardOf(bookOf())} studio={{ ...studio, doc: docWith(bookOf()) }} />);
    expect(screen.getByRole('button', { name: /^Approve · / })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Your book' })).toHaveAttribute('data-approval-open');
  });

  it('while the pages are being written the card says so, without a price', () => {
    const doc = docWith(bookOf(), { directorDraft: { status: 'planning', idea: 'Bo builds a kite.' } });
    render(<BookCard plan={bookOf()} studio={makeFakeStudio({ doc, byok: true, caps: SIMPLE })} />);
    expect(screen.getByRole('region', { name: 'Your book' })).toHaveTextContent(/writing the pages/);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a card a reply moved says how the price moved, once; a card that did not move says nothing about it', () => {
    const moved = bookOf({ was: { usd: 0.3, reason: 'pages', n: 4 } });
    const { unmount } = render(<BookCard plan={moved} studio={makeFakeStudio({ doc: docWith(moved), byok: true, caps: SIMPLE })} />);
    expect(document.querySelector('[data-book-moved]')).toHaveTextContent(/^4 pages now, so it went from .*\$0\.30 to .*\$0\.50\.$/);
    unmount();
    render(<BookCard plan={bookOf()} studio={makeFakeStudio({ doc: docWith(bookOf()), byok: true, caps: SIMPLE })} />);
    expect(document.querySelector('[data-book-moved]')).toBeNull();
  });

  it('a person on their included usage never reads a dollar anywhere on the card, the parts and the step prices included', async () => {
    showUsagePrices();
    const plan = bookOf({ left: { pct: 40 }, was: { usd: 0.3, reason: 'pages', n: 4 } });
    render(<BookCard plan={plan} studio={makeFakeStudio({ doc: docWith(plan), caps: null })} pickerPresentation="popover" />);
    expect(document.body.textContent).not.toMatch(NO_DOLLARS);
    fireEvent.click(screen.getByRole('button', { name: 'Change what is in your book' }));
    const dialog = await screen.findByRole('dialog', { name: 'In your book' });
    expect(within(dialog).getAllByTestId('work-step-price').length).toBe(4);
    expect(dialog.textContent).not.toMatch(NO_DOLLARS);
  });

  it('Make it! sends the one approval with the total it shows; Not now spends nothing', async () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: YOUNG
    });
    render(<BookCard plan={bookOf()} studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: /^Make it! · / }));
    await waitFor(() =>
      expect(studio.act).toHaveBeenCalledWith({
        type: 'approve_work_plan',
        planId: 'wp_book',
        quotedUsd: 0.5
      })
    );
    cleanup();
    const later = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: YOUNG
    });
    render(<BookCard plan={bookOf()} studio={later} />);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() =>
      expect(later.act).toHaveBeenCalledWith({
        type: 'decline_work_plan',
        planId: 'wp_book'
      })
    );
    expect(later.act).toHaveBeenCalledTimes(1);
  });

  it('a grown-up’s voice reads Approve, the same one approval', () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: null
    });
    render(<BookCard plan={bookOf()} studio={studio} />);
    expect(screen.getByRole('button', { name: /^Approve · .*, the whole book$/ })).toBeInTheDocument();
  });

  it('Length opens a picker of picture tiles; arrows move, a pick patches the page count for free with an Undo', async () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: SIMPLE,
      canUndo: true
    });
    render(<BookCard plan={bookOf()} studio={studio} pickerPresentation="popover" />);
    const tile = screen.getByRole('button', { name: /^Length: / });
    fireEvent.click(tile);
    const dialog = await screen.findByRole('dialog', { name: 'How long' });
    const radios = within(dialog).getAllByRole('radio');
    // The lengths are bookShape.ts's (owner decision 5), the one list the server's shorter book reads too.
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual(BOOK_LENGTHS.map(lengthWords));
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
    expect(radios[0]).toHaveAttribute('tabindex', '0');
    radios[0].focus();
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(document.activeElement).toBe(radios[1]);
    fireEvent.keyDown(radios[1], { key: 'End' });
    expect(document.activeElement).toBe(radios[2]);
    fireEvent.click(radios[1]);
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'format', patch: { pageCount: 6 } }], { label: '6 pages' }));
    expect(studio.act).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Changed to 6 pages · Undo'));
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
    expect(studio.undo).toHaveBeenCalledTimes(1);
  });

  it('the comic’s own count joins the Length tiles when it is none of the book lengths, and is the picked one', async () => {
    const studio = makeFakeStudio({ doc: docWith(bookOf(), { format: { ...makeSampleDoc().format, pageCount: 12 } }), byok: true, caps: SIMPLE });
    render(<BookCard plan={bookOf()} studio={studio} pickerPresentation="popover" />);
    fireEvent.click(screen.getByRole('button', { name: /^Length: / }));
    const dialog = await screen.findByRole('dialog', { name: 'How long' });
    const radios = within(dialog).getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-label'))).toEqual([...BOOK_LENGTHS, 12].map(lengthWords));
    expect(radios[radios.length - 1]).toHaveAttribute('aria-checked', 'true');
  });

  it('Escape closes a picker and puts focus back on its tile', async () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: SIMPLE
    });
    render(<BookCard plan={bookOf()} studio={studio} pickerPresentation="popover" />);
    const tile = screen.getByRole('button', { name: /^Length: / });
    tile.focus();
    fireEvent.click(tile);
    const dialog = await screen.findByRole('dialog', { name: 'How long' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'How long' })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(tile));
  });

  it('Look picks a sample look as a free style patch (no server action); a drawing the child brought shows as the look', async () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: SIMPLE
    });
    render(<BookCard plan={bookOf()} studio={studio} pickerPresentation="popover" />);
    fireEvent.click(screen.getByRole('button', { name: /^Look: / }));
    const dialog = await screen.findByRole('dialog', { name: 'Pick a look' });
    const other = within(dialog)
      .getAllByRole('radio')
      .find((r) => r.getAttribute('aria-checked') === 'false')!;
    fireEvent.click(other);
    const id = other.getAttribute('data-picker-tile');
    await waitFor(() =>
      expect(studio.patch).toHaveBeenCalledWith(
        expect.arrayContaining([expect.objectContaining({ op: 'style', patch: expect.objectContaining({ presetId: id }) })]),
        { label: expect.stringMatching(/^look: /) }
      )
    );
    expect(studio.act).not.toHaveBeenCalled();
    cleanup();
    const drawn = docWith(bookOf(), {
      style: {
        ...sampleStyle(),
        options: [],
        presetId: undefined,
        refs: [drawingRef]
      }
    });
    render(<BookCard plan={bookOf()} studio={makeFakeStudio({ doc: drawn, byok: true, caps: SIMPLE })} />);
    expect(
      screen.getByRole('button', {
        name: 'Look: Your drawing. Change'
      })
    ).toBeInTheDocument();
  });

  it('Undo after a Look pick brings the look before it back, not an earlier pick', async () => {
    const seen: { doc?: ComicDoc } = {};
    render(<LiveBook start={docWith(bookOf())} caps={SIMPLE} seen={seen} />);
    // An earlier pick first (Length), then the look.
    fireEvent.click(screen.getByRole('button', { name: /^Length: / }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'How long' })).getAllByRole('radio')[1]);
    await waitFor(() => expect(seen.doc?.format.pageCount).toBe(6));
    fireEvent.click(screen.getByRole('button', { name: /^Look: / }));
    const other = within(await screen.findByRole('dialog', { name: 'Pick a look' }))
      .getAllByRole('radio')
      .find((r) => r.getAttribute('aria-checked') === 'false')!;
    const picked = other.getAttribute('data-picker-tile');
    fireEvent.click(other);
    await waitFor(() => expect(seen.doc?.style.presetId).toBe(picked));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/Changed the look to .+ · Undo/));
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(seen.doc?.style.presetId).toBe('watercolor-storybook'));
    // The Length pick stays.
    expect(seen.doc?.format.pageCount).toBe(6);
  });

  it('"Your drawing" is a real pick: it takes the sample look away (the drawings stay), with its own Undo', async () => {
    const seen: { doc?: ComicDoc } = {};
    const start = docWith(bookOf(), {
      style: { ...sampleStyle(), options: [], status: 'drafted', presetId: 'watercolor-storybook', name: 'Watercolor', spec: 'Soft washes', refs: [drawingRef] }
    });
    render(<LiveBook start={start} caps={SIMPLE} seen={seen} />);
    fireEvent.click(screen.getByRole('button', { name: /^Look: / }));
    const dialog = await screen.findByRole('dialog', { name: 'Pick a look' });
    const mine = within(dialog).getByRole('radio', { name: /Your drawing/ });
    expect(mine).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(mine);
    await waitFor(() => expect(seen.doc?.style.presetId ?? undefined).toBeUndefined());
    expect(seen.doc?.style.refs).toHaveLength(1);
    expect(seen.doc?.style.spec ?? undefined).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Look: Your drawing. Change' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Changed the look to your drawing · Undo'));
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(seen.doc?.style.presetId).toBe('watercolor-storybook'));
    // Nothing to take away when no sample look is set.
    expect(drawingLookOps({ style: { ...start.style, presetId: undefined } })).toEqual([]);
  });

  it('with the drawings leading (COMIC_STYLE_SAMPLES), a look and then "Your drawing" hands the look back to the drawings', async () => {
    const seen: { doc?: ComicDoc } = {};
    const ON = { ...SIMPLE, styleSamples: true } as StudioCaps;
    // As the Simple start leaves it: the drawing in Style, leading, the look drafted (no preset).
    const start = docWith(bookOf(), {
      style: { ...sampleStyle(), options: [], status: 'drafted', presetId: undefined, name: undefined, spec: '', board: undefined, refs: [drawingRef], lead: 'samples', strength: 'exact' }
    });
    render(<LiveBook start={start} caps={ON} seen={seen} />);
    expect(screen.getByRole('button', { name: 'Look: Like your drawing. Change' })).toBeInTheDocument();
    // A sample look: the words lead again (the drawing stays in Style).
    fireEvent.click(screen.getByRole('button', { name: /^Look: / }));
    let dialog = await screen.findByRole('dialog', { name: 'Pick a look' });
    expect(within(dialog).getByRole('radio', { name: /Your drawing/ })).toHaveAttribute('aria-checked', 'true');
    const other = within(dialog)
      .getAllByRole('radio')
      .find((r) => r.getAttribute('data-picker-tile') !== 'drawing')!;
    fireEvent.click(other);
    await waitFor(() => expect(seen.doc?.style.presetId).toBe(other.getAttribute('data-picker-tile')));
    expect(seen.doc?.style.lead).toBeUndefined();
    expect(seen.doc?.style.refs).toHaveLength(1);
    // Back to "Your drawing": the drawings lead again, the look still counts as chosen.
    fireEvent.click(screen.getByRole('button', { name: /^Look: / }));
    dialog = await screen.findByRole('dialog', { name: 'Pick a look' });
    const mine = within(dialog).getByRole('radio', { name: /Your drawing/ });
    expect(mine).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(mine);
    await waitFor(() => expect(seen.doc?.style.lead).toBe('samples'));
    expect(seen.doc?.style.strength).toBe('exact');
    expect(seen.doc?.style.presetId ?? undefined).toBeUndefined();
    expect(seen.doc?.style.status).toBe('drafted');
    expect(screen.getByRole('button', { name: 'Look: Like your drawing. Change' })).toBeInTheDocument();
    // Flag off: today's patch, op for op (no lead).
    expect(drawingLookOps({ style: { ...start.style, lead: undefined, presetId: 'watercolor-storybook' } }).map((op) => op.op)).toEqual(['style']);
    // Even on a comic left led when the switch went off: nothing chosen, as today.
    const leftLed = drawingLookOps({ style: { ...start.style, presetId: 'watercolor-storybook' } });
    expect(leftLed.map((op) => (op.op === 'style' ? op.patch.status : op.op))).toEqual(['empty']);
  });

  it('"Start a comic like this" in Make my comic: the Look tile is the Studio Original\'s look, never "your drawing"', async () => {
    const seen: { doc?: ComicDoc } = {};
    const ON = { ...SIMPLE, styleSamples: true } as StudioCaps;
    const crop = (n: number) =>
      ({
        id: `k_${n}`,
        path: `u/x/p/ref/kit-${n}.webp`,
        source: 'library',
        at: 1,
        role: 'inspiration',
        addedBy: 'library',
        provenance: { kind: 'original', key: 'glass-hills', title: 'West of the Glass Hills', item: 'original:glass-hills' }
      }) as never;
    // As the create route leaves it (styleSource): the kit's crops in Style, leading at Inspired, no preset.
    const start = docWith(bookOf(), {
      style: { ...sampleStyle(), options: [], status: 'drafted', presetId: undefined, name: undefined, spec: '', board: undefined, refs: [crop(1), crop(2)], lead: 'samples', strength: 'inspired' }
    });
    render(<LiveBook start={start} caps={ON} seen={seen} />);
    const tile = screen.getByRole('button', { name: 'Look: West of the Glass Hills. Change' });
    expect(document.querySelector('[data-book-look-art] [data-kit-art="glass-hills"]')).not.toBeNull();
    expect(screen.queryByText(/your drawing/i)).toBeNull();
    fireEvent.click(tile);
    let dialog = await screen.findByRole('dialog', { name: 'Pick a look' });
    expect(within(dialog).queryByRole('radio', { name: /Your drawing/ })).toBeNull();
    expect(within(dialog).getByRole('radio', { name: /West of the Glass Hills/ })).toHaveAttribute('aria-checked', 'true');
    // A sample look: its words lead (the crops stay in Style).
    const other = within(dialog)
      .getAllByRole('radio')
      .find((r) => r.getAttribute('data-picker-tile') !== 'original')!;
    fireEvent.click(other);
    await waitFor(() => expect(seen.doc?.style.presetId).toBe(other.getAttribute('data-picker-tile')));
    expect(seen.doc?.style.lead).toBeUndefined();
    expect(seen.doc?.style.refs).toHaveLength(2);
    // Back to the Original's look: its crops lead again, as inspiration.
    fireEvent.click(screen.getByRole('button', { name: /^Look: / }));
    dialog = await screen.findByRole('dialog', { name: 'Pick a look' });
    fireEvent.click(within(dialog).getByRole('radio', { name: /West of the Glass Hills/ }));
    await waitFor(() => expect(seen.doc?.style.lead).toBe('samples'));
    expect(seen.doc?.style.strength).toBe('inspired');
    expect(seen.doc?.style.presetId ?? undefined).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Look: West of the Glass Hills. Change' })).toBeInTheDocument();
  });

  it('Characters: rename, add and take out a character, each a free patch', async () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: SIMPLE
    });
    render(<BookCard plan={bookOf()} studio={studio} pickerPresentation="popover" />);
    fireEvent.click(screen.getByRole('button', { name: /^Characters: / }));
    const dialog = await screen.findByRole('dialog', { name: 'Characters' });
    fireEvent.change(within(dialog).getByLabelText('A new character’s name'), {
      target: { value: 'Zed' }
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add a character' }));
    await waitFor(() =>
      expect(studio.patch).toHaveBeenCalledWith(
        [
          {
            op: 'character',
            id: expect.any(String),
            patch: { name: 'Zed', tier: 'support' }
          }
        ],
        { label: 'add Zed' }
      )
    );
    // Edits inside Characters keep the picker open for the next one.
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Remove Pip' })).not.toBeDisabled());
    expect(screen.getByRole('dialog', { name: 'Characters' })).toBe(dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove Pip' }));
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'character_remove', id: 'c_pip' }], { label: 'remove a character' }));
    await waitFor(() => expect(within(dialog).getByLabelText('Name of Bo')).not.toBeDisabled());
    const third = screen.getByRole('dialog', { name: 'Characters' });
    const name = within(third).getByLabelText('Name of Bo');
    fireEvent.change(name, { target: { value: 'Bobo' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'character', id: 'c_bo', patch: { name: 'Bobo' } }], { label: 'rename to Bobo' }));
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('a character’s name field follows the stored name when it is not being typed in (a trimmed rename, an Undo)', async () => {
    const seen: { doc?: ComicDoc } = {};
    render(<LiveBook start={docWith(bookOf())} caps={SIMPLE} seen={seen} />);
    fireEvent.click(screen.getByRole('button', { name: /^Characters: / }));
    const dialog = await screen.findByRole('dialog', { name: 'Characters' });
    const field = within(dialog).getByLabelText('Name of Bo') as HTMLInputElement;
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'Bobo' } });
    fireEvent.blur(field);
    await waitFor(() => expect(seen.doc?.cast.find((c) => c.id === 'c_bo')?.name).toBe('Bobo'));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Remove Bobo' })).not.toBeDisabled());
    // Undo brings the old name back into the field.
    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(seen.doc?.cast.find((c) => c.id === 'c_bo')?.name).toBe('Bo'));
    await waitFor(() => expect((within(dialog).getByLabelText('Name of Bo') as HTMLInputElement).value).toBe('Bo'));
  });

  it('In your book: what each step costs, the drawing\'s study a row of its own, all inside the one Approve', async () => {
    const plan = bookOf({ steps: [step('b_read', 'read', 0.01, { count: 1 }), ...STEPS] });
    const studio = makeFakeStudio({ doc: docWith(plan), byok: true, caps: { ...SIMPLE, styleSamples: true } as StudioCaps });
    render(<BookCard plan={plan} studio={studio} pickerPresentation="popover" />);
    fireEvent.click(screen.getByRole('button', { name: 'Change what is in your book' }));
    const dialog = await screen.findByRole('dialog', { name: 'In your book' });
    const rows = within(within(dialog).getByRole('list', { name: 'What each step costs' })).getAllByRole('listitem');
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent('Study your drawing');
    expect(within(rows[0]).getByTestId('work-step-price').textContent).toMatch(/\$0\.0/);
    expect(document.querySelector('[data-book-approve]')).toHaveTextContent('$0.51');
  });

  it('In your book: a part is one free change with its Undo, sent alone, and the panel stays open for the next one', async () => {
    const seen: { doc?: ComicDoc } = {};
    render(<LiveBook start={docWith(bookOf())} caps={SIMPLE} seen={seen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change what is in your book' }));
    const dialog = await screen.findByRole('dialog', { name: 'In your book' });
    const was = bookSettings(seen.doc!);
    fireEvent.click(within(dialog).getByRole('switch', { name: /Back cover/ }));
    await waitFor(() => expect(bookSettings(seen.doc!).backCover).not.toBe(was.backCover));
    expect({ ...bookSettings(seen.doc!), backCover: was.backCover }).toEqual(was);
    expect(screen.getByRole('dialog', { name: 'In your book' })).toBeInTheDocument();
    fireEvent.click(within(document.querySelector('[data-book-status]') as HTMLElement).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(bookSettings(seen.doc!)).toEqual(was));
  });

  it('In your book: who it is for is one tap; a young creator and a picture book are never offered "Teens and up"', async () => {
    const studio = makeFakeStudio({ doc: docWith(bookOf()), byok: true, caps: SIMPLE });
    const { unmount } = render(<BookCard plan={bookOf()} studio={studio} pickerPresentation="popover" initialPicker="parts" />);
    let group = within(await screen.findByRole('dialog', { name: 'In your book' })).getByRole('radiogroup', { name: 'Who it’s for' });
    expect(within(group).getAllByRole('radio').map((r) => r.textContent)).toEqual(['Little kids', 'Kids', 'Teens and up']);
    fireEvent.click(within(group).getByRole('radio', { name: 'Little kids' }));
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'brief', patch: { audience: 'Little kids' } }], { label: 'for little kids' }));
    unmount();
    const young = makeFakeStudio({ doc: docWith(bookOf()), byok: true, caps: YOUNG });
    const again = render(<BookCard plan={bookOf()} studio={young} pickerPresentation="popover" initialPicker="parts" />);
    group = within(await screen.findByRole('dialog', { name: 'In your book' })).getByRole('radiogroup', { name: 'Who it’s for' });
    expect(within(group).queryByRole('radio', { name: 'Teens and up' })).toBeNull();
    again.unmount();
    const base = makeSampleDoc();
    const picture = makeFakeStudio({ doc: docWith(bookOf(), { format: { ...base.format, kind: 'storybook', pageCount: 4 } }), byok: true, caps: SIMPLE });
    render(<BookCard plan={bookOf()} studio={picture} pickerPresentation="popover" initialPicker="parts" />);
    group = within(await screen.findByRole('dialog', { name: 'In your book' })).getByRole('radiogroup', { name: 'Who it’s for' });
    expect(within(group).queryByRole('radio', { name: 'Teens and up' })).toBeNull();
  });

  it('"Show me the pages before you draw" sends its stop with the one Approve, says what it does and is remembered', async () => {
    const doc = docWith(bookOf(), { id: 'comic_first' });
    const studio = makeFakeStudio({ doc, byok: true, caps: SIMPLE });
    const { unmount } = render(<BookCard plan={bookOf()} studio={studio} pickerPresentation="popover" initialPicker="parts" />);
    const flag = within(await screen.findByRole('dialog', { name: 'In your book' })).getByRole('switch', { name: /Show me the pages before you draw/ });
    // The server's tick is the start: off here.
    expect(flag).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(flag);
    expect(screen.getByTestId('book-facts')).toHaveTextContent(/I write the pages first \(.*0\.02\), then ask you before I draw\.$/);
    unmount();
    // The card moved into a newer reply: the choice stays with the comic.
    render(<BookCard plan={bookOf({ id: 'wp_moved' })} studio={{ ...studio, doc: { ...doc, workPlan: bookOf({ id: 'wp_moved' }) } }} />);
    fireEvent.click(screen.getByRole('button', { name: /^Approve · / }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith({ type: 'approve_work_plan', planId: 'wp_moved', quotedUsd: 0.5, checkpoints: ['b_sheets'] }));
  });

  it('a balanced book comes with the stop on: the Approve sends the server’s own tick back', async () => {
    const plan = bookOf({ steps: [STEPS[0], { ...STEPS[1], checkpoint: true }, STEPS[2], STEPS[3]] });
    const studio = makeFakeStudio({ doc: docWith(plan, { id: 'comic_balanced' }), byok: true, caps: null });
    render(<BookCard plan={plan} studio={studio} />);
    expect(screen.getByTestId('book-facts')).toHaveTextContent('then ask you before I draw.');
    fireEvent.click(screen.getByRole('button', { name: /^Approve · / }));
    await waitFor(() => expect(studio.act).toHaveBeenCalledWith(expect.objectContaining({ type: 'approve_work_plan', checkpoints: ['b_sheets'] })));
  });

  it('once the pages are written, Length is their real number: it opens the list, never changes the count, and offers no shorter book', async () => {
    const base = makeSampleDoc();
    const pages = base.pages.slice(0, 2).map((p, i) => ({ ...p, n: i + 1, summary: `Beat ${i + 1}` }));
    const plan = bookOf({ steps: STEPS.slice(1), short: {} });
    // The count asked for (6) is not the count written (2).
    const doc = docWith(plan, { pages, format: { ...base.format, pageCount: 6 } });
    const studio = makeFakeStudio({ doc, byok: true, caps: SIMPLE });
    render(<BookCard plan={plan} studio={studio} pickerPresentation="popover" />);
    fireEvent.click(screen.getByRole('button', { name: 'Length: 2 pages. Change' }));
    const dialog = await screen.findByRole('dialog', { name: 'Your pages' });
    expect(dialog).toHaveTextContent('Want it longer or shorter? Tell me in the chat.');
    expect(within(dialog).queryByRole('radio')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: /^Page 2 Beat 2$/ }));
    expect(studio.openPage).toHaveBeenCalledWith(pages[1].id);
    expect(studio.patch).not.toHaveBeenCalled();
    // Short on money: what it needs, without a shorter book that would throw written pages away.
    expect(document.querySelector('[data-book-short]')).toHaveTextContent(/^This needs/);
    expect(document.querySelector('[data-book-fits]')).toBeNull();
  });

  it('a young creator who is short: the shorter book that fits as a free tile and Ask a grown-up, never a top-up or dollars', async () => {
    showUsagePrices();
    const plan = bookOf({ left: { pct: 0.8 }, short: { fits: 4 } });
    const studio = makeFakeStudio({
      doc: docWith(plan, {
        format: { ...makeSampleDoc().format, pageCount: 6 }
      }),
      caps: YOUNG
    });
    render(<BookCard plan={plan} studio={studio} />);
    const short = document.querySelector('[data-book-short]') as HTMLElement;
    expect(short).toHaveTextContent('Ask a grown-up for more.');
    expect(document.body.textContent).not.toMatch(NO_DOLLARS);
    expect(screen.queryByRole('button', { name: /get more|top up|buy/i })).toBeNull();
    fireEvent.click(
      within(short).getByRole('button', {
        name: /^Make it 4 pages: that fits/
      })
    );
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'format', patch: { pageCount: 4 } }], { label: '4 pages' }));
  });

  it('short on an own key: the need is said in words ("This needs about $…"), never "about ≈"', () => {
    const plan = bookOf({ short: { fits: 4 } });
    const studio = makeFakeStudio({
      doc: docWith(plan, { format: { ...makeSampleDoc().format, pageCount: 6 } }),
      byok: true,
      caps: SIMPLE
    });
    render(<BookCard plan={plan} studio={studio} />);
    const need = document.querySelector('[data-book-short] p') as HTMLElement;
    expect(need).toHaveTextContent(/^This needs about \$\d/);
    expect(need.textContent).not.toMatch(/≈/);
  });

  it('running, the book keeps the stepper in book words under its own name', () => {
    const running = bookOf({
      status: 'running',
      approvedUsd: 0.5,
      approvedAt: 2,
      steps: STEPS.map((s, i) => ({
        ...s,
        status: i === 0 ? 'done' : i === 1 ? 'running' : 'todo'
      }))
    });
    const studio = makeFakeStudio({
      doc: docWith(running),
      byok: true,
      caps: SIMPLE
    });
    render(<WorkPlanCard card={cardOf(running)} studio={studio} />);
    expect(screen.getByRole('region', { name: 'Your book' }).querySelector('[data-book-card]')).toBeNull();
    expect(within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem')[0]).toHaveTextContent('Write the story');
    expect(screen.queryByRole('button', { name: /^Make it!/ })).toBeNull();
  });

  it('a pick that fails says nothing changed and leaves the pickers usable', async () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: SIMPLE,
      patch: vi.fn(async () => Promise.reject(new Error('offline')))
    });
    render(<BookCard plan={bookOf()} studio={studio} pickerPresentation="popover" />);
    fireEvent.click(screen.getByRole('button', { name: /^Length: / }));
    const dialog = await screen.findByRole('dialog', { name: 'How long' });
    await act(async () => {
      fireEvent.click(within(dialog).getAllByRole('radio')[2]);
    });
    await waitFor(() => expect(screen.getByRole('button', { name: /^Length: / })).not.toBeDisabled());
    expect(screen.getByRole('status')).toHaveTextContent('');
  });
});
