// What the cards in the phone's Ask sheet open (docs/features/comic-studio-v4.md § One calm reply, § 6.11 In the chat),
// in the real shell over the real board. A place on the board (the reader, a page, a tab) comes on screen: the sheet
// stands down first and the focus is in that place. A layer that belongs to the card (the panel's fixes, the versions,
// the whole review) opens over the sheet, and the keyboard stays with it. Synthetic comic only; the studio below keeps
// its state as useStudio does, and no request leaves.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import React, { useCallback, useMemo, useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { bookReview, cardLines } from '../../shared/comic/bookReview';
import type { ClientAction, ComicDoc, Msg, NextStep, Page } from '../../shared/comic/doc';
import { ComicStudioShell } from './ComicStudio';
import { makeFakeStudio, makeSampleDoc, resetUsageStatus, showUsagePrices } from './conversation/testing/fixtures';
import { __resetPanelFixRuns, panelFixKey, rememberPanelFixRun } from './layout/panelFixModel';
import { backStackSettling, resetBackStack } from './mobile/backStack';
import { FormFactorProvider, formFactorFor } from './mobile/useFormFactor';
import type { BoardTab } from './types';
import type { ComicStudioController } from './useStudio';

vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-ask-sheet' } }) }));

const SLOW = { timeout: 15_000 };
const AT = 1_780_000_000_000;

// Screens that load on their first tap: loaded once here, so a wait below is for the opening itself.
beforeAll(async () => {
  await Promise.all([import('./layout/direct/PanelSheet'), import('./review/ReviewScreen'), import('./immersive/ImmersiveReader')]);
}, 60_000);
beforeEach(() => {
  window.localStorage.clear();
  resetBackStack();
  showUsagePrices(1);
});
afterEach(async () => {
  cleanup();
  resetUsageStatus();
  __resetPanelFixRuns();
  // The closed layers' step back in the history lands here, not in the next test.
  await waitFor(() => expect(backStackSettling()).toBe(false));
});

const picture = (name: string, at: number) => ({ path: `u/x/p/${name}.webp`, w: 1024, h: 1536, source: 'generated' as const, at });
/** Two drawn pages: page 1 is fine and has an earlier take, page 2 has a fault in panel 2. */
const comic = (steps: NextStep[] = []): ComicDoc => {
  const base = makeSampleDoc();
  const template = base.pages[0];
  const pages = [1, 2].map((n) => {
    const history = n === 1 ? [picture('pg_1_before', AT - 5000)] : [];
    const fault = { id: 'f1', panel: 2, kind: 'identity', severity: 'major', note: 'the kite is missing' };
    const count = template.panels.length;
    const qc = { score: 0.5, issues: [], checkedAt: AT + 1, findings: n === 2 ? [fault] : [], boxesFrom: 'vision', panelBoxes: template.panels.map((_, i) => ({ x: 0, y: i / count, w: 1, h: 0.9 / count })), beats: template.panels.map((_, i) => i + 1), crosses: [], panelShapes: template.panels.map(() => 'rect') };
    return { ...template, id: `pg_${n}`, n, render: { status: 'ready', history, asset: picture(`pg_${n}`, AT), updatedAt: AT, qc } } as unknown as Page;
  });
  const doc: ComicDoc = { ...base, pages };
  const noted = bookReview(doc).lines.filter((l) => l.act.kind === 'panel');
  const message: Msg = {
    id: 'm_run',
    role: 'assistant',
    text: 'Both pages are drawn.',
    at: AT + 10,
    cards: [
      { type: 'renders', id: 'card_run', label: 'Drawing pages 1–2', targets: pages.map((p) => ({ kind: 'page' as const, id: p.id })) },
      { type: 'review', id: 'card_review', lines: cardLines(noted) }
    ],
    ...(steps.length ? { nextSteps: steps } : {})
  };
  return { ...doc, conversation: [{ id: 'm_ask', role: 'user', text: 'Draw both pages', at: AT }, message] };
};

