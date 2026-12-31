/**
 * The site header on Atlas chrome (DS-2): the shared AppHeader (sticky, plain then frosted), DreamStream's mark
 * with the one studio menu beside it (components/nav), the account on the right, and no legacy kit class
 * anywhere it renders.
 */
import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ user: null as null | { id: string; email: string } }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../services/allowedProducts', () => ({ useProductAccess: () => null }));
vi.mock('../../services/db', () => ({
  getNotifications: vi.fn(async () => []),
  markAllNotificationsRead: vi.fn(async () => undefined),
  markNotificationRead: vi.fn(async () => undefined),
  getUserProfile: vi.fn(async () => null)
}));
const site = vi.hoisted(() => ({ comics: false }));
vi.mock('../../services/productHost', async (orig) => ({ ...(await orig<object>()), isComicsHost: () => site.comics }));
vi.mock('../TokenAvailabilityPill', () => ({ TokenAvailabilityPill: () => <span data-testid="token-pill" /> }));

import { DENSITY, HEADER_GLASS, STICKY_HEADER } from '../chat/studioDesign';
import { expectClasses } from '../ds/ds.testkit';
import { StudioNavProvider, type StudioNavValue } from '../nav/StudioNav';
import { CONTACT_HREF, LEGAL_LINK, LegalMicroLinks } from './LegalMicroLinks';
import { StaticSiteHeader } from './StaticSiteHeader';

const classesIn = (root: Element): string[] => [root, ...root.querySelectorAll('*')].flatMap((el) => (el.getAttribute('class') ?? '').split(/\s+/)).filter(Boolean);
const LEGACY = /^(?:[\w-]+:)*(?:border-black|shadow-comic|font-comic|font-display|(?:bg|text|border)-brand-[\w/]+|(?:bg|text|border)-slate-\d+|shadow-\[\dpx_\dpx_0px)/;

const props = (over: Partial<React.ComponentProps<typeof StaticSiteHeader>> = {}): React.ComponentProps<typeof StaticSiteHeader> => ({
  isAuthenticated: false,
  currentView: 'gallery',
  onGoHome: vi.fn(),
  onSignIn: vi.fn(),
  onRequestAccess: vi.fn(),
  onOpenProfile: vi.fn(),
  onNavigate: vi.fn(),
  ...over
});

beforeEach(() => {
  auth.user = null;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('StaticSiteHeader on Atlas chrome', () => {
  it('is the shared AppHeader: sticky, with the glass layer that frosts once the page scrolls under it', () => {
    render(<StaticSiteHeader {...props()} />);
    const header = screen.getByRole('banner');
    expect(header).toHaveAttribute('data-slot', 'app-header');
    expect(header).toHaveAttribute('data-scrolled', 'false');
    expectClasses(header, STICKY_HEADER);
    expect(header.firstElementChild!.className).toBe(HEADER_GLASS);
  });

  it('the top left is DreamStream’s mark (home), then the studio menu, at every width', () => {
    const p = props();
    render(<StaticSiteHeader {...p} />);
    const home = screen.getByRole('button', { name: 'DreamStream Studio, home' });
    expect(home.querySelector('svg')).toHaveAttribute('data-mark', 'main');
    expect(home.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(home);
    expect(p.onGoHome).toHaveBeenCalledTimes(1);
    const menu = screen.getByRole('button', { name: 'DreamStream Studios, switch studio' });
    expect(menu.className).not.toMatch(/(?:^|\s)(?:\w+:)?hidden(?:\s|$)/);
    // Nothing else in the header leads to a studio: one menu, not a second one for phones.
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('button', { name: /open menu/i })).toBeNull();
  });
});

describe('over My comics', () => {
  const over = (p: React.ComponentProps<typeof StaticSiteHeader>, current: StudioNavValue['current'] = 'comics') => {
    const open = vi.fn();
    render(<StudioNavProvider value={{ current, signedIn: true, staff: false, open, goHome: vi.fn(), signIn: vi.fn() }}><StaticSiteHeader {...p} /></StudioNavProvider>);
    return open;
  };
  beforeEach(() => {
    site.comics = false;
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  });

  it('the mark is Comic Studio’s and opens My comics, not DreamStream’s front page', () => {
    const p = props({ currentView: 'dashboard' });
    const open = over(p);
    const mark = screen.getByRole('button', { name: 'DreamStream Comic Studio, home' });
    expect(mark.querySelector('svg')).toHaveAttribute('data-mark', 'comic');
    fireEvent.click(mark);
    expect(open).toHaveBeenCalledWith('dashboard');
    expect(p.onGoHome).not.toHaveBeenCalled();
  });

  it('on the comics address it opens that address’s front page', () => {
    site.comics = true;
    const p = props({ currentView: 'dashboard' });
    const open = over(p);
    fireEvent.click(screen.getByRole('button', { name: 'DreamStream Comic Studio, home' }));
    expect(p.onGoHome).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
  });

  it('above the card that says the account has no Comic Studio, and over any other page, it is DreamStream’s own', () => {
    for (const [p, current] of [[props({ currentView: 'dashboard', gated: true }), 'comics'], [props(), 'library']] as const) {
      over(p, current);
      fireEvent.click(screen.getByRole('button', { name: 'DreamStream Studio, home' }));
      expect(p.onGoHome).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });
});

describe('the home announcement', () => {
  it('shows on home only, as a quiet line with an ink link to Chat', () => {
    const p = props({ currentView: 'home' });
    const { rerender } = render(<StaticSiteHeader {...p} />);
    const banner = document.querySelector('[data-slot="announcement"]')!;
    expect(banner).toHaveTextContent('Chat Studio is live');
    fireEvent.click(within(banner as HTMLElement).getByRole('button', { name: 'Try it free →' }));
    expect(p.onNavigate).toHaveBeenCalledWith('chat');
    rerender(<StaticSiteHeader {...p} currentView="gallery" />);
    expect(document.querySelector('[data-slot="announcement"]')).toBeNull();
  });
});

describe('signed out', () => {
  it('says "Sign in" and "Sign up" in sentence case, as the comics landing and the sign-in card do', () => {
    render(<StaticSiteHeader {...props()} />);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sign up/ })).toBeInTheDocument();
    expect(screen.queryByText(/Sign In|Sign Up/)).toBeNull();
  });
});

describe('signed in', () => {
  it('shows the bell and the profile as real buttons', async () => {
    auth.user = { id: 'u1', email: 'reader@example.com' };
    const p = props({ isAuthenticated: true });
    render(<StaticSiteHeader {...p} />);
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Your profile and settings' }));
    expect(p.onOpenProfile).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /Sign up/i })).toBeNull();
  });
});

