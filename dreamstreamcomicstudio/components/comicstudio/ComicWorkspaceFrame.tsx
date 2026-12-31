import React, { useEffect, useId, useRef, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { useFormFactor } from './mobile/useFormFactor';
import { useFocusTrap } from './board/useFocusTrap';
import { useDialogA11y } from '../studio/kit/useDialogA11y';
import { ModalPortal } from '../modals/ModalPortal';
import { AccountMenu } from '../account/AccountMenu';
import { IconButton } from '../ds/IconButton';
import { useViewActive } from '../ds/viewActive';
import { ComicStudioBrand } from '../comicshost/ComicStudioBrand';
import type { OwnPlaces } from '../nav/StudioSwitcher';
import { ComicSidePanel, PANEL_LABEL, type ComicPanelLinks, type PanelPlace } from './panel/ComicSidePanel';
import { usePanelOpen } from './panel/panelPreference';
import { inAppWebView } from '../../services/appHost';
import { openFeedbackReport } from '../../services/openFeedbackReport';
import '../comicshost/comicsShell.css';
import './comicCreationWorkspace.css';

/** The panel's links (App's routing); `activeView` names the frame's view. */
export type ComicProjectNavigationProps = ComicPanelLinks;

/** Below this width the frame's panel (and its New comic) is a drawer, not a column. */
export const WORKSPACE_NAV_DRAWER_BELOW = 900;

const placeOf = (view: ComicPanelLinks['activeView']): PanelPlace => (view === 'new' ? 'new' : view === 'images' ? 'images' : 'all');

/**
 * The frame around My comics, New comic and Images: the studio's header, and the one side panel
 * (components/comicstudio/panel) docked open or as a slim rail from 900 px, a drawer below. Open or rail is the viewer's
 * one choice for the whole studio (panelPreference.ts); the frame starts open wherever it docks.
 */
export function ComicWorkspaceFrame({ children, title, navigation, onHome }: {
  children: React.ReactNode; title: string; navigation: ComicProjectNavigationProps; onHome(): void;
}) {
  const ff = useFormFactor();
  const narrow = ff.width < WORKSPACE_NAV_DRAWER_BELOW;
  // Open by default wherever the column docks (the frame's content has the room); the viewer's choice wins.
  const [wideOpen, setWideOpen] = usePanelOpen(navigation.accountId, ff.width, WORKSPACE_NAV_DRAWER_BELOW);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);
  const navId = useId();
  // The frame around Images can be kept while Settings shows: its drawer never outlives the screen.
  const active = useViewActive();
  const modalOpen = narrow && drawerOpen && active;
  const close = () => setDrawerOpen(false);
  useEffect(() => {
    if (!active) setDrawerOpen(false);
  }, [active]);
  useDialogA11y(modalOpen, close);
  useFocusTrap(drawerRef, modalOpen);
  const route = (action: () => void) => () => { close(); action(); };
  const links: ComicPanelLinks = { ...navigation,
    onReport: route(navigation.onReport ?? (() => openFeedbackReport('bug'))),
    onOpenStudioWork: navigation.onOpenStudioWork && ((id) => { close(); navigation.onOpenStudioWork!(id); }),
    onImages: navigation.onImages && route(navigation.onImages),
    onNewComic: route(navigation.onNewComic), onAllComics: route(navigation.onAllComics), onLibrary: route(navigation.onLibrary),
    onOpenProject: (id) => { close(); navigation.onOpenProject(id); } };
  const place = placeOf(navigation.activeView);
  // The studio menu: My comics, Images and the Library open the frame's own way (it leaves an open New comic form).
  const own: OwnPlaces = { comics: links.onAllComics, images: links.onImages, library: links.onLibrary };
  const brand = <ComicStudioBrand className="comic-workspace-brand" onHome={route(onHome)} own={own} plain={narrow} />;
  // The studio menu stands in the same corner in every studio; inside the app there is none and the row stays as it was.
  const brandFirst = !inAppWebView();
  const headerBrand = (narrow || !wideOpen) && <ComicStudioBrand className="comic-workspace-header-brand" onHome={route(onHome)} own={own} />;
  const toggle = () => {
    if (narrow) setDrawerOpen((open) => !open);
    else setWideOpen(!wideOpen);
  };
  return <div className="comic-creation-workspace" data-ds-skin="atlas">
    {!narrow && wideOpen && <aside className="comic-workspace-sidebar">{brand}<ComicSidePanel id={navId} place={place} links={links} className="h-auto flex-1" /></aside>}
    <div className="comic-workspace-body" inert={modalOpen || undefined}>
      <header className="comic-workspace-header">
        {brandFirst && headerBrand}
        <IconButton className="comic-workspace-icon" title={null} onClick={toggle} aria-expanded={narrow ? drawerOpen : wideOpen} aria-controls={!narrow || drawerOpen ? navId : undefined} aria-haspopup={narrow ? 'dialog' : undefined} label={narrow ? 'Open project navigation' : wideOpen ? 'Collapse project navigation' : 'Expand project navigation'}><Menu /></IconButton>
        {!brandFirst && headerBrand}
        <span className="comic-workspace-title">{title}</span>
        {/* The account menu at the right end, the same as the comics header's; Back from Settings returns to New comic. */}
        <AccountMenu paper resume={navigation.activeView === 'new' ? 'new-comic' : undefined} />
      </header>
      <div className="comic-workspace-row">
        {/* Collapsed, the panel is a slim rail under the header, as in the studio. */}
        {!narrow && !wideOpen && <aside className="comic-workspace-rail"><ComicSidePanel id={navId} place={place} links={links} compact /></aside>}
        <main className="comic-workspace-content">{children}</main>
      </div>
    </div>
    {modalOpen && <ModalPortal><div className="comic-workspace-drawer-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div ref={drawerRef} role="dialog" aria-modal="true" aria-label={PANEL_LABEL} tabIndex={-1} className="comic-workspace-sidebar comic-workspace-drawer">
        <button type="button" className="comic-workspace-icon comic-workspace-drawer-close" onClick={close} aria-label="Close project navigation"><X aria-hidden /></button>
        {brand}<ComicSidePanel id={navId} place={place} links={links} className="h-auto flex-1" />
      </div>
    </div></ModalPortal>}
  </div>;
}
