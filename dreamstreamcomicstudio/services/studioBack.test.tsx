// Studio Back (README § 3.3-3.4; services/studioBack.ts) on the real overlay primitives: the four agreed states (an open
// dialog closes and leaves Studio visible, an inner route goes back one step, at the root Studio closes once, during an
// animation the gesture is ignored), two calls in a row (dialog, then route), the composer focused with the keyboard
// up, nothing mounted, nav.state agreeing with back() and told to a v2 app only on change, and every overlay the studio
// shows on a phone closing with one back().
import React, { useRef, useState } from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '../components/ds/Dialog';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogTitle } from '../components/ds/AlertDialog';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../components/ds/Menu';
import { BottomSheet } from '../components/comicstudio/mobile/sheets/BottomSheet';
import { SideSheet } from '../components/comicstudio/mobile/sheets/SideSheet';
import { AdaptiveSheet } from '../components/comicstudio/mobile/sheets/AdaptiveSheet';
import { PopSheet } from '../components/comicstudio/conversation/PopSheet';
import { TimelineDialog } from '../components/comicstudio/timeline/ui';
import { FormFactorProvider, formFactorFor } from '../components/comicstudio/mobile/useFormFactor';
import { resetBackStack, useBackLayer } from '../components/comicstudio/mobile/backStack';
import { resetDismissablesForTests } from '../components/ds/dismissStack';
import { provideStudioHost, resetStudioBackForTests, studioBack, studioNavState } from './studioBack';
import { resetAppBridgeForTests, startAppBridge } from './appBridge';

const PHONE = formFactorFor({ w: 390, h: 844, coarse: true });
const APP = path.resolve(__dirname, '..');

/** App's own entries carry `dsNav.below`; this host reads them the way App's does. */
const appHost = (busy = () => false) =>
  provideStudioHost({ canGoBack: () => !!(window.history.state as { dsNav?: { below?: string } } | null)?.dsNav?.below, busy });

/** The studio on a comic App opened over My comics (an inner route), or as the web view's root. */
const openComicOver = (below: string | null) => {
  window.history.pushState(below ? { dsNav: { below, comic: true } } : { root: Math.random() }, '', '/?view=studio&id=c1');
};

/**
 * React as it runs in the web view: outside act, so the close a Back calls renders and its effects report back while the
 * Back waits (inside act nothing would render until the Back had answered).
 */
const outsideAct = async <T,>(run: () => Promise<T>): Promise<T> => {
  const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const was = g.IS_REACT_ACT_ENVIRONMENT;
  g.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    return await run();
  } finally {
    g.IS_REACT_ACT_ENVIRONMENT = was;
    await act(async () => undefined);
  }
};
const back = async () => (await outsideAct(() => studioBack())).status;

let entry = 0;
beforeEach(() => {
  resetBackStack();
  resetDismissablesForTests();
  resetStudioBackForTests();
  entry += 1;
  window.history.pushState({ studioBackTest: entry }, '', '/');
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false
  }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (window as unknown as { webkit?: unknown }).webkit;
  resetAppBridgeForTests();
  resetBackStack();
  resetDismissablesForTests();
  resetStudioBackForTests();
});

function DialogCase({ children }: { children?: React.ReactNode }) {
  return (
    <>
      <Dialog>
        <DialogTrigger asChild>
          <button type="button">Rename</button>
        </DialogTrigger>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Rename the comic</DialogTitle>
          <input aria-label="Title" defaultValue="Fox" />
        </DialogContent>
      </Dialog>
      {children}
    </>
  );
}