describe('the legal line', () => {
  it('every link is a 44 x 44 target under a coarse pointer, short words too', () => {
    render(<LegalMicroLinks onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} onOpenFaq={vi.fn()} />);
    for (const name of ['Privacy Policy', 'Terms & Conditions', 'FAQs']) expectClasses(screen.getByRole('button', { name }), LEGAL_LINK, DENSITY.coarseSquare);
    expectClasses(screen.getByRole('link', { name: 'Contact' }), DENSITY.coarseSquare);
  });

  it('Contact writes to the site address the rest of the app uses, never a third-party domain', () => {
    render(<LegalMicroLinks onOpenPrivacy={vi.fn()} onOpenTerms={vi.fn()} onOpenFaq={vi.fn()} />);
    expect(CONTACT_HREF).toBe('mailto:support@dreamstreamstudio.ai');
    expect(screen.getByRole('link', { name: 'Contact' })).toHaveAttribute('href', 'mailto:support@dreamstreamstudio.ai');
  });
});

describe('no legacy kit anywhere the header renders', () => {
  it('signed out on home with the studio menu open', async () => {
    render(<StaticSiteHeader {...props({ currentView: 'home' })} />);
    fireEvent.click(screen.getByRole('button', { name: 'DreamStream Studios, switch studio' }));
    await screen.findByRole('navigation', { name: 'DreamStream studios' });
    expect(classesIn(document.body).filter((c) => LEGACY.test(c))).toEqual([]);
  });

  it('signed in', async () => {
    auth.user = { id: 'u1', email: 'reader@example.com' };
    const { container } = render(<StaticSiteHeader {...props({ isAuthenticated: true })} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications' }));
    // The avatar inside the profile button is on the tokens too (DS-2 #6): the whole header is checked.
    expect(container.querySelector('[data-slot="profile-button"]')).not.toBeNull();
    expect(classesIn(container).filter((c) => LEGACY.test(c))).toEqual([]);
    expect(screen.getByRole('region', { name: 'Notifications' })).toBeInTheDocument();
  });
});
