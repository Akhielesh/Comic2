/**
 * The feedback pill and panel on Atlas (DS-2): the raised pill above the safe area, the overlay panel over the
 * scrim with a plain title, the DS fields and the ink primary; Escape closes it; no legacy kit class. The report type is
 * the ds Segmented, the page box the ds Checkbox (in words, never a view id), and screenshots come in through a styled
 * button (or a paste) into thumbnails whose 44 px remove controls are named as they are shown.
 */
import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../services/feedbackReports', async (load) => ({
  ...await load<typeof import('../../services/feedbackReports')>(),
  sendFeedbackReport: vi.fn(async () => ({ id: 'b48e2af7-a5e9-4b0c-8c3f-65ad306b891e' })),
  prepareReportScreenshot: vi.fn(async (file: File) => ({
    name: file.name,
    image: 'dGVzdA==',
    mime: 'image/webp'
  }))
}));
import { prepareReportScreenshot, sendFeedbackReport } from '../../services/feedbackReports';
import { openFeedbackReport } from '../../services/openFeedbackReport';
import { OVERLAY, SCRIM, Z } from '../chat/studioDesign';
import { expectClasses } from '../ds/ds.testkit';
import {
  FEEDBACK_LAUNCHER,
  FeedbackWidget,
  SCREENSHOT_CAPTION,
  SCREENSHOT_FRAME,
  SCREENSHOT_REMOVE,
  SCREENSHOT_TILE,
  pastedImages
} from './FeedbackWidget';

const classesIn = (root: Element): string[] =>
  [root, ...root.querySelectorAll('*')]
    .flatMap((el) => (el.getAttribute('class') ?? '').split(/\s+/))
    .filter(Boolean);
