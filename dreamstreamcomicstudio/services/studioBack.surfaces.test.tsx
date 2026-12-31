// Studio Back (services/studioBack.ts) on the studio's own surfaces that are built on no shared primitive: the pin card,
// the pose sheet and the sketch pad (each closes with one back() through the close its Esc uses, leaving what is under
// it), the reader's pop-ups over the reader (its settings sheet, keyboard shortcuts, language list and ⋯ menu), which
// close before the reader does, and the mic's settings menu inside the Director Dock's ask sheet, which closes before
// the sheet. Synthetic comic only; nothing is drawn, uploaded, recorded or spent.
import React, { useRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_CAPS } from '../shared/comic/capabilities';
import { presetFigure } from '../shared/comic/direct/pose/skeleton';
import { makeStudio } from '../components/comicstudio/board/__fixtures__/sampleDoc';
import { PinComposer } from '../components/comicstudio/layout/direct/PinComposer';
import { PoseSheet } from '../components/comicstudio/layout/direct/PoseSheet';
import { SketchPad } from '../components/comicstudio/layout/direct/SketchPad';
import { pinsDemoDoc } from '../components/comicstudio/layout/direct/PinGallery';
import { AdaptiveSheet } from '../components/comicstudio/mobile/sheets/AdaptiveSheet';
import { FormFactorProvider, formFactorFor } from '../components/comicstudio/mobile/useFormFactor';
import { resetBackStack, useBackLayer } from '../components/comicstudio/mobile/backStack';
import { ReaderSettingsSheet } from '../components/comicstudio/immersive/ReaderSettingsSheet';
import { ReaderShortcuts } from '../components/comicstudio/immersive/ReaderShortcuts';
import { DEFAULT_PREFS } from '../components/comicstudio/immersive/readerPrefs';
import { ReaderLanguagePicker } from '../components/comicstudio/i18n/ReaderLanguagePicker';
import { ReaderMenu } from '../components/comicstudio/reader/ComicReaderView';
import { resetDismissablesForTests } from '../components/ds/dismissStack';
import { DirectorSheet } from '../components/comicstudio/mobile/shell/DirectorDock';
import type { StudioComposerHandle } from '../components/comicstudio/conversation/StudioComposer';
import { makeFakeStudio, makeSampleDoc } from '../components/comicstudio/conversation/testing/fixtures';
import { provideStudioHost, resetStudioBackForTests, studioBack, studioNavState } from './studioBack';

