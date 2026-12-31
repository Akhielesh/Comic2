// @vitest-environment jsdom
// The one side panel (SH-C1) in the frame around My comics, New comic and Images, and as the studio renders it: open and
// collapse to the slim rail, the remembered choice (and storage that fails), keyboard and focus order, the phone drawer,
// the one fill per view, and nothing said twice inside a comic.
import React from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '../../../types';
import { ComicWorkspaceFrame, type ComicProjectNavigationProps } from '../ComicCreationWorkspace';
import { FormFactorProvider, formFactorFor } from '../mobile/useFormFactor';
import { ComicSidePanel } from './ComicSidePanel';
import { ComicSection } from './ComicSection';
import { PANEL_PREFERENCE_KEY, readPanelOpen, resetPanelPreferenceForTests, usePanelOpen, writePanelOpen } from './panelPreference';
import { PANEL_ROW_CURRENT, PANEL_ROW_INK } from './panelStyles';
import { makeSampleDoc } from '../conversation/testing/fixtures';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities';
import { stageFacts } from '../../../shared/comic/stage';

const host = vi.hoisted(() => ({ main: false }));
vi.mock('../../../services/productHost', async (orig) => ({ ...(await orig<object>()), isMainSiteHost: () => host.main }));
vi.mock('../../account/AccountMenu', () => ({ AccountMenu: () => <button type="button">Account</button> }));

const NOW = Date.now();
const project = (id: string, name: string, at: number): Project => ({ id, name, createdAt: at, updatedAt: at, state: { studioVersion: 4 } }) as unknown as Project;
const links = (extra: Partial<ComicProjectNavigationProps> = {}): ComicProjectNavigationProps => ({
  projects: [project('a', 'Salt Road', NOW - 1000), project('b', 'Glass Harbour', NOW - 5000)],
  activeView: 'all',
  onNewComic: vi.fn(),
  onImages: vi.fn(),
  onChat: vi.fn(),
  onAllComics: vi.fn(),
  onLibrary: vi.fn(),
  onOpenProject: vi.fn(),
  onOpenStudioWork: vi.fn(),
  ...extra
});
const WIDE = formFactorFor({ w: 1440, h: 900 });
const PHONE = formFactorFor({ w: 360, h: 740, coarse: true });
const framed = (ff: ReturnType<typeof formFactorFor>, navigation: ComicProjectNavigationProps) => (
  <FormFactorProvider value={ff}>
    <ComicWorkspaceFrame title="My comics" navigation={navigation} onHome={vi.fn()}>
      <p>Content</p>
    </ComicWorkspaceFrame>
  </FormFactorProvider>
);
const frame = (ff = WIDE, navigation = links()) => render(framed(ff, navigation));
const panel = () => screen.getByRole('navigation', { name: 'Project navigation' });

