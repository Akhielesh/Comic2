// The studio shell pieces (mobile.md §3, §10.1): layout per form factor, both panes mounted with the
// hidden one inert, the tab bar hiding with the keyboard, the rail, the pane switcher and DualScreen.

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { formFactorFor } from '../useFormFactor';
import { StudioLayout, clampSplit, readSplit, SPLIT_STORAGE_KEY } from './StudioLayout';
import { DISABLED_HINT_MS, MobileTabBar, navItemName, type StudioNavItem } from './MobileTabBar';
import { NavigationRail } from './NavigationRail';
import { labelInName } from '../testing/labelInName';
import { PaneSwitcher, readPaneMode, writePaneMode } from './PaneSwitcher';
import { DualScreen, segmentSizes } from './DualScreen';
import { CompactHeaderMenu } from './CompactHeaderMenu';
import type { Segments } from '../formFactor';

const rect = (left: number, top: number, width: number, height: number): DOMRectReadOnly =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRectReadOnly;

const nav = (over: Partial<Record<'chat' | 'board' | 'read', Partial<StudioNavItem>>> = {}): StudioNavItem[] => [
  { id: 'chat', label: 'Chat', icon: null, current: true, onSelect: vi.fn(), ...over.chat },
  { id: 'board', label: 'Board', icon: null, current: false, onSelect: vi.fn(), ...over.board },
  { id: 'read', label: 'Read', icon: null, current: false, onSelect: vi.fn(), ...over.read }
];

const layout = (ff: ReturnType<typeof formFactorFor>, view: 'chat' | 'board' = 'chat', extra: Partial<React.ComponentProps<typeof StudioLayout>> = {}) =>
  render(<StudioLayout ff={ff} chat={<p>chat pane</p>} board={<p>board pane</p>} view={view} navItems={nav()} onBack={vi.fn()} {...extra} />);

const paneOf = (id: string) => document.querySelector(`[data-pane="${id}"]`) as HTMLElement;

beforeEach(() => window.localStorage.clear());
afterEach(() => document.documentElement.classList.remove('kb-open'));

