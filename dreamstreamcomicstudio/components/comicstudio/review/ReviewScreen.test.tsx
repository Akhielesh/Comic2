// Review my comic (dr-eye): a free change that did not save never says "Set aside" or "Done"; "Look closer" brings the
// chat forward, closes its host and keeps a message the studio could not take in the message box; the device frames are
// previews (no Full screen, and paging one never moves the owner's own place). Synthetic comic and notes only.
import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { StudioController } from '../types';
import { COMPOSE_EVENT, type ComposeRequest } from '../conversation/composerBus';
import { readPosition } from '../immersive/readerPrefs';
import { reviewSceneDoc } from '../../../qa/app/scenes/review';
import { ReviewScreen } from './ReviewScreen';
import { bookReview } from '../../../shared/comic/bookReview';
import { DEVICE_FRAMES } from '../../../shared/comic/deviceProof';
import { frameIsStill, framePageLabel, frameScale } from './DeviceFrames';
import { DEMO_LIST, DEMO_NOTES, listOfNotes } from './reviewDemo';
import { REVIEW_FAILED } from './reviewModel';

vi.mock('../../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'owner-review-test' } }) }));

// Fix panel N opens the Panel sheet, a lazy chunk: load it first, so the wait below is for the sheet opening, not for a
// cold module transform on a loaded machine.
beforeAll(async () => {
  await import('../layout/direct/DirectPanel');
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
  try {
    window.localStorage.clear();
  } catch {
    /* no storage */
  }
});
afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
});

const doc = reviewSceneDoc();
const studioStub = (over: Partial<Record<keyof StudioController, unknown>> = {}): StudioController =>
  ({
    doc,
    caps: {},
    patch: vi.fn(async () => undefined),
    act: vi.fn(async () => ({ ok: true, gated: false, aborted: false, retryable: false })),
    send: vi.fn(async () => 'sent'),
    runClientAction: vi.fn(),
    urlFor: () => undefined,
    ...over
  }) as unknown as StudioController;

const liveRegion = (dialog: HTMLElement) => within(dialog).getAllByRole('status').find((n) => !n.closest('[data-testid="director-notes"]'))!;

