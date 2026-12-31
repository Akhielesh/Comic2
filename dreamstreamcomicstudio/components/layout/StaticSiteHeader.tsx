import React from 'react';
import { Mail, Sparkles } from 'lucide-react';
import { cn } from '../../lib/utils';
import { DENSITY, FOCUS_RING } from '../chat/studioDesign';
import { AppHeader } from '../ds/AppHeader';
import { Button } from '../ds/Button';
import { ComicStudioBrand } from '../comicshost/ComicStudioBrand';
import { placeMark } from '../nav/places';
import { useStudioNav } from '../nav/StudioNav';
import { StudioBrand } from '../nav/StudioSwitcher';
import { NotificationBell } from '../NotificationBell';
import { UserAvatar } from '../UserAvatar';
import { TokenAvailabilityPill } from '../TokenAvailabilityPill';
import { isComicsHost } from '../../services/productHost';
import { prefetchProps } from '../../services/viewPrefetch';
import { usePendingView } from '../app/PendingView';

interface StaticSiteHeaderProps {
  isAuthenticated: boolean;
  currentView?: string;
  /** The page below only says that this account has no such studio: the header stays DreamStream's own. */
  gated?: boolean;
  onGoHome: () => void;
  onSignIn: () => void;
  onRequestAccess?: () => void;
  onOpenProfile: () => void;
  onNavigate: (view: string, id?: string) => void;
}

/** The announcement line above the home page's header row: quiet well, muted words, the ink link. */
export const ANNOUNCEMENT = 'border-b border-[var(--ds-hairline-soft)] bg-[var(--ds-well)] px-4 py-1 text-center text-xs leading-5 text-[var(--ds-muted)]';
export const ANNOUNCEMENT_LINK = `inline-flex items-center rounded-[var(--ds-radius-sm,0.25rem)] font-medium text-[var(--ds-ink)] underline underline-offset-4 hover:no-underline ${DENSITY.coarse}`;

/**
 * The site header on every page outside the studios and the readers (Atlas chrome; master plan D3: Atlas
 * chrome with the comic art as the page's hero, never in the chrome). Built on the shared AppHeader: sticky,
 * plain at rest and frosted once the page scrolls under it. The studios and the places to browse are in the one
 * studio menu beside the mark, the same as in every studio (components/nav), at every width; the account is on the right.
 */
export const StaticSiteHeader: React.FC<StaticSiteHeaderProps> = ({
  isAuthenticated,
  currentView,
  gated = false,
  onGoHome,
  onSignIn,
  onRequestAccess,
  onOpenProfile,
  onNavigate,
}) => {
  const isHome = currentView === 'home';
  const pendingView = usePendingView();

  // Announcement banner — home page only.
  const banner = isHome ? (
    <div data-slot="announcement" className={ANNOUNCEMENT}>
      <p className="m-0 inline-flex flex-wrap items-center justify-center gap-x-2">
        <Sparkles size={12} aria-hidden="true" className="shrink-0" />
        Chat Studio is live — converse with Claude, Gemini &amp; 100+ models
        <button type="button" onClick={() => onNavigate('chat')} className={`${ANNOUNCEMENT_LINK} ${FOCUS_RING}`}>
          Try it free →
        </button>
      </p>
    </div>
  ) : null;

  const actions = (
    <>
      {isAuthenticated ? (
        <>
          <div className="hidden sm:block sm:empty:hidden">
            <TokenAvailabilityPill />
          </div>
          <NotificationBell onNavigate={onNavigate} />
          <button
            type="button"
            onClick={onOpenProfile}
            aria-busy={pendingView === 'settings' || undefined}
            {...prefetchProps('settings')}
            aria-label="Your profile and settings"
            data-slot="profile-button"
            className={`${cn('inline-flex shrink-0 items-center justify-center rounded-full', DENSITY.coarseSquare)} ${FOCUS_RING}`}
          >
            <UserAvatar />
          </button>
        </>
      ) : (
        <>
          {/* On the narrowest phones the studio menu holds Sign in. */}
          <Button variant="ghost" size="sm" onClick={onSignIn} className="hidden sm:inline-flex">
            Sign in
          </Button>
          {/* Compact label on phones so the header never overflows a ~360px viewport. */}
          <Button size="sm" onClick={onRequestAccess ?? onSignIn}>
            <Mail aria-hidden="true" />
            <span className="hidden sm:inline">Sign up</span>
            <span className="sm:hidden">Join</span>
          </Button>
        </>
      )}
    </>
  );

  // Over My comics the mark is Comic Studio's and opens My comics; on every other page it is this address's own.
  const { current, open } = useStudioNav();
  const toMyComics = () => {
    open?.('dashboard');
    window.scrollTo(0, 0);
  };
  const brand = current === 'comics' && !gated
    ? <ComicStudioBrand onHome={isComicsHost() ? onGoHome : toMyComics} />
    : <StudioBrand mark={placeMark(null)} onHome={onGoHome} />;
  return <AppHeader brand={brand} actions={actions} banner={banner} />;
};