describe('the four agreed states', () => {
  it('an open dialog closes through its own close, focus goes back to what opened it, and Studio stays', async () => {
    appHost();
    openComicOver('dashboard');
    const href = window.location.href;
    render(<DialogCase />);
    const trigger = screen.getByRole('button', { name: 'Rename' });
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: true });
    expect(await back()).toBe('consumed');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    // The route under it did not move.
    expect(window.location.href).toBe(href);
  });

  it('an inner route goes back one step (App pushed the comic over My comics)', async () => {
    appHost();
    window.history.replaceState({ dsNav: {} }, '', '/?view=dashboard');
    openComicOver('dashboard');
    expect(studioNavState()).toEqual({ canGoBack: true, modalOpen: false });
    expect(await back()).toBe('consumed');
    expect(window.location.search).toBe('?view=dashboard');
    expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: false });
  });

  it('at the root with nothing open: root, and the web does nothing else', async () => {
    appHost();
    openComicOver(null);
    const before = window.history.length;
    const href = window.location.href;
    expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: false });
    expect(await back()).toBe('root');
    expect(window.location.href).toBe(href);
    expect(window.history.length).toBe(before);
  });

  it('during a transition the gesture is ignored: a sheet still sliding in, a Back already running, App landing', async () => {
    appHost();
    openComicOver(null);
    const running = { playState: 'running', pending: false, effect: { getComputedTiming: () => ({ iterations: 1, endTime: 300 }) } };
    const getAnimations = vi.fn(() => [running]);
    (HTMLElement.prototype as unknown as { getAnimations: unknown }).getAnimations = getAnimations;
    try {
      function Sliding() {
        const [open, setOpen] = useState(true);
        return (
          <BottomSheet open={open} onClose={() => setOpen(false)} label="Ask" title="Ask">
            <p>Waiting for you</p>
          </BottomSheet>
        );
      }
      render(
        <FormFactorProvider value={PHONE}>
          <Sliding />
        </FormFactorProvider>
      );
      expect(await back()).toBe('busy');
      expect(screen.getByRole('dialog')).toBeTruthy();
      // nav.state says what is open all the same.
      expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: true });
      // An endless animation (a spinner) is not a transition: once the slide has ended, the same Back closes it.
      getAnimations.mockReturnValue([{ ...running, effect: { getComputedTiming: () => ({ iterations: Infinity, endTime: Infinity }) } }]);
      expect(await back()).toBe('consumed');
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      delete (HTMLElement.prototype as unknown as { getAnimations?: unknown }).getAnimations;
    }
  });

  it('busy while App lands its own step, and while another Back is running', async () => {
    let landing = true;
    appHost(() => landing);
    openComicOver('dashboard');
    expect(await back()).toBe('busy');
    expect(studioNavState()).toBeNull();
    landing = false;
    render(<DialogCase />);
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    const [first, second] = await outsideAct(() => Promise.all([studioBack(), studioBack()]));
    expect(first.status).toBe('consumed');
    expect(second.status).toBe('busy');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('two calls in a row, the keyboard up, nothing mounted', () => {
  it('a dialog over an inner route: the first Back closes the dialog, the second goes back the route', async () => {
    appHost();
    window.history.replaceState({ dsNav: {} }, '', '/?view=dashboard');
    openComicOver('dashboard');
    render(<DialogCase />);
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    expect(await back()).toBe('consumed');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.location.search).toBe('?view=studio&id=c1');
    expect(studioNavState()).toEqual({ canGoBack: true, modalOpen: false });
    expect(await back()).toBe('consumed');
    expect(window.location.search).toBe('?view=dashboard');
  });

  it('the composer focused with the keyboard up: nothing typed is touched; root at the root, the route otherwise', async () => {
    appHost();
    openComicOver(null);
    const onKey = vi.fn();
    render(<textarea aria-label="Message" defaultValue="a fox who sings" onKeyDown={onKey} />);
    const composer = screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement;
    composer.focus();
    document.documentElement.classList.add('kb-open');
    try {
      expect(await back()).toBe('root');
      expect(composer.value).toBe('a fox who sings');
      expect(document.activeElement).toBe(composer);
      // Back never types an Escape into the composer.
      expect(onKey).not.toHaveBeenCalled();
      window.history.replaceState({ dsNav: { below: 'dashboard', comic: true } }, '', '/?view=studio&id=c1');
      expect(await back()).toBe('consumed');
      expect(composer.value).toBe('a fox who sings');
    } finally {
      document.documentElement.classList.remove('kb-open');
    }
  });

  it('with nothing mounted (App never registered), Back answers root', async () => {
    openComicOver('dashboard');
    expect(await back()).toBe('root');
    expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: false });
  });

  it('an entry that claims a route but has nothing under it answers root, and stops claiming it', async () => {
    appHost();
    openComicOver('dashboard');
    vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
    expect(await back()).toBe('root');
    expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: false });
  });
});