describe('ReviewScreen', () => {
  it('a Set aside the studio could not save says so, never "Set aside"', async () => {
    const patch = vi.fn(async (_ops: unknown, opts?: { onFailed?: (retryable: boolean) => void }) => {
      opts?.onFailed?.(true);
    });
    render(<ReviewScreen studio={studioStub({ patch })} doc={doc} list={DEMO_LIST} onClose={() => undefined} />);
    const dialog = screen.getByRole('dialog', { name: 'Review my comic' });
    const row = dialog.querySelector('[data-note="proof:overflow:pg_4"]') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: 'Set aside' }));
    await waitFor(() => expect(patch).toHaveBeenCalled());
    await waitFor(() => expect(liveRegion(dialog)).toHaveTextContent(REVIEW_FAILED));
    expect(liveRegion(dialog).textContent).not.toMatch(/Set aside\./);
  });

  it('a free fix the studio refused says so, never "Done"', async () => {
    const act = vi.fn(async () => ({ ok: false, gated: false, aborted: false, retryable: true }));
    render(<ReviewScreen studio={studioStub({ act })} doc={doc} list={DEMO_LIST} onClose={() => undefined} />);
    const dialog = screen.getByRole('dialog', { name: 'Review my comic' });
    const row = dialog.querySelector('[data-note="proof:overflow:pg_4"]') as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: /Re-place the balloons/ }));
    await waitFor(() => expect(act).toHaveBeenCalledWith({ type: 'relayout_balloons', pageId: 'pg_4' }));
    await waitFor(() => expect(liveRegion(dialog)).toHaveTextContent(REVIEW_FAILED));
    expect(liveRegion(dialog).textContent).not.toMatch(/Done/);
  });

  it('Look closer closes the review and its host, brings the chat forward, and keeps a refused message in the box', async () => {
    const asks: ComposeRequest[] = [];
    const onCompose = (e: Event) => asks.push((e as CustomEvent<ComposeRequest>).detail);
    window.addEventListener(COMPOSE_EVENT, onCompose);
    const send = vi.fn(async () => 'refused');
    const onClose = vi.fn();
    const onLeave = vi.fn();
    render(<ReviewScreen studio={studioStub({ send })} doc={doc} list={DEMO_LIST} onClose={onClose} onLeave={onLeave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Look closer at page 2' }));
    expect(onClose).toHaveBeenCalled();
    expect(onLeave).toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith('Look closer at page 2 and tell me what you see.');
    // The chat comes forward without taking focus (no keyboard on a phone) …
    expect(asks[0]).toEqual({ focus: false });
    // … and the message the studio could not take waits in the message box.
    await waitFor(() => expect(asks).toContainEqual({ text: 'Look closer at page 2 and tell me what you see.', append: true }));
    window.removeEventListener(COMPOSE_EVENT, onCompose);
  });

  it('a page check about one measured panel opens that panel\'s Panel sheet on its Fix tab under the note, and only on a tap', async () => {
    const note = { ...DEMO_NOTES[0], panelFix: { pageId: 'pg_2', panelId: 'pn_3', panel: 3 } };
    render(<ReviewScreen studio={studioStub()} doc={doc} list={listOfNotes([note])} onClose={() => undefined} />);
    const toggle = screen.getByRole('button', { name: 'Fix panel 3' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('note-panel-fixes')).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const host = screen.getByTestId('note-panel-fixes');
    // The Panel sheet itself (VIS-1's one way into a panel), never a second quick-fix host; nothing was sent.
    expect(await within(host).findByTestId('direct-panel', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(within(host).queryByTestId('panel-fixes-host')).toBeNull();
  });

  // The big-picture Panel sheet (young and simple creators, and every comic for children) has no Fix tab.
  it.each<[string, Partial<Record<keyof StudioController, unknown>>]>([
    ['a young creator', { caps: { youngCreator: true } }],
    ['the simple voice', { caps: { simple: true }, doc: { ...doc, settings: { ...doc.settings, voice: 'simple' } } }],
    ['a comic for children', { doc: { ...doc, brief: { ...doc.brief, audience: 'ages 5 to 8' } } }]
  ])('%s: a check about one panel opens its page in the studio, never a sheet without fixes', (_who, over) => {
    const note = { ...DEMO_NOTES[0], panelFix: { pageId: 'pg_2', panelId: 'pn_3', panel: 3 } };
    const steps: string[] = [];
    const runClientAction = vi.fn(() => void steps.push('open'));
    const studio = studioStub({ ...over, runClientAction });
    render(<ReviewScreen studio={studio} doc={studio.doc!} list={listOfNotes([note])} onClose={() => void steps.push('close')} onLeave={() => void steps.push('leave')} />);
    expect(screen.queryByRole('button', { name: 'Fix panel 3' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open page 2' }));
    expect(screen.queryByTestId('note-panel-fixes')).toBeNull();
    expect(runClientAction).toHaveBeenCalledWith({ type: 'open_page', pageId: 'pg_2' });
    // The review and its host stand down first, so the page is in sight.
    expect(steps).toEqual(['close', 'leave', 'open']);
  });

  it('the device frames are previews: no Full screen, and paging one never moves the owner\'s place', async () => {
    // A frame shown at its device's own size is live (a wide screen): every element measures 2000 px wide here.
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, top: 0, left: 0, right: 2000, bottom: 1200, width: 2000, height: 1200, toJSON: () => ({}) } as DOMRect);
    render(<ReviewScreen studio={studioStub()} doc={doc} list={DEMO_LIST} onClose={() => undefined} />);
    const dialog = screen.getByRole('dialog', { name: 'Review my comic' });
    expect(within(dialog).queryByRole('button', { name: /full screen/i })).toBeNull();
    const phone = dialog.querySelector('[data-device="phone"]') as HTMLElement;
    // Turn back a page in the phone frame (it opens on the first noted page).
    const back = within(phone).getAllByRole('button', { name: /previous page/i })[0];
    const before = phone.textContent;
    fireEvent.click(back);
    // The frame really turned (its page counter moved) …
    await waitFor(() => expect(phone.textContent).not.toBe(before));
    // … and the owner's own place ("Continue from page N") stayed where it was.
    expect(readPosition(doc.id)).toBeNull();
    expect(phone.querySelector('[data-frame-still]')).toBeNull();
    rect.mockRestore();
  });

  // A phone swipes from screen to screen; from 600 px on the three stand side by side, so the page buttons and the list
  // are right under them (at 768 px one swiped tablet frame was taller than the screen).
  it.each([
    [390, 844, true],
    [599, 900, true],
    [600, 960, false],
    [768, 1024, false],
    [1023, 1366, false],
    [1440, 900, false]
  ])('at %d × %d px: swiped %s', (w, h, swiped) => {
    Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: h, configurable: true });
    render(<ReviewScreen studio={studioStub()} doc={doc} onClose={() => undefined} />);
    const dialog = screen.getByRole('dialog', { name: 'Review my comic' });
    expect(dialog.querySelectorAll('[data-device]')).toHaveLength(3);
    expect(!!within(dialog).queryByRole('group', { name: 'Screens' })).toBe(swiped);
    expect(!!within(dialog).queryByRole('region', { name: 'The comic on three screens' })).toBe(swiped);
    // The page buttons come right after the screens, then the list with the chat's own number.
    const pages = within(dialog).getByRole('group', { name: 'Page on all three screens' });
    const notes = within(dialog).getByTestId('director-notes');
    expect(pages.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(notes).getByRole('status')).toHaveTextContent(`${bookReview(doc).lines.length} things to look at`);
    expect(notes.querySelectorAll('ul')[0].children).toHaveLength(bookReview(doc).lines.length);
  });

  it('on an upright tablet the screens leave room for the page buttons and the first note', () => {
    Object.defineProperty(window, 'innerWidth', { value: 768, configurable: true });
    Object.defineProperty(window, 'innerHeight', { value: 1024, configurable: true });
    render(<ReviewScreen studio={studioStub()} doc={doc} onClose={() => undefined} />);
    // jsdom lays nothing out: the widths are read off the row itself. A swiped frame has the whole row; side by side
    // they share it as the grid says (768 px less the screen's edges, 16 px between them).
    const row = document.querySelector('[data-device="phone"]')!.parentElement!;
    const shares = [...row.className.matchAll(/minmax\(0,([\d.]+)fr\)/g)].map((m) => Number(m[1]));
    const wide = 688;
    const widths = shares.length ? shares.map((x) => ((wide - 32) * x) / shares.reduce((sum, y) => sum + y, 0)) : [wide, wide, wide];
    const heights = [...row.querySelectorAll('[data-device]')].map((el, i) => {
      const device = el.getAttribute('data-device') as keyof typeof DEVICE_FRAMES;
      return DEVICE_FRAMES[device].h * frameScale(device, widths[i]);
    });
    expect(heights).toHaveLength(3);
    expect(Math.max(...heights)).toBeLessThan(1024 / 3);
  });

  it('on a phone the row is as high as the screen that shows, not as the tallest', () => {
    // jsdom lays nothing out: each figure is as high as its device at 343 px wide, with 24 px for its caption.
    const high = { phone: 634, tablet: 518, desktop: 238 } as Record<string, number>;
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const height = high[this.getAttribute('data-device') ?? ''] ?? 100;
      return { x: 0, y: 0, top: 0, left: 0, right: 343, bottom: height, width: 343, height, toJSON: () => ({}) } as DOMRect;
    });
    render(<ReviewScreen studio={studioStub()} doc={doc} onClose={() => undefined} />);
    const row = screen.getByRole('region', { name: 'The comic on three screens' });
    expect(row.style.height).toBe('634px');
    row.scrollTo = vi.fn() as never;
    fireEvent.click(screen.getByRole('button', { name: 'Show the desktop' }));
    expect(row.style.height).toBe('238px');
    fireEvent.click(screen.getByRole('button', { name: 'Show the tablet' }));
    expect(row.style.height).toBe('518px');
    rect.mockRestore();
  });

  it('a page that changed opens in the studio: the review and its host stand down first', () => {
    const changed = { ...doc, pages: doc.pages.map((p) => (p.render.asset?.path ? { ...p, render: { ...p.render, status: 'stale' as const } } : p)) };
    const first = bookReview(changed).lines.find((l) => l.source === 'changed')!;
    const steps: string[] = [];
    const runClientAction = vi.fn(() => void steps.push('open'));
    render(<ReviewScreen studio={studioStub({ doc: changed, runClientAction })} doc={changed} onClose={() => void steps.push('close')} onLeave={() => void steps.push('leave')} />);
    const row = document.querySelector(`[data-note="${first.key}"]`) as HTMLElement;
    fireEvent.click(within(row).getByRole('button', { name: first.act.label }));
    expect(runClientAction).toHaveBeenCalledWith((first.act as { client: unknown }).client);
    expect(steps).toEqual(['close', 'leave', 'open']);
  });

  it('one stepper turns all three screens together, from the cover to the last page', async () => {
    render(<ReviewScreen studio={studioStub()} doc={doc} list={DEMO_LIST} initialPage={0} onClose={() => undefined} />);
    const dialog = screen.getByRole('dialog', { name: 'Review my comic' });
    const stepper = within(dialog).getByRole('group', { name: 'Page on all three screens' });
    expect(stepper).toHaveTextContent('Cover');
    expect(within(stepper).getByRole('button', { name: 'Previous page on all three screens' })).toBeDisabled();
    fireEvent.click(within(stepper).getByRole('button', { name: 'Next page on all three screens' }));
    await waitFor(() => expect(stepper).toHaveTextContent(`Page 1 of ${doc.pages.length}`));
    // Every frame re-opens on that page (each is keyed by it).
    for (const device of ['phone', 'tablet', 'desktop']) expect(dialog.querySelector(`[data-device="${device}"]`)).not.toBeNull();
    expect(readPosition(doc.id)).toBeNull();
    // The two spoken lines wrap any long word rather than run off a narrow phone.
    expect(stepper.querySelector('[aria-live]')!.className).toContain('[overflow-wrap:anywhere]');
    expect(within(screen.getByTestId('director-notes')).getByRole('status').className).toContain('[overflow-wrap:anywhere]');
  });

  it('a frame drawn smaller than its device is a still picture; the stepper still pages it', async () => {
    render(<ReviewScreen studio={studioStub()} doc={doc} list={DEMO_LIST} initialPage={0} onClose={() => undefined} />);
    const dialog = screen.getByRole('dialog', { name: 'Review my comic' });
    for (const device of ['phone', 'tablet', 'desktop']) {
      const frame = dialog.querySelector(`[data-device="${device}"] [data-frame-still]`) as HTMLElement | null;
      expect(frame, device).not.toBeNull();
      expect(frame!.hasAttribute('inert'), device).toBe(true);
    }
    // With nothing focusable inside, the phone's swipeable row takes focus itself, so a keyboard can still scroll it.
    expect(within(dialog).getByRole('region', { name: 'The comic on three screens' }).tabIndex).toBe(0);
    const stepper = within(dialog).getByRole('group', { name: 'Page on all three screens' });
    fireEvent.click(within(stepper).getByRole('button', { name: 'Next page on all three screens' }));
    await waitFor(() => expect(stepper).toHaveTextContent(`Page 1 of ${doc.pages.length}`));
  });

  it('a frame is still only when drawn smaller than its device; the stepper names the cover', () => {
    expect(frameIsStill(0.86)).toBe(true);
    expect(frameIsStill(0.4)).toBe(true);
    expect(frameIsStill(1)).toBe(false);
    expect(framePageLabel(0, 12)).toBe('Cover');
    expect(framePageLabel(3, 12)).toBe('Page 3 of 12');
    expect(framePageLabel(40, 12)).toBe('Page 12 of 12');
  });
});