const PHONE = formFactorFor({ w: 390, h: 844, coarse: true });
const RECT = { left: 0, top: 0, right: 320, bottom: 320, width: 320, height: 320, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;

/** React as it runs in the web view: outside act, so a close a Back calls renders while the Back waits. */
const back = async (): Promise<string> => {
  const g = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const was = g.IS_REACT_ACT_ENVIRONMENT;
  g.IS_REACT_ACT_ENVIRONMENT = false;
  try {
    return (await studioBack()).status;
  } finally {
    g.IS_REACT_ACT_ENVIRONMENT = was;
    await act(async () => undefined);
  }
};

let entry = 0;
beforeEach(() => {
  resetBackStack();
  resetDismissablesForTests();
  resetStudioBackForTests();
  entry += 1;
  // The studio at the web view's root: nothing App pushed under it.
  window.history.pushState({ surfacesTest: entry }, '', '/?view=studio&id=c1');
  provideStudioHost({ canGoBack: () => false, busy: () => false });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(RECT);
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
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetBackStack();
  resetDismissablesForTests();
  resetStudioBackForTests();
});

/** One of the studio's inner screens (the page editor, the reader) on the back stack, with what it opens inside it. */
function Screen({ name, children }: { name: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  useBackLayer(open, () => setOpen(false), name, 'route');
  return open ? <section aria-label={name}>{children}</section> : <p>Board</p>;
}

describe('the studio’s own modals close with one back(), leaving what is under them', () => {
  it('the pin card on a phone keeps the words typed into it (saved on the pin) and goes; the page editor stays', async () => {
    const doc = pinsDemoDoc('one');
    const studio = makeStudio(doc, { caps: { ...DEFAULT_CAPS, byok: true } });
    const page = doc.pages[0];
    function Editor() {
      const [card, setCard] = useState(false);
      return (
        <Screen name="page-editor">
          <button type="button" onClick={() => setCard(true)}>
            Pin 1
          </button>
          {card ? <PinComposer studio={studio} doc={doc} page={page} pin={page.pins![0]} byok phone onClose={() => setCard(false)} /> : <p>No card</p>}
        </Screen>
      );
    }
    render(<Editor />);
    fireEvent.click(screen.getByRole('button', { name: 'Pin 1' }));
    fireEvent.change(screen.getByTestId('pin-words'), { target: { value: 'make the tassel gold' } });
    expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: true });
    expect(await back()).toBe('consumed');
    expect(screen.queryByTestId('pin-composer')).toBeNull();
    expect(screen.getByText('No card')).toBeTruthy();
    expect(studio.patch).toHaveBeenCalledTimes(1);
    const ops = (studio.patch as ReturnType<typeof vi.fn>).mock.calls[0][0] as { patch: { pins: { text: string }[] } }[];
    expect(ops[0].patch.pins[0].text).toBe('make the tassel gold');
    // The editor under it is the next step back.
    expect(studioNavState()).toEqual({ canGoBack: true, modalOpen: false });
    expect(await back()).toBe('consumed');
    expect(screen.getByText('Board')).toBeTruthy();
  });

  it('the pose sheet closes without changing the pose; the Panel sheet under it stays open', async () => {
    const onUse = vi.fn();
    function PanelWithPose() {
      const [panel, setPanel] = useState(true);
      const [pose, setPose] = useState(false);
      return (
        <AdaptiveSheet open={panel} onClose={() => setPanel(false)} label="Panel 2" title="Panel 2">
          <button type="button" onClick={() => setPose(true)}>
            Pose
          </button>
          {pose && <PoseSheet name="Maya" panelN={2} start={presetFigure('stand')} onUse={onUse} onClose={() => setPose(false)} />}
        </AdaptiveSheet>
      );
    }
    render(
      <FormFactorProvider value={PHONE}>
        <PanelWithPose />
      </FormFactorProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Pose' }));
    expect(screen.getByTestId('pose-sheet')).toBeTruthy();
    expect(await back()).toBe('consumed');
    expect(screen.queryByTestId('pose-sheet')).toBeNull();
    expect(onUse).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Panel 2' })).toBeTruthy();
    // The next Back closes the Panel sheet.
    expect(await back()).toBe('consumed');
    expect(screen.queryByRole('dialog', { name: 'Panel 2' })).toBeNull();
  });

  it('the sketch pad closes (nothing uploaded); the page editor under it stays', async () => {
    const doc = pinsDemoDoc('one');
    const studio = makeStudio(doc);
    const transport = vi.fn();
    function EditorWithPad() {
      const [pad, setPad] = useState<boolean | null>(null);
      return (
        <Screen name="page-editor">
          <button type="button" onClick={() => setPad(true)}>
            Draw it
          </button>
          {pad ? <SketchPad studio={studio} page={doc.pages[0]} pin={doc.pages[0].pins![0]} onClose={() => setPad(false)} transport={transport} /> : pad === false ? <p>Pad closed</p> : null}
        </Screen>
      );
    }
    render(<EditorWithPad />);
    fireEvent.click(screen.getByRole('button', { name: 'Draw it' }));
    expect(screen.getByTestId('sketch-canvas')).toBeTruthy();
    expect(await back()).toBe('consumed');
    expect(screen.getByText('Pad closed')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'page-editor' })).toBeTruthy();
    expect(transport).not.toHaveBeenCalled();
    expect(studioNavState()).toEqual({ canGoBack: true, modalOpen: false });
  });
});

