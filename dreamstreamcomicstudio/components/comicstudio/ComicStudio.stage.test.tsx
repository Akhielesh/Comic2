// The stage strip in the studio shell (SH-A): from 768 px it sits under the header (the header itself is unchanged); on a
// phone it is the top of the board's scrolling panel, so it adds no fixed chrome. Every stage opens its board tab and
// reveals the board; the next step opens the board, brings the approval or the draft into view with focus on it (also on
// a desktop split where the chat already shows), focuses the composer, or opens the Share sheet. An approval stands in the
// strip only while the chat is hidden; on a phone the next step is the line under the comic's name. Nothing here spends:
// the fake studio's act and send are never called.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComicStudioController } from './useStudio';
import { makeFakeStudio, resetUsageStatus, showDollarPrices } from './conversation/testing/fixtures';
import { createEmptyDoc, type ComicDoc, type Gate, type NextStep } from '../../shared/comic/doc';

vi.mock('./board/BoardPane', async (importOriginal) => ({
  // The approval in the stage row is the real one.
  GateBanner: (await importOriginal<typeof import('./board/BoardPane')>()).GateBanner,
  // The real pane puts `lead` at the top of its scrolling panel (BoardPane.tsx).
  BoardPane: ({ studio, lead, gateElsewhere }: { studio: ComicStudioController; lead?: React.ReactNode; gateElsewhere?: boolean }) => (
    <div data-testid="board" data-gate-elsewhere={String(!!gateElsewhere)}>
      {lead}Board · {studio.tab}
    </div>
  )
}));
vi.mock('./features', async (importOriginal) => ({ ...(await importOriginal<typeof import('./features')>()), registeredCard: () => undefined }));
// The Book bench itself (its own tests cover it): here only whether the header's slot opened it.
vi.mock('./handmade/HandmadeBench', () => ({
  HandmadeBench: ({ open }: { open: boolean }) => (open ? <div role="dialog" aria-label="Your handmade book" /> : null)
}));

import { ComicStudioShell } from './ComicStudio';
import { synthBook } from '../../shared/comic/handmade/__fixtures__/synthBook';
import { FormFactorProvider, formFactorFor } from './mobile/useFormFactor';
import { resetBackStack } from './mobile/backStack';
import type { FormFactor } from './mobile/formFactor';
import { writePanelOpen } from './panel/panelPreference';

const PHONE = formFactorFor({ w: 360, h: 740, coarse: true });
const DESK = formFactorFor({ w: 1280, h: 800 });

const mountAt = (ff: FormFactor, studio: ReturnType<typeof makeFakeStudio>) =>
  render(
    <FormFactorProvider value={ff}>
      <ComicStudioShell studio={studio} onBack={vi.fn()} />
    </FormFactorProvider>
  );

const strip = () => screen.getByRole('navigation', { name: 'Comic stages' });
const pane = (id: 'chat' | 'board') => document.querySelector(`[data-pane="${id}"]`) as HTMLElement;
const toBoard = () => fireEvent.click(within(screen.getByRole('navigation', { name: 'Studio views' })).getByRole('button', { name: /^Board/ }));

const gate = (id: string): Gate => ({ id, action: { type: 'render_style_options' }, title: 'Draw looks', summary: '', estimateUsd: 0.1, imageCount: 3, model: 'm', createdAt: 1, status: 'open', reason: 'policy' });
/** A story and an open approval, with its card in the conversation. */
const awaitingApproval = (): ComicDoc => {
  const doc = createEmptyDoc('c1', 'Night ferry', 1);
  doc.brief.premise = 'A ferry after midnight.';
  doc.gate = gate('g1');
  doc.conversation = [
    { id: 'm1', role: 'user', text: 'Show me three looks', at: 1 },
    { id: 'm2', role: 'assistant', text: 'Here is the estimate.', at: 2, cards: [{ type: 'gate', id: 'card_g1', gateId: 'g1' }] }
  ];
  return doc;
};