describe('every overlay the studio shows on a phone closes with one back()', () => {
  const closesOnce = async (ui: React.ReactElement, label: RegExp | string, role: 'dialog' | 'alertdialog' = 'dialog') => {
    appHost();
    openComicOver('dashboard');
    const href = window.location.href;
    const { unmount } = render(<FormFactorProvider value={PHONE}>{ui}</FormFactorProvider>);
    expect(screen.getByRole(role, { name: label })).toBeTruthy();
    expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: true });
    expect(await back()).toBe('consumed');
    expect(screen.queryByRole(role, { name: label })).toBeNull();
    expect(window.location.href).toBe(href);
    expect(studioNavState()).toEqual({ canGoBack: true, modalOpen: false });
    unmount();
  };

  function Controlled({ kind }: { kind: 'bottom' | 'adaptive' | 'side' | 'pop' | 'timeline' | 'alert' }) {
    const [open, setOpen] = useState(true);
    const anchor = useRef<HTMLButtonElement>(null);
    const close = () => setOpen(false);
    return (
      <div style={{ position: 'relative' }}>
        <button ref={anchor} type="button">
          Opener
        </button>
        {kind === 'bottom' && (
          <BottomSheet open={open} onClose={close} label="Ask the Director" title="Ask the Director">
            <p>The ask sheet</p>
          </BottomSheet>
        )}
        {kind === 'adaptive' && (
          <AdaptiveSheet open={open} onClose={close} label="Panel 2" title="Panel 2">
            <p>The Panel sheet</p>
          </AdaptiveSheet>
        )}
        {kind === 'side' && (
          <SideSheet open={open} onClose={close} label="Comic Studio" title="Comic Studio" modal>
            <p>The studio panel</p>
          </SideSheet>
        )}
        {kind === 'pop' && (
          <PopSheet open={open} onClose={close} label="Length" anchorRef={anchor}>
            <p>Pick a length</p>
          </PopSheet>
        )}
        {kind === 'timeline' && (
          <TimelineDialog open={open} onClose={close} title="Versions">
            <p>Earlier drawings</p>
          </TimelineDialog>
        )}
        {kind === 'alert' && (
          <AlertDialog open={open} onOpenChange={setOpen}>
            <AlertDialogContent aria-describedby={undefined}>
              <AlertDialogTitle>Delete this page?</AlertDialogTitle>
              <AlertDialogCancel>Keep it</AlertDialogCancel>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    );
  }

  it('a BottomSheet (the Director Dock ask sheet, the picture picker, the Book card pickers)', async () => {
    await closesOnce(<Controlled kind="bottom" />, 'Ask the Director');
  });
  it('an AdaptiveSheet on a phone (the Panel sheet, the ⋯ menu)', async () => {
    await closesOnce(<Controlled kind="adaptive" />, 'Panel 2');
  });
  it('a modal SideSheet (the studio panel)', async () => {
    await closesOnce(<Controlled kind="side" />, 'Comic Studio');
  });
  it('an anchored popover sheet', async () => {
    await closesOnce(<Controlled kind="pop" />, 'Length');
  });
  it('a confirm (AlertDialog) closes through its cancel path', async () => {
    await closesOnce(<Controlled kind="alert" />, 'Delete this page?', 'alertdialog');
  });
  it('the versions dialog (TimelineDialog), which was on no registry before', async () => {
    await closesOnce(<Controlled kind="timeline" />, 'Versions');
  });

  it('a sheet that cannot be dismissed stays: Back answers busy and never runs its onClose', async () => {
    appHost();
    openComicOver(null);
    const onClose = vi.fn();
    render(
      <FormFactorProvider value={PHONE}>
        <BottomSheet open onClose={onClose} dismissible={false} label="Finishing" title="Finishing">
          <p>Hold on</p>
        </BottomSheet>
      </FormFactorProvider>
    );
    expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: true });
    expect(await back()).toBe('busy');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Finishing' })).toBeTruthy();
  });

  it('a ds Menu closes alone, leaving the sheet under it open', async () => {
    appHost();
    openComicOver(null);
    function MenuInSheet() {
      const [open, setOpen] = useState(true);
      return (
        <BottomSheet open onClose={() => undefined} label="Share" title="Share">
          <Menu open={open} onOpenChange={setOpen}>
            <MenuTrigger asChild>
              <button type="button">More</button>
            </MenuTrigger>
            <MenuContent>
              <MenuItem>Copy link</MenuItem>
            </MenuContent>
          </Menu>
        </BottomSheet>
      );
    }
    render(
      <FormFactorProvider value={PHONE}>
        <MenuInSheet />
      </FormFactorProvider>
    );
    expect(screen.getByRole('menu')).toBeTruthy();
    expect(await back()).toBe('consumed');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Share' })).toBeTruthy();
  });

  it('an inner screen on the back stack (the page editor, the reader) is a route step', async () => {
    appHost();
    openComicOver(null);
    function Editor() {
      const [open, setOpen] = useState(true);
      useBackLayer(open, () => setOpen(false), 'page-editor', 'route');
      return open ? <section aria-label="Page 3">Editing</section> : <p>Board</p>;
    }
    render(<Editor />);
    expect(studioNavState()).toEqual({ canGoBack: true, modalOpen: false });
    expect(await back()).toBe('consumed');
    expect(screen.getByText('Board')).toBeTruthy();
    expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: false });
    expect(await back()).toBe('root');
  });

  it('a modal built on none of them gets the Escape it already answers; one that ignores it leaves the gesture ignored', async () => {
    appHost();
    openComicOver(null);
    function Custom({ answers }: { answers: boolean }) {
      const [open, setOpen] = useState(true);
      return open ? (
        <div role="dialog" aria-modal="true" aria-label="Custom" onKeyDown={(e) => answers && e.key === 'Escape' && setOpen(false)}>
          Custom
        </div>
      ) : null;
    }
    const { unmount } = render(<Custom answers />);
    expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: true });
    expect(await back()).toBe('consumed');
    expect(screen.queryByRole('dialog')).toBeNull();
    unmount();
    render(<Custom answers={false} />);
    expect(await back()).toBe('busy');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  // The pin card, the pose sheet, the sketch pad and the reader's pop-ups are opened and closed with back() in
  // studioBack.surfaces.test.tsx.
  it('each named studio surface is built on a primitive that reports to the registry', () => {
    const uses: Array<[string, RegExp]> = [
      ['components/comicstudio/mobile/shell/DirectorDock.tsx', /<BottomSheet\b/], // the Director Dock's ask sheet
      ['components/comicstudio/layout/direct/PanelSheet.tsx', /<AdaptiveSheet\b/], // the Panel sheet
      ['components/comicstudio/simple/PicturePicker.tsx', /<BottomSheet\b/], // PicturePicker, the Book card pickers
      ['components/comicstudio/simple/BookCard.tsx', /PicturePicker/],
      ['components/comicstudio/share/ShareSheet.tsx', /useBackLayer\(open, onClose, 'share-sheet'\)/], // publish and share
      ['components/comicstudio/mobile/shell/CompactHeaderMenu.tsx', /<AdaptiveSheet\b/], // the ⋯ menu
      ['components/ds/AlertDialog.tsx', /useBackLayer\(/], // confirm dialogs
      ['components/comicstudio/board/BoardPane.tsx', /useBackLayer\(!!focused, \(\) => openPage\(null\), 'page-editor', 'route'\)/]
    ];
    for (const [file, pattern] of uses) expect(readFileSync(path.join(APP, file), 'utf8'), file).toMatch(pattern);
  });
});

