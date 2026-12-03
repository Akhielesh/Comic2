import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { StudioNotice } from '../types';
import { ConversationPane } from './ConversationPane';
import { BANNER_COMPACT_PX, BANNER_INLINE_PX, NOTICE_MS, SAVED_NOTE_MS, SavedByEditorNote, StudioErrorBanner, StudioNoticeToast, bannerLayout, errorPresentation } from './StudioNotices';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { makeFakeStudio, resetUsageStatus, showDollarPrices, showUsagePrices } from './testing/fixtures';

beforeEach(showDollarPrices);
afterEach(() => {
  resetUsageStatus();
  vi.useRealTimers();
});

const notice = (extra: Partial<StudioNotice> = {}): StudioNotice => ({ id: 'n1', kind: 'undo', text: 'Undid: move a balloon.', action: 'redo', at: 1, ...extra });

describe('StudioErrorBanner — tailored by the server code', () => {
  it('maps codes to a calm presentation (resync only where it can help)', () => {
    expect(errorPresentation('COOLDOWN')).toMatchObject({ tone: 'pause', resync: false });
    expect(errorPresentation('CONTENT_POLICY')).toMatchObject({ tone: 'care', resync: false, hint: expect.stringMatching(/rewording/) });
    expect(errorPresentation('LIMIT')).toMatchObject({ tone: 'info', resync: false });
    expect(errorPresentation('BUSY').hint).toMatch(/moment/);
    expect(errorPresentation(null)).toMatchObject({ tone: 'problem', resync: true });
    expect(errorPresentation('SOMETHING_NEW')).toMatchObject({ tone: 'problem', resync: true });
  });

  it.each([
    ['BILLING_DENIED', 'Review usage and API keys'],
    ['NO_TEXT_KEY', 'Add an API key'],
    ['NO_IMAGE_KEY', 'Add an API key']
  ])('gives one account recovery action for %s without a misleading resync', (errorCode, label) => {
    const studio = makeFakeStudio({ error: 'The draft could not run.', errorCode });
    render(<StudioErrorBanner studio={studio} />);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('link', { name: label })).toHaveAttribute('href', '/?view=settings&tab=settings');
    expect(screen.queryByRole('button', { name: 'Resync' })).not.toBeInTheDocument();
  });

  it('a safety break reads as a pause: no Resync, reading and editing still work', () => {
    const studio = makeFakeStudio({ error: 'New drawings are paused for a few minutes.', errorCode: 'COOLDOWN' });
    render(<StudioErrorBanner studio={studio} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveAttribute('data-tone', 'pause');
    expect(alert).toHaveTextContent('A short break: New drawings are paused for a few minutes.');
    expect(alert).toHaveTextContent('Reading and editing still work.');
    expect(screen.queryByRole('button', { name: /Resync/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(studio.clearError).toHaveBeenCalled();
  });

  it('a content-rules refusal offers a reword hint; a generic problem offers Resync', () => {
    const { rerender } = render(<StudioErrorBanner studio={makeFakeStudio({ error: 'That goes past this comic’s rating.', errorCode: 'CONTENT_POLICY' })} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/Try rewording it/);
    const studio = makeFakeStudio({ error: 'Connection lost — resyncing.' });
    rerender(<StudioErrorBanner studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: /Resync/ }));
    expect(studio.clearError).toHaveBeenCalled();
    expect(studio.refresh).toHaveBeenCalled();
  });
});

// ux-studio-error-banner-phone: at 320 px the text was squeezed into a 110 px column (six lines) beside a 44 px Resync
// and ✕, and the message list kept 80 px.
describe('StudioErrorBanner — fits its column (ux-studio-error-banner-phone)', () => {
  const LOST = 'The director lost its connection mid-reply (the stream closed after 30 s). Your comic is safe — resync to pick up where it left off.';
  /** The banner's measured width (jsdom has no layout). */
  const bannerWidth = (width: number) =>
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: width, bottom: 60, width, height: 60, toJSON: () => ({}) } as DOMRect);
  const renderAt = (studio: ReturnType<typeof makeFakeStudio>, ff = formFactorFor({ w: 1280, h: 800, coarse: false })) =>
    render(
      <FormFactorProvider value={ff}>
        <StudioErrorBanner studio={studio} />
      </FormFactorProvider>
    );

  it('the layout by width and pointer: inline, stacked (narrow or touch), compact (resync only: under 360, or 480 on touch)', () => {
    expect(bannerLayout(0, false, true)).toBe('inline');
    expect(bannerLayout(0, true, true)).toBe('stacked');
    expect(bannerLayout(BANNER_INLINE_PX, false, true)).toBe('inline');
    expect(bannerLayout(BANNER_INLINE_PX - 1, false, true)).toBe('stacked');
    expect(bannerLayout(600, true, false)).toBe('stacked');
    expect(bannerLayout(BANNER_COMPACT_PX, false, true)).toBe('stacked');
    expect(bannerLayout(BANNER_COMPACT_PX - 1, false, true)).toBe('compact');
    // Touch: a 44 px Resync on its own line costs a phone's message list too much, so the one line holds to 480 px.
    expect(bannerLayout(366, true, true)).toBe('compact');
    expect(bannerLayout(BANNER_INLINE_PX - 1, true, true)).toBe('compact');
    expect(bannerLayout(BANNER_INLINE_PX, true, true)).toBe('stacked');
    // Nothing to resync: the text is the banner, so it is never folded away.
    expect(bannerLayout(296, true, false)).toBe('stacked');
    expect(bannerLayout(366, true, false)).toBe('stacked');
  });

  it('wide with a mouse: one row, Resync beside the text', () => {
    const spy = bannerWidth(640);
    try {
      renderAt(makeFakeStudio({ error: LOST }));
      const alert = screen.getByRole('alert');
      expect(alert).toHaveAttribute('data-banner-layout', 'inline');
      expect(screen.getByRole('button', { name: /Resync/ }).parentElement).toBe(alert);
    } finally {
      spy.mockRestore();
    }
  });

  it('a 400 px column with a mouse: the text takes the row, Resync goes under it, ✕ stays in the corner', () => {
    const spy = bannerWidth(400);
    try {
      renderAt(makeFakeStudio({ error: LOST }), formFactorFor({ w: 1024, h: 768, coarse: false }));
      const alert = screen.getByRole('alert');
      expect(alert).toHaveAttribute('data-banner-layout', 'stacked');
      const resync = screen.getByRole('button', { name: /Resync/ });
      expect(resync.parentElement?.parentElement?.textContent).toContain(LOST);
      expect(alert.lastElementChild).toBe(screen.getByRole('button', { name: 'Dismiss' }));
    } finally {
      spy.mockRestore();
    }
  });

  /**
   * The compact row's words run past two lines (jsdom has no layout: the clamp is measured with scrollHeight against
   * clientHeight, as in a browser).
   */
  const wordsRunPast = (cut: boolean) => [
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-banner-lead') ? (cut ? 96 : 34) : 0;
    }),
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-banner-lead') ? 34 : 0;
    })
  ];
  /** What the banner shows, as one line of text (the icons carry none; the Resync button reads " Resync"). */
  const shownText = (el: HTMLElement) => (el.textContent || '').replace(/\s+/g, ' ').trim();

  it('a 296 px column (320 px phone; 336 px at 360): one row, the message cut at two lines opens in place', () => {
    const spies = [bannerWidth(296), ...wordsRunPast(true)];
    try {
      const studio = makeFakeStudio({ error: LOST });
      renderAt(studio, formFactorFor({ w: 320, h: 568, coarse: true }));
      const alert = screen.getByRole('alert');
      expect(alert).toHaveAttribute('data-banner-layout', 'compact');
      // The words are the message's own, cut at two lines; they are the disclosure.
      const lead = screen.getByRole('button', { name: LOST });
      expect(lead).toHaveAttribute('aria-expanded', 'false');
      const words = lead.querySelector('[data-banner-lead]') as HTMLElement;
      expect(words.className.split(/\s+/)).toContain('line-clamp-2');
      // Nothing hidden, nothing copied for a screen reader: the alert holds the message once, whole.
      expect(alert.querySelectorAll('[hidden], .sr-only')).toHaveLength(0);
      const before = shownText(alert);
      expect(before).toBe(`${LOST} Resync`);
      fireEvent.click(lead);
      expect(lead).toHaveAttribute('aria-expanded', 'true');
      expect(words.className.split(/\s+/)).not.toContain('line-clamp-2');
      // Opening changes the clamp and the layout only, never the alert's words, so it is not read out again.
      expect(shownText(alert)).toBe(before);
      expect(screen.getByRole('button', { name: LOST })).toBe(lead);
      // Opened, it lays out as the stacked banner: Resync on its own line under the text, ✕ in the corner.
      const resync = screen.getByRole('button', { name: /Resync/ });
      expect(resync.parentElement?.className.split(/\s+/)).toEqual(expect.arrayContaining(['order-last', 'basis-full']));
      fireEvent.click(lead);
      expect(lead).toHaveAttribute('aria-expanded', 'false');
      expect(words.className.split(/\s+/)).toContain('line-clamp-2');
      fireEvent.click(resync);
      expect(studio.clearError).toHaveBeenCalled();
      expect(studio.refresh).toHaveBeenCalled();
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });

  it('a message that two lines hold is plain words: no disclosure that would show nothing more', () => {
    const spies = [bannerWidth(366), ...wordsRunPast(false)];
    try {
      renderAt(makeFakeStudio({ error: 'That isn’t available yet.', errorCode: 'NOT_AVAILABLE' }), formFactorFor({ w: 390, h: 844, coarse: true }));
      const alert = screen.getByRole('alert');
      expect(alert).toHaveAttribute('data-banner-layout', 'compact');
      expect(alert.querySelector('[aria-expanded]')).toBeNull();
      expect(shownText(alert)).toBe('That isn’t available yet. Resync');
      expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') || shownText(b))).toEqual(['Resync', 'Dismiss']);
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });

  // The server's own copy for the errors that reach this banner with a Resync (CONFLICT and every code the presentation
  // does not list): the one row shows those words, never a guess such as "Changed elsewhere" or "Something went wrong".
  it.each([
    ['Couldn’t save your change. That photo is already on Maya — remove it from Sam instead.', 'CONFLICT'],
    ['Couldn’t save your change. Page 3 is still drawing — fit it when it’s done.', 'CONFLICT'],
    ['A library build is already running. Resume or cancel it first.', 'CONFLICT'],
    ['This comic changed. Reopen it before starting a draft.', 'CONFLICT'],
    ['Couldn’t save your change. That page is no longer in the book.', 'BAD_REQUEST'],
    ['The director model isn’t available right now. Please try again in a few minutes.', 'PROVIDER_ERROR'],
    ['Connection lost — the studio stopped responding. Resyncing your comic…', null]
  ])('a 390 px phone (366 px column, touch): "%s" (%s) leads with its own words', (error, errorCode) => {
    const spies = [bannerWidth(366), ...wordsRunPast(true)];
    try {
      renderAt(makeFakeStudio({ error, errorCode }), formFactorFor({ w: 390, h: 844, coarse: true }));
      const alert = screen.getByRole('alert');
      expect(alert).toHaveAttribute('data-banner-layout', 'compact');
      expect((alert.querySelector('[data-banner-lead]') as HTMLElement).textContent).toBe(error);
      expect(shownText(alert)).toBe(`${error} Resync`);
      expect(alert.textContent).not.toMatch(/Changed elsewhere|Something went wrong/);
      expect(screen.getByRole('button', { name: error })).toHaveAttribute('aria-expanded', 'false');
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });

  it('a new error starts folded again', () => {
    const spies = [bannerWidth(296), ...wordsRunPast(true)];
    try {
      const ff = formFactorFor({ w: 320, h: 568, coarse: true });
      const { rerender } = renderAt(makeFakeStudio({ error: LOST }), ff);
      fireEvent.click(screen.getByRole('button', { name: LOST }));
      expect(screen.getByRole('button', { name: LOST })).toHaveAttribute('aria-expanded', 'true');
      const next = 'Couldn’t save your change. That photo is already on Maya — remove it from Sam instead.';
      rerender(
        <FormFactorProvider value={ff}>
          <StudioErrorBanner studio={makeFakeStudio({ error: next, errorCode: 'CONFLICT' })} />
        </FormFactorProvider>
      );
      expect(screen.getByRole('button', { name: next })).toHaveAttribute('aria-expanded', 'false');
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });

  it('a narrow banner with nothing to resync is never folded: its words are the point', () => {
    const spy = bannerWidth(296);
    try {
      renderAt(makeFakeStudio({ error: 'That goes past this comic’s rating.', errorCode: 'CONTENT_POLICY' }), formFactorFor({ w: 320, h: 568, coarse: true }));
      expect(screen.getByRole('alert')).toHaveAttribute('data-banner-layout', 'stacked');
      expect(screen.getByRole('alert')).toHaveTextContent(/Try rewording it/);
      expect(screen.queryByRole('button', { name: /details/i })).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('StudioNoticeToast — undo / redo / info notices', () => {
  it('shows the notice with its follow-up; Redo runs studio.redo and clears it', () => {
    const studio = makeFakeStudio({ notice: notice(), clearNotice: vi.fn() });
    render(<StudioNoticeToast studio={studio} />);
    expect(screen.getByRole('status')).toHaveTextContent('Undid: move a balloon.');
    fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
    expect(studio.redo).toHaveBeenCalled();
    expect(studio.clearNotice).toHaveBeenCalled();
  });

  it('a redo notice offers Undo; an info notice has no follow-up but can be dismissed', () => {
    const studio = makeFakeStudio({ notice: notice({ kind: 'redo', text: 'Redid: move a balloon.', action: 'undo' }), clearNotice: vi.fn() });
    const { rerender } = render(<StudioNoticeToast studio={studio} />);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(studio.undo).toHaveBeenCalled();
    const info = makeFakeStudio({ notice: notice({ kind: 'info', text: 'Nothing to undo yet.', action: undefined }), clearNotice: vi.fn() });
    rerender(<StudioNoticeToast studio={info} />);
    expect(screen.queryByRole('button', { name: /Undo|Redo/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(info.clearNotice).toHaveBeenCalled();
  });

  it('fades on its own after a few seconds (a UI timer — nothing calls the server)', () => {
    vi.useFakeTimers();
    const clearNotice = vi.fn();
    render(<StudioNoticeToast studio={makeFakeStudio({ notice: notice(), clearNotice })} />);
    act(() => vi.advanceTimersByTime(NOTICE_MS - 10));
    expect(clearNotice).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(20));
    expect(clearNotice).toHaveBeenCalledTimes(1);
  });

  it('the conversation pane renders the notice (typed "undo" and chip undo are never invisible)', () => {
    render(<ConversationPane studio={makeFakeStudio({ notice: notice({ kind: 'info', text: 'That image is still drawing — undo it once the drawing finishes.', action: undefined }), clearNotice: vi.fn() })} />);
    expect(screen.getByText('That image is still drawing — undo it once the drawing finishes.')).toBeInTheDocument();
  });
});

describe('SavedByEditorNote — "Free — done by the editor, no AI cost"', () => {
  it('appears after a turn that saved something, in dollars for admins / own key', () => {
    const studio = makeFakeStudio({ lastSavedUsd: null });
    const { rerender } = render(<SavedByEditorNote studio={studio} />);
    expect(screen.queryByText(/done by the editor/)).toBeNull();
    rerender(<SavedByEditorNote studio={{ ...studio, lastSavedUsd: 0.07 }} />);
    expect(screen.getByRole('status')).toHaveTextContent('Free — done by the editor, no AI cost · saved ≈$0.07');
    // Hidden while the studio works again.
    rerender(<SavedByEditorNote studio={{ ...studio, lastSavedUsd: 0.07, busy: true }} />);
    expect(screen.queryByText(/done by the editor/)).toBeNull();
  });

  it('speaks in usage terms for a governed user, and goes after a few seconds or on dismiss', () => {
    vi.useFakeTimers();
    showUsagePrices(1);
    const studio = makeFakeStudio({ lastSavedUsd: null });
    const { rerender } = render(<SavedByEditorNote studio={studio} />);
    rerender(<SavedByEditorNote studio={{ ...studio, lastSavedUsd: 0.5 }} />);
    const line = screen.getByRole('status');
    expect(line.textContent).not.toMatch(/\$/);
    expect(line).toHaveTextContent(/saved ≈[\d.]+% of your usage/);
    act(() => vi.advanceTimersByTime(SAVED_NOTE_MS + 10));
    expect(screen.queryByText(/done by the editor/)).toBeNull();
    // A later turn that saves again shows it again; Dismiss hides it.
    rerender(<SavedByEditorNote studio={{ ...studio, lastSavedUsd: 0.2 }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(/done by the editor/)).toBeNull();
  });
});