beforeEach(() => {
  window.localStorage.clear();
  resetBackStack();
  showDollarPrices();
});
afterEach(() => resetUsageStatus());

describe('a finished, published book', () => {
  const finished = (): ComicDoc => {
    const doc = createEmptyDoc('c1', 'Night ferry', 1);
    doc.brief.premise = 'A ferry after midnight.';
    doc.style = { ...doc.style, status: 'drafted', spec: 'Ink' };
    doc.pages = [1, 2].map((n) => ({ id: `pg_${n}`, n, summary: '', layout: '', panels: [], render: { status: 'ready', history: [], asset: { path: `u/p/${n}.webp`, source: 'generated', at: 1 } }, balloons: [] }));
    doc.planStatus = 'approved';
    doc.publication = { visibility: 'unlisted', status: 'live', slug: 'night-ferry', publishedRev: 1, publishedAt: 2, languages: ['en'] };
    return doc;
  };

  it('says so once, under its name in the header: no strip, no ticks, no "all pages drawn"', () => {
    writePanelOpen(null, true);
    mountAt(formFactorFor({ w: 2000, h: 1100 }), makeFakeStudio({ doc: finished() }));
    expect(screen.queryByRole('navigation', { name: 'Comic stages' })).toBeNull();
    expect(document.getElementById('studio-main')?.previousElementSibling?.getAttribute('aria-label')).not.toBe('Comic stages');
    expect(within(screen.getByRole('banner')).getByText('Published')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-stage-mark]')).toHaveLength(0);
    expect(screen.queryByText(/all (?:\d+ )?pages drawn/i)).toBeNull();
    expect(screen.queryByText(/Next: read your comic/)).toBeNull();
  });

  it('on a phone the board starts with the pages', () => {
    mountAt(PHONE, makeFakeStudio({ doc: finished() }));
    toBoard();
    expect(screen.queryByRole('navigation', { name: 'Comic stages' })).toBeNull();
    expect(within(screen.getByRole('banner')).getByText('Published')).toBeInTheDocument();
  });
});

