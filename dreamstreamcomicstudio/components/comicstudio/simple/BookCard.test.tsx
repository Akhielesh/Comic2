// KID-4 (docs/features/simple-creation.md § The Book card): a Simple start's whole book on one card. The work_plan card
// shows it while the 'book' plan is offered; Look, Length and Friends are free pickers (a patch or a free look, with an
// Undo), Make it! is the one Approve and sends the total it shows; a short balance offers the shorter book that fits and,
// for a young creator, "Ask a grown-up for more" (never a top-up). Synthetic data only.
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
import { emptyRender, type Character, type ComicDoc, type StyleOption, type WorkPlan, type WorkPlanCard as WorkPlanCardData, type WorkStep } from '../../../shared/comic/doc';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import { stepLabel } from '../../../shared/comic/workPlan';
import { WorkPlanCard } from '../conversation/cards/WorkPlanCard';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showDollarPrices, showUsagePrices } from '../conversation/testing/fixtures';
import { makeUndoEntry, type UndoEntry } from '../useUndo';
import { BOOK_LENGTHS } from '../../../shared/comic/bookShape';
import { BookCard, drawingLookOps, friendsWords, lengthWords, lookChoicesFor } from './BookCard';

const SIMPLE = { simple: true } as Partial<StudioCaps> as StudioCaps;
const YOUNG = {
  simple: true,
  youngCreator: true
} as Partial<StudioCaps> as StudioCaps;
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
    style: { ...base.style, presetId: 'watercolor-storybook', refs: [], options: [] },
    cast: [friend('c_bo', 'Bo', 'lead'), friend('c_pip', 'Pip', 'support')],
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
  it('friends read as the lead and how many more', () => {
    expect(friendsWords([])).toBe('No friends yet');
    expect(friendsWords([{ name: 'Bo', tier: 'lead' }])).toBe('Bo');
    expect(
      friendsWords([
        { name: 'Pip', tier: 'support' },
        { name: 'Bo', tier: 'lead' },
        { name: 'Zed', tier: 'support' }
      ])
    ).toBe('Bo + 2');
  });
  it('the Look picker offers three sample looks a page, and a next page brings different ones', () => {
    const doc = docWith(undefined);
    const first = lookChoicesFor(doc, 0);
    const next = lookChoicesFor(doc, 1);
    expect(first).toHaveLength(3);
    expect(next).toHaveLength(3);
    expect(next).not.toEqual(first);
  });
});