describe('StudioLayout', () => {
  it('phones: one visible pane, both mounted, the hidden one hidden + inert, a bottom tab bar', () => {
    layout(formFactorFor({ w: 390, h: 844, coarse: true }), 'board');
    expect(document.querySelector('[data-layout="single"]')).not.toBeNull();
    expect(screen.getByText('chat pane')).toBeInTheDocument();
    expect(paneOf('chat')).toHaveAttribute('hidden');
    expect(paneOf('chat')).toHaveAttribute('inert');
    expect(paneOf('board')).not.toHaveAttribute('hidden');
    expect(screen.getByRole('navigation', { name: 'Studio views' })).toHaveAttribute('data-tabbar');
  });

  it('the tab bar hides while the keyboard is open (html.kb-open) and pads the bottom safe area', () => {
    layout(formFactorFor({ w: 390, h: 844, coarse: true }));
    const bar = screen.getByRole('navigation', { name: 'Studio views' });
    expect(bar.className).toContain('[html.kb-open_&]:hidden');
    expect(bar.style.paddingBottom).toBe('var(--sa-bottom-eff, 0px)');
  });

  it('phone landscape: a left rail with Back instead of the tab bar', () => {
    const onBack = vi.fn();
    layout(formFactorFor({ w: 852, h: 393, coarse: true }), 'chat', { onBack });
    const rail = screen.getByRole('navigation', { name: 'Studio views' });
    expect(rail).toHaveAttribute('data-rail');
    fireEvent.click(within(rail).getByRole('button', { name: 'Back to My comics' }));
    expect(onBack).toHaveBeenCalled();
  });

  it('tablets: the touch gutter is its own 24 px strip and the control is a 44 × 64 grab handle in its middle (split-resizer-touch)', () => {
    layout(formFactorFor({ w: 820, h: 1180, coarse: true }));
    const handle = screen.getByRole('separator', { name: 'Resize conversation and board' });
    const strip = document.querySelector('[data-split-gutter]') as HTMLElement;
    // The strip takes its own layout width between the panes (no negative margins over them), so it
    // never steals a pane's tap; it is not a focusable control (no full-height target into the insets).
    expect(strip.className).toMatch(/(^| )w-6( |$)/);
    expect(strip.className).not.toMatch(/-mx-/);
    expect(strip).not.toHaveAttribute('tabindex');
    expect(strip).not.toHaveAttribute('role');
    expect(strip.contains(handle)).toBe(true);
    // The focusable handle is ≥ 44 px both ways (w-11 = 44, h-16 = 64) and centred vertically, away
    // from the top/bottom safe-area bands.
    expect(handle.className).toMatch(/(^| )w-11( |$)/);
    expect(handle.className).toMatch(/(^| )h-16( |$)/);
    expect(handle.className).toContain('top-1/2');
    expect(handle).toHaveAttribute('tabindex', '0');
    expect(handle).not.toHaveAttribute('data-hit-exempt');
    expect(handle).toHaveAttribute('aria-valuenow', '42');
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(Number(handle.getAttribute('aria-valuenow'))).toBeGreaterThan(42);
    fireEvent.keyDown(handle, { key: 'Home' });
    expect(handle).toHaveAttribute('aria-valuenow', '42');
    // A drag that starts anywhere on the strip's line resizes (the handle is only the focusable part).
    vi.spyOn(strip.parentElement!, 'getBoundingClientRect').mockReturnValue(rect(0, 0, 820, 1000) as DOMRect);
    fireEvent.pointerDown(strip, { clientX: 344, clientY: 900, pointerType: 'touch', button: 0 });
    fireEvent.pointerMove(window, { clientX: 426, clientY: 900, pointerType: 'touch' });
    fireEvent.pointerUp(window, { clientX: 426, clientY: 900, pointerType: 'touch' });
    expect(Number(handle.getAttribute('aria-valuenow'))).toBeGreaterThanOrEqual(50);
  });

  it('desktop keeps a thin gutter (fine pointer); the conversation is a column, the pages get the rest', () => {
    layout(formFactorFor({ w: 1440, h: 900 }));
    const gutter = screen.getByRole('separator', { name: 'Resize conversation and board' });
    expect(gutter.className).toContain('w-2');
    expect(gutter).toHaveAttribute('aria-valuenow', '29');
    expect(document.querySelector('[data-split-gutter]')).toBeNull();
  });

  it('pane mode collapses one side of the split (inert, not unmounted)', () => {
    layout(formFactorFor({ w: 820, h: 1180, coarse: true }), 'chat', { paneMode: 'chat' });
    expect(paneOf('board')).toHaveAttribute('inert');
    expect(screen.getByText('board pane')).toBeInTheDocument();
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it('tabletop posture (vertical segments): board on top, chat with the composer below', () => {
    const segments: Segments = { count: 2, axis: 'vertical', rects: [rect(0, 0, 900, 500), rect(0, 520, 900, 480)], hinge: { start: 500, end: 520 } };
    layout(formFactorFor({ w: 900, h: 1000, coarse: true, segments }));
    expect(document.querySelector('[data-layout="tabletop"]')).not.toBeNull();
    expect(document.querySelector('[data-segment="0"] [data-pane="board"]')).not.toBeNull();
    expect(document.querySelector('[data-segment="1"] [data-pane="chat"]')).not.toBeNull();
  });

  it('rotating, unfolding or resizing never remounts a pane: drafts and focus-free state survive every layout', () => {
    let mounts = 0;
    const Draft: React.FC = () => {
      const [text, setText] = React.useState('');
      React.useEffect(() => {
        mounts += 1;
      }, []);
      return <input aria-label="draft" value={text} onChange={(e) => setText(e.target.value)} />;
    };
    const book: Segments = { count: 2, axis: 'horizontal', rects: [rect(0, 0, 540, 1000), rect(560, 0, 540, 1000)], hinge: { start: 540, end: 560 } };
    const at = (ff: ReturnType<typeof formFactorFor>) => (
      <StudioLayout ff={ff} chat={<Draft />} board={<p>board pane</p>} view="chat" navItems={nav()} onBack={vi.fn()} />
    );
    const { rerender } = render(at(formFactorFor({ w: 390, h: 844, coarse: true })));
    fireEvent.change(screen.getByLabelText('draft'), { target: { value: 'half-typed script' } });
    const host = document.querySelector('[data-pane-host="chat"]');
    for (const ff of [
      formFactorFor({ w: 844, h: 390, coarse: true }), // rotate → rail
      formFactorFor({ w: 882, h: 1104, coarse: true }), // unfold → split
      formFactorFor({ w: 1100, h: 1000, coarse: true, segments: book }), // span → dual-screen
      formFactorFor({ w: 344, h: 882, coarse: true }) // fold again → cover screen
    ]) {
      rerender(at(ff));
      expect(screen.getByLabelText('draft')).toHaveValue('half-typed script');
      expect(document.querySelector('[data-pane="chat"] [data-pane-host="chat"]')).toBe(host);
    }
    expect(mounts).toBe(1);
  });

  it('events inside an adopted pane fire once (React handles the portal host inside its own root)', () => {
    const onClick = vi.fn();
    render(
      <StudioLayout ff={formFactorFor({ w: 820, h: 1180, coarse: true })} chat={<button type="button" onClick={onClick}>tap</button>} board={<p>board</p>} view="chat" navItems={nav()} onBack={vi.fn()} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'tap' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('a pane measuring itself on mount (layout effect) is already in the document', () => {
    const seen: Record<string, boolean> = {};
    const Probe: React.FC<{ id: string }> = ({ id }) => {
      const ref = React.useRef<HTMLParagraphElement>(null);
      React.useLayoutEffect(() => {
        seen[id] = !!ref.current?.isConnected;
      }, [id]);
      return <p ref={ref}>{id}</p>;
    };
    render(<StudioLayout ff={formFactorFor({ w: 390, h: 844, coarse: true })} chat={<Probe id="chat" />} board={<Probe id="board" />} view="chat" navItems={nav()} onBack={vi.fn()} />);
    expect(seen).toEqual({ chat: true, board: true });
  });

  it('each pane keeps its minimum at the default or stored split, not only while dragging (minPanePx)', () => {
    // The split measures itself; the panes share what the gutter leaves (24 px touch, 8 px fine).
    let splitWidth = 720;
    const measured = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return (this.hasAttribute('data-layout-split') ? rect(0, 0, splitWidth, 1000) : rect(0, 0, 0, 0)) as DOMRect;
    });
    // The conversation pane's width as laid out: its flex-grow share of the split less the gutter.
    const chatPx = (gutter: number) => {
      const grow = (id: string) => Number(paneOf(id).style.flexGrow);
      return ((splitWidth - gutter) * grow('chat')) / (grow('chat') + grow('board'));
    };
    try {
      const { unmount } = layout(formFactorFor({ w: 744, h: 1133, coarse: true }));
      const handle = screen.getByRole('separator', { name: 'Resize conversation and board' });
      // 320 / (720 - 24) = 46 %: the conversation gets its 320 px, and the board the rest.
      expect(handle).toHaveAttribute('aria-valuenow', '46');
      expect(chatPx(24)).toBeCloseTo(320, 5);
      // What is stored is the person's own split (here the default): only a drag or a key changes it.
      expect(JSON.parse(window.localStorage.getItem(SPLIT_STORAGE_KEY) || 'null')).toEqual([42, 58]);
      unmount();

      // A touch tablet in portrait at 768: the default 42 % of the panes' 744 px would be 312 px, so it lifts to 320.
      splitWidth = 768;
      const tablet = layout(formFactorFor({ w: 768, h: 1024, coarse: true }));
      expect(chatPx(24)).toBeGreaterThanOrEqual(320 - 1e-9);
      expect(chatPx(24)).toBeCloseTo(320, 5);
      tablet.unmount();

      // A narrow split kept from a wide desktop gives the conversation its 360 px back on a smaller one.
      window.localStorage.setItem(SPLIT_STORAGE_KEY, '[20,80]');
      splitWidth = 1224;
      layout(formFactorFor({ w: 1280, h: 800 }));
      expect(screen.getByRole('separator', { name: 'Resize conversation and board' })).toHaveAttribute('aria-valuenow', String(Math.round((360 / (1224 - 8)) * 100)));
      expect(chatPx(8)).toBeCloseTo(360, 5);
    } finally {
      measured.mockRestore();
    }
  });

  it('clampSplit lifts a pane under its minimum and leaves an unmeasured split alone', () => {
    expect(clampSplit([42, 58], 0, 24)).toEqual([42, 58]);
    expect(clampSplit([40, 60], 1400, 8)).toEqual([40, 60]);
    const [chat, board] = clampSplit([10, 90], 808, 8);
    expect(chat).toBeCloseTo(40, 5); // 320 / (808 - 8)
    expect(board).toBeCloseTo(60, 5);
    // The gutter's px count against the panes: 42 % of 744 px is under 320, so it lifts.
    expect(clampSplit([42, 58], 768, 24)[0]).toBeCloseTo((320 / 744) * 100, 5);
    // Where two minimums do not fit, the split stays 50/50.
    expect(clampSplit([90, 10], 500, 8)).toEqual([50, 50]);
    expect(clampSplit([30, 70], 600, 24)).toEqual([50, 50]);
  });

  it('readSplit ignores garbage and falls back', () => {
    window.localStorage.setItem(SPLIT_STORAGE_KEY, '{"bad":1}');
    expect(readSplit([40, 60])).toEqual([40, 60]);
    window.localStorage.setItem(SPLIT_STORAGE_KEY, '[30,70]');
    expect(readSplit([40, 60])).toEqual([30, 70]);
    // The earlier default was stored whether or not the split was moved: it does not hold back today's.
    window.localStorage.setItem(SPLIT_STORAGE_KEY, '[40,60]');
    expect(readSplit([29, 71])).toEqual([29, 71]);
  });
});

describe('MobileTabBar', () => {
  it('items are ≥ 64×44, announce badges and dots, and say why Read is disabled', () => {
    render(
      <MobileTabBar
        items={nav({
          board: { badge: '2 of 5', badgeLabel: '2 of 5 pages ready', dot: 'pulse' },
          read: { disabled: true, disabledReason: 'Read opens once a page is drawn' },
          chat: { dot: 'amber' }
        })}
      />
    );
    const chat = screen.getByRole('button', { name: 'Chat, waiting for your approval' });
    expect(chat).toHaveAttribute('aria-current', 'page');
    expect(chat.className).toContain('min-h-[44px]');
    expect(chat.className).toContain('min-w-[64px]');
    expect(screen.getByRole('button', { name: 'Board, 2 of 5 pages ready, drawing' })).toBeInTheDocument();
    const read = screen.getByRole('button', { name: /^Read, Read opens once a page is drawn/ });
    expect(read).toHaveAttribute('aria-disabled', 'true');
  });

  it('every item’s accessible name contains exactly what it shows, label then badge (mobile-tabbar-names, WCAG 2.5.3)', () => {
    const items = nav({
      board: { badge: '6 of 12', badgeLabel: '6 of 12 pages ready', dot: 'pulse' },
      read: { disabled: true, disabledReason: 'Read opens once a page is drawn' },
      chat: { dot: 'accent' }
    });
    const { unmount } = render(<MobileTabBar items={items} />);
    for (const b of screen.getAllByRole('button')) {
      const r = labelInName(b);
      expect(r.ok, `"${r.visible}" ⊄ "${r.name}"`).toBe(true);
    }
    // The spoken badge is not repeated when it already begins with the visible one.
    expect(screen.getByRole('button', { name: 'Board, 6 of 12 pages ready, drawing' })).toBeInTheDocument();
    unmount();
    // A terse visible badge ("6/12") still lands in the name, ahead of its spoken meaning.
    render(<NavigationRail items={nav({ board: { badge: '6/12', badgeLabel: '6 of 12 pages ready' } })} onBack={vi.fn()} />);
    const board = document.querySelector('[data-nav="board"]')!;
    expect(labelInName(board).ok).toBe(true);
    expect(navItemName({ label: 'Board', badge: '6/12', badgeLabel: '6 of 12 pages ready' })).toBe('Board 6/12, 6 of 12 pages ready');
  });

  it('a tap on an unavailable item says why (touch has no tooltips) and never selects it', () => {
    vi.useFakeTimers();
    try {
      const items = nav({ read: { disabled: true, disabledReason: 'Read opens once a page is drawn' } });
      render(<MobileTabBar items={items} />);
      fireEvent.click(screen.getByRole('button', { name: /^Read,/ }));
      expect(items[2].onSelect).not.toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent('Read opens once a page is drawn');
      act(() => {
        vi.advanceTimersByTime(DISABLED_HINT_MS + 10);
      });
      expect(screen.queryByRole('status')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('PaneSwitcher', () => {
  it('remembers the choice per window class; storage failures fall back to both', () => {
    writePaneMode('medium', 'board');
    expect(readPaneMode('medium')).toBe('board');
    expect(readPaneMode('expanded')).toBe('both');
    const onChange = vi.fn();
    render(<PaneSwitcher value="both" onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Chat only' }));
    expect(onChange).toHaveBeenCalledWith('chat');
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readPaneMode('medium')).toBe('both');
    spy.mockRestore();
  });
});

describe('DualScreen', () => {
  const book: Segments = { count: 2, axis: 'horizontal', rects: [rect(0, 0, 540, 1000), rect(560, 0, 540, 1000)], hinge: { start: 540, end: 560 } };

  it('segmentSizes: the first pane fills segment 0 and the gap equals the hinge', () => {
    expect(segmentSizes(book)).toEqual({ first: 540, gap: 20 });
    expect(segmentSizes(book, 24)).toEqual({ first: 516, gap: 20 });
    expect(segmentSizes({ count: 1, axis: null, rects: [] })).toBeNull();
  });

  it('no interactive element straddles the hinge: the hinge is an empty spacer', () => {
    render(<DualScreen segments={book} first={<button type="button">left</button>} second={<button type="button">right</button>} />);
    const hinge = document.querySelector('[data-hinge]') as HTMLElement;
    expect(hinge.style.width).toBe('20px');
    expect(hinge.children.length).toBe(0);
    expect(hinge).toHaveAttribute('aria-hidden', 'true');
  });

  it('without segment rects it falls back to the CSS env() variables', () => {
    render(<DualScreen segments={{ count: 2, axis: 'horizontal', rects: [] }} first={<p>a</p>} second={<p>b</p>} />);
    expect((document.querySelector('[data-segment="0"]') as HTMLElement).style.width).toContain('viewport-segment-width');
  });
});

describe('CompactHeaderMenu', () => {
  it('rows are 44 px menu items; disabled rows say why; picking closes the menu first', () => {
    const onClose = vi.fn();
    const onSettings = vi.fn();
    const anchor = { current: document.body };
    render(
      <CompactHeaderMenu
        open
        onClose={onClose}
        anchorRef={anchor}
        rows={[
          { id: 'read', label: 'Read the comic', icon: null, disabled: true, hint: 'Read opens once a page is drawn', onSelect: vi.fn() },
          { id: 'settings', label: 'Settings', icon: null, onSelect: onSettings }
        ]}
      />
    );
    expect(screen.getByRole('menuitem', { name: /Read the comic/ })).toBeDisabled();
    expect(screen.getByText('Read opens once a page is drawn')).toBeInTheDocument();
    const settings = screen.getByRole('menuitem', { name: 'Settings' });
    expect(settings.className).toContain('min-h-[44px]');
    fireEvent.click(settings);
    expect(onClose).toHaveBeenCalled();
    expect(onSettings).toHaveBeenCalled();
  });

  it('a row with an action id carries it as data-action; rows without one carry none (declutter C2; DC-1 wave note 9)', () => {
    render(
      <CompactHeaderMenu
        open
        onClose={vi.fn()}
        anchorRef={{ current: document.body }}
        rows={[
          { id: 'read', label: 'Read the comic', icon: null, action: 'read', onSelect: vi.fn() },
          { id: 'settings', label: 'Settings', icon: null, onSelect: vi.fn() }
        ]}
      />
    );
    expect(screen.getByRole('menuitem', { name: 'Read the comic' })).toHaveAttribute('data-action', 'read');
    expect(screen.getByRole('menuitem', { name: 'Settings' })).not.toHaveAttribute('data-action');
  });

  it('arrow keys move between enabled items (wrapping), Home/End jump — the menu keyboard contract', () => {
    render(
      <CompactHeaderMenu
        open
        onClose={vi.fn()}
        anchorRef={{ current: document.body }}
        rows={[
          { id: 'quality', label: 'Quality', icon: null, onSelect: vi.fn() },
          { id: 'read', label: 'Read the comic', icon: null, disabled: true, hint: 'Nothing drawn yet', onSelect: vi.fn() },
          { id: 'settings', label: 'Settings', icon: null, onSelect: vi.fn() },
          { id: 'resync', label: 'Resync', icon: null, onSelect: vi.fn() }
        ]}
      />
    );
    const menu = screen.getByRole('menu', { name: 'More' });
    const item = (name: string | RegExp) => screen.getByRole('menuitem', { name });
    item('Quality').focus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(item('Settings')).toHaveFocus(); // the disabled row is skipped
    fireEvent.keyDown(menu, { key: 'End' });
    expect(item('Resync')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(item('Quality')).toHaveFocus(); // wraps
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(item('Resync')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Home' });
    expect(item('Quality')).toHaveFocus();
  });
});
