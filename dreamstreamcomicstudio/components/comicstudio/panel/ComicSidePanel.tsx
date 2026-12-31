// The one side panel of Comic Studio (SH-C1): the same panel on My comics, New comic, Images and inside a comic, docked
// beside the work on wide screens (open, or a slim rail) and in a drawer on phones (the shells own the docking:
// ComicWorkspaceFrame and ComicStudioShell). It never repeats what the page beside it says. From the top:
//   Outside a comic: My comics (or the way back to it), New comic, then your comics (PanelComics).
//   Inside a comic: the way back, unless the header above already has it (backInHeader), then the comic's own sections
//   (ComicSection) and, where there is room for whole rows, your other comics. The comic's name, stage and next step are
//   the header's and the status row's; the panel leaves them there.
//   Inside a comic it starts with the studio menu (components/nav), which the studio's own header has no room for; every
//   other screen has it in the header above.
//   At the foot, everywhere: one short row with Comic Studio's other places (Images, Library, More).
// Ink only: no hue, no ultramarine, no wash, no spark, no price (tests/config/sparkGuard and colourUseGuard hold the
// panel to the ink-only navigation rule). New comic is the My comics view's one fill, an outline on its own view, and
// a plain row anywhere else, so every view keeps one fill.

import React from 'react';
import { ArrowLeft, BookOpen, Bug, CircleHelp, Grip, Layers, MessageCircle, MoreHorizontal, Plus } from 'lucide-react';
import type { Project } from '../../../types';
import type { ComicStageRow } from '../../../services/comicWorkspaceActivity';
import { cn } from '../../../lib/utils';
import { CLIP_TEXT } from '../../chat/studioDesign';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../ds/Menu';
import { COMIC_HOME_LABEL } from '../../comicshost/ComicStudioBrand';
import { PLACE_ICON } from '../../nav/placeIcons';
import { StudioBrand, StudioSwitcher, type OwnPlaces } from '../../nav/StudioSwitcher';
import { inAppWebView } from '../../../services/appHost';
import { comicsUrl, isMainSiteHost } from '../../../services/productHost';
import { openFeedbackReport } from '../../../services/openFeedbackReport';
import { PanelComics } from './PanelComics';
import type { PanelCurrentComic } from './panelModel';
import { PANEL_FILL, PANEL_FOOT_ITEM, PANEL_OUTLINE, PANEL_ROW, PANEL_ROW_CURRENT, PANEL_ROW_IDLE, PANEL_ROW_INK, PANEL_ROW_SHORT, RAIL_ITEM } from './panelStyles';

/** The id the shells' toggles point at (aria-controls). */
export const PANEL_ID = 'studio-project-navigation';
/** The panel's one name, everywhere it is docked or drawn. */
export const PANEL_LABEL = 'Project navigation';

/** Where the person is: My comics, New comic, Images, or inside a comic. */
export type PanelPlace = 'all' | 'new' | 'images' | 'comic';

/** App's destinations and the comic list (App.tsx and ProjectDashboard fill them; every entry uses App's routing). */
export interface ComicPanelLinks {
  projects: Project[];
  /**
   * App's project list has loaded for this account (a reload in flight keeps the list it had): Your comics then lists
   * only these comics (and the open one), by these names, so a delete or rename on My comics shows in the panel at once.
   */
  projectsLoaded?: boolean;
  /** App's project list could not be read. */
  projectsFailed?: boolean;
  accountId?: string;
  disabled?: boolean;
  /** Outside a comic, the view that is open. */
  activeView?: 'new' | 'all' | 'images';
  onNewComic(): void;
  onImages?(): void;
  onChat?(): void;
  onAllComics(): void;
  onLibrary(): void;
  onReport?(): void;
  onOpenProject(id: string): void;
  /** Open a Comic Studio comic (App's openComicStudio); onOpenProject otherwise. */
  onOpenStudioWork?(id: string): void;
  /**
   * My comics' one stage read (useComicStages): every comic's stage and "Needs you", for the comics the panel's own read
   * (the 25 most recently saved) leaves out, so the panel beside the grid puts the same comics in Needs you.
   */
  stageRows?: ReadonlyMap<string, ComicStageRow>;
}