describe('the drawn looks in the Look picker', () => {
  const drawnDoc = (): ComicDoc => {
    const doc = docWith(bookOf());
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

  it('a refused choice is never said to have happened', async () => {
    const act = vi.fn(async () => ({ ok: false, gated: false, aborted: false, retryable: false, error: 'That look is no longer available.' }));
    const { tiles } = looksOf(drawnDoc(), { act: act as never });
    fireEvent.click(tiles[0]);
    await waitFor(() => expect(act).toHaveBeenCalled());
    expect(screen.queryByText(/Your book now uses/)).toBeNull();
  });

  it('the chosen one shows its picture on the Look tile and is checked', () => {
    const doc = drawnDoc();
    const [one] = doc.style.options;
    const { tiles } = looksOf({ ...doc, style: { ...doc.style, status: 'locked', name: one.name, spec: one.spec, board: one.render.asset, chosen: true } });
    expect(tiles[0]).toHaveAttribute('aria-checked', 'true');
    expect(document.querySelector('[data-book-tiles] img')).toHaveAttribute('src', expect.stringContaining('lk_1'));
  });
});

describe('Book card', () => {
  it('the work_plan card shows an offered book as the Book card: title, story, three tiles, the total, one Approve', () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf({ left: { usd: 4.2 } })),
      byok: true,
      caps: YOUNG
    });
    render(<WorkPlanCard card={cardOf(bookOf())} studio={studio} />);
    const card = screen.getByRole('region', { name: 'Your book' });
    expect(card.querySelector('[data-book-card]')).not.toBeNull();
    expect(within(card).getByText('Bo and the Moon Kite')).toBeInTheDocument();
    expect(within(card).getByText('Bo builds a kite that flies to the moon.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Look: .*\. Change$/ })).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: /^Length: 4 pages\. about 3 minutes\. Change$/
      })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Friends: Bo \+ 1\. Change$/ })).toBeInTheDocument();
    expect(screen.getByTestId('work-plan-total').textContent).toMatch(/\$0\.50/);
    expect(screen.getByTestId('work-plan-left').textContent).toBe('$4.20 left on your key');
    // A young or simple voice reads Make it!; the stepper's checkpoints and its "Plan of work" are not here.
    const make = screen.getByRole('button', {
      name: /^Make it! · .*, the whole book$/
    });
    expect(make).toHaveAttribute('aria-describedby', screen.getByTestId('work-plan-total').id);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText('Plan of work')).toBeNull();
  });

  it('the tiles name themselves in their own words, and sit three across only where their words fit', () => {
    const studio = makeFakeStudio({ doc: docWith(bookOf()), byok: true, caps: YOUNG });
    render(<WorkPlanCard card={cardOf(bookOf())} studio={studio} />);
    const tokens = (el: Element | null) => (el?.getAttribute('class') || '').split(/\s+/);
    // Voice control can say what the tile shows: no written-out name over its own words.
    for (const tile of Array.from(document.querySelectorAll('[data-book-tile]'))) expect(tile).not.toHaveAttribute('aria-label');
    // A phone's conversation column is too narrow for three tiles' words: each tile is a row of its own there, and the
    // row of tiles (the size container) puts them three across from 19rem.
    const grid = document.querySelector('[data-book-tiles]');
    expect(tokens(grid)).toEqual(expect.arrayContaining(['grid', 'grid-cols-1', '[@container(min-width:19rem)]:grid-cols-3']));
    expect(tokens(grid?.parentElement ?? null)).toContain('[container-type:inline-size]');
    const look = document.querySelector('[data-book-tile="look"]');
    expect(tokens(look)).toEqual(expect.arrayContaining(['flex-row', '[@container(min-width:19rem)]:flex-col']));
    // The picture never sizes the tile: it fills a box that is 4:3 above the words, or as tall as the words beside them.
    const art = look?.firstElementChild ?? null;
    expect(art).toHaveAttribute('aria-hidden');
    expect(tokens(art)).toEqual(expect.arrayContaining(['w-24', 'self-stretch', '[@container(min-width:19rem)]:aspect-[4/3]', '[@container(min-width:19rem)]:w-full']));
    expect(tokens(art?.firstElementChild ?? null)).toEqual(expect.arrayContaining(['absolute', 'inset-0']));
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
        ...makeSampleDoc().style,
        options: [],
        presetId: undefined,
        refs: [drawingRef]
      }
    });
    render(<BookCard plan={bookOf()} studio={makeFakeStudio({ doc: drawn, byok: true, caps: SIMPLE })} />);
    expect(
      screen.getByRole('button', {
        name: 'Look: Your drawing. Your drawing guides the look. Change'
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
      style: { ...makeSampleDoc().style, options: [], status: 'drafted', presetId: 'watercolor-storybook', name: 'Watercolor', spec: 'Soft washes', refs: [drawingRef] }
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
    expect(screen.getByRole('button', { name: 'Look: Your drawing. Your drawing guides the look. Change' })).toBeInTheDocument();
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
      style: { ...makeSampleDoc().style, options: [], status: 'drafted', presetId: undefined, name: undefined, spec: '', board: undefined, refs: [drawingRef], lead: 'samples', strength: 'exact' }
    });
    render(<LiveBook start={start} caps={ON} seen={seen} />);
    expect(screen.getByRole('button', { name: 'Look: Like your drawing. Your drawing guides the look. Change' })).toBeInTheDocument();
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
    expect(screen.getByRole('button', { name: 'Look: Like your drawing. Your drawing guides the look. Change' })).toBeInTheDocument();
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
      style: { ...makeSampleDoc().style, options: [], status: 'drafted', presetId: undefined, name: undefined, spec: '', board: undefined, refs: [crop(1), crop(2)], lead: 'samples', strength: 'inspired' }
    });
    render(<LiveBook start={start} caps={ON} seen={seen} />);
    const tile = screen.getByRole('button', { name: "Look: West of the Glass Hills. A Studio Original's look. Change" });
    expect(tile.querySelector('[data-kit-art="glass-hills"]')).not.toBeNull();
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
    expect(screen.getByRole('button', { name: "Look: West of the Glass Hills. A Studio Original's look. Change" })).toBeInTheDocument();
  });

  it('Friends: rename, add and take out a friend, each a free patch', async () => {
    const studio = makeFakeStudio({
      doc: docWith(bookOf()),
      byok: true,
      caps: SIMPLE
    });
    render(<BookCard plan={bookOf()} studio={studio} pickerPresentation="popover" />);
    fireEvent.click(screen.getByRole('button', { name: /^Friends: / }));
    const dialog = await screen.findByRole('dialog', { name: 'Friends' });
    fireEvent.change(within(dialog).getByLabelText('A new friend’s name'), {
      target: { value: 'Zed' }
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add a friend' }));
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
    // Edits inside Friends keep the picker open for the next one.
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Remove Pip' })).not.toBeDisabled());
    expect(screen.getByRole('dialog', { name: 'Friends' })).toBe(dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove Pip' }));
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'character_remove', id: 'c_pip' }], { label: 'remove a friend' }));
    await waitFor(() => expect(within(dialog).getByLabelText('Name of Bo')).not.toBeDisabled());
    const third = screen.getByRole('dialog', { name: 'Friends' });
    const name = within(third).getByLabelText('Name of Bo');
    fireEvent.change(name, { target: { value: 'Bobo' } });
    fireEvent.keyDown(name, { key: 'Enter' });
    await waitFor(() => expect(studio.patch).toHaveBeenCalledWith([{ op: 'character', id: 'c_bo', patch: { name: 'Bobo' } }], { label: 'rename to Bobo' }));
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('a friend’s name field follows the stored name when it is not being typed in (a trimmed rename, an Undo)', async () => {
    const seen: { doc?: ComicDoc } = {};
    render(<LiveBook start={docWith(bookOf())} caps={SIMPLE} seen={seen} />);
    fireEvent.click(screen.getByRole('button', { name: /^Friends: / }));
    const dialog = await screen.findByRole('dialog', { name: 'Friends' });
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

  it('"What happens" names only the friends who get a picture', async () => {
    // Bo still needs his picture; the crowd (an extra) never gets one.
    const undrawn = (c: Character): Character => ({ ...c, sheet: emptyRender() });
    const plan = bookOf({ steps: [STEPS[0], { ...STEPS[1], count: 1 }, STEPS[2], STEPS[3]] });
    const studio = makeFakeStudio({
      doc: docWith(plan, { cast: [undrawn(friend('c_bo', 'Bo', 'lead')), undrawn(friend('c_crowd', 'Crowd', 'extra'))] }),
      byok: true,
      caps: SIMPLE
    });
    render(<BookCard plan={plan} studio={studio} />);
    const happens = document.querySelector('[data-book-happens]') as HTMLElement;
    expect(happens).toHaveTextContent('I write the story · I draw Bo · I draw 4 pages and a cover');
    expect(happens.textContent).not.toMatch(/0 friends/);
  });

  it('with the drawings leading, "What happens" starts with studying the drawing, its own priced row of the one Approve', () => {
    const plan = bookOf({ steps: [step('b_read', 'read', 0.01, { count: 1 }), ...STEPS] });
    const studio = makeFakeStudio({ doc: docWith(plan), byok: true, caps: { ...SIMPLE, styleSamples: true } as StudioCaps });
    render(<BookCard plan={plan} studio={studio} />);
    const happens = document.querySelector('[data-book-happens]') as HTMLElement;
    expect(happens.querySelector('p')!.textContent).toMatch(/^I study your drawing · I write the story/);
    const rows = within(happens).getByRole('list', { name: 'Steps' }).querySelectorAll('li');
    expect(rows[0]).toHaveTextContent('Study your drawing');
    expect(rows[0].querySelector('[data-testid="work-step-price"]')!.textContent).toMatch(/\$0\.0/);
    // The total is the one Approve's, the read included.
    expect(screen.getByTestId('work-plan-total').textContent).toMatch(/\$0\.5/);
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