describe('a phone’s next step, under the comic’s name', () => {
  const underName = () => document.querySelector('header[data-header] [data-title-next]') as HTMLElement;
  /** A story, a look and two planned pages waiting to be drawn. */
  const planned = (): ComicDoc => {
    const doc = createEmptyDoc('c1', 'Night ferry', 1);
    doc.brief.premise = 'A ferry after midnight.';
    doc.style = { ...doc.style, status: 'drafted', spec: 'Ink' };
    doc.pages = [1, 2].map((n) => ({ id: `pg_${n}`, n, summary: '', layout: '', panels: [], render: { status: 'none', history: [] }, balloons: [] }));
    doc.planStatus = 'approved';
    return doc;
  };

  it('says what comes next while the chat shows, and a tap goes there', () => {
    const doc = createEmptyDoc('c1', 'Night ferry', 1);
    doc.brief.premise = 'A ferry after midnight.';
    const studio = makeFakeStudio({ doc });
    mountAt(PHONE, studio);
    expect(pane('board')).toHaveAttribute('inert');
    const next = within(screen.getByRole('banner')).getByRole('button', { name: 'Next: choose a look' });
    expect(next).toBe(underName());
    expect(next).toHaveAccessibleDescription('Opens the Look tab');
    fireEvent.click(next);
    expect(studio.setTab).toHaveBeenLastCalledWith('style');
    expect(pane('board')).not.toHaveAttribute('inert');
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.send).not.toHaveBeenCalled();
  });

  it('an approval that waits: "Waiting for your yes", no price, and the tap brings its card into view from the board too', () => {
    const studio = makeFakeStudio({ doc: awaitingApproval() });
    mountAt(PHONE, studio);
    expect(underName()).toHaveTextContent(/^Waiting for your yes$/);
    expect(underName().textContent).not.toMatch(/\$|\d/);
    toBoard();
    fireEvent.click(underName());
    expect(pane('chat')).not.toHaveAttribute('inert');
    expect(within(pane('chat')).getByRole('region', { name: 'Spend approval' })).toHaveFocus();
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('already on the tab it names, the tap still does something: the board goes back to its top', async () => {
    const studio = makeFakeStudio({ doc: planned(), tab: 'pages' });
    mountAt(PHONE, studio);
    fireEvent.click(underName());
    expect(pane('board')).not.toHaveAttribute('inert');
    const panel = document.createElement('div');
    panel.id = 'board-panel';
    panel.tabIndex = -1;
    screen.getByTestId('board').append(panel);
    fireEvent.click(underName());
    await waitFor(() => expect(panel).toHaveFocus());
  });

  it('a wider screen has the strip for it: no second line under the name', () => {
    mountAt(DESK, makeFakeStudio({ doc: planned() }));
    expect(underName()).toBeNull();
    expect(screen.getByRole('banner').querySelector('[data-title-stage]')).toBeNull();
  });

  it('a finished book has no next step: its word stands there, and a change to publish brings the line back', () => {
    const doc = planned();
    doc.pages = doc.pages.map((p) => ({ ...p, render: { status: 'ready', history: [], asset: { path: `u/p/${p.n}.webp`, source: 'generated', at: 1 } } }));
    doc.publication = { visibility: 'unlisted', status: 'live', slug: 'night-ferry', publishedRev: 1, publishedAt: 2, languages: ['en'] };
    mountAt(PHONE, makeFakeStudio({ doc })).unmount();
    mountAt(PHONE, makeFakeStudio({ doc }));
    expect(underName()).toBeNull();
    expect(screen.getByRole('banner').querySelector('[data-title-stage]')).toHaveTextContent('Published');
  });
});

describe('a link in the conversation goes where it says', () => {
  /** A next-step chip in the last reply. */
  const withChip = (step: NextStep, pages = 0): ComicDoc => {
    const doc = createEmptyDoc('c1', 'Night ferry', 1);
    doc.brief.premise = 'A ferry after midnight.';
    doc.style = { ...doc.style, status: 'drafted', spec: 'Ink' };
    doc.pages = Array.from({ length: Math.max(1, pages) }, (_, i) => ({
      id: `pg_${i + 1}`,
      n: i + 1,
      summary: 'The deck.',
      layout: '',
      panels: [],
      render: pages ? { status: 'ready' as const, history: [], asset: { path: `u/p/${i}.webp`, source: 'generated' as const, at: 1 } } : { status: 'none' as const, history: [] },
      balloons: []
    }));
    doc.conversation = [
      { id: 'm1', role: 'user', text: 'What now?', at: 1 },
      { id: 'm2', role: 'assistant', text: 'Have a look.', at: 2, nextSteps: [step] }
    ];
    return doc;
  };
  const chip = (name: string) => within(within(pane('chat')).getByRole('group', { name: 'Next steps' })).getByRole('button', { name: new RegExp(`^${name}`) });

  it('on a phone, a tab or a page opens with the board on screen, so the tap is never silent', () => {
    const studio = makeFakeStudio({ doc: withChip({ label: 'See the look', client: { type: 'open_tab', tab: 'style' } }) });
    const view = mountAt(PHONE, studio);
    fireEvent.click(chip('See the look'));
    expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'open_tab', tab: 'style' });
    expect(pane('board')).not.toHaveAttribute('inert');
    view.unmount();

    const second = makeFakeStudio({ doc: withChip({ label: 'Open page 1', client: { type: 'open_page', pageId: 'pg_1' } }) });
    mountAt(PHONE, second);
    fireEvent.click(chip('Open page 1'));
    expect(second.runClientAction).toHaveBeenCalledWith({ type: 'open_page', pageId: 'pg_1' });
    expect(pane('board')).not.toHaveAttribute('inert');
  });

  it('on a desktop showing only the chat, the board comes in beside it', () => {
    const studio = makeFakeStudio({ doc: withChip({ label: 'See the look', client: { type: 'open_tab', tab: 'style' } }) });
    mountAt(DESK, studio);
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Panes' })).getByRole('radio', { name: 'Chat only' }));
    expect(pane('board')).toHaveAttribute('inert');
    fireEvent.click(chip('See the look'));
    expect(pane('board')).not.toHaveAttribute('inert');
    expect(pane('chat')).not.toHaveAttribute('inert');
  });

  it('on a phone "Read it" is the reader itself; a full-screen request stays over the chat it was tapped in', () => {
    const studio = makeFakeStudio({ doc: withChip({ label: 'Read it', client: { type: 'open_reader' } }, 1) });
    const view = mountAt(PHONE, studio);
    fireEvent.click(chip('Read it'));
    expect(within(screen.getByRole('navigation', { name: 'Studio views' })).getByRole('button', { name: /^Read/ })).toHaveAttribute('aria-current', 'page');
    expect(studio.runClientAction).not.toHaveBeenCalled();
    view.unmount();

    const over = makeFakeStudio({ doc: withChip({ label: 'Watch it open', client: { type: 'open_reader', immersive: true, intro: true } }, 1) });
    mountAt(PHONE, over);
    fireEvent.click(chip('Watch it open'));
    expect(over.runClientAction).toHaveBeenCalledWith({ type: 'open_reader', immersive: true, intro: true });
    expect(pane('chat')).not.toHaveAttribute('inert');
  });

  it('"Read from here" opens over the studio at that page, on a phone and on a desktop: the chat stays where it was', () => {
    for (const at of [PHONE, DESK]) {
      const studio = makeFakeStudio({ doc: withChip({ label: 'Read from here', client: { type: 'open_reader', pageId: 'pg_1' } }, 1) });
      const view = mountAt(at, studio);
      if (at === DESK) fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Panes' })).getByRole('radio', { name: 'Chat only' }));
      fireEvent.click(chip('Read from here'));
      expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'open_reader', pageId: 'pg_1' });
      expect(pane('chat')).not.toHaveAttribute('inert');
      expect(pane('board')).toHaveAttribute('inert');
      view.unmount();
      window.localStorage.clear();
    }
  });

  it('"See your book" brings the card that waits into view, with focus on it, and approves nothing', () => {
    const doc = awaitingApproval();
    doc.conversation.push({ id: 'm3', role: 'user', text: 'And the title?', at: 3 }, { id: 'm4', role: 'assistant', text: 'It stays.', at: 4, nextSteps: [{ label: 'See your book', client: { type: 'show_book' } }] });
    const studio = makeFakeStudio({ doc });
    mountAt(PHONE, studio);
    fireEvent.click(chip('See your book'));
    expect(within(pane('chat')).getByRole('region', { name: 'Spend approval' })).toHaveFocus();
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.send).not.toHaveBeenCalled();
  });

  it('a chip that sends or acts still does exactly that', () => {
    const studio = makeFakeStudio({ doc: withChip({ label: 'Tell me more', say: 'Tell me more about the ferry' }) });
    mountAt(PHONE, studio);
    fireEvent.click(chip('Tell me more'));
    expect(studio.runNextStep).toHaveBeenCalledTimes(1);
    expect(pane('board')).toHaveAttribute('inert');
  });
});