/** The studio's own places (tab, open page, reader), kept as useStudio keeps them. */
const Studio: React.FC<{ doc: ComicDoc }> = ({ doc }) => {
  const [tab, setTab] = useState<BoardTab>('pages');
  const [focusedPageId, setFocused] = useState<string | null>(null);
  const [readerRequest, setRequest] = useState<ComicStudioController['readerRequest']>(undefined);
  const base = useMemo(() => makeFakeStudio({ doc }), [doc]);
  const openPage = useCallback((pageId: string | null) => {
    setFocused(pageId);
    if (pageId) setTab('pages');
  }, []);
  const runClientAction = useCallback(
    (action: ClientAction) => {
      if (action.type === 'open_reader') {
        setTab('read');
        setRequest((was) => ({ seq: (was?.seq ?? 0) + 1, immersive: !!action.immersive || !!action.pageId, guided: !!action.guided, ...(action.pageId ? { pageId: action.pageId } : {}) }));
      } else if (action.type === 'open_page') openPage(action.pageId);
      else if (action.type === 'open_tab') setTab(action.tab as BoardTab);
    },
    [openPage]
  );
  const studio = useMemo(
    () => ({ ...base, tab, setTab, focusedPageId, openPage, readerRequest, runClientAction, runNextStep: async (step: NextStep) => void (step.client && runClientAction(step.client)) }),
    [base, tab, focusedPageId, openPage, readerRequest, runClientAction]
  );
  return (
    <FormFactorProvider value={formFactorFor({ w: 390, h: 844, coarse: true })}>
      <ComicStudioShell studio={studio as ComicStudioController} onBack={vi.fn()} />
    </FormFactorProvider>
  );
};

const reader = () => screen.queryByTestId('immersive-reader');
const editor = () => screen.queryByRole('dialog', { name: /^Page \d/ });
const askSheet = () => screen.queryByRole('dialog', { name: 'Ask the Director' });
/** The board on a phone, with the Ask sheet open over it. A finger opened it, so the dock's button never had the focus. */
const openSheet = async (doc = comic()): Promise<HTMLElement> => {
  render(<Studio doc={doc} />);
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Studio views' })).getByRole('button', { name: /^Board/ }));
  await waitFor(() => expect(document.querySelector('[data-pane="board"] #board-panel')).not.toBeNull(), SLOW);
  fireEvent.click(within(document.querySelector('[data-director-dock]') as HTMLElement).getByRole('button'));
  const sheet = askSheet()!;
  expect(sheet).toBeInTheDocument();
  await waitFor(() => expect(within(sheet).getByRole('region', { name: 'What my checks noted' })).toBeInTheDocument(), SLOW);
  // The sheet takes the focus on the next frame.
  await waitFor(() => expect(sheet.contains(document.activeElement)).toBe(true));
  return sheet;
};
const tap = (el: HTMLElement) => act(async () => void fireEvent.click(el));
const pick = (sheet: HTMLElement, n: number) => tap(within(sheet).getByRole('radio', { name: new RegExp(`^Page ${n}\\b`) }));
const key = (init: KeyboardEventInit) => act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, init));

/** It has the focus, and still does once the sheet's own step in the history has gone. */
const holdsTheScreen = async (place: () => Element | null) => {
  await waitFor(() => expect(place()?.contains(document.activeElement)).toBe(true), SLOW);
  await waitFor(() => expect(backStackSettling()).toBe(false));
  expect(place()?.contains(document.activeElement)).toBe(true);
};

