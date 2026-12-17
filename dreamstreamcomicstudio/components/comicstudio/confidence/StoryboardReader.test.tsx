// "Read the plan" (dr-storyboard) in the real reader: a planned page shows its pencil wireframe, its beats and its
// lettered lines, the HUD says "Storyboard: not drawn yet", a tapped panel opens its sheet ("Change this panel" puts
// "Page 2, panel 1: " in the message box), and the last page holds the one estimate and the normal Approve in ink, a
// share of the usage for governed people, and no second price while an approval is open.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import type { Card, ComicDoc, Gate } from '../../../shared/comic/doc';
import type { StudioAction } from '../../../shared/comic/ops';
import { fakeUrlFor, makeSampleDoc, makeStudio } from '../board/__fixtures__/sampleDoc';
import { COMPOSE_EVENT, type ComposeRequest } from '../conversation/composerBus';
import { estimatePlanRender } from '../conversation/cards/PlanCard';
import { resetUsageStatus, showDollarPrices, showUsagePrices } from '../conversation/testing/fixtures';
import { resetSpeechForTests } from '../../../services/speech';
import { narrationScript } from '../immersive/narration';
import { pageImageCache } from '../immersive/pageImageCache';
import { readPosition, writePosition } from '../immersive/readerPrefs';
import { storyboardItems } from './storyboardModel';
import {
  STORYBOARD_NOT_STARTED,
  StoryboardReader,
  storyboardApproveLabel,
  storyboardEndState,
  storyboardRefusal,
  type StoryboardStudio,
  type StoryboardTap
} from './StoryboardReader';

const NO_DOLLARS = /\$\s?\d/;

/** Three pages: page 1 drawn, pages 2 and 3 planned (not drawn). A draft plan. */
const planDoc = (mutate?: (d: ComicDoc) => void): ComicDoc =>
  makeSampleDoc((d) => {
    d.pages = d.pages.slice(0, 3).map((p, i) => (i === 0 ? p : { ...p, render: { status: 'none', history: [] }, balloons: [] }));
    d.format = { ...d.format, pageCount: 3 };
    mutate?.(d);
  });

const studioOf = (doc: ComicDoc, extra: Partial<StoryboardStudio> = {}): StoryboardStudio => ({
  doc,
  error: null,
  act: vi.fn(async () => undefined),
  urlFor: vi.fn(fakeUrlFor),
  caps: DEFAULT_CAPS,
  byok: false,
  ...extra
});

const openGate = (): Gate => ({
  id: 'gate_sb',
  action: { type: 'render_pages' },
  title: 'Draw 2 pages?',
  summary: '',
  estimateUsd: 0.2,
  imageCount: 2,
  model: 'x',
  createdAt: 1,
  status: 'open',
  reason: 'policy'
});

const realMatchMedia = window.matchMedia;
beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(new Blob(['img'], { type: 'image/png' }), { status: 200 })));
  let n = 0;
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = () => `blob:test/${(n += 1)}`;
  (URL as unknown as { revokeObjectURL: (u: string) => void }).revokeObjectURL = () => undefined;
  (HTMLImageElement.prototype as unknown as { decode: () => Promise<void> }).decode = () => Promise.resolve();
  vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
  showDollarPrices();
});

afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  window.localStorage.clear();
  window.sessionStorage.clear();
  pageImageCache.clear();
  resetUsageStatus();
});

const reader = () => screen.getByTestId('immersive-reader');
const key = (k: string) => fireEvent.keyDown(reader(), { key: k });
const note = () => screen.queryByTestId('reader-hud-note')?.textContent ?? '';