describe('the studio stage strip', () => {
  it('sits right under the header and its banners, outside the header, before the workspace', () => {
    mountAt(DESK, makeFakeStudio());
    const header = screen.getByRole('banner');
    expect(header.contains(strip())).toBe(false);
    expect(header.compareDocumentPosition(strip()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(strip().nextElementSibling?.id).toBe('studio-main');
  });

  it('on a phone it is the top of the board, not a fixed row: the conversation keeps its room', () => {
    mountAt(PHONE, makeFakeStudio());
    // Not under the header, and not in the conversation (whose activity line already reports drawing).
    expect(screen.queryByRole('navigation', { name: 'Comic stages' })).toBeNull();
    expect(document.getElementById('studio-main')?.previousElementSibling?.getAttribute('aria-label')).not.toBe('Comic stages');
    toBoard();
    expect(pane('board').contains(strip())).toBe(true);
    expect(pane('chat').contains(strip())).toBe(false);
  });

  it('on a phone, a stage opens its tab and shows the board', () => {
    const studio = makeFakeStudio();
    mountAt(PHONE, studio);
    toBoard();
    // The marks open the stage map (a bottom sheet); each stage there has a way to its place.
    const stages = within(strip()).getByRole('button', { name: /^Stages:/ });
    fireEvent.click(stages);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Stage map' })).getByRole('button', { name: 'Open Style' }));
    expect(studio.setTab).toHaveBeenLastCalledWith('style');
    expect(screen.queryByRole('dialog', { name: 'Stage map' })).toBeNull();
    expect(pane('board')).not.toHaveAttribute('inert');
    fireEvent.click(within(strip()).getByRole('button', { name: /^Stages:/ }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Stage map' })).getByRole('button', { name: 'Open Read' }));
    expect(studio.setTab).toHaveBeenLastCalledWith('read');
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.send).not.toHaveBeenCalled();
  });

  it('on a phone, an approval waiting brings the chat back from the board and focuses the approval, approving nothing', () => {
    const studio = makeFakeStudio({ doc: awaitingApproval() });
    mountAt(PHONE, studio);
    toBoard();
    expect(pane('chat')).toHaveAttribute('inert');
    fireEvent.click(within(strip()).getByRole('button', { name: 'Look · Not chosen yet · Next: check the price' }));
    expect(pane('chat')).not.toHaveAttribute('inert');
    const card = within(pane('chat')).getByRole('region', { name: 'Spend approval' });
    expect(card).toHaveFocus();
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('beside the chat the open approval is only pointed at: one place to say yes, and the tap brings its card into view', () => {
    const studio = makeFakeStudio({ doc: awaitingApproval() });
    mountAt(DESK, studio);
    expect(within(strip()).queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(strip().textContent).not.toMatch(/\$/);
    expect(document.querySelector('[data-stage-gate]')).toBeNull();
    // The board beside it does not repeat it either.
    expect(screen.getByTestId('board')).toHaveAttribute('data-gate-elsewhere', 'true');
    fireEvent.click(within(strip()).getByRole('button', { name: 'Waiting for your yes in the chat' }));
    expect(within(pane('chat')).getByRole('region', { name: 'Spend approval' })).toHaveFocus();
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('with the chat hidden the open approval stands in the stage row itself, in place of the next step, and spends nothing by showing', () => {
    const studio = makeFakeStudio({ doc: awaitingApproval() });
    mountAt(DESK, studio);
    const panes = screen.getByRole('radiogroup', { name: 'Panes' });
    fireEvent.click(within(panes).getByRole('radio', { name: 'Board only' }));
    expect(pane('chat')).toHaveAttribute('inert');
    expect(within(strip()).getAllByRole('button', { name: /^Approve/ })).toHaveLength(1);
    expect(within(strip()).queryByRole('button', { name: /^(Next:|Waiting)/ })).toBeNull();
    expect(screen.getByTestId('board')).toHaveAttribute('data-gate-elsewhere', 'true');
    expect(studio.act).not.toHaveBeenCalled();
    // The chat is back: so is the one line that points at it.
    fireEvent.click(within(panes).getByRole('radio', { name: 'Chat and board' }));
    expect(within(strip()).queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(within(strip()).getByRole('button', { name: 'Waiting for your yes in the chat' })).toBeInTheDocument();
  });

  it('on a phone’s board the board’s own line holds the approval, as before', () => {
    mountAt(PHONE, makeFakeStudio({ doc: awaitingApproval() }));
    toBoard();
    expect(screen.getByTestId('board')).toHaveAttribute('data-gate-elsewhere', 'false');
  });

  it('on a desktop split, "follow the Director" and "resume the draft" move focus to the draft’s own control', () => {
    for (const status of ['planning', 'interrupted'] as const) {
      const doc = createEmptyDoc('c1', 'Night ferry', 1);
      doc.brief.premise = 'A ferry after midnight.';
      doc.directorDraft = { status, idea: 'A ferry' };
      const studio = makeFakeStudio({ doc });
      const view = mountAt(DESK, studio);
      fireEvent.click(within(strip()).getByRole('button', { name: status === 'planning' ? 'Next: follow the Director' : 'Next: resume the draft' }));
      expect(screen.getByRole('button', { name: /^Drafting ·\s*Director-led$/ })).toHaveFocus();
      expect(studio.act).not.toHaveBeenCalled();
      view.unmount();
    }
  });

  it('a paused publication’s next step opens the Share sheet, which says why', () => {
    const doc = createEmptyDoc('c1', 'Night ferry', 1);
    doc.brief.premise = 'A ferry after midnight.';
    doc.style = { ...doc.style, status: 'drafted', spec: 'Ink' };
    doc.pages = [{ id: 'pg_1', n: 1, summary: '', layout: '', panels: [], render: { status: 'ready', history: [], asset: { path: 'u/p/a.webp', source: 'generated', at: 1 } }, balloons: [] }];
    doc.planStatus = 'approved';
    doc.publication = { visibility: 'unlisted', status: 'suspended', slug: 'night-ferry', publishedRev: 1, publishedAt: 2, languages: ['en'] };
    const studio = makeFakeStudio({ doc });
    mountAt(DESK, studio);
    fireEvent.click(within(strip()).getByRole('button', { name: 'Next: see why it is paused' }));
    expect(studio.runClientAction).toHaveBeenCalledWith({ type: 'open_share' });
    expect(studio.act).not.toHaveBeenCalled();
  });

  it('a handmade book’s next step is its Book bench’s step, and opens the bench (never the composer or the Pages tab)', async () => {
    // Synthetic pages, read and waiting on the family's check of the words.
    const doc = createEmptyDoc('hb', 'Untitled comic', 1);
    doc.brief.audience = 'kids';
    doc.handmade = synthBook({ docId: 'hb', pages: [['Once there was a kite.'], ['The end.']] });
    const studio = makeFakeStudio({ doc });
    mountAt(DESK, studio);
    expect(screen.queryByRole('dialog', { name: 'Your handmade book' })).toBeNull();
    fireEvent.click(within(strip()).getByRole('button', { name: 'Next: check the words' }));
    expect(await screen.findByRole('dialog', { name: 'Your handmade book' })).toBeInTheDocument();
    expect(studio.setTab).not.toHaveBeenCalledWith('pages');
    expect(screen.getByRole('textbox', { name: 'Message the Comic Director' })).not.toHaveFocus();
    expect(studio.act).not.toHaveBeenCalled();
    expect(studio.send).not.toHaveBeenCalled();
  });

  it('a new comic’s next step focuses the composer', () => {
    const studio = makeFakeStudio({ doc: createEmptyDoc('c0', 'Untitled comic', 1) });
    mountAt(DESK, studio);
    fireEvent.click(within(strip()).getByRole('button', { name: 'Next: tell the Director your idea' }));
    expect(screen.getByRole('textbox', { name: 'Message the Comic Director' })).toHaveFocus();
    expect(studio.send).not.toHaveBeenCalled();
  });

  it('the docked side panel leaves the title, the stage, the next step and the way back to the header and the strip', () => {
    writePanelOpen(null, true);
    const studio = makeFakeStudio({ doc: awaitingApproval() });
    const links = { projects: [], onNewComic: vi.fn(), onAllComics: vi.fn(), onLibrary: vi.fn(), onOpenProject: vi.fn(), onOpenStudioWork: vi.fn() };
    render(<FormFactorProvider value={DESK}><ComicStudioShell studio={studio} onBack={vi.fn()} panel={links} /></FormFactorProvider>);
    const nav = screen.getByRole('navigation', { name: 'Project navigation' });
    expect(within(nav).getByRole('group', { name: 'This comic' })).toBeInTheDocument();
    expect(nav).not.toHaveTextContent(/Night ferry|Next:|Not chosen yet/);
    // One way back on the screen and one current page, both the breadcrumb's; the approval that waits is the chat's, and the strip points at it.
    expect(screen.getAllByRole('button', { name: /My comics/ })).toHaveLength(1);
    const crumb = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumb).getByRole('button', { name: /My comics/ })).toBeInTheDocument();
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(within(crumb).getByRole('button', { name: 'Story' })).toHaveAttribute('aria-current', 'page');
    expect(within(strip()).getByRole('button', { name: 'Waiting for your yes in the chat' })).toBeInTheDocument();
    expect(within(strip()).queryByRole('button', { name: /^Approve/ })).toBeNull();
    expect(within(nav).queryByRole('button', { name: /^Approve/ })).toBeNull();
  });

  it('the navigation’s list is labelled as the board it is, not as stages', () => {
    // Inside a comic the panel starts as its icons until the window is very wide; opened by hand, the choice is kept
    // (SH-C1). The comic's own section holds the board.
    mountAt(DESK, makeFakeStudio()).unmount();
    expect(document.querySelector('[data-comic-panel="open"]')).toBeNull();
    writePanelOpen(null, true);
    mountAt(DESK, makeFakeStudio());
    const nav = screen.getByRole('navigation', { name: 'Project navigation' });
    expect(nav).toHaveAttribute('data-comic-panel', 'open');
    expect(within(nav).queryByText('Project stages')).toBeNull();
    expect(within(nav).queryByText('Board')).toBeNull();
    // The board's tabs grew into the comic's parts (SH-C2): the tree keeps the board's name.
    expect(within(nav).getByRole('tree', { name: 'Board' })).toBeInTheDocument();
  });
});

describe('while the pages are being written', () => {
  const onOffer = (): ComicDoc => {
    const doc = createEmptyDoc('c1', 'Night ferry', 1);
    doc.brief.premise = 'A ferry after midnight.';
    doc.workPlan = { id: 'wp', kind: 'book', status: 'proposed', createdAt: 1, steps: [{ id: 'a', kind: 'pages', label: 'Draw 4 pages', usd: 0.32, count: 4, status: 'todo' }] };
    doc.conversation = [
      { id: 'm1', role: 'user', text: 'A ferry comic', at: 1 },
      { id: 'm2', role: 'assistant', text: 'Here is your book.', at: 2, cards: [{ type: 'work_plan', id: 'cb', planId: 'wp', kind: 'book', steps: doc.workPlan.steps }] }
    ];
    return doc;
  };
  const line = () => document.querySelector('[data-title-next]') ?? document.querySelector('[data-stage-next]');

  it.each([['phone', PHONE], ['desktop', DESK]] as const)('on a %s nothing says it waits for a yes, and it does again once they are written', (_name, ff) => {
    const writing = mountAt(ff, makeFakeStudio({ doc: onOffer(), writingPages: true, busy: true }));
    expect(line()).toHaveTextContent('Writing your pages');
    expect(document.body).not.toHaveTextContent(/Waiting for your yes/);
    writing.unmount();
    mountAt(ff, makeFakeStudio({ doc: onOffer() }));
    expect(line()).toHaveTextContent(/^Waiting for your yes/);
  });
});