const LEGACY =
  /^(?:[\w-]+:)*(?:border-black|shadow-comic|font-comic|font-display|(?:bg|text|border)-brand-[\w/]+|(?:bg|text|border)-slate-\d+|(?:text|bg)-green-\d+|bg-black|text-white|shadow-\[\d)/;

describe('FeedbackWidget', () => {
  it('the pill is the raised Atlas pill on the chrome layer, above the bottom safe area', () => {
    const { container } = render(<FeedbackWidget />);
    const pill = screen.getByRole('button', { name: 'Send feedback' });
    expectClasses(pill, FEEDBACK_LAUNCHER, Z.chrome);
    expect(FEEDBACK_LAUNCHER).toContain('bottom-[calc(1rem+var(--sa-bottom-eff,0px))]');
    expect(classesIn(container).filter((c) => LEGACY.test(c))).toEqual([]);
  });

  it('opens a titled panel over the scrim; Escape closes it', () => {
    const { container } = render(<FeedbackWidget />);
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
    const panel = screen.getByRole('dialog', { name: 'Send feedback' });
    expectClasses(panel, OVERLAY);
    expectClasses(panel.parentElement!, SCRIM, Z.scrim);
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    expect(classesIn(container).filter((c) => LEGACY.test(c))).toEqual([]);
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Send feedback' })).toBeInTheDocument();
    // Focus goes back to the pill, not to <body>.
    expect(screen.getByRole('button', { name: 'Send feedback' })).toHaveFocus();
  });

  it('Close and a click on the scrim hand focus back to the pill too; it never steals focus on mount', () => {
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();
    render(<FeedbackWidget />);
    expect(outside).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Send feedback' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
    fireEvent.click(screen.getByRole('dialog').parentElement!);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Send feedback' })).toHaveFocus();
    outside.remove();
  });

  it('the panel enters with the 280 ms overlay scale-in, not the page entrance', () => {
    render(<FeedbackWidget />);
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
    const panel = screen.getByRole('dialog', { name: 'Send feedback' });
    expect(panel.classList.contains('ds-scale-in')).toBe(true);
    expect(panel.classList.contains('ds-rise-in')).toBe(false);
  });

  it('sends what the person chose with the DS fields, then thanks them', async () => {
    render(<FeedbackWidget />);
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
    const send = screen.getByRole('button', { name: 'Send feedback' });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Happy' }));
    expect(screen.getByRole('button', { name: 'Happy' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(screen.getByRole('combobox', { name: "What's it about?" }), {
      target: { value: 'Speed / performance' }
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Tell us more' }), {
      target: { value: '  Love the reader  ' }
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
    });
    expect(sendFeedbackReport).toHaveBeenCalledWith(
      expect.objectContaining({
        sentiment: 'positive',
        category: 'Speed / performance',
        comment: 'Love the reader'
      }),
      undefined,
      expect.any(AbortSignal)
    );
    expect(screen.getByRole('status')).toHaveTextContent('Thanks — we hear you.');
  });

  it('keeps the draft on connection failure and safely retries the same submission', async () => {
    vi.mocked(sendFeedbackReport).mockClear().mockRejectedValueOnce(new Error('unreviewed upstream detail'));
    render(<FeedbackWidget showLauncher={false} ownerId="member-one" surface="comicstudio" />);
    act(() => openFeedbackReport('bug'));
    const input = screen.getByRole('textbox', { name: 'What happened?' });
    fireEvent.change(input, { target: { value: 'A blank panel.' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send bug report' })));
    expect(screen.getByRole('alert')).toHaveTextContent('Your report could not be saved. Please retry.');
    expect(screen.queryByText(/unreviewed upstream/)).toBeNull();
    expect(input).toHaveValue('A blank panel.');
    expect(screen.queryByText('Report ID')).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send bug report' })));
    const [first, second] = vi.mocked(sendFeedbackReport).mock.calls;
    expect(first[0]).toEqual(second[0]);
    expect(first[0]).toMatchObject({ kind: 'bug', surface: undefined, comment: 'A blank panel.', images: [] });
    expect(first[1]).toBe('member-one');
    expect(screen.getByRole('status')).toHaveTextContent('b48e2af7');
  });

  it('lets the reporter review and remove screenshots and opt in to sharing the page they are on', async () => {
    vi.mocked(sendFeedbackReport).mockClear();
    const { container } = render(<FeedbackWidget surface="comicstudio" />);
    act(() => openFeedbackReport('bug'));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Check the page layout.' } });
    const files = Array.from(
      { length: 11 },
      (_, i) => new File(['synthetic'], 'shot-' + i + '.png', { type: 'image/png' })
    );
    // A styled button opens the hidden picker; the raw "Choose Files" input is never shown or a Tab stop.
    const add = screen.getByRole('button', { name: 'Add screenshots' });
    const choose = container.ownerDocument.querySelector<HTMLInputElement>('[data-slot="screenshot-input"]')!;
    expect(choose).toHaveAttribute('hidden');
    expect(choose).toHaveAttribute('tabindex', '-1');
    const pick = vi.spyOn(choose, 'click');
    fireEvent.click(add);
    expect(pick).toHaveBeenCalledTimes(1);
    expect(screen.getByText('0 of 10')).toBeInTheDocument();
    await act(async () => fireEvent.change(choose, { target: { files } }));
    expect(screen.getByRole('alert')).toHaveTextContent('up to 10');
    expect(screen.queryAllByRole('img')).toHaveLength(0);
    await act(async () => fireEvent.change(choose, { target: { files: files.slice(0, 10) } }));
    expect(screen.getAllByRole('img')).toHaveLength(10);
    expect(screen.getByText('10 of 10')).toBeInTheDocument();
    // Full: unavailable but still focusable (a disabled button would drop a keyboard user's focus to the page), and a
    // screen reader hears why: the count is its description, and polite live text as it changes.
    expect(add).toHaveAttribute('aria-disabled', 'true');
    expect(add).not.toBeDisabled();
    expect(add).toHaveAccessibleDescription('10 of 10');
    expect(screen.getByText('10 of 10')).toHaveAttribute('aria-live', 'polite');
    fireEvent.click(add);
    expect(pick).toHaveBeenCalledTimes(1);
    expect(choose).toBeDisabled();
    // Each thumbnail shows "Screenshot n" and its remove control says the same: a 44 px IconButton, at any pointer.
    const remove = screen.getByRole('button', { name: 'Remove screenshot 1' });
    expect(remove).toHaveAttribute('data-slot', 'icon-button');
    expectClasses(remove, SCREENSHOT_REMOVE);
    expect(SCREENSHOT_REMOVE).toContain('min-h-[var(--ds-density-touch)]');
    expect(SCREENSHOT_REMOVE).toContain('min-w-[var(--ds-density-touch)]');
    const tile = remove.closest('li')!;
    expectClasses(tile, SCREENSHOT_TILE);
    expect(tile).toHaveTextContent('Screenshot 1');
    expect(tile).not.toHaveTextContent('shot-0.png');
    // The caption has the tile's whole width (at 320 px, sharing a row with the 44 px control cut it to "Screensh…"):
    // it is its own row, and the control sits on the picture's corner.
    const caption = within(tile).getByText('Screenshot 1');
    expectClasses(caption, SCREENSHOT_CAPTION);
    const frame = caption.parentElement!;
    expectClasses(frame, SCREENSHOT_FRAME);
    expect(frame.parentElement).toBe(tile);
    expect(frame.contains(remove)).toBe(false);
    expect(remove.parentElement).toBe(tile);
    expect(SCREENSHOT_REMOVE).toMatch(/(?:^|\s)absolute(?:\s|$)/);
    expect(SCREENSHOT_TILE).toMatch(/(?:^|\s)relative(?:\s|$)/);
    // The remove control's focus ring is drawn outside its edge, on the tile's corner: the tile must not clip it (it was
    // cut to an L). Only the picture and caption inside are clipped to the rounded corners.
    expect(SCREENSHOT_TILE).not.toMatch(/(?:^|\s)overflow-(?:hidden|clip|auto|scroll)(?:\s|$)/);
    expect(SCREENSHOT_FRAME).toMatch(/(?:^|\s)overflow-hidden(?:\s|$)/);
    // Hover names what the control does; the file name belongs to the picture.
    expect(remove).toHaveAttribute('title', 'Remove screenshot 1');
    expect(tile).not.toHaveAttribute('title');
    expect(within(tile).getByRole('img', { name: 'Screenshot 1' })).toHaveAttribute('title', 'shot-0.png');
    fireEvent.click(remove);
    expect(screen.getAllByRole('img')).toHaveLength(9);
    expect(screen.getAllByRole('button', { name: /^Remove screenshot \d+$/ })).toHaveLength(9);
    expect(add).not.toHaveAttribute('aria-disabled');
    expect(choose).toBeEnabled();
    expect(sendFeedbackReport).not.toHaveBeenCalled();
    // The box speaks of the page, never App's internal view id.
    const area = screen.getByRole('checkbox', { name: 'Include the page you are on' });
    expect(area.closest('[data-slot="checkbox-row"]')).not.toBeNull();
    expect(screen.getByRole('dialog').textContent).not.toMatch(/comicstudio|current area/);
    fireEvent.click(area);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send bug report' })));
    const [payload] = vi.mocked(sendFeedbackReport).mock.calls[0];
    expect(payload.surface).toBe('comicstudio');
    expect(payload.images).toHaveLength(9);
    expect(JSON.stringify(payload)).not.toContain('shot-');
  });

  it('the report type is a segmented radio group, never a second filled primary beside Send', () => {
    render(<FeedbackWidget />);
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
    const group = screen.getByRole('radiogroup', { name: 'Report type' });
    expect(group).toHaveAttribute('data-slot', 'segmented');
    const feedback = within(group).getByRole('radio', { name: 'Feedback' });
    const bug = within(group).getByRole('radio', { name: 'Report a bug' });
    expect(feedback).toHaveAttribute('aria-checked', 'true');
    for (const radio of [feedback, bug]) expect(radio.className).not.toMatch(/--ds-accent-fill/);
    // Arrow keys move and choose, as radios do; the title follows.
    fireEvent.keyDown(feedback, { key: 'ArrowRight' });
    expect(bug).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('dialog', { name: 'Report a bug' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'What happened?' })).toBeInTheDocument();
    fireEvent.click(feedback);
    expect(screen.getByRole('dialog', { name: 'Send feedback' })).toBeInTheDocument();
    // No area box without a page to name.
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('Add screenshots keeps keyboard focus while they prepare (busy, never disabled)', async () => {
    let finish: (value: { name: string; image: string; mime: string }) => void = () => undefined;
    vi.mocked(prepareReportScreenshot).mockImplementationOnce(
      () => new Promise((resolve) => {
        finish = resolve;
      })
    );
    const { container } = render(<FeedbackWidget />);
    act(() => openFeedbackReport('bug'));
    const add = screen.getByRole('button', { name: 'Add screenshots' });
    const choose = container.ownerDocument.querySelector<HTMLInputElement>('[data-slot="screenshot-input"]')!;
    add.focus();
    await act(async () => {
      fireEvent.change(choose, { target: { files: [new File(['synthetic'], 'shot.png', { type: 'image/png' })] } });
    });
    expect(screen.getByRole('status')).toHaveTextContent('Preparing screenshots…');
    expect(add).not.toBeDisabled();
    expect(add).toHaveAttribute('aria-busy', 'true');
    expect(add).toHaveFocus();
    await act(async () => finish({ name: 'shot.png', image: 'dGVzdA==', mime: 'image/webp' }));
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(add).not.toHaveAttribute('aria-busy');
    expect(add).toHaveFocus();
  });

  it('removing a screenshot moves focus to the next remove control, never to the page', async () => {
    const { container } = render(<FeedbackWidget />);
    act(() => openFeedbackReport('bug'));
    const choose = container.ownerDocument.querySelector<HTMLInputElement>('[data-slot="screenshot-input"]')!;
    const files = Array.from({ length: 3 }, (_, i) => new File(['synthetic'], 'shot-' + i + '.png', { type: 'image/png' }));
    await act(async () => fireEvent.change(choose, { target: { files } }));
    const removeButton = (n: number) => screen.getByRole('button', { name: 'Remove screenshot ' + n });
    // A middle one: the control that takes its place (it now names the next picture) keeps focus.
    removeButton(2).focus();
    fireEvent.click(removeButton(2));
    expect(screen.getAllByRole('img')).toHaveLength(2);
    expect(removeButton(2)).toHaveFocus();
    // The last one: focus steps back to the one before it.
    fireEvent.click(removeButton(2));
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(removeButton(1)).toHaveFocus();
    // The only one: the list is gone, and focus lands on Add screenshots.
    fireEvent.click(removeButton(1));
    expect(screen.queryAllByRole('img')).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Add screenshots' })).toHaveFocus();
    expect(document.activeElement).not.toBe(document.body);
  });

  it('a screenshot pasted while others prepare waits its turn and is attached too', async () => {
    let finish: (value: { name: string; image: string; mime: string }) => void = () => undefined;
    vi.mocked(prepareReportScreenshot)
      .mockClear()
      .mockImplementationOnce(
        () => new Promise((resolve) => {
          finish = resolve;
        })
      );
    render(<FeedbackWidget />);
    act(() => openFeedbackReport('bug'));
    const box = screen.getByRole('textbox', { name: 'What happened?' });
    const clipboard = (name: string) => ({
      files: [new File(['synthetic'], name, { type: 'image/png' })],
      getData: () => ''
    });
    await act(async () => fireEvent.paste(box, { clipboardData: clipboard('first.png') }));
    expect(screen.getByRole('status')).toHaveTextContent('Preparing screenshots…');
    // The second paste lands while the first is still preparing: it is taken, not dropped.
    let landed = true;
    await act(async () => {
      landed = fireEvent.paste(box, { clipboardData: clipboard('second.png') });
    });
    expect(landed).toBe(false);
    expect(screen.queryAllByRole('img')).toHaveLength(0);
    await act(async () => finish({ name: 'first.png', image: 'dGVzdA==', mime: 'image/webp' }));
    expect(screen.getAllByRole('img')).toHaveLength(2);
    expect(screen.getByText('2 of 10')).toBeInTheDocument();
    expect(vi.mocked(prepareReportScreenshot).mock.calls.map(([file]) => file.name)).toEqual(['first.png', 'second.png']);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Preparing screenshots…')).toBeNull();
  });

  it('a paste that would pass ten while others prepare says so instead of vanishing', async () => {
    let finish: (value: { name: string; image: string; mime: string }) => void = () => undefined;
    vi.mocked(prepareReportScreenshot).mockImplementationOnce(
      () => new Promise((resolve) => {
        finish = resolve;
      })
    );
    const { container } = render(<FeedbackWidget />);
    act(() => openFeedbackReport('bug'));
    const choose = container.ownerDocument.querySelector<HTMLInputElement>('[data-slot="screenshot-input"]')!;
    const shots = (n: number, prefix: string) =>
      Array.from({ length: n }, (_, i) => new File(['synthetic'], prefix + i + '.png', { type: 'image/png' }));
    await act(async () => fireEvent.change(choose, { target: { files: shots(9, 'pick-') } }));
    const box = screen.getByRole('textbox', { name: 'What happened?' });
    await act(async () => fireEvent.paste(box, { clipboardData: { files: shots(2, 'paste-'), getData: () => '' } }));
    await act(async () => finish({ name: 'pick-0.png', image: 'dGVzdA==', mime: 'image/webp' }));
    expect(screen.getAllByRole('img')).toHaveLength(9);
    expect(screen.getByRole('alert')).toHaveTextContent('Attach up to 10 screenshots.');
  });

  it('a pasted screenshot joins the report; a text paste stays text', async () => {
    render(<FeedbackWidget />);
    act(() => openFeedbackReport('bug'));
    const box = screen.getByRole('textbox', { name: 'What happened?' });
    const shot = new File(['synthetic'], 'image.png', { type: 'image/png' });
    const clipboard = (files: File[], text = '') => ({ files, getData: (type: string) => (type === 'text/plain' ? text : '') });
    await act(async () => fireEvent.paste(box, { clipboardData: clipboard([]) }));
    expect(screen.queryAllByRole('img')).toHaveLength(0);
    // Text copied from Word, Excel or OneNote carries a picture of itself: the text lands, nothing is attached.
    let landed = false;
    await act(async () => {
      landed = fireEvent.paste(box, { clipboardData: clipboard([shot], 'Row 1\tRow 2') });
    });
    expect(landed).toBe(true); // the browser's own paste goes ahead
    expect(screen.queryAllByRole('img')).toHaveLength(0);
    expect(screen.getByText('0 of 10')).toBeInTheDocument();
    await act(async () => fireEvent.paste(box, { clipboardData: clipboard([shot, new File(['x'], 'notes.txt', { type: 'text/plain' })]) }));
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(screen.getByText('1 of 10')).toBeInTheDocument();
    expect(pastedImages(null)).toEqual([]);
    expect(pastedImages(clipboard([shot, new File(['g'], 'a.gif', { type: 'image/gif' })]) as unknown as DataTransfer)).toEqual([shot]);
    expect(pastedImages(clipboard([shot], 'copied cells') as unknown as DataTransfer)).toEqual([]);
  });

  it('leaving the page cancels its delayed steps: no timer is left behind after unmount', () => {
    vi.useFakeTimers();
    try {
      const set = vi.spyOn(globalThis, 'setTimeout');
      const clear = vi.spyOn(globalThis, 'clearTimeout');
      const { unmount } = render(<FeedbackWidget />);
      fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      // The close schedules the reset that runs after the 200 ms close animation.
      const at = set.mock.calls.findIndex((call) => call[1] === 200);
      expect(at).toBeGreaterThanOrEqual(0);
      const resetTimer = set.mock.results[at].value;
      expect(clear).not.toHaveBeenCalledWith(resetTimer);
      unmount();
      expect(clear).toHaveBeenCalledWith(resetTimer);
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it('a panel that stays on the page is still clean when it is reopened after the close animation', () => {
    vi.useFakeTimers();
    try {
      render(<FeedbackWidget />);
      fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
      fireEvent.click(screen.getByRole('button', { name: 'Happy' }));
      expect(screen.getByRole('button', { name: 'Happy' })).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      act(() => {
        vi.advanceTimersByTime(200);
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
      expect(screen.getByRole('button', { name: 'Happy' })).toHaveAttribute('aria-pressed', 'false');
    } finally {
      vi.useRealTimers();
    }
  });
});