export interface ComicSidePanelProps {
  place: PanelPlace;
  links?: ComicPanelLinks;
  /** Back to My comics; links.onAllComics by default (the studio passes its own Back). */
  onMyComics?: () => void;
  /** The comic you are in (place 'comic'), from its live doc. */
  comic?: PanelCurrentComic;
  /** Section 2: the comic's own (ComicSection), built by the studio for this mode. */
  comicSection?: React.ReactNode;
  /**
   * Inside a comic: the Studio guide opens there (fn-coach, the in-studio guide), instead of the landing page's tour,
   * which every other place still links to.
   */
  onGuide?: () => void;
  /** The slim rail. */
  compact?: boolean;
  /**
   * The header above already leads back to My comics (the studio's breadcrumb on a wide screen): the panel starts with
   * the comic's sections, so there is one way back on the screen, not two.
   */
  backInHeader?: boolean;
  id?: string;
  className?: string;
}

interface Destination {
  key: string;
  label: string;
  /** The word under the icon in the foot, when the label is too long for it (it is inside the label). */
  short?: string;
  icon: React.ReactNode;
  onClick?: () => void;
  href?: string;
  /** The place you are in. */
  current?: boolean;
}

export function ComicSidePanel({ place, links, onMyComics, comic, comicSection, onGuide, compact = false, backInHeader = false, id = PANEL_ID, className }: ComicSidePanelProps) {
  const disabled = links?.disabled;
  const myComics = onMyComics ?? links?.onAllComics;
  const onList = place === 'all';
  const inComic = place === 'comic';
  const report = links?.onReport ?? (() => openFeedbackReport('bug'));

  // The way back to the list, or the list itself when it is open.
  const myComicsButton = myComics && !(inComic && backInHeader) && (
    <button
      type="button"
      onClick={myComics}
      disabled={disabled}
      aria-current={onList ? 'page' : undefined}
      aria-label={onList ? 'My comics' : 'Back to My comics'}
      title={compact ? 'My comics' : undefined}
      className={cn(compact ? RAIL_ITEM : PANEL_ROW, !compact && PANEL_ROW_SHORT, onList ? PANEL_ROW_CURRENT : PANEL_ROW_IDLE)}
    >
      {onList ? <Layers className="h-4 w-4 shrink-0" aria-hidden /> : <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden />}
      {!compact && <span className={CLIP_TEXT}>My comics</span>}
    </button>
  );

  const newComicButton = links && (
    <button
      type="button"
      onClick={links.onNewComic}
      disabled={disabled}
      aria-current={place === 'new' ? 'page' : undefined}
      aria-label={compact ? 'New comic' : undefined}
      title={compact ? 'New comic' : undefined}
      data-panel-fill={onList || undefined}
      className={cn(compact ? RAIL_ITEM : PANEL_ROW, !compact && PANEL_ROW_SHORT, onList ? PANEL_FILL : place === 'new' ? PANEL_OUTLINE : compact ? PANEL_ROW_IDLE : PANEL_ROW_INK)}
    >
      <Plus className="h-4 w-4 shrink-0" aria-hidden />
      {!compact && <span className={CLIP_TEXT}>New comic</span>}
    </button>
  );

  const places: Destination[] = links
    ? ([
        inComic && { key: 'new', label: 'New comic', short: 'New', icon: <Plus aria-hidden />, onClick: links.onNewComic },
        links.onImages && { key: 'images', label: 'Images', icon: <PLACE_ICON.images aria-hidden />, onClick: links.onImages, current: place === 'images' },
        // On the web, Chat is in the studio menu. The iPhone and iPad app has no such menu: its foot stays as it was.
        inAppWebView() && links.onChat && { key: 'chat', label: 'Chat', icon: <MessageCircle aria-hidden />, onClick: links.onChat },
        { key: 'library', label: 'Library', icon: inAppWebView() ? <BookOpen aria-hidden /> : <PLACE_ICON.library aria-hidden />, onClick: links.onLibrary }
      ].filter(Boolean) as Destination[])
    : [];
  // Inside a comic, the studio menu opens these places the comic's own way (it closes its drawer first).
  const own: OwnPlaces = { comics: myComics, images: links?.onImages, chat: links?.onChat, library: links?.onLibrary };
  const help: Destination[] = [
    inComic && onGuide
      ? { key: 'guide', label: 'Studio guide', icon: <CircleHelp aria-hidden />, onClick: onGuide }
      : { key: 'guide', label: 'Studio guide', icon: <CircleHelp aria-hidden />, href: isMainSiteHost() ? comicsUrl('/?tour=1') : '/?tour=1' },
    { key: 'report', label: 'Report a problem', icon: <Bug aria-hidden />, onClick: report }
  ];
  const menuRow = (d: Destination) =>
    d.href ? (
      <MenuItem key={d.key} asChild>
        <a href={d.href}>
          {d.icon}
          {d.label}
        </a>
      </MenuItem>
    ) : (
      <MenuItem key={d.key} onSelect={d.onClick} disabled={disabled}>
        {d.icon}
        {d.label}
      </MenuItem>
    );
  /** The rest behind one button: help, and in the rail the places too. */
  const more = (rows: Destination[], side: 'top' | 'right') => (
    <Menu>
      <MenuTrigger asChild>
        <button type="button" aria-label="More" title="More" className={side === 'right' ? cn(RAIL_ITEM, PANEL_ROW_IDLE) : PANEL_FOOT_ITEM} data-panel-more>
          <MoreHorizontal className={side === 'right' ? 'h-4 w-4 shrink-0' : undefined} aria-hidden />
          {side === 'top' && <span aria-hidden>More</span>}
        </button>
      </MenuTrigger>
      <MenuContent side={side} align="end" aria-label="More">
        {rows.map(menuRow)}
      </MenuContent>
    </Menu>
  );

  if (compact) {
    return (
      <nav id={id} aria-label={PANEL_LABEL} data-comic-panel="rail" className={cn('flex h-full min-h-0 flex-col items-center gap-1 overflow-y-auto overscroll-contain py-1.5', className)}>
        {inComic && <StudioSwitcher place="comics" own={own} icon={<Grip className="h-4 w-4 shrink-0" aria-hidden />} className={cn(RAIL_ITEM, PANEL_ROW_IDLE)} />}
        {myComicsButton}
        {inComic ? comicSection : newComicButton}
        {links && (
          <div className="mt-auto flex shrink-0 flex-col items-center gap-1 border-t border-[var(--ds-hairline)] pt-1.5">
            {inComic
              ? newComicButton
              : places.map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    onClick={d.onClick}
                    disabled={disabled}
                    aria-label={d.label}
                    title={d.label}
                    aria-current={d.current ? 'page' : undefined}
                    className={cn(RAIL_ITEM, '[&_svg]:h-4 [&_svg]:w-4', d.current ? PANEL_ROW_CURRENT : PANEL_ROW_IDLE)}
                  >
                    {d.icon}
                  </button>
                ))}
            {more(inComic ? [...places.filter((d) => d.key !== 'new'), ...help] : help, 'right')}
          </div>
        )}
      </nav>
    );
  }

  const comics = links && (
    <PanelComics
      projects={links.projects}
      projectsLoaded={links.projectsLoaded}
      projectsFailed={links.projectsFailed}
      stageRows={links.stageRows}
      accountId={links.accountId}
      disabled={disabled}
      current={comic}
      others={inComic}
      onOpenStudio={links.onOpenStudioWork ?? links.onOpenProject}
      onOpenProject={links.onOpenProject}
      onAllComics={onList ? undefined : links.onAllComics}
    />
  );

  return (
    <nav id={id} aria-label={PANEL_LABEL} data-comic-panel="open" className={cn('flex h-full min-h-0 min-w-0 flex-col overflow-hidden', className)}>
      {inComic ? (
        <>
          {/* Inside the app there is no studio menu, and the panel keeps its height for the comic. */}
          <StudioBrand place="comics" homeLabel={COMIC_HOME_LABEL} onHome={myComics} own={own} className="shrink-0 px-3 pt-1.5" inApp={<></>} />
          {/* The sections take what they need (a long book scrolls); your other comics have what is left, in whole rows. */}
          <div className="flex min-h-0 min-w-0 shrink flex-col gap-0.5 overflow-y-auto overscroll-contain p-1.5" data-panel-sections>
            {myComicsButton}
            {comicSection}
          </div>
          {comics}
        </>
      ) : (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain p-1.5">
          {myComicsButton}
          {newComicButton}
          {comics}
        </div>
      )}
      {links && (
        <ul aria-label="Go to" className="m-0 mt-auto grid shrink-0 list-none auto-cols-fr grid-flow-col border-t border-[var(--ds-hairline)] px-0.5 py-1" data-panel-destinations>
          {places.map((d) => (
            <li key={d.key} className="flex min-w-0">
              <button
                type="button"
                onClick={d.onClick}
                disabled={disabled}
                aria-label={d.short ? d.label : undefined}
                aria-current={d.current ? 'page' : undefined}
                className={cn(PANEL_FOOT_ITEM, d.current && PANEL_ROW_CURRENT)}
              >
                {d.icon}
                <span className="max-w-full truncate">{d.short ?? d.label}</span>
              </button>
            </li>
          ))}
          <li className="flex min-w-0">{more(help, 'top')}</li>
        </ul>
      )}
    </nav>
  );
}