describe('the reader’s pop-ups close before the reader', () => {
  /** The owner's reader (a route) with one pop-up that a button opens. */
  function ReaderWith({ popup }: { popup: 'settings' | 'shortcuts' }) {
    const [open, setOpen] = useState(false);
    const close = () => setOpen(false);
    return (
      <Screen name="reader">
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
        {popup === 'settings' ? (
          <ReaderSettingsSheet
            open={open}
            compact
            prefs={DEFAULT_PREFS}
            onPrefs={() => undefined}
            layout={{ pref: 'auto', canTurnPages: true }}
            onLayout={() => undefined}
            creatorTurn="flip"
            lowPower={false}
            osReducedMotion={false}
            onShortcuts={() => undefined}
            onClose={close}
          />
        ) : (
          <ReaderShortcuts open={open} onClose={close} />
        )}
      </Screen>
    );
  }

  for (const [popup, name] of [
    ['settings', 'Reader settings'],
    ['shortcuts', 'Keyboard shortcuts']
  ] as const) {
    it(`the ${name.toLowerCase()} (no route back is claimed while it is open)`, async () => {
      render(<ReaderWith popup={popup} />);
      expect(studioNavState()).toEqual({ canGoBack: true, modalOpen: false });
      fireEvent.click(screen.getByRole('button', { name: 'Open' }));
      expect(screen.getByRole('dialog', { name })).toBeTruthy();
      expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: true });
      expect(await back()).toBe('consumed');
      expect(screen.queryByRole('dialog', { name })).toBeNull();
      expect(screen.getByRole('region', { name: 'reader' })).toBeTruthy();
      expect(await back()).toBe('consumed');
      expect(screen.getByText('Board')).toBeTruthy();
    });
  }

  it('the language list goes and focus returns to its globe; the reader stays', async () => {
    render(
      <Screen name="reader">
        <ReaderLanguagePicker current="en" options={[{ code: 'en', label: 'English' }, { code: 'te', label: 'Telugu' }]} onChange={() => undefined} />
      </Screen>
    );
    const globe = screen.getByRole('button', { name: /English/ });
    fireEvent.click(globe);
    expect(screen.getByRole('listbox')).toBeTruthy();
    expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: true });
    expect(await back()).toBe('consumed');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(globe);
    expect(screen.getByRole('region', { name: 'reader' })).toBeTruthy();
  });

  it('the reader’s ⋯ menu goes and focus returns to its button; the reader stays', async () => {
    render(
      <Screen name="reader">
        <ReaderMenu label="More" items={[{ id: 'zip', label: 'Download page images', icon: <span aria-hidden>z</span>, onSelect: () => undefined }]} />
      </Screen>
    );
    const more = screen.getByRole('button', { name: 'More' });
    fireEvent.click(more);
    expect(screen.getByRole('menu', { name: 'More' })).toBeTruthy();
    expect(await back()).toBe('consumed');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(more);
    expect(screen.getByRole('region', { name: 'reader' })).toBeTruthy();
  });
});

describe('the mic’s settings menu closes before the sheet it sits in', () => {
  it('the Director Dock’s ask sheet: one back() closes only the menu, focus returns to the mic, and the sheet stays', async () => {
    // A browser that can take voice input (the mic shows); nothing is ever recorded here.
    vi.stubGlobal('AudioContext', class {});
    const hadMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: vi.fn() } });
    try {
      const studio = makeFakeStudio({ doc: makeSampleDoc() });
      function Dock() {
        const [open, setOpen] = useState(true);
        const [detent, setDetent] = useState(0);
        const composerRef = useRef<StudioComposerHandle | null>(null);
        return open ? (
          <DirectorSheet studio={studio} open onClose={() => setOpen(false)} detent={detent} onDetent={setDetent} composerRef={composerRef} />
        ) : (
          <p>Board</p>
        );
      }
      render(
        <FormFactorProvider value={PHONE}>
          <Dock />
        </FormFactorProvider>
      );
      const sheet = screen.getByRole('dialog', { name: 'Ask the Director' });
      expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: true });
      const mic = within(sheet).getByRole('button', { name: /^Start voice/ });
      // How it listens is a row of +.
      fireEvent.click(within(sheet).getByRole('button', { name: /^Add images/ }));
      fireEvent.click(screen.getByRole('menuitem', { name: /^Voice typing/ }));
      expect(screen.getByRole('group', { name: 'Dictation settings' })).toBeTruthy();
      // Once the + sheet it was picked from has gone.
      await waitFor(() => expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: true }));

      expect(await back()).toBe('consumed');
      expect(screen.queryByRole('group', { name: 'Dictation settings' })).toBeNull();
      expect(document.activeElement).toBe(mic);
      expect(screen.getByRole('dialog', { name: 'Ask the Director' })).toBeTruthy();
      // The sheet is still open: the app keeps its swipe for it.
      expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: true });

      // The next Back closes the sheet.
      expect(await back()).toBe('consumed');
      expect(screen.getByText('Board')).toBeTruthy();
      // Once the sheet's own history step has landed.
      await waitFor(() => expect(studioNavState()).toEqual({ canGoBack: false, modalOpen: false }));
    } finally {
      if (hadMediaDevices) Object.defineProperty(navigator, 'mediaDevices', hadMediaDevices);
      else delete (navigator as unknown as { mediaDevices?: unknown }).mediaDevices;
    }
  });
});