describe('StoryboardReader', () => {
  it('reads the book straight through: art for the drawn page, the plan for the rest, with beats and lettered lines', () => {
    render(<StoryboardReader studio={studioOf(planDoc())} doc={planDoc()} onExit={() => undefined} onReadDrawn={() => undefined} />);
    // Page 1 is drawn: the HUD says Storyboard only.
    expect(screen.getByTestId('reader-hud-counter').textContent).toMatch(/1/);
    expect(note()).toBe('Storyboard');
    key('ArrowRight');
    // Page 2 is a plan: the pencil wireframe on the reader's paper, its beats as captions, its lines lettered.
    expect(note()).toBe('Storyboard: not drawn yet');
    // The page counter leads (a phone's truncated line keeps it); the note follows it.
    expect(screen.getByTestId('reader-hud-counter').textContent).toMatch(/^[^·]*\b2\b[^·]* · Storyboard: not drawn yet/);
    const page2 = document.querySelector('[data-testid="storyboard-page"][data-page-id="pg_2"]') as HTMLElement;
    expect(page2).toBeTruthy();
    expect(page2.querySelector('[data-wireframe-tone="pencil"]')).toBeTruthy();
    const caption = page2.querySelector('[data-storyboard-panel="2:2"]') as HTMLElement;
    expect(caption.tagName).toBe('BUTTON');
    expect(caption.textContent).toContain('Maya slips a saffron tin into her satchel.');
    // The caption and the panel's number share one bottom strip, side by side, so a long beat wraps before the number
    // and never runs over it; the pencil frames carry no number of their own.
    const strip = caption.closest('[data-storyboard-strip]') as HTMLElement;
    expect(strip).toBeTruthy();
    expect(strip.querySelector('[data-storyboard-number]')?.textContent).toBe('2 · C');
    expect(page2.querySelector('[data-wireframe-tone="pencil"] text')).toBeNull();
    // The real lettering engine letters the scripted lines on the plan (in its comic capitals, wrapped to the balloon).
    const lettered = (page2.textContent ?? '').replace(/\s+/g, '');
    expect(lettered).toContain('JUSTONEMORE…');
    expect(lettered).toContain('YOUOWEMEANEXPLANATION,MAYA.');
    // No colour in the reader: the planned page carries no hue token.
    expect(page2.innerHTML).not.toMatch(/--ds-(hue|accent|spark|art)/);
  });

  it('a tapped panel opens its sheet; Escape closes it (not the reader) and focus goes back to the caption', () => {
    const onExit = vi.fn();
    render(<StoryboardReader studio={studioOf(planDoc())} doc={planDoc()} onExit={onExit} onReadDrawn={() => undefined} />);
    key('ArrowRight');
    const caption = document.querySelector('[data-storyboard-panel="2:3"]') as HTMLElement;
    fireEvent.click(caption);
    const sheet = screen.getByTestId('storyboard-panel-sheet');
    expect(within(sheet).getByRole('heading', { name: 'Page 2, panel 3' })).toBeTruthy();
    expect(sheet.textContent).toContain('Arjun grabs her wrist; the vendor gapes behind them.');
    expect(sheet.textContent).toContain('Vendor (shouting): Thief!');
    expect(sheet.textContent).toContain('Arjun: You owe me an explanation, Maya.');
    expect(sheet.textContent).toContain('Sound: GRAB');
    expect(document.activeElement).toBe(sheet);
    // An arrow inside the sheet does not turn the page under it.
    fireEvent.keyDown(sheet, { key: 'ArrowRight' });
    expect(note()).toMatch(/not drawn yet/);
    fireEvent.keyDown(sheet, { key: 'Escape' });
    expect(screen.queryByTestId('storyboard-panel-sheet')).toBeNull();
    expect(onExit).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(caption);
  });

  it('"Direct this panel" (VIS-1) opens the Panel sheet in the same place; a pick is one free edit; arrows stay in it', async () => {
    // The Panel sheet's body is a lazy chunk: load it first, so the waits below are for the sheet, not the transform.
    await import('../layout/direct/DirectPanel');
    const doc = planDoc();
    const direct = makeStudio(doc, { caps: DEFAULT_CAPS });
    render(<StoryboardReader studio={studioOf(doc)} directStudio={direct} doc={doc} onExit={() => undefined} onReadDrawn={() => undefined} />);
    key('ArrowRight');
    fireEvent.click(document.querySelector('[data-storyboard-panel="2:3"]') as HTMLElement);
    fireEvent.click(screen.getByTestId('storyboard-direct-panel'));
    const box = await screen.findByTestId('storyboard-direct-sheet');
    const panel = await within(box).findByTestId('direct-panel', {}, { timeout: 5000 });
    expect(within(panel).getByTestId('direct-title').textContent).toBe('Page 2 · Panel 3');
    expect(within(panel).getByTestId('direct-bar-line').textContent).toBe('Saved to the plan · free');
    fireEvent.click(within(panel).getByRole('radio', { name: /Close-up/ }));
    expect(direct.patch).toHaveBeenCalledTimes(1);
    expect(direct.act).not.toHaveBeenCalled();
    // An arrow inside does not turn the page under it; Escape closes the sheet, not the reader.
    fireEvent.keyDown(box, { key: 'ArrowRight' });
    expect(note()).toMatch(/not drawn yet/);
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByTestId('storyboard-direct-sheet')).toBeNull();
  });

  it('without the studio controller (the Gallery, QA) there is no "Direct this panel"', () => {
    render(<StoryboardReader studio={studioOf(planDoc())} doc={planDoc()} onExit={() => undefined} onReadDrawn={() => undefined} />);
    key('ArrowRight');
    fireEvent.click(document.querySelector('[data-storyboard-panel="2:3"]') as HTMLElement);
    expect(screen.queryByTestId('storyboard-direct-panel')).toBeNull();
  });

  it('a sheet whose page is drawn meanwhile closes, and the focus stays in the reader', () => {
    const doc = planDoc();
    const onExit = vi.fn();
    const { rerender } = render(<StoryboardReader studio={studioOf(doc)} doc={doc} onExit={onExit} onReadDrawn={() => undefined} />);
    key('ArrowRight');
    fireEvent.click(document.querySelector('[data-storyboard-panel="2:3"]') as HTMLElement);
    expect(document.activeElement).toBe(screen.getByTestId('storyboard-panel-sheet'));
    // Page 2 is drawn while its sheet is open: the sheet no longer names a plan (changing it would be a paid redraw).
    const drawn: ComicDoc = {
      ...doc,
      pages: doc.pages.map((p) => (p.id === 'pg_2' ? { ...p, render: { status: 'ready', history: [], asset: { path: 'u/pg_2.png', source: 'generated', at: 1, w: 1000, h: 1500 } } } : p))
    };
    rerender(<StoryboardReader studio={studioOf(drawn)} doc={drawn} onExit={onExit} onReadDrawn={() => undefined} />);
    expect(screen.queryByTestId('storyboard-panel-sheet')).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    expect(reader().contains(document.activeElement)).toBe(true);
    expect(onExit).not.toHaveBeenCalled();
  });

  it('the sheet speaks the story in the comic’s language: its beat and lines carry it, its own words stay English', () => {
    const doc = planDoc((d) => {
      d.format = { ...d.format, language: 'es' };
    });
    render(<StoryboardReader studio={studioOf(doc)} doc={doc} onExit={() => undefined} onReadDrawn={() => undefined} />);
    key('ArrowRight');
    fireEvent.click(document.querySelector('[data-storyboard-panel="2:3"]') as HTMLElement);
    const sheet = screen.getByTestId('storyboard-panel-sheet');
    const beat = within(sheet).getByText('Arjun grabs her wrist; the vendor gapes behind them.');
    expect(beat.getAttribute('lang')).toBe('es');
    expect(beat.getAttribute('dir')).toBe('auto');
    const line = within(sheet).getByText('Thief!');
    expect(line.getAttribute('lang')).toBe('es');
    expect(line.getAttribute('dir')).toBe('auto');
    // The sheet's own chrome ("Change this panel") is English and is not marked with the story's language.
    expect(screen.getByTestId('storyboard-change-panel').closest('[lang]')?.getAttribute('lang')).toBe('en');
    expect(sheet.getAttribute('lang')).toBe('en');
  });

  it('reading the plan never moves the book’s bookmark ("Continue from page N")', () => {
    const doc = planDoc();
    writePosition(doc.id, { key: 'seed', at: 1 });
    render(<StoryboardReader studio={studioOf(doc)} doc={doc} onExit={() => undefined} onReadDrawn={() => undefined} />);
    key('ArrowRight');
    key('ArrowRight');
    expect(note()).toMatch(/not drawn yet/);
    expect(readPosition(doc.id)).toEqual({ key: 'seed', at: 1 });
  });

  it('"Change this panel" closes the reader and puts "Page 2, panel 1: " in the message box', async () => {
    const onExit = vi.fn();
    const asks: ComposeRequest[] = [];
    const listen = (e: Event) => asks.push((e as CustomEvent<ComposeRequest>).detail);
    window.addEventListener(COMPOSE_EVENT, listen);
    try {
      render(<StoryboardReader studio={studioOf(planDoc())} doc={planDoc()} onExit={onExit} onReadDrawn={() => undefined} />);
      key('ArrowRight');
      fireEvent.click(document.querySelector('[data-storyboard-panel="2:1"]') as HTMLElement);
      fireEvent.click(screen.getByTestId('storyboard-change-panel'));
      expect(onExit).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(asks).toEqual([{ text: 'Page 2, panel 1: ', focus: true }]));
    } finally {
      window.removeEventListener(COMPOSE_EVENT, listen);
    }
  });

  it('the last page holds the one estimate and the normal Approve (approve, then draw at the price shown)', async () => {
    const doc = planDoc();
    const studio = studioOf(doc);
    render(<StoryboardReader studio={studio} doc={doc} onExit={() => undefined} onReadDrawn={() => undefined} />);
    key('End');
    const end = await screen.findByTestId('storyboard-end');
    const usd = estimatePlanRender(doc, false).estimate.usd;
    expect(usd).toBeGreaterThan(0);
    // One price on the page, and it is the plan card's own estimate.
    expect(within(end).getByTestId('storyboard-estimate').textContent).toMatch(/\$\d/);
    expect(end.textContent!.match(/\$\d/g)).toHaveLength(1);
    expect(end.textContent).toContain('1 of 3 pages drawn · 2 not drawn yet');
    // In ink: the paper's filled recipe, never a hue or the spark.
    const approve = within(end).getByRole('button', { name: 'Approve & render all' });
    expect(approve.className).toContain('bg-[var(--ds-reader-ink)]');
    expect(end.innerHTML).not.toMatch(/--ds-(hue|accent|spark)/);
    fireEvent.click(approve);
    await waitFor(() => expect(studio.act).toHaveBeenCalledTimes(2));
    expect(studio.act).toHaveBeenNthCalledWith(1, { type: 'approve_plan' });
    expect(studio.act).toHaveBeenNthCalledWith(2, { type: 'render_pages', quotedUsd: usd });
  });

  it('governed people see a share of their usage, never dollars', async () => {
    showUsagePrices(1);
    const doc = planDoc();
    render(<StoryboardReader studio={studioOf(doc, { byok: false })} doc={doc} onExit={() => undefined} onReadDrawn={() => undefined} />);
    key('End');
    const end = await screen.findByTestId('storyboard-end');
    expect(within(end).getByTestId('storyboard-estimate').textContent).toMatch(/of your usage/);
    expect(end.textContent).not.toMatch(NO_DOLLARS);
  });

  it('while an approval is open there is no second price and no button that spends', async () => {
    const doc = planDoc((d) => {
      d.gate = openGate();
    });
    render(<StoryboardReader studio={studioOf(doc)} doc={doc} onExit={() => undefined} onReadDrawn={() => undefined} />);
    key('End');
    const end = await screen.findByTestId('storyboard-end');
    expect(end.textContent).toContain('Waiting for your OK in the studio.');
    expect(end.textContent).not.toMatch(/\$\d/);
    expect(within(end).queryByRole('button', { name: /Approve|Draw/ })).toBeNull();
  });

  it('an open approval that draws none of these pages (a translation) does not hold the Approve back', async () => {
    const doc = planDoc((d) => {
      d.gate = { ...openGate(), action: { type: 'translate', languages: ['es'] }, title: 'Translate into Spanish?' };
    });
    render(<StoryboardReader studio={studioOf(doc)} doc={doc} onExit={() => undefined} onReadDrawn={() => undefined} />);
    key('End');
    const end = await screen.findByTestId('storyboard-end');
    expect(end.textContent).not.toContain('Waiting for your OK');
    expect(within(end).getByRole('button', { name: 'Approve & render all' })).toBeTruthy();
    expect(within(end).getByTestId('storyboard-estimate').textContent).toMatch(/\$\d/);
  });

  it('a page drawn while reading turns from its plan into its art; with nothing left, "Read it" opens the finished book', async () => {
    const doc = planDoc();
    const onReadDrawn = vi.fn();
    const { rerender } = render(<StoryboardReader studio={studioOf(doc)} doc={doc} onExit={() => undefined} onReadDrawn={onReadDrawn} />);
    expect(document.querySelector('[data-page-id="pg_2"][data-testid="storyboard-page"]')).toBeTruthy();
    const drawn: ComicDoc = {
      ...doc,
      planStatus: 'approved',
      pages: doc.pages.map((p) => (p.id === 'pg_1' ? p : { ...p, render: { status: 'ready', history: [], asset: { path: `u/${p.id}.png`, source: 'generated', at: 1, w: 1000, h: 1500 } } }))
    };
    rerender(<StoryboardReader studio={studioOf(drawn)} doc={drawn} onExit={() => undefined} onReadDrawn={onReadDrawn} />);
    expect(document.querySelector('[data-testid="storyboard-page"]')).toBeNull();
    key('End');
    const end = await screen.findByTestId('storyboard-end');
    expect(end.textContent).toContain('Every planned page is drawn.');
    fireEvent.click(within(end).getByRole('button', { name: 'Read it' }));
    expect(onReadDrawn).toHaveBeenCalledTimes(1);
  });

  describe('an Approve that starts nothing says why on the page (the studio’s card is behind the reader)', () => {
    /** The live studio in small: approving the plan approves it; the draw is refused with `card` posted. */
    const RefusingHost: React.FC<{ start: ComicDoc; card: Card | null; caps?: StoryboardStudio['caps']; byok?: boolean; fail?: boolean }> = ({
      start,
      card,
      caps = DEFAULT_CAPS,
      byok = false,
      fail = false
    }) => {
      const [doc, setDoc] = React.useState(start);
      const act = React.useCallback(
        async (a: StudioAction) => {
          if (a.type === 'approve_plan') setDoc((d) => ({ ...d, planStatus: 'approved' }));
          if (a.type !== 'render_pages') return;
          if (fail) throw new Error('offline');
          if (card) setDoc((d) => ({ ...d, conversation: [...d.conversation, { id: 'm_refused', role: 'assistant', text: 'Not drawn.', at: 2, cards: [card] }] }));
        },
        [card, fail]
      );
      return <StoryboardReader studio={{ ...studioOf(doc, { caps, byok }), act }} doc={doc} onExit={() => undefined} onReadDrawn={() => undefined} />;
    };
    const short = (payer: 'allowance' | 'own_key'): Card => ({
      type: 'credit',
      id: 'cr_sb',
      reason: 'short',
      payer,
      what: 'pages 2–3',
      ...(payer === 'own_key' ? { provider: 'openrouter' as const, needUsd: 0.4, leftUsd: 0.05 } : { needPct: 4, leftPct: 1 })
    });
    const approveAndRead = async () => {
      key('End');
      const end = await screen.findByTestId('storyboard-end');
      fireEvent.click(within(end).getByRole('button', { name: 'Approve & render all' }));
      const refusal = await screen.findByTestId('storyboard-refusal');
      await waitFor(() => expect(document.activeElement).toBe(refusal));
      return { end: screen.getByTestId('storyboard-end'), refusal };
    };

    it('governed: the credit card’s words in shares of the usage, never dollars, in ink', async () => {
      showUsagePrices(1);
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      render(<RefusingHost start={planDoc()} card={short('allowance')} />);
      const { end, refusal } = await approveAndRead();
      expect(refusal.textContent).toMatch(/^Not enough credit\. It needs about 4% of your usage for pages 2–3, and 1% is left\. Nothing was started\./);
      expect(end.textContent).not.toMatch(NO_DOLLARS);
      expect(end.textContent).not.toMatch(/¢|cents?\b/);
      expect(refusal.className).not.toMatch(/--ds-(hue|accent|spark|danger|warning)/);
    });

    it('a young creator reads "Ask a grown-up for more", never a top-up', async () => {
      showUsagePrices(1);
      render(<RefusingHost start={planDoc()} card={short('allowance')} caps={{ ...DEFAULT_CAPS, youngCreator: true }} />);
      const { end, refusal } = await approveAndRead();
      expect(refusal.textContent).toContain('Ask a grown-up for more.');
      expect(end.textContent).not.toMatch(/top-up|top up|own key/i);
      expect(end.textContent).not.toMatch(NO_DOLLARS);
    });

    it('own key: the key’s own dollars', async () => {
      render(<RefusingHost start={planDoc()} card={short('own_key')} byok />);
      const { refusal } = await approveAndRead();
      expect(refusal.textContent).toMatch(/^Not enough credit\. It needs ≈ \$0\.40 for pages 2–3, and your OpenRouter key has \$0\.05 left\./);
    });

    it('a step that failed with nothing posted says nothing was drawn or spent', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      render(<RefusingHost start={planDoc()} card={null} fail />);
      const { refusal } = await approveAndRead();
      expect(refusal.textContent).toBe(STORYBOARD_NOT_STARTED);
    });
  });
});

