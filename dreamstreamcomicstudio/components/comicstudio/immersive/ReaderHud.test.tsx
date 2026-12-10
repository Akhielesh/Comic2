// ReaderHud: a hidden HUD takes no taps (P1-QA reader-hidden-hud-taps), keyboard focus still reaches it.

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { HUD_HIDDEN_ROW, ReaderHud, type ReaderHudProps } from './ReaderHud';

const props = (over: Partial<ReaderHudProps> = {}): ReaderHudProps => ({
  visible: true,
  title: 'Rooftop Heist',
  counter: 'Page 2 of 6',
  compact: false,
  layout: { effective: 'single', allowSpread: true, show: true },
  onLayout: vi.fn(),
  onSettings: vi.fn(),
  settingsOpen: false,
  fullscreen: { on: false, supported: true },
  onFullscreen: vi.fn(),
  onClose: vi.fn(),
  scrubber: <div className="pointer-events-auto" data-testid="scrubber" />,
  onFocusWithin: vi.fn(),
  ...over
});

/** Every element that would take a pointer event on its own (pointer-events-auto, not overridden). */
const tappable = (root: HTMLElement) => Array.from(root.querySelectorAll<HTMLElement>('.pointer-events-auto'));

describe('ReaderHud', () => {
  it('visible: the bars take taps', () => {
    const p = props();
    render(<ReaderHud {...p} />);
    const hud = screen.getByTestId('reader-hud');
    expect(tappable(hud).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Close reader' }));
    expect(p.onClose).toHaveBeenCalledTimes(1);
  });

  it('hidden: no bar is pointer-events-auto, and both rows force every descendant (the host scrubber too) to none', () => {
    render(<ReaderHud {...props({ visible: false })} />);
    const hud = screen.getByTestId('reader-hud');
    expect(hud.dataset.visible).toBe('false');
    const rows = Array.from(hud.children) as HTMLElement[];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      for (const cls of HUD_HIDDEN_ROW.split(' ')) expect(row.classList.contains(cls)).toBe(true);
      expect(row.className).toMatch(/opacity-0/);
    }
    // The only pointer-events-auto left is the host's scrubber, which the row's descendant rule overrides.
    expect(tappable(hud).map((el) => el.dataset.testid)).toEqual(['scrubber']);
    expect(HUD_HIDDEN_ROW).toContain('[&_*]:!pointer-events-none');
  });

  it('hidden: the controls stay in the accessibility tree and keyboard focus brings the HUD back', () => {
    const p = props({ visible: false });
    render(<ReaderHud {...p} />);
    const close = screen.getByRole('button', { name: 'Close reader' });
    expect(close).not.toHaveAttribute('inert');
    close.focus();
    expect(p.onFocusWithin).toHaveBeenCalled();
  });
});

describe('ReaderHud stays English in every edition (owner decision 24)', () => {
  it('every control is named in English; the title and the chapter say their own language', () => {
    render(<ReaderHud {...props({ title: 'झील के किनारे', titleLang: 'hi', chapter: 'पहला दिन', chapterLang: 'hi', onShare: vi.fn(), onDownload: vi.fn(), fullscreen: { on: true, supported: true } })} />);
    for (const name of ['Close reader', 'Facing pages', 'Share this comic', 'Download', 'Reader settings', 'Exit full screen']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    expect(screen.getByText('झील के किनारे')).toHaveAttribute('lang', 'hi');
    expect(screen.getByTestId('reader-hud-chapter')).toHaveAttribute('lang', 'hi');
    expect(screen.getByTestId('reader-hud-counter').textContent).toBe('Page 2 of 6 · पहला दिन');
  });

  it('a download being prepared says so in English', () => {
    render(<ReaderHud {...props({ onDownload: vi.fn(), downloadBusy: true })} />);
    expect(screen.getByRole('button', { name: 'Preparing download…' })).toBeDisabled();
  });
});

describe('ReaderHud storyboard note (dr-storyboard)', () => {
  it('the page counter comes first and the note after it, so a phone’s truncated line keeps the page number', () => {
    render(<ReaderHud {...props({ compact: true, counter: 'Page 3 of 12', chapter: 'The Market', note: 'Storyboard: not drawn yet' })} />);
    const line = screen.getByTestId('reader-hud-counter');
    expect(line.className).toContain('truncate');
    expect(line.textContent).toBe('Page 3 of 12 · Storyboard: not drawn yet · The Market');
    // The note is English (marked so), in the HUD's ink, never a colour.
    const note = screen.getByTestId('reader-hud-note');
    expect(note.getAttribute('lang')).toBe('en');
    expect(note.className).not.toMatch(/--ds-(hue|accent|spark)/);
  });

  it('without a note the line is the counter (and the chapter) alone', () => {
    render(<ReaderHud {...props({ counter: 'Page 2 of 6' })} />);
    expect(screen.getByTestId('reader-hud-counter').textContent).toBe('Page 2 of 6');
    expect(screen.queryByTestId('reader-hud-note')).toBeNull();
  });
});