beforeEach(() => {
  localStorage.clear();
  resetPanelPreferenceForTests();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the frame’s side panel: open, rail, remembered', () => {
  it('opens beside the page, collapses to a slim rail under the header, and remembers the choice', () => {
    const first = frame();
    expect(panel()).toHaveAttribute('data-comic-panel', 'open');
    // From the top: My comics, New comic, your comics, then the other places in one row.
    const goTo = within(panel()).getByRole('list', { name: 'Go to' });
    const parts = [within(panel()).getByRole('button', { name: 'My comics' }), within(panel()).getByRole('button', { name: 'New comic' }), within(panel()).getByRole('group', { name: 'Your comics' }), goTo];
    for (let i = 1; i < parts.length; i += 1) expect(parts[i - 1].compareDocumentPosition(parts[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(goTo).getAllByRole('button').map((b) => b.textContent)).toEqual(['Images', 'Library', 'More']);
    fireEvent.pointerDown(within(goTo).getByRole('button', { name: 'More' }), { button: 0, ctrlKey: false, pointerType: 'mouse' });
    expect(screen.getByRole('menuitem', { name: 'Studio guide' })).toHaveAttribute('href', '/?tour=1');
    expect(screen.getByRole('menuitem', { name: 'Report a problem' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Collapse project navigation' }));
    const rail = panel();
    expect(rail).toHaveAttribute('data-comic-panel', 'rail');
    expect(rail.closest('aside')?.className).toContain('comic-workspace-rail');
    for (const name of ['My comics', 'New comic', 'Images', 'Library']) expect(within(rail).getByRole('button', { name })).toHaveAttribute('title', name);
    expect(within(rail).queryByRole('group', { name: 'Your comics' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Expand project navigation' })).toHaveAttribute('aria-controls', rail.id);
    expect(localStorage.getItem(PANEL_PREFERENCE_KEY)).toBe('closed');
    first.unmount();
    frame();
    expect(panel()).toHaveAttribute('data-comic-panel', 'rail');
  });

  it('remembers the choice per viewer', () => {
    writePanelOpen('viewer-a', false);
    expect(readPanelOpen('viewer-a', 1440)).toBe(false);
    expect(readPanelOpen('viewer-b', 1440)).toBe(true);
    expect(localStorage.getItem(`${PANEL_PREFERENCE_KEY}.viewer-a`)).toBe('closed');
    // The studio's wide-desktop default; the frame passes its own docking width.
    expect(readPanelOpen('viewer-b', 1100)).toBe(false);
    expect(readPanelOpen('viewer-b', 1100, 900)).toBe(true);
  });

  it('with no choice yet the default follows the window: an iPad turned to landscape docks the panel open', () => {
    const navigation = links();
    const view = render(framed(formFactorFor({ w: 820, h: 1180, coarse: true }), navigation));
    expect(screen.queryByRole('navigation', { name: 'Project navigation' })).toBeNull();
    view.rerender(framed(formFactorFor({ w: 1180, h: 820, coarse: true }), navigation));
    expect(panel()).toHaveAttribute('data-comic-panel', 'open');
    // The studio's default: the rail at 1024 px, open once the window is a wide desktop; a choice then holds.
    const studio = renderHook(({ width }) => usePanelOpen('viewer', width), { initialProps: { width: 1024 } });
    expect(studio.result.current[0]).toBe(false);
    studio.rerender({ width: 1440 });
    expect(studio.result.current[0]).toBe(true);
    act(() => studio.result.current[1](false));
    studio.rerender({ width: 1600 });
    expect(studio.result.current[0]).toBe(false);
    expect(localStorage.getItem(`${PANEL_PREFERENCE_KEY}.viewer`)).toBe('closed');
  });

  it('when storage throws on read and on write, it opens by default, still toggles, and keeps the choice for the session', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    const first = frame();
    expect(panel()).toHaveAttribute('data-comic-panel', 'open');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse project navigation' }));
    expect(panel()).toHaveAttribute('data-comic-panel', 'rail');
    first.unmount();
    frame();
    expect(panel()).toHaveAttribute('data-comic-panel', 'rail');
    fireEvent.click(screen.getByRole('button', { name: 'Expand project navigation' }));
    expect(panel()).toHaveAttribute('data-comic-panel', 'open');
  });

  it('marks where you are once, and New comic is the one fill on My comics only', () => {
    const all = frame();
    expect(within(panel()).getByRole('button', { name: 'My comics' })).toHaveAttribute('aria-current', 'page');
    expect(panel().querySelectorAll('[aria-current]')).toHaveLength(1);
    expect(panel().querySelectorAll('[data-panel-fill]')).toHaveLength(1);
    expect(within(panel()).getByRole('button', { name: 'New comic' })).toHaveAttribute('data-panel-fill', 'true');
    all.unmount();
    frame(WIDE, links({ activeView: 'images' }));
    expect(within(panel()).getByRole('button', { name: 'Back to My comics' })).not.toHaveAttribute('aria-current');
    const goImages = within(within(panel()).getByRole('list', { name: 'Go to' })).getByRole('button', { name: 'Images' });
    expect(goImages).toHaveAttribute('aria-current', 'page');
    expect(goImages.className).toContain(PANEL_ROW_CURRENT.split(' ')[0]);
    expect(panel().querySelectorAll('[aria-current]')).toHaveLength(1);
    expect(panel().querySelectorAll('[data-panel-fill]')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse project navigation' }));
    expect(within(panel()).getByRole('button', { name: 'Images' })).toHaveAttribute('aria-current', 'page');
    expect(panel().querySelectorAll('[aria-current]')).toHaveLength(1);
  });
});

describe('keyboard, focus order and the phone drawer', () => {
  const doc = makeSampleDoc();
  const comicPanel = (onSelect = vi.fn(), extra: Partial<React.ComponentProps<typeof ComicSidePanel>> = {}) =>
    render(
      <ComicSidePanel
        {...extra}
        place="comic"
        links={links({ activeView: undefined })}
        onMyComics={vi.fn()}
        comic={{ id: doc.id, title: doc.brief.title, facts: stageFacts(doc) }}
        comicSection={<ComicSection doc={doc} caps={DEFAULT_CAPS} tab="pages" compact={extra.compact} onSelect={onSelect} onConversation={vi.fn()} />}
      />
    );
  const tabbable = (root: HTMLElement) =>
    Array.from(root.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]')).filter((el) => el.tabIndex >= 0 && !el.hidden);

  it('reads top to bottom: the way back, Ask, the open section, the other comics, the other places', () => {
    comicPanel();
    // The page you are on is the header's to mark; Ask the Director tints under the pointer as every row.
    expect(panel().querySelectorAll('[aria-current]')).toHaveLength(0);
    expect(within(panel()).getByRole('button', { name: 'Ask the Director' }).className).toContain(PANEL_ROW_INK.split(' ').find((c) => c.startsWith('hover:'))!);
    const names = tabbable(panel()).map((el) => el.getAttribute('aria-label') || el.textContent);
    const at = (name: string | RegExp) => names.findIndex((n) => (typeof name === 'string' ? n === name : name.test(n ?? '')));
    const order = [at('Back to My comics'), at('Ask the Director'), at('Pages'), at(/^Salt Road/), at('New comic'), at('More')];
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // One tab stop for the board (roving focus): only the open tab is in the tab order.
    expect(names.filter((n) => ['Story', 'Cast', 'Style', 'Read'].includes(n ?? ''))).toEqual([]);
  });

  it('inside a comic it says nothing the header and the status row already say: no title, stage, next step or second way back', () => {
    const view = comicPanel(vi.fn(), { backInHeader: true });
    expect(within(panel()).queryByRole('button', { name: /My comics/ })).toBeNull();
    expect(panel()).not.toHaveTextContent(doc.brief.title);
    expect(panel()).not.toHaveTextContent(/Next:|pages drawn/);
    expect(panel().querySelector('[data-stage-marks]')).toBeNull();
    view.unmount();
    // Without the header's breadcrumb (a phone's drawer, a narrow window) the panel has the one way back, open or as a rail.
    comicPanel();
    expect(within(panel()).getAllByRole('button', { name: 'Back to My comics' })).toHaveLength(1);
    cleanup();
    comicPanel(vi.fn(), { compact: true });
    expect(within(panel()).getAllByRole('button', { name: 'Back to My comics' })).toHaveLength(1);
  });

  it('inside a comic the other comics are listed without the open one, in whole rows only', () => {
    const observed: Array<() => void> = [];
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { observed.push(cb); } observe() {} disconnect() {} });
    const height = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(0);
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    const projects = [{ ...project(doc.id, 'The open comic', NOW) }, ...Array.from({ length: 9 }, (_, i) => project(`p${i}`, `Book ${i}`, NOW - i * 1000))];
    render(<ComicSidePanel place="comic" links={links({ activeView: undefined, projects })} onMyComics={vi.fn()} comic={{ id: doc.id, title: doc.brief.title, facts: stageFacts(doc) }} />);
    const rows = () => within(panel()).queryAllByRole('link');
    // No room under a long section list: no half row, no heading over nothing.
    expect(rows()).toHaveLength(0);
    expect(within(panel()).queryByText('Other comics')).toBeNull();
    height.mockReturnValue(200);
    act(() => observed.forEach((cb) => cb()));
    expect(rows().map((r) => r.getAttribute('title'))).toEqual(['Book 0', 'Book 1', 'Book 2']);
    height.mockReturnValue(2000);
    act(() => observed.forEach((cb) => cb()));
    expect(rows()).toHaveLength(6);
    expect(within(panel()).getByRole('list', { name: 'Other comics' })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('inside the iPhone and iPad app, which has no studio menu, the foot keeps Chat', () => {
    const app = window as unknown as { webkit?: unknown };
    app.webkit = { messageHandlers: { dsBridge: { postMessage: vi.fn() } } };
    try {
      const nav = links();
      render(<ComicSidePanel place="comic" links={nav} comicSection={<p>Sections</p>} />);
      expect(screen.queryByRole('button', { name: /switch studio/ })).toBeNull();
      const foot = within(screen.getByRole('list', { name: 'Go to' }));
      expect(foot.getAllByRole('button').map((b) => b.textContent)).toEqual(['New', 'Images', 'Chat', 'Library', 'More']);
      fireEvent.click(foot.getByRole('button', { name: 'Chat' }));
      expect(nav.onChat).toHaveBeenCalledTimes(1);
    } finally {
      delete app.webkit;
    }
  });

  it('inside a comic the rail keeps its tabs whole: the studio menu, New comic and one More button hold every other place', () => {
    comicPanel(vi.fn(), { compact: true, backInHeader: true });
    const buttons = within(panel()).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
    expect(buttons).toEqual(['DreamStream Comic Studio, switch studio', 'Ask the Director', 'New comic', 'More']);
    fireEvent.pointerDown(within(panel()).getByRole('button', { name: 'More' }), { button: 0, ctrlKey: false, pointerType: 'mouse' });
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Images', 'Library', 'Studio guide', 'Report a problem']);
  });

  it('on the main site the Studio guide is on Comic Studio’s own address: the tour lives there, not on this home page', () => {
    host.main = true;
    frame(WIDE, links({ activeView: 'images' }));
    host.main = false;
    fireEvent.pointerDown(within(panel()).getByRole('button', { name: 'More' }), { button: 0, ctrlKey: false, pointerType: 'mouse' });
    expect(screen.getByRole('menuitem', { name: 'Studio guide' })).toHaveAttribute('href', 'https://comics.dreamstreamstudio.ai/?tour=1');
  });

  it('inside a comic the Studio guide opens there instead of leaving for the tour (fn-coach)', () => {
    const onGuide = vi.fn();
    render(<ComicSidePanel place="comic" links={links({ activeView: undefined })} onMyComics={vi.fn()} onGuide={onGuide} comic={{ id: doc.id, title: doc.brief.title, facts: stageFacts(doc) }} />);
    fireEvent.pointerDown(within(panel()).getByRole('button', { name: 'More' }), { button: 0, ctrlKey: false, pointerType: 'mouse' });
    const guide = screen.getByRole('menuitem', { name: 'Studio guide' });
    expect(guide).not.toHaveAttribute('href');
    fireEvent.click(guide);
    expect(onGuide).toHaveBeenCalledTimes(1);
  });

  it('arrow keys, Home and End move along the board’s parts without opening them; a click opens one', () => {
    const onSelect = vi.fn();
    comicPanel(onSelect);
    // The board's tabs grew into the comic's parts (SH-C2): one tree, still one tab stop (the open tab).
    const tree = within(panel()).getByRole('tree', { name: 'Board' });
    const items = () => within(tree).getAllByRole('treeitem');
    const pages = within(tree).getByRole('treeitem', { name: 'Pages' });
    expect(pages).toHaveAttribute('tabindex', '0');
    pages.focus();
    fireEvent.keyDown(pages, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items()[items().indexOf(pages) + 1]);
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    expect(document.activeElement).toBe(items()[0]);
    // A tree does not wrap: Up on the first row stays there.
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items()[0]);
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(document.activeElement).toBe(items()[items().length - 1]);
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(items()[0]);
    expect(onSelect).toHaveBeenCalledWith('story');
  });

  it('on a phone the panel is a drawer: it takes focus, Escape returns it to the toggle, and a choice closes it', () => {
    const navigation = links();
    frame(PHONE, navigation);
    expect(screen.queryByRole('navigation', { name: 'Project navigation' })).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Open project navigation' });
    expect(toggle).toHaveAttribute('aria-haspopup', 'dialog');
    toggle.focus();
    fireEvent.click(toggle);
    const drawer = screen.getByRole('dialog', { name: 'Project navigation' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(drawer.contains(document.activeElement)).toBe(true);
    expect(drawer.className).toContain('comic-workspace-drawer');
    expect(within(drawer).getByRole('navigation', { name: 'Project navigation' })).toHaveAttribute('data-comic-panel', 'open');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toggle).toHaveFocus();
    fireEvent.click(toggle);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Project navigation' })).getByRole('link', { name: /^Glass Harbour/ }));
    expect(navigation.onOpenStudioWork).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(toggle);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Project navigation' })).getByRole('button', { name: 'Images' }));
    expect(navigation.onImages).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('every row is a 44 px target and long titles clip to the panel’s width (no sideways scroll at 360 px)', () => {
    const long = 'A very long comic title that would never fit beside the stage marks of a phone drawer';
    frame(PHONE, links({ projects: [project('a', long, NOW)] }));
    fireEvent.click(screen.getByRole('button', { name: 'Open project navigation' }));
    const row = within(screen.getByRole('dialog', { name: 'Project navigation' })).getByRole('link', { name: new RegExp(`^${long}`) });
    expect(row).toHaveAttribute('title', long);
    expect(row.className).toMatch(/(?:^|\s)min-h-11(?:\s|$)/);
    expect(row.className).toMatch(/(?:^|\s)min-w-0(?:\s|$)/);
    expect(row.querySelector('.truncate')?.textContent).toBe(long);
  });
});