describe('storyboardEndState', () => {
  it('draft → Approve & render all; approved → Draw N pages; held back → named; drawing; gate; done', () => {
    const draft = planDoc();
    const s = storyboardEndState(draft, false);
    expect(s).toMatchObject({ kind: 'draw', draft: true, pages: 2, drawing: 0, held: '' });
    expect(storyboardApproveLabel(s as Extract<typeof s, { kind: 'draw' }>)).toBe('Approve & render all');

    const approved = planDoc((d) => {
      d.planStatus = 'approved';
    });
    const a = storyboardEndState(approved, false);
    expect(a.kind === 'draw' && storyboardApproveLabel(a)).toMatch(/^Draw 2 pages/);

    const drawing = planDoc((d) => {
      d.pages = d.pages.map((p) => (p.id === 'pg_1' ? p : { ...p, render: { status: 'rendering', history: [] } }));
    });
    expect(storyboardEndState(drawing, false)).toEqual({ kind: 'drawing', drawing: 2 });

    expect(storyboardEndState(planDoc((d) => (d.gate = openGate())), false)).toEqual({ kind: 'waiting' });
    // Only an approval that draws pages waits: a translation's or a cover's draws none of these pages.
    expect(storyboardEndState(planDoc((d) => (d.gate = { ...openGate(), action: { type: 'translate', languages: ['es'] } })), false).kind).toBe('draw');
    expect(storyboardEndState(planDoc((d) => (d.gate = { ...openGate(), action: { type: 'render_cover' } })), false).kind).toBe('draw');
    expect(storyboardEndState(planDoc((d) => (d.gate = { ...openGate(), status: 'approved' })), false).kind).toBe('draw');

    const done = planDoc((d) => {
      d.pages = d.pages.map((p) => ({ ...p, render: { status: 'ready', history: [], asset: { path: `u/${p.id}.png`, source: 'generated', at: 1 } } }));
    });
    expect(storyboardEndState(done, false)).toEqual({ kind: 'done' });
  });

  it('a live plan of work holds the one Approve: no second price or Approve on the last page', () => {
    const steps = [{ id: 'ws_1', kind: 'pages' as const, label: 'Draw 2 pages', usd: 0.2, status: 'todo' as const }];
    const planned = (kind: 'run' | 'book', status: 'proposed' | 'running' | 'paused' | 'done' | 'declined') =>
      planDoc((d) => (d.workPlan = { id: 'wp_sb', kind, status, steps, createdAt: 1 }));
    // A proposed plan (the Plan of work card, or the Book card's Make it!) and a paused one: their own card is the
    // Approve, so the last page says it is waiting and shows no price.
    expect(storyboardEndState(planned('run', 'proposed'), false)).toEqual({ kind: 'waiting' });
    expect(storyboardEndState(planned('book', 'proposed'), false)).toEqual({ kind: 'waiting' });
    expect(storyboardEndState(planned('run', 'paused'), false)).toEqual({ kind: 'waiting' });
    // A running plan draws these pages itself: the last page says so, with no Approve and no price.
    expect(storyboardEndState(planned('book', 'running'), false)).toEqual({ kind: 'drawing', drawing: 0 });
    // A finished or declined plan no longer holds anything back.
    expect(storyboardEndState(planned('run', 'done'), false).kind).toBe('draw');
    expect(storyboardEndState(planned('book', 'declined'), false).kind).toBe('draw');
  });

  it('while a running plan draws, the last page names the work under way and offers nothing to approve', async () => {
    const doc = planDoc((d) => (d.workPlan = { id: 'wp_sb', kind: 'book', status: 'running', steps: [], createdAt: 1 }));
    render(<StoryboardReader studio={studioOf(doc)} doc={doc} onExit={() => undefined} onReadDrawn={() => undefined} />);
    key('End');
    const end = await screen.findByTestId('storyboard-end');
    expect(end.textContent).toContain('Your plan is under way in the studio.');
    expect(end.textContent).not.toMatch(NO_DOLLARS);
    expect(within(end).queryByRole('button', { name: /Approve|Draw/ })).toBeNull();
  });

  it('Read to me stays: it reads the planned pages’ scripted lines too, in reading order', () => {
    const spoken: Array<{ text: string }> = [];
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [{ name: 'Ava', lang: 'en-US', localService: true, default: true }],
      speak: vi.fn((u: { text: string }) => spoken.push(u)),
      cancel: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    });
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
    resetSpeechForTests();
    const doc = planDoc((d) => (d.reader = { ...d.reader, readAloud: true }));
    // The script the reader reads: every page's lines in page order, planned pages included.
    const script = narrationScript(doc, storyboardItems(doc));
    const planned = script.filter((l) => l.pageId === 'pg_2');
    expect(planned.length).toBeGreaterThan(0);
    render(<StoryboardReader studio={studioOf(doc)} doc={doc} onExit={() => undefined} onReadDrawn={() => undefined} />);
    key('ArrowRight');
    expect(note()).toMatch(/^Storyboard: not drawn yet/);
    // On a planned page, Read to me starts with that page's first scripted line.
    fireEvent.click(screen.getByTestId('narration-ready'));
    expect(spoken.map((u) => u.text).filter((t) => t.trim())[0]).toBe(planned[0].text);
    resetSpeechForTests();
  });

  it('storyboardRefusal: says why only when the tap started nothing', () => {
    const doc = planDoc();
    const tap: StoryboardTap = { from: doc.conversation.length, error: null, drawing: 0, ok: true };
    const now = { error: null, young: false, at: 1 };
    const said = (cards: Card[]): ComicDoc => ({ ...doc, conversation: [...doc.conversation, { id: 'm_x', role: 'assistant', text: 'x', at: 2, cards }] });
    // Ran to its end with nothing posted (drawing starts and its pages turn busy shortly): no words.
    expect(storyboardRefusal(doc, tap, now)).toBeNull();
    // Pages started drawing: no words, even beside a held-back warning.
    const drawing: ComicDoc = {
      ...said([{ type: 'notice', id: 'n1', tone: 'warn', text: 'Page 3 is held back.' }]),
      pages: doc.pages.map((p) => (p.id === 'pg_2' ? { ...p, render: { status: 'queued', history: [] } } : p))
    };
    expect(storyboardRefusal(drawing, tap, now)).toBeNull();
    // It opened an approval: the page waits on that instead.
    expect(storyboardRefusal(said([{ type: 'gate', id: 'g1', gateId: 'gate_sb' }]), tap, now)).toBeNull();
    // A refusal notice speaks for itself.
    expect(storyboardRefusal(said([{ type: 'notice', id: 'n2', tone: 'error', text: ' Drawing is paused for maintenance. ' }]), tap, now)).toBe('Drawing is paused for maintenance.');
    // An info notice is not a refusal.
    expect(storyboardRefusal(said([{ type: 'notice', id: 'n3', tone: 'info', text: 'Noted.' }]), tap, now)).toBeNull();
    // Only what came after the tap counts.
    const before = said([{ type: 'notice', id: 'n4', tone: 'error', text: 'Old refusal.' }]);
    expect(storyboardRefusal(before, { ...tap, from: before.conversation.length }, now)).toBeNull();
    // A new studio error; the one already showing at the tap is not news.
    expect(storyboardRefusal(doc, tap, { ...now, error: 'The studio is offline.' })).toBe('Not started. The studio is offline.');
    expect(storyboardRefusal(doc, { ...tap, error: 'The studio is offline.' }, { ...now, error: 'The studio is offline.' })).toBeNull();
    // Stopped with nothing said.
    expect(storyboardRefusal(doc, { ...tap, ok: false }, now)).toBe(STORYBOARD_NOT_STARTED);
  });

  it('act is never called just by reading (free)', async () => {
    const doc = planDoc();
    const studio = studioOf(doc);
    render(<StoryboardReader studio={studio} doc={doc} onExit={() => undefined} onReadDrawn={() => undefined} />);
    key('ArrowRight');
    key('ArrowRight');
    key('End');
    await screen.findByTestId('storyboard-end');
    await act(async () => undefined);
    expect(studio.act).not.toHaveBeenCalled();
  });
});