describe('a place on the board, opened from the Ask sheet', () => {
  it('"Read from here": the sheet stands down, and the reader has the screen and the focus', async () => {
    const sheet = await openSheet();
    await pick(sheet, 1);
    await tap(within(sheet).getByRole('button', { name: 'Read from here: page 1' }));
    await waitFor(() => expect(reader()).not.toBeNull(), SLOW);
    expect(askSheet()).toBeNull();
    await holdsTheScreen(reader);
  }, 60_000);

  it('a tap on the picked picture: the sheet stands down, and the page has the screen and the focus', async () => {
    const sheet = await openSheet();
    await pick(sheet, 1);
    await pick(sheet, 1);
    await waitFor(() => expect(editor()).not.toBeNull(), SLOW);
    expect(askSheet()).toBeNull();
    await holdsTheScreen(editor);
  }, 60_000);

  it.each<[string, NextStep, () => Element | null]>([
    ['a chip that reads the comic', { id: 's1', label: 'Read it', client: { type: 'open_reader', immersive: true } } as NextStep, () => reader()],
    ['a chip that opens a tab', { id: 's1', label: 'See the cast', client: { type: 'open_tab', tab: 'cast' } } as NextStep, () => document.getElementById('board-panel')]
  ])('%s: the same, and never the focus on the empty page', async (_what, step, place) => {
    const sheet = await openSheet(comic([step]));
    await tap(within(sheet).getByRole('button', { name: new RegExp(step.label) }));
    await waitFor(() => expect(askSheet()).toBeNull());
    await holdsTheScreen(place);
  }, 60_000);

  it('"View" on a run’s card: the sheet stands down, and the tab with its pictures has the screen', async () => {
    const doc = comic();
    const who = doc.cast[0];
    who.sheet = { ...who.sheet, status: 'ready', history: [], asset: picture('sheet_1', AT), updatedAt: AT };
    doc.conversation = [...doc.conversation, { id: 'm_cast', role: 'assistant', text: 'Drawn.', at: AT + 20, cards: [{ type: 'renders', id: 'card_cast', label: 'Drawing a character', targets: [{ kind: 'sheet', id: who.id }] }] }];
    const sheet = await openSheet(doc);
    await tap(within(sheet).getByRole('button', { name: new RegExp(`^View .*${who.name}`, 'i') }));
    await waitFor(() => expect(askSheet()).toBeNull());
    await holdsTheScreen(() => document.getElementById('board-panel'));
    expect(screen.getByRole('tabpanel', { name: 'Cast workspace' })).toBe(document.getElementById('board-panel'));
  }, 60_000);
});

/** The ladder's steps (index.css), as a class spells them: `z-[86]` or `z-[var(--ds-z-sheet)]`. */
const steps = Object.fromEntries([...readFileSync(path.resolve('index.css'), 'utf8').matchAll(/(--ds-z-[\w-]+):\s*(\d+)/g)].map((m) => [m[1], Number(m[2])]));
/** The layer an element is painted on: the outermost one it stands in. */
const layerOf = (el: Element): number => {
  let layer = 0;
  for (let at: Element | null = el; at; at = at.parentElement) {
    const m = /(?:^|\s)z-\[(?:(\d+)|var\((--ds-z-[\w-]+)\))\]/.exec(at.getAttribute('class') ?? '');
    if (m) layer = m[1] ? Number(m[1]) : steps[m[2]];
  }
  return layer;
};
/** Higher on the ladder, or on the same step and later in the page. */
const paintsOver = (top: Element, under: Element): boolean =>
  layerOf(top) > layerOf(under) || (layerOf(top) === layerOf(under) && !!(under.compareDocumentPosition(top) & Node.DOCUMENT_POSITION_FOLLOWING));

/** Tab anywhere inside stays inside: the browser moves it, and only the last button wraps to the first. */
const tabStaysIn = async (layer: HTMLElement) => {
  const buttons = within(layer).getAllByRole('button').filter((b) => !b.hasAttribute('disabled') && !b.closest('[inert]'));
  expect(buttons.length).toBeGreaterThan(2);
  buttons[1].focus();
  await key({ key: 'Tab' });
  expect(buttons[1]).toHaveFocus();
  buttons[0].focus();
  await key({ key: 'Tab', shiftKey: true });
  expect(layer.contains(document.activeElement)).toBe(true);
  expect(buttons[0]).not.toHaveFocus();
};