describe('nav.state to the app', () => {
  type Message = Record<string, unknown> & { id: string; type: string };
  const installApp = (version: number, actions: string[]) => {
    const sent: Message[] = [];
    (window as unknown as { webkit?: unknown }).webkit = {
      messageHandlers: {
        dsBridge: {
          postMessage: (m: Message) => {
            sent.push(m);
            const data = m.type === 'bridge.hello' ? { version, actions } : {};
            return Promise.resolve({ v: 1, id: m.id, status: 'success', ...data });
          }
        }
      }
    };
    return sent;
  };
  const navStates = (sent: Message[]) => sent.filter((m) => m.type === 'nav.state').map(({ canGoBack, modalOpen }) => ({ canGoBack, modalOpen }));
  const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));

  it('a v2 app hears the state right after hello, then only when it changes; each agrees with back()', async () => {
    const sent = installApp(2, ['nav.state']);
    appHost();
    openComicOver(null);
    await act(async () => void (await startAppBridge()));
    await settle();
    expect(navStates(sent)).toEqual([{ canGoBack: false, modalOpen: false }]);
    render(<DialogCase />);
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
    await settle();
    expect(navStates(sent).at(-1)).toEqual({ canGoBack: false, modalOpen: true });
    // A change that leaves the state the same says nothing.
    const count = navStates(sent).length;
    act(() => window.dispatchEvent(new PopStateEvent('popstate')));
    await settle();
    expect(navStates(sent)).toHaveLength(count);
    expect(await back()).toBe('consumed');
    await settle();
    expect(navStates(sent).at(-1)).toEqual({ canGoBack: false, modalOpen: false });
    // Never a duplicate in a row.
    const states = navStates(sent).map((s) => JSON.stringify(s));
    expect(states.every((s, i) => i === 0 || s !== states[i - 1])).toBe(true);
  });

  it('a v1 app and a v2 app that does not list it hear nothing', async () => {
    for (const [version, actions] of [
      [1, ['nav.state', 'app.context']],
      [2, ['app.context']]
    ] as const) {
      resetAppBridgeForTests();
      const sent = installApp(version, [...actions]);
      appHost();
      await act(async () => void (await startAppBridge()));
      const { unmount } = render(<DialogCase />);
      fireEvent.click(screen.getByRole('button', { name: 'Rename' }));
      await settle();
      expect(navStates(sent)).toEqual([]);
      unmount();
    }
  });
});