describe('a layer a card opens over the Ask sheet', () => {
  it('"Fix something": the panel’s fixes stand over the sheet, which stays', async () => {
    const sheet = await openSheet();
    await pick(sheet, 2);
    await tap(within(sheet).getByRole('button', { name: 'Fix something: page 2' }));
    const fixes = await screen.findByTestId('panel-sheet', {}, SLOW);
    expect(askSheet()).toBe(sheet);
    expect(paintsOver(fixes, sheet)).toBe(true);
    await key({ key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('panel-sheet')).toBeNull());
    expect(askSheet()).toBe(sheet);
  }, 60_000);

  it('"2 versions": they stand over the sheet, and the keyboard stays with them until Escape closes them alone', async () => {
    const sheet = await openSheet();
    await pick(sheet, 1);
    const button = within(sheet).getByRole('button', { name: /^Page 1: 2 versions/ });
    button.focus();
    await tap(button);
    const versions = await screen.findByRole('dialog', { name: /Page 1 · versions/ });
    expect(paintsOver(versions, sheet)).toBe(true);
    expect(versions.contains(document.activeElement)).toBe(true);
    await tabStaysIn(versions);
    await key({ key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Page 1 · versions/ })).toBeNull());
    expect(askSheet()).toBe(sheet);
    expect(button).toHaveFocus();
  }, 60_000);

  it('"See the whole review": it stands over the sheet, and the keyboard stays with it until Escape closes it alone', async () => {
    const sheet = await openSheet();
    const button = within(sheet).getByRole('button', { name: 'See the whole review' });
    button.focus();
    await tap(button);
    const review = await screen.findByRole('dialog', { name: 'Review my comic' }, SLOW);
    expect(paintsOver(review, sheet)).toBe(true);
    await tabStaysIn(review);
    // A field inside takes its own Escape first: the words typed there never close the review.
    await tap(within(review).getByRole('button', { name: 'Fix panel 2' }));
    const fixes = within(review).getByTestId('note-panel-fixes');
    await waitFor(() => expect(fixes.querySelector('[data-fix][aria-expanded]')).not.toBeNull(), SLOW);
    await tap(fixes.querySelector<HTMLElement>('[data-fix][aria-expanded]')!);
    const field = within(fixes).getByRole('textbox');
    field.focus();
    await key({ key: 'Escape' });
    expect(within(fixes).queryByRole('textbox')).toBeNull();
    expect(review).toBeInTheDocument();
    await key({ key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Review my comic' })).toBeNull());
    expect(askSheet()).toBe(sheet);
    expect(button).toHaveFocus();
  }, 60_000);

  it('the versions of a page just fixed inside the review stand over the review, and close alone', async () => {
    const doc = comic();
    const page = doc.pages[1];
    page.render!.history = [picture('pg_2_before', AT - 5000)];
    rememberPanelFixRun(panelFixKey(doc.id, page.id, page.panels[1].id), { fixId: 'hands', usd: 0.1, from: 'u/x/p/pg_2_before.webp', landed: page.render!.asset!.path });
    const sheet = await openSheet(doc);
    await tap(within(sheet).getByRole('button', { name: 'See the whole review' }));
    const review = await screen.findByRole('dialog', { name: 'Review my comic' }, SLOW);
    await tap(within(review).getByRole('button', { name: 'Fix panel 2' }));
    await tap(await within(review).findByRole('button', { name: /^Page 2: 2 versions/ }, SLOW));
    const versions = await screen.findByRole('dialog', { name: /Page 2 · versions/ });
    expect(paintsOver(versions, review)).toBe(true);
    await tabStaysIn(versions);
    await key({ key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Page 2 · versions/ })).toBeNull());
    expect(review).toBeInTheDocument();
    expect(askSheet()).toBe(sheet);
  }, 60_000);
});
