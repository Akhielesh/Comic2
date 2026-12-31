import { createStyleSource, libraryPicksFrom, lookBriefOf, originalDesign, originalLook, pendingOriginalPick, publishedOriginalKey, rememberOriginalLook, withLibraryPick, type LibraryPicks } from './components/comicstudio/library/originalLooks';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, Suspense } from 'react';
import { clearReaderUrlParams, readerDeepLinkId, setReaderUrlParams } from './services/readerUrl';
import { assistantChrome } from './services/assistantChrome';
import { HomePage } from './components/HomePage';
import { lazyImportWithRetry } from './services/lazyImportWithRetry';
import { prefetchIdle, registerView } from './services/viewPrefetch';
import { forgetPlaces } from './services/scrollMemory';
import { focusShownView } from './services/viewFocus';
import { noteBootEntry } from './services/bootEntry';
import { useAppNavigation } from './services/useAppNavigation';
import { forgetAdminAccess } from './services/adminAccess';
import { PendingViewContext, TopProgress } from './components/app/PendingView';
import { ViewSkeleton } from './components/app/ViewSkeleton';
import { ViewBoundary } from './components/app/ViewBoundary';
noteBootEntry();
// Lazy Load Heavy Components
const ProjectDashboard = lazyImportWithRetry(registerView('dashboard', () => import('./components/ProjectDashboard').then(module => ({ default: module.ProjectDashboard }))));
const ComicEditor = lazyImportWithRetry(registerView('editor', () => import('./components/ComicEditor').then(module => ({ default: module.ComicEditor }))));
const ComicReader = lazyImportWithRetry(registerView('reader', () => import('./components/ComicReader').then(module => ({ default: module.ComicReader }))));
const LearnHub = lazyImportWithRetry(() => import('./components/LearnHub').then(module => ({ default: module.LearnHub })));
const PublicGallery = lazyImportWithRetry(registerView('gallery', () => import('./components/PublicGallery').then(module => ({ default: module.PublicGallery }))));
const PublicProfile = lazyImportWithRetry(() => import('./components/PublicProfile').then(module => ({ default: module.PublicProfile })));
const AccountSettings = lazyImportWithRetry(registerView('settings', () => import('./components/AccountSettings').then(module => ({ default: module.AccountSettings }))));
// Signing back in during a deletion's 30 days: the Keep my account / Continue deleting screen (loaded only when signed in).
const AccountDeletionGate = lazyImportWithRetry(() => import('./components/account/AccountDeletionGate'));
// Inside the iOS app only: the sign-in page asks a v2 app that hosts the studio to sign in natively first (auth.required).
const AppSignInGate = lazyImportWithRetry(() => import('./components/auth/AppSignInGate'));
const PrivacyPolicy = lazyImportWithRetry(() => import('./components/PrivacyPolicy').then(module => ({ default: module.PrivacyPolicy })));
const TermsOfService = lazyImportWithRetry(() => import('./components/TermsOfService').then(module => ({ default: module.TermsOfService })));
const SharedViewer = lazyImportWithRetry(() => import('./components/SharedViewer').then(module => ({ default: module.SharedViewer })));
const PageStudio = lazyImportWithRetry(registerView('pagestudio', () => import('./components/pagestudio/PageStudio').then(module => ({ default: module.PageStudio }))));
// Comic Studio v4 — the conversational studio (docs/features/comic-studio-v4.md).
const ComicStudio = lazyImportWithRetry(registerView('comicstudio', () => import('./components/comicstudio/ComicStudio').then(module => ({ default: module.ComicStudio }))));
const ImageWorkspace = lazyImportWithRetry(registerView('images', () => import('./components/images/ImageWorkspace').then(module => ({ default: module.ImageWorkspace }))));
const ModelLibrary = lazyImportWithRetry(registerView('models', () => import('./components/ModelLibrary').then(module => ({ default: module.ModelLibrary }))));
const AIChatPlatform = lazyImportWithRetry(registerView('chat', () => import('./components/chat/AIChatPlatform').then(module => ({ default: module.AIChatPlatform }))));
const OperatorConsoleView = lazyImportWithRetry(() => import('./components/ventures/OperatorConsole').then(module => ({ default: module.OperatorConsole })));
// Comic Studio's own front page on comics.dreamstreamstudio.ai (components/comicshost).
const ComicsLanding = lazyImportWithRetry(() => import('./components/comicshost/ComicsLanding').then(module => ({ default: module.ComicsLanding })));
// The public, read-only share reader for /c/<slug> (sharing.md §7.1).
const PublicComicReader = lazyImportWithRetry(() => import('./components/comicstudio/PublicComicReader').then(module => ({ default: module.PublicComicReader })));
// Font QA lab (per-script lettering faces) — development builds only; production never ships the chunk.
const FontLab = import.meta.env.DEV
  ? lazyImportWithRetry(() => import('./components/comicstudio/i18n/FontLab').then(module => ({ default: module.FontLab })))
  : null;

import { useProjectManager } from './hooks/useProjectManager';
import { useAuth } from './contexts/AuthContext';
import { useIsAdmin } from './hooks/useIsAdmin';
import { useAdminAccess } from './components/account/useAdminAccess';
import { AccountProvider, accountPersonOf, type AccountContextValue } from './components/account/AccountContext';
import { ProfileNudge } from './components/account/ProfileNudge';
import { settingsBackTarget, useAccountSettingsListener, type AccountResume } from './components/account/accountNav';
import { useProductAccess, PRODUCT_LABELS, type ProductId } from './services/productAccess';
import { AuthPage } from './components/AuthPage';
// Eager, as before: a lazy chunk that failed would reload the tab while the link's one-time code is still being used.
import { AuthCallbackPage } from './components/AuthCallbackPage';
import { getPrivateProfile, getPublicProject, incrementViewCount } from './services/db';
import { queueChatSeed, setPendingChatModel } from './services/chatStorage';
import { getLocalOwner } from './services/localOwner';
import { getStoredSessionOwnerId } from './services/supabase';
import { captureInviteCodeFromUrl, clearPendingInviteCode, getPendingInviteCode, redeemInvite } from './services/invites';
import { appleSignInAvailable } from './services/appleSignInStatus';
import { persistUiState } from './services/viewState';
import { isSettingsTab, type SettingsTab } from './components/settingsTabs';
import {
  isStudioV4Project,
  normalizeStudioDeepLinkUrl,
  resolveProjectView,
  resolveStudioDeepLink,
  routeStudioDeepLink,
  type StudioDeepLinkView
} from './services/studioDeepLink';
import { clearOtherComicIdeaDrafts, seedComicIdeaDraft } from './components/comicstudio/comicIdeaDraft';
import { forgetHeldStudioPath, holdStudioPath, parseStudioPath, takeHeldStudioPath, withoutSeeds, type StudioPath } from './services/studioPaths';
import { useChatComicRequests } from './services/chatComicLink';
import { forgetOtherIdentities, identityKey } from './services/sessionIdentity';
import type { NewComicMode } from './components/ProjectDashboard';
import type { PreparedImage } from './components/comicstudio/refs/downscale';
import { StudioErrorBoundary } from './components/studio/kit/ErrorBoundary';
import { Project } from './types';
import { Lock } from 'lucide-react';
import { cn } from './lib/utils';
import { CANVAS_BG, INK } from './components/chat/studioDesign';
import { Button } from './components/ds/Button';
import { EmptyState } from './components/ds/EmptyState';
import { ErrorState } from './components/ds/ErrorState';
import { KeptView } from './components/ds/viewActive';
import { LoadingState } from './components/ds/LoadingState';
import { toast, ToastHost, TOAST_DURATION_MS } from './components/ds/Toast';
import { AlertsHost } from './components/alerts/AlertsHost';
import { SystemDiagnosticsResponse } from './apiTypes';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { AppStatusBar } from './components/status/AppStatusBar';
import { installAppStatusCapture } from './services/appStatus';
import { StaticSiteHeader } from './components/layout/StaticSiteHeader';
import { StudioNavProvider, type StudioNavValue } from './components/nav/StudioNav';
import { placeOfView } from './components/nav/places';
import { ComicsHeader } from './components/comicshost/ComicsHeader';
import { LegalMicroLinks } from './components/layout/LegalMicroLinks';
import { FeedbackWidget } from './components/feedback/FeedbackWidget';
import { useComicsHost } from './components/comicshost/useComicsHost';
import { resolveProjectOpen } from './services/projectOpen';
import { comicsChromeFor, shouldBootToDashboard } from './components/comicshost/hostRouting';
import { isPublicComicPath, parsePublicComicPath, type PublicComicRoute } from './components/comicstudio/reader/publicComicRoute';
import { subscribeKeyboardInset } from './components/comicstudio/mobile/useKeyboardInset';
import { STREAM_HOST_ON, STREAM_ORIGIN, isStreamUrl } from './shared/streamHost';
import { openLiveApp } from './services/liveLink';
import { mainFrontPageUrl } from './services/productHost';
import { useMemberHint } from './hooks/useMemberHint';
import { safeNext } from './services/safeNext';
import { forgetAppSignOut, inAppWebView, loadAppBridge, noteAppSignOut, signedOutInApp } from './services/appHost';
import { useAuthLinkCallback } from './hooks/useAuthLinkCallback';
import { layerMark } from './components/comicstudio/mobile/layerHandoff';
import type { AppNav } from './services/appHistory';
import type { ViewTitleContext } from './services/pageTitle';
// Lazy so its markdown renderer (react-markdown ≈ 158 kB) isn't pulled into the
// first-paint bundle — the floating assistant isn't needed for initial render.
const UniversalAssistant = lazyImportWithRetry(() => import('./components/UniversalAssistant').then(module => ({ default: module.UniversalAssistant })));
// Global right-click / text-selection "Ask the AI" quick-finder. Lazy so its chat
// streaming + popover code isn't in the first-paint bundle.
const QuickFinder = lazyImportWithRetry(() => import('./components/QuickFinder').then(module => ({ default: module.QuickFinder })));

type AppView =
  | 'home'
  | 'auth'
  | 'auth-callback'
  | 'dashboard'
  | 'editor'
  | 'reader'
  | 'learn'
  | 'gallery'
  | 'models'
  | 'chat'
  | 'settings'
  | 'privacy'
  | 'terms'
  | 'profile'
  | 'pagestudio'
  | 'comicstudio'
  | 'images'
  | 'ventures'
  | 'shared'
  // The public, read-only share reader: /c/<slug>[/<title-tail>|/embed]. Its own URL; no suite chrome.
  | 'publiccomic'
  // Development-only font lab (?view=fontlab).
  | 'fontlab';

// Top-level views whose identity is persisted in the URL (?view=) so a refresh restores the page.
// Path/param-managed views (reader, shared, auth-callback, models) are intentionally excluded —
// they have their own URL handling and must not be clobbered.
// (editor/pagestudio/comicstudio/profile are excluded: they need a loaded project/profile that
//  isn't encoded here, so restoring them blind would render a broken page — they fall back to home.
//  Project workspaces restore through the ?view=…&id= deep-link path instead.)
const RESTORABLE_VIEWS = new Set<AppView>([
  'auth', 'dashboard', 'chat', 'ventures', 'gallery', 'learn', 'privacy', 'terms', 'settings', 'images',
]);

/** Where to send the user after they sign in (see the ?next= hand-back below). */
const POST_LOGIN_NEXT_KEY = 'ds.postLoginNext';
/** A ?next= on this page, or one remembered across sign-in, is about to be followed. */
const hasPendingNext = (): boolean => {
  if (safeNext(new URLSearchParams(window.location.search).get('next'))) return true;
  try {
    return !!localStorage.getItem(POST_LOGIN_NEXT_KEY);
  } catch {
    return false;
  }
};


type PendingReaderTarget = {
  id: string;
  returnView: AppView;
};

type PendingStudioTarget = {
  id: string;
  view: StudioDeepLinkView;
  source: 'id' | 'board';
};

/** The page's path restores a view from ?view= (a share link, a public comic, the catalog and the sign-in link step route by path). */
const pathRestoresView = (path: string): boolean =>
  !(path.startsWith('/share/') || isPublicComicPath(path) || path === '/models' || path.replace(/\/+$/, '') === '/auth/callback');

/**
 * A workspace link this page loaded with (?view=studio&id=…, a reload of an open comic), read at the first render
 * so the URL sync never rewrites it before the deep-link effects have opened it (the restore effect below keeps it).
 */
const bootStudioTarget = (): PendingStudioTarget | null => {
  if (typeof window === 'undefined' || !pathRestoresView(window.location.pathname)) return null;
  const target = resolveStudioDeepLink(new URLSearchParams(window.location.search));
  return target ? { id: target.id, view: target.view, source: target.source } : null;
};

/**
 * Where this address lands, before anything has been asked of a server. An open comic's address starts in the studio
 * when this browser holds a session (its comic loads by id; the server decides who may open it) and at sign-in when it
 * does not, so a reload or a link never shows the front page first.
 */
export const initialViewFromLocation = (url: URL, hasStoredSession: boolean): { view: AppView; studioId?: string } => {
  if (parsePublicComicPath(url.pathname)) return { view: 'publiccomic' };
  if (!pathRestoresView(url.pathname)) return { view: 'home' };
  const target = resolveStudioDeepLink(url.searchParams);
  if (target) {
    if (!hasStoredSession) return { view: 'auth' };
    // A classic comic needs its row first: My comics is on screen until it opens.
    return target.view === 'comicstudio' ? { view: 'comicstudio', studioId: target.id } : { view: 'dashboard' };
  }
  const view = url.searchParams.get('view') as AppView | null;
  return { view: view && RESTORABLE_VIEWS.has(view) ? view : 'home' };
};

// Studio and creation views need an account; signed out they show the sign-in page (effectiveView below).
/** Signed-in views a page load can land on. */
const OUTLINED_AT_BOOT: ReadonlySet<string> = new Set(['dashboard', 'comicstudio', 'chat', 'images', 'settings']);
/** The views a comic's card opens. */
const COMIC_VIEWS: ReadonlySet<string> = new Set(['comicstudio', 'editor', 'pagestudio']);
const PROTECTED_VIEWS: ReadonlySet<string> = new Set(['dashboard', 'editor', 'learn', 'settings', 'pagestudio', 'comicstudio', 'images', 'chat', 'ventures']);

// Which product each gated view belongs to. Views not listed here (home, gallery,
// reader, models, settings, legal, …) stay open to every signed-in account — only the
// product work surfaces are confined.
const VIEW_PRODUCT: Partial<Record<AppView, ProductId>> = {
  chat: 'chat_studio',
  dashboard: 'comic_studio',
  editor: 'comic_studio',
  pagestudio: 'comic_studio',
  comicstudio: 'comic_studio',
  images: 'comic_studio',
};

// Friendly gate for accounts confined to specific studios (product_access rows exist): the DS empty state,
// in plain words, with the way out (Stream Studio when the account has it, else home).
export const ProductGateScreen: React.FC<{ productLabel: string; canStream: boolean; onGoHome: () => void }> = ({ productLabel, canStream, onGoHome }) => (
  <div data-slot="product-gate" className="mx-auto flex min-h-[70vh] w-full max-w-xl items-center px-4 py-12">
    <EmptyState
      as="h2"
      className="w-full"
      icon={<Lock />}
      title={`This account doesn’t include ${productLabel}`}
      description={`Your account is set up for specific studios. Ask your admin to enable ${productLabel} for you.`}
      action={canStream ? { label: 'Open Stream Studio', onClick: () => { void openLiveApp('/live'); } } : { label: 'Back to home', onClick: onGoHome }}
      secondaryAction={canStream ? { label: 'Back to home', onClick: onGoHome } : undefined}
    />
  </div>
);

// Calm full-screen loader: the page canvas (light or dark, never a flash of colour) with the DS loading
// state, so a lazy-route switch or the auth check reads as "loading content", not "losing the app". It
// matches index.html's first-paint splash, so the hand-over from the splash does not jump.
export const AppLoader: React.FC<{ label?: string }> = ({ label }) => (
  <div data-slot="app-loader" aria-busy="true" className={cn('flex min-h-screen flex-col items-center justify-center px-4', CANVAS_BG, INK)}>
    <LoadingState variant="inline" title={label || 'Loading…'} />
  </div>
);

// The sign-in page inside the iOS app. When the app will not be asked (signed out on purpose here, or a bridge that has
// answered: a v1 app, no `embedded`, asked already) it shows at once, without waiting for the gate's chunk, so a v1 app
// and a sign-out never see "Signing you in…". Otherwise the gate asks a v2 app that hosts the studio first, under that
// loader. Decided once, when the page first shows, so the sign-in page never remounts under the person.
const InAppSignIn: React.FC<{ bridge: Awaited<ReturnType<typeof loadAppBridge>> | null; children: React.ReactNode }> = ({ bridge, children }) => {
  const [atOnce] = useState(() => signedOutInApp() || !!bridge?.signInFormNow());
  if (atOnce) return <>{children}</>;
  const signingIn = <AppLoader label="Signing you in…" />;
  return (
    <Suspense fallback={signingIn}>
      <AppSignInGate bridge={bridge} loading={signingIn}>
        {children}
      </AppSignInGate>
    </Suspense>
  );
};

// A page that could not open (a private or missing comic, a broken editor link): the DS error state on
// the canvas, the reason in plain words, Try again (a reload) and Dismiss (back to the app as it was).
export const SystemErrorScreen: React.FC<{ message: string; onRetry: () => void; onDismiss: () => void }> = ({ message, onRetry, onDismiss }) => (
  <div data-slot="system-error" className={cn('flex min-h-screen items-center justify-center p-4', CANVAS_BG, INK)}>
    <div className="flex w-full max-w-md flex-col items-center gap-3">
      <ErrorState as="h2" className="w-full" title="That didn’t open" description={message} retryLabel="Try again" onRetry={onRetry} />
      <Button variant="ghost" onClick={onDismiss}>
        Dismiss
      </Button>
    </div>
  </div>
);

// Views that still lean on the root for a light page in both themes (atlas-skin.md D5). Only the dev-only
// font lab is left: the dashboard, Learn and the classic editor paint their own canvas since the app-wide
// restyle, so they sit on the canvas token like every other view and show no light gutter in dark.
export const LEGACY_PAPER_VIEWS: ReadonlySet<string> = new Set(['fontlab']);
/** The root's page under the views: the canvas token, or the legacy light page for the views above. */
export const appRootSurface = (view: string): string => (LEGACY_PAPER_VIEWS.has(view) ? 'bg-neutral-50' : CANVAS_BG);
/**
 * The root div's classes. A gated view (product_access) shows the product gate, which is on the DS, so it
 * always sits on the canvas, even for a legacy-paper view such as the dashboard. The comics host's own views
 * (`comicsChrome`: the landing, sign-in, Privacy, Terms and the Library; hostRouting.ts
 * comicsChromeFor) sit on the canvas too and the root owns their ink, so nothing under it inherits the body's
 * (the light theme's ink in both themes, index.html).
 */
export const appRootClass = (view: string, gated: boolean, comicsChrome = false): string =>
  cn('relative min-h-screen font-sans', gated || comicsChrome ? CANVAS_BG : appRootSurface(view), comicsChrome && INK);

// App's history steps (services/appHistory.ts: the URL sync's plan and writes, the popstate routing) load right after
// the first paint, so the first load does not carry them; a step asked for before that runs once they have, with the
// state of that moment.
let appHistory: typeof import('./services/appHistory') | null = null;
let appHistoryLoading: Promise<void> | null = null;
const loadAppHistory = (): Promise<void> =>
  (appHistoryLoading ??= import('./services/appHistory').then(
    (module) => {
      appHistory = module;
    },
    () => {
      appHistoryLoading = null;
    }
  ));

// The tab's names and icons (services/pageTitle.ts) load after the first paint, which keeps the page's own head (the
// edge's on the comics host); every request is applied in the order it was made.
let pageTitles: Promise<typeof import('./services/pageTitle')> | null = null;
const nameTab = (view: string, ctx: ViewTitleContext): void => {
  pageTitles ??= import('./services/pageTitle');
  pageTitles.then((titles) => titles.nameTab(view, ctx)).catch(() => {
    pageTitles = null;
  });
};

/**
 * Names the tab for the view on screen when that view commits: inside the views' Suspense boundary, so a lazy view
 * names the tab once its chunk has arrived, after an open comic that is leaving has put back the title it found
 * (ComicStudio restores it as it unmounts, which a suspended switch delays to that same commit).
 */
const ViewTitle: React.FC<{ view: string; ctx: ViewTitleContext; tabKey: string }> = ({ view, ctx, tabKey }) => {
  const latest = useRef({ view, ctx });
  latest.current = { view, ctx };
  useEffect(() => nameTab(latest.current.view, latest.current.ctx), [tabKey]);
  // After the view's own effects, which may have put the focus somewhere (a card, a message box).
  useEffect(() => focusShownView(latest.current.view), [view]);
  return null;
};

const App: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  // The main site's member hint cookie follows this tab's session (set while signed in, removed when this tab signs
  // out; a tab that merely opens signed out leaves it) so the edge serves members their own front page instead of
  // sending them to Comic Studio. It only observes auth state (hooks/useMemberHint.ts).
  useMemberHint(!!user, authLoading);
  const isAdmin = useIsAdmin();
  // Diagnostics are admin-only: gated on the server's answer for THIS account (bound to the
  // user id, so an account switch never runs the check on the previous account's answer).
  const adminAccess = useAdminAccess(user?.id);
  const diagnosticsAdmin = adminAccess.isAdmin;
  // Per-account studio confinement (product_access). null = unrestricted/unknown → allow.
  const allowedProducts = useProductAccess();
  const streamOnlyRedirectedRef = useRef(false);
  const { projects, projectsLoaded, libraryState, saveIssue, recoverSave, createProject, updateProject, makeProjectPrivate, deleteProject, duplicateProject, getProject, startGeneration, stopGeneration, hydrateProjectAssets, reloadProjects } = useProjectManager();

  const [systemDiagnostics, setSystemDiagnostics] = useState<SystemDiagnosticsResponse | null>(null);
  const [isHydratingProject, setIsHydratingProject] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('profile');
  // Bumped on every EXPLICIT settings-tab navigation, so AccountSettings applies the
  // request even when the tab value itself didn't change (state alone can't signal
  // "navigate to Profile again" while the user sits on a different inner tab).
  const [settingsTabRequestId, setSettingsTabRequestId] = useState(0);
  const [returnView, setReturnView] = useState<AppView>('dashboard');
  // null: Settings was reached by its address (a deep link, a reload), not from a view (accountNav settingsBackTarget).
  const [settingsReturnView, setSettingsReturnView] = useState<AppView | null>(null);
  // Where Back resumes inside the view it returns to (the New comic form), from the account menu's request.
  const [settingsResume, setSettingsResume] = useState<AccountResume | null>(null);
  const [needsDobCompletion, setNeedsDobCompletion] = useState(false);
  const [openSecurityPasswordReset, setOpenSecurityPasswordReset] = useState(false);
  // A Library pick for New comic: the book's look ("Start a comic like this") or its page design ("Use this page design",
  // LAY-5), read once from the address or this tab; and the look the new comic starts in, which a page design picked
  // after it keeps (libraryPicksFrom / withLibraryPick).
  const [libraryPicks, setLibraryPicks] = useState<LibraryPicks>(() => libraryPicksFrom(pendingOriginalPick()));
  const libraryPick = libraryPicks.pick;
  const [newComicRequested, setNewComicRequested] = useState(!!libraryPick);
  // A Studio path's words for New comic (services/studioPaths.ts: an idea, a starter, a style preset's art direction),
  // given to New comic with the request that opens it; they wait there for the person's own tap.
  const [newComicIdea, setNewComicIdea] = useState<string | undefined>(undefined);
  const consumeNewComicRequest = useCallback(() => {
    setNewComicRequested(false);
    setNewComicIdea(undefined);
    rememberOriginalLook();
    const url = new URL(window.location.href);
    if (url.pathname === '/' && (url.searchParams.has('look') || url.searchParams.has('design'))) {
      url.searchParams.delete('look');
      url.searchParams.delete('design');
      window.history.replaceState(window.history.state, '', url);
    }
  }, []);
  // "Use this look" in one of the person's comics (STY-5, the Library's sheet): that comic opens and the look is adopted
  // there once it has loaded, free, with Undo (ComicStudio's initialLook).
  const [pendingLook, setPendingLook] = useState<{ accountId: string; projectId: string; key: string } | null>(null);
  const consumePendingLook = useCallback(() => setPendingLook(null), []);
  // A new comic's first words for its composer; `send` (Make my comic, KID-4) sends them on their own once it opens.
  const [firstIdea, setFirstIdea] = useState<{ accountId: string; projectId: string; id: string; text: string; send?: { start?: 'simple'; inboxPaths?: readonly string[]; dropped?: number; fixed?: number } } | null>(null);
  const accountRef = useRef(user?.id);
  accountRef.current = user?.id;
  useEffect(() => {
    if (authLoading) return;
    clearOtherComicIdeaDrafts(user?.id ?? null);
    // The assistant's thread and its notes for a Director belong to this identity only (a sign-out drops them).
    forgetOtherIdentities(identityKey(user?.id));
    setFirstIdea((idea) => idea?.accountId === user?.id ? idea : null);
  }, [user?.id, authLoading]);
  const consumeFirstIdea = useCallback((id: string) => setFirstIdea((idea) => idea?.id === id ? null : idea), []);

  // Studio paths (services/studioPaths.ts, docs/ios/README.md § 3.5): the address this page was opened at, read once. Its
  // one-time parts (an idea, a starter, a preset) leave the address at once; signed out, the path waits in this tab for
  // the sign-in (the iOS app's hand-off returns to an allowlisted page, so they ride in sessionStorage, never the
  // hand-off), and it is applied once, signed in.
  const [studioPath] = useState<StudioPath>(() =>
    typeof window === 'undefined' ? { newComic: null, task: null } : parseStudioPath(window.location)
  );
  useEffect(() => {
    const clean = withoutSeeds(window.location.href);
    if (clean) window.history.replaceState(window.history.state, '', clean);
  }, []);
  const studioPathApplied = useRef(false);

  // Simple routing state. A /c/<slug> share link is decided before the first paint (no flash of the
  // home page under the reader's boot card).
  const [publicComicRoute] = useState<PublicComicRoute | null>(() => (typeof window === 'undefined' ? null : parsePublicComicPath(window.location.pathname)));
  const [boot] = useState<ReturnType<typeof initialViewFromLocation>>(() =>
    typeof window === 'undefined' ? { view: 'home' } : initialViewFromLocation(new URL(window.location.href), !!getStoredSessionOwnerId())
  );
  const [hadSession] = useState(() => typeof window !== 'undefined' && !!getStoredSessionOwnerId());
  // A navigation keeps the old screen until the new one is ready; the state that belongs to a view (the open comic, the
  // profile) changes with it. Sign-in, sign-out and boot show their view at once (setViewNow).
  const { view: currentView, pendingView, navigate: setCurrentView, setViewNow, withView, moves } = useAppNavigation<AppView>(boot.view);
  useEffect(() => (pendingView ? undefined : prefetchIdle(currentView, !!user)), [currentView, pendingView, user]);
  // comics.dreamstreamstudio.ai = Comic Studio's own host: signed-in visitors boot into their comics,
  // signed-out ones see the Comic Studio landing, other products open on the main site. Inert elsewhere.
  const comicsHost = useComicsHost({ view: currentView, setView: setViewNow, signedIn: !!user, ready: !authLoading });
  // Full-screen surfaces size to the visible height (--app-h) and keep sheets above the keyboard (--kb).
  // App only needs the CSS variables, so it attaches the shared store without subscribing to its
  // value: a keyboard animation or a viewport pan never re-renders the whole app tree.
  const keyboardInsetHost = currentView === 'comicstudio' || currentView === 'reader' || currentView === 'publiccomic' || (comicsHost.active && currentView === 'dashboard');
  useEffect(() => (keyboardInsetHost ? subscribeKeyboardInset(() => undefined) : undefined), [keyboardInsetHost]);

  // Connector OAuth popup relay: when THIS page was opened as the Google consent popup
  // (window.opener is set) and the callback bounced back with a result, post it to the
  // opener (the Connectors UI in Chat settings) and close — independent of the active
  // view, so it works now that Connectors lives in a settings tab rather than its own page.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.opener || window.opener === window) return;
    const params = new URLSearchParams(window.location.search);
    const connected = params.get('connected');
    const error = params.get('connector_error');
    if (!connected && !error) return;
    // Stream Studio on its own host opens this popup too (Drive saving): tell it as well.
    // The payload is only a nudge — the opener re-reads its status from the server.
    for (const target of STREAM_HOST_ON ? [window.location.origin, STREAM_ORIGIN] : [window.location.origin]) {
      try {
        window.opener.postMessage({ type: 'connector-oauth-result', connected, error }, target);
      } catch {
        /* cross-origin opener; the opener's own polling will reconcile on close */
      }
    }
    window.close();
  }, []);

  // Standalone Stream Studio accounts (confined, and stream_studio is the ONLY active
  // product) live in Stream Studio — send them there once (signed in, when it has its own
  // host) instead of showing a suite they can't use. The ref guards against repeat
  // assignments while the SPA stays mounted; Stream Studio is a separate entry point, so no
  // redirect loop is possible. Admins are never gated (their probe may still be resolving,
  // so the check stays in the deps).
  useEffect(() => {
    if (streamOnlyRedirectedRef.current) return;
    if (publicComicRoute) return; // a share link is read by anyone, whatever their account can do
    if (authLoading || !user || isAdmin) return;
    if (!allowedProducts) return; // unrestricted or still unknown
    if (allowedProducts.size !== 1 || !allowedProducts.has('stream_studio')) return;
    // A pending ?next= hand-back takes them where they asked to go (two at once would race).
    if (hasPendingNext()) {
      streamOnlyRedirectedRef.current = true;
      return;
    }
    // Its studio menu, its footer and links lead to the Library, Models, Settings, the legal pages and a comic to read:
    // open to everyone. A reader's link is still 'home' while its comic loads.
    if (currentView !== 'home' && currentView !== 'auth' && !(currentView in VIEW_PRODUCT)) return;
    if (currentView === 'home' && readerDeepLinkId(window.location.search)) return;
    streamOnlyRedirectedRef.current = true;
    void openLiveApp('/live', { replace: true });
  }, [authLoading, user, isAdmin, allowedProducts, currentView]);

  // Post-login hand-back: sub-apps link here with ?next=<same-origin path> — or, with
  // Stream Studio on its own host, ?next=https://stream.dreamstreamstudio.ai/#/<screen>
  // ("Continue with DreamStream") — to attach the suite account, then come straight
  // back (signed in, via the handoff, for Stream Studio). The target is remembered across
  // the whole auth round trip (localStorage survives the magic-link tab) and expires after
  // 15 minutes so a stale value can't ambush a later, unrelated sign-in.
  useEffect(() => {
    if (authLoading) return;
    // A share link never turns into a sign-in page (it is read-only, for anyone).
    if (publicComicRoute) return;
    // An emailed or handoff sign-in link finishes in the /auth/callback handler, which
    // follows its own `next` once the link is verified.
    if (window.location.pathname.replace(/\/+$/, '') === '/auth/callback') return;
    const params = new URLSearchParams(window.location.search);
    // Only a path on this site (normalised) or, with its own host, Stream Studio's address.
    const next = safeNext(params.get('next'));
    if (!next) return;
    try {
      localStorage.setItem(POST_LOGIN_NEXT_KEY, JSON.stringify({ path: next, at: Date.now() }));
    } catch { /* storage unavailable */ }
    if (!user) goToAuth('signin');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading]);
  useEffect(() => {
    if (!user) return;
    // A share link is never redirected away; a pending hand-back waits for the next app load.
    if (publicComicRoute) return;
    let saved: { path?: string; at?: number } | null = null;
    try {
      const raw = localStorage.getItem(POST_LOGIN_NEXT_KEY);
      saved = raw ? (JSON.parse(raw) as { path?: string; at?: number }) : null;
    } catch {
      saved = null;
    }
    if (!saved?.path) return;
    try {
      localStorage.removeItem(POST_LOGIN_NEXT_KEY);
    } catch { /* storage unavailable */ }
    const dest = safeNext(saved.path);
    if (dest && Date.now() - (saved.at ?? 0) < 15 * 60_000) {
      if (isStreamUrl(dest)) void openLiveApp(dest, { replace: true });
      else window.location.replace(dest);
    }
  }, [user]);
  // Which step the auth page opens on: existing users sign in; everyone else can
  // open public account creation, or the password reset, directly.
  const [authInitialMode, setAuthInitialMode] = useState<'signin' | 'signup' | 'forgot'>(() => {
    const params = new URLSearchParams(window.location.search);
    const step = params.get('view') === 'auth' ? params.get('mode') : null;
    return step === 'signup' ? 'signup' : step === 'reset' ? 'forgot' : 'signin';
  });
  // Bumped by every goToAuth(): AuthPage reads its mode once, at mount, so a header "Sign in" / "Sign up"
  // pressed while the sign-in page is already open remounts it on the step asked for (an invite still wins there).
  const [authRequest, setAuthRequest] = useState(0);

  // ── Invite deep link (email → /?invite=CODE) ──────────────────────────────────
  // Capture the code off the URL, keep it across the whole auth round trip
  // (localStorage survives sign-up → email verify → sign-in), and auto-redeem on the
  // first signed-in load — invited people never have to type the code by hand.
  const inviteRedeemInFlightRef = useRef(false);
  useEffect(() => {
    if (authLoading) return;
    // A share link is read-only for everyone: it never captures or redeems an invite (a crafted
    // /c/<slug>?invite=… must not act on the reader's account). Real invites land on /?invite=.
    if (publicComicRoute) return;
    captureInviteCodeFromUrl();
    const code = getPendingInviteCode();
    if (!code) return;
    if (!user) {
      // Invited visitor without a session → straight to the auth page, where the
      // invite banner explains that creating an account claims the invite.
      if (currentView !== 'auth-callback' && currentView !== 'shared') setViewNow('auth');
      return;
    }
    if (inviteRedeemInFlightRef.current) return;
    inviteRedeemInFlightRef.current = true;
    void redeemInvite(code).then((result) => {
      inviteRedeemInFlightRef.current = false;
      // Invalid/expired codes are cleared too — a dead code must not retry forever.
      clearPendingInviteCode();
      // The app's one toast slot (components/ds/Toast): a calm card above the tab bar. Accepted: it goes after 8 s;
      // not accepted (expired, used, invalid): it waits for the person, as the old banner did.
      toast({ title: result.message, tone: result.ok ? 'healthy' : 'attention', duration: result.ok ? TOAST_DURATION_MS : 0 });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user]);
  // Route uncaught errors / rejections / failed loads into the in-app status bar.
  useEffect(() => installAppStatusCapture(), []);

  // Inside the DreamStream iOS app (Studio bridge v1, docs/features/ios-app-bridge.md): say hello to the app once, and
  // when the Studio opens signed out, ask the app to sign it in (auth.handoff) instead of showing the landing. While it
  // asks, the loader says so; a hand-off that is refused or fails leaves the normal sign-in page, and it is never asked
  // again on this page (nor more than once in ten minutes in this tab), so it can never loop. Only a page that started
  // signed out asks: once someone is signed in here, a signed-out Studio is their own doing (Sign out, Delete my
  // account, a session that ended) and never a cue to sign straight back in; after a Sign out (handleSignedOut) later
  // pages in this web view do not ask either, until someone signs in here again. Outside the app: nothing.
  const [appSignIn, setAppSignIn] = useState<'idle' | 'asking'>('idle');
  const appSignInAsked = useRef(false);
  // The bridge once it has loaded (inside the app only). App tells it about its own views for the app's Studio Back
  // (bridge v2, services/studioBack.ts): an entry App pushed over another view can go back; App's own step still landing
  // is busy.
  const appBridgeRef = useRef<Awaited<ReturnType<typeof loadAppBridge>> | null>(null);
  useEffect(() => {
    if (!inAppWebView()) return;
    void loadAppBridge()
      .then((bridge) => {
        appBridgeRef.current = bridge;
        bridge.provideStudioHost({
          canGoBack: () => !!appHistory && !!appHistory.navMetaOf(window.history.state).below,
          busy: () => !!navRef.current.traversal
        });
        return bridge.startAppBridge();
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (authLoading || !inAppWebView()) return;
    if (user) {
      appSignInAsked.current = true;
      forgetAppSignOut();
      return;
    }
    if (appSignInAsked.current || !comicsHost.active || publicComicRoute) return;
    const path = window.location.pathname.replace(/\/+$/, '');
    if (path === '/auth/callback' || path.startsWith('/share/')) return;
    appSignInAsked.current = true;
    if (signedOutInApp()) {
      // Signed out on purpose in this web view: its own sign-in page, never the app's account behind the person's back.
      setViewNow((view) => (view === 'home' ? 'auth' : view));
      return;
    }
    setAppSignIn('asking');
    void loadAppBridge()
      .then((bridge) => bridge.signInFromApp())
      .catch(() => 'failed' as const)
      .then((result) => {
        if (result === 'navigating') return;
        setAppSignIn('idle');
        // In the app a signed-out Studio is the sign-in page, never the marketing landing.
        setViewNow((view) => (view === 'home' ? 'auth' : view));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user, comicsHost.active]);
  const [activeProjectId, setActiveProjectIdNow] = useState<string | null>(boot.studioId ?? null);
  const setActiveProjectId = useCallback((id: string | null) => withView(() => setActiveProjectIdNow(id)), [withView]);
  const [publicProject, setPublicProjectNow] = useState<Project | null>(null);
  const setPublicProject = useCallback((project: Project | null) => withView(() => setPublicProjectNow(project)), [withView]);
  const [viewedProfile, setViewedProfileNow] = useState<string | null>(null); // username
  const setViewedProfile = useCallback((username: string | null) => withView(() => setViewedProfileNow(username)), [withView]);
  // The comic being opened: its card says so while My comics stays on screen.
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [systemError, setSystemError] = useState<string | null>(null);
  const [pendingReaderTarget, setPendingReaderTarget] = useState<PendingReaderTarget | null>(null);
  // A shared reader link opened cold (?view=read&id=…): held until the reader deep-link effect below has read it,
  // so the URL-sync effect cannot rewrite it to '/' first (which sent every cold shared link to the home page).
  const readerDeepLinkRef = useRef<string | null>(
    typeof window === 'undefined' || isPublicComicPath(window.location.pathname) ? null : readerDeepLinkId(window.location.search)
  );
  // Held from the first render when the page loaded on a workspace link (bootStudioTarget), so nothing rewrites it.
  const [pendingStudioTarget, setPendingStudioTarget] = useState<PendingStudioTarget | null>(bootStudioTarget);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const hasWarnedDobProfileCheckRef = useRef(false);

  const handleBackToHome = () => {
    if (currentView === 'home' && !pendingView) return window.scrollTo(0, 0); // already there: no second entry
    setLibraryPicks({});
    rememberOriginalLook();
    setNewComicRequested(false);
    setCurrentView('home');
    setActiveProjectId(null);
    clearReaderUrlParams();
  };

  // Single entry point for opening Settings on a specific tab. Writes the tab into the
  // continuity layers FIRST so an explicit intent ("open Security") always beats the
  // remembered last-visited tab when AccountSettings mounts.
  // A request made inside Settings keeps the Back it had: the view and resume point it was opened from, or null when
  // it was reached by its address (accountNav settingsBackTarget), so Back never leads to Settings itself.
  const openSettings = (tab?: SettingsTab, returnTo: AppView | null = currentView, resume: AccountResume | null = null) => {
    const fromInside = returnTo === 'settings';
    setSettingsResume(fromInside ? settingsResume : resume);
    if (tab) {
      setSettingsTab(tab);
      setSettingsTabRequestId((n) => n + 1);
      persistUiState('settings.tab', 'tab', tab);
      if (tab !== 'security') setOpenSecurityPasswordReset(false);
    }
    setSettingsReturnView(fromInside ? settingsReturnView : returnTo);
    // Opened from the view on screen: Settings gets an entry of its own (the URL sync), so system Back returns to that
    // view as Settings' Back does, and Settings' Back goes back over it.
    if (!fromInside && returnTo !== null && returnTo === currentView) navRef.current.pushFor = 'settings';
    setCurrentView('settings');
  };

  // The FAQ lives on the main site's home page. From the comics host it is opened through the front page's
  // escape hatch (?home=1): the bare front page sends visitors without the member hint back to Comic Studio
  // (services/productHost.ts frontPageToComicsUrl), so they would never reach the FAQ.
  const handleOpenFaq = () => {
    if (comicsHost.active) {
      window.location.assign(mainFrontPageUrl('#home-faq'));
      return;
    }
    handleBackToHome();
    window.setTimeout(() => {
      document.getElementById('home-faq')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 180);
  };

  const navigateToReader = async (id: string, originView: AppView = currentView) => {
    // Comics are free to read for everyone — no login required. Owners load their
    // local copy; everyone else loads the public copy (private comics stay private).
    setReturnView(originView);

    const local = projects.find((project) => project.id === id);
    if (local && isStudioV4Project(local)) {
      // v4 comics read in the v4 reader (ComicReader delegates on studioVersion). It loads
      // the doc + signed URLs from /api/comic/public/:id, which also serves the signed-in
      // owner's unpublished comic — so no classic asset hydration here.
      setPublicProject(null);
      setActiveProjectId(id);
      setCurrentView('reader');
      setReaderUrlParams(id);
      return;
    }
    const asked = ++moves.current;
    if (local) {
      setIsHydratingProject(true);
      void resolveProjectOpen(() => hydrateProjectAssets(id), () => local)
        .then((opened) => {
          // The comic's full state did not load: stay where the reader was asked for (the hook has said
          // "Couldn't load this comic. Try again."), never a reader on the library card.
          if (opened.outcome === 'stayed') return;
          if (moves.current !== asked) return;
          setPublicProject(null);
          setActiveProjectId(id);
          setCurrentView('reader');
          setIsHydratingProject(false); // before the address says so, or it reads as a reader's link still loading
          setReaderUrlParams(id);
        })
        .finally(() => setIsHydratingProject(false));
      return;
    }

    setIsHydratingProject(true);
    try {
      const project = await getPublicProject(id);
      if (moves.current !== asked) return;
      if (!project) {
        setSystemError('Comic not found or private.');
        setCurrentView('gallery');
        return;
      }

      setPublicProject(project);
      setActiveProjectId(project.id);
      setCurrentView('reader');
      setIsHydratingProject(false); // as above
      setReaderUrlParams(project.id);
      await incrementViewCount(project.id).catch(() => null);
    } catch (e) {
      console.error(e);
      setSystemError('Failed to load comic.');
    } finally {
      setIsHydratingProject(false);
    }
  };

  useEffect(() => {

    // Check for share URL: /share/:token
    const path = window.location.pathname;
    const shareMatch = path.match(/^\/share\/([^/]+)$/);
    if (shareMatch && shareMatch[1]) {
      setShareToken(shareMatch[1]);
      setViewNow('shared');
    } else if (path === '/models') {
      // Public, shareable model catalog — reachable logged-out (no auth gate on 'models').
      setViewNow('models');
    } else if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('view') === 'fontlab') {
      setViewNow('fontlab');
    }
  }, []);

  // Restore the active view from the URL (?view=) on load, so refreshing keeps you on the same
  // section instead of bouncing to the home page. Declared BEFORE the sync effect below so it
  // reads the param before the sync effect can rewrite it. Path/param-managed routes are skipped.
  useEffect(() => {
    if (!pathRestoresView(window.location.pathname)) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('view') === 'read') return; // reader deep-link handled separately
    if (params.get('view') === 'fontlab') return; // dev-only route, handled above
    const v = params.get('view');
    const studioTarget = resolveStudioDeepLink(params);
    if (studioTarget) {
      if (studioTarget.source === 'board') {
        const normalized = normalizeStudioDeepLinkUrl(new URL(window.location.href), studioTarget);
        window.history.replaceState({}, '', normalized);
      }
      // Usually already held from the first render (bootStudioTarget): kept as it is, so nothing runs again for it.
      setPendingStudioTarget((held) =>
        held && held.id === studioTarget.id && held.view === studioTarget.view && held.source === studioTarget.source
          ? held
          : { id: studioTarget.id, view: studioTarget.view, source: studioTarget.source });
      return;
    }
    if (v && RESTORABLE_VIEWS.has(v as AppView)) {
      setViewNow(v as AppView);
      // Deep continuity: ?view=settings&tab=admin restores the exact settings tab too,
      // so a reload (or Chrome discarding the background tab) doesn't bounce the user
      // back to the first tab. AccountSettings keeps ?tab= in sync from then on.
      if (v === 'settings') {
        const tab = params.get('tab');
        if (isSettingsTab(tab)) setSettingsTab(tab);
      }
    }
  }, []);

  // Keep the URL's ?view= in sync with the active view so a refresh restores it. Views that manage
  // their own URL (reader/shared/auth-callback/models) are left untouched. It is App's one writer of its own entries
  // (services/appHistory.ts): opening a comic adds an entry for it, so system Back (Android Back, an iOS edge swipe)
  // returns to My comics; leaving it for My comics goes back over that entry; a navigation App asked to push
  // (handleNavigate) adds one; anything else rewrites the current entry. The entries of sheets that just closed are
  // popped first, in the same traversal, and the address is written once it lands.
  const navRef = useRef<AppNav>({ prev: null, traversal: null, fromHistory: null, pushFor: null });
  const syncUrlRef = useRef<(force?: boolean) => void>(() => undefined);
  // The back stack's mark as the view changes, before the new view's sheets open (their effects run after this
  // layout effect): the sheets opened before it belong to the view being left, even while a lazy view keeps it on
  // screen a moment longer, and go with App's traversal.
  const layerMarkRef = useRef(0);
  useLayoutEffect(() => {
    layerMarkRef.current = layerMark();
  }, [currentView, activeProjectId]);
  syncUrlRef.current = (force = false) => {
    // The address follows the screen: nothing is written while the next view is on its way (this runs again then).
    if (pendingView) return;
    if (!appHistory) {
      // (A chunk that failed to load is asked for again by the next step, never in a loop.)
      void loadAppHistory().then(() => appHistory && syncUrlRef.current(force));
      return;
    }
    appHistory.syncAppHistory(navRef.current, {
      view: currentView,
      projectId: activeProjectId,
      profile: viewedProfile,
      pending: pendingStudioTarget,
      // An older comic's full state is loading (handleOpenProject): its workspace's address is written once it shows.
      opening: isHydratingProject,
      signup: authInitialMode === 'signup',
      reset: authInitialMode === 'forgot',
      readerLinkWaiting: !!readerDeepLinkRef.current,
      layerMark: layerMarkRef.current,
      again: (again) => syncUrlRef.current(again)
    }, force);
    // Inside a v2 app: the app's Back affordance follows the route (nav.state, sent only when it changed).
    appBridgeRef.current?.notifyStudioNav();
  };
  useEffect(() => {
    syncUrlRef.current();
  }, [currentView, pendingView, activeProjectId, viewedProfile, pendingStudioTarget, isHydratingProject, authInitialMode]);

  useEffect(() => {
    // Never from an email address (anyone can sign up with any address): only the server's
    // admin flag; the server also requireAdmin's /api/system/diagnostics.
    if (!user || !diagnosticsAdmin) {
      setSystemDiagnostics(null);
      return;
    }

    // Asked for by an admin only, so its module is not part of everybody's first load.
    import('./services/geminiService')
      .then((m) => m.checkSystemDiagnostics())
      .then((res) => {
        setSystemDiagnostics(res);
        if (res.status === 'error') {
          console.warn('System diagnostics returned non-ok status:', res.message || 'Unknown diagnostics error');
        }
      })
      .catch((err) => {
        console.error('System diagnostics check failed:', err);
        setSystemDiagnostics({
          status: 'error',
          geminiKeyPresent: false,
          pixazoKeyPresent: false,
          message: err?.message || 'Unable to load system diagnostics'
        });
      });
  }, [user?.id, diagnosticsAdmin]);

  // Sign-in links (/auth/callback, or the Site URL fallback '/'): a link this browser asked for
  // completes at once; any other link asks "Finish signing in?" first (hooks/useAuthLinkCallback).
  // The hook reads links on those two paths only, so a share link (/c/<slug>) carrying
  // auth-looking params — pasted, tracked or crafted — stays the comic, never an auth screen.
  const authLink = useAuthLinkCallback({
    onOpen: () => setViewNow('auth-callback'),
    // "Not now": the link is dropped and whoever was signed in stays signed in.
    onDecline: () => setCurrentView(user ? 'dashboard' : 'home'),
  });

  useEffect(() => {
    const userId = user?.id;
    if (!userId) {
      setNeedsDobCompletion(false);
      hasWarnedDobProfileCheckRef.current = false;
      return;
    }

    let active = true;
    const checkDob = async () => {
      try {
        const profile = await getPrivateProfile(userId);
        if (!active) return;
        setNeedsDobCompletion(!profile?.dob);
      } catch (err) {
        if (!active) return;
        // Transient fetch failure ≠ missing DOB. Treating errors as "incomplete" used to
        // yank users out of whatever they were doing into Settings → Profile every time
        // the profile endpoint hiccuped (e.g. right after a token refresh on tab focus).
        if (!hasWarnedDobProfileCheckRef.current) {
          hasWarnedDobProfileCheckRef.current = true;
          console.warn('Failed to check DOB completion status', err);
        }
      }
    };

    void checkDob();
    return () => {
      active = false;
    };
  }, [user?.id]);

  // Open a shared link (?view=read&id=…) straight into the reader: no login required. Only the link the page arrived on:
  // later the address can still be a reader's for a moment after the person has left it (its sheets' entries are popped
  // first), and Back onto a reader's entry has its own way in (services/appHistory.ts followPopState).
  useEffect(() => {
    if (authLoading) return;
    const id = readerDeepLinkRef.current;
    readerDeepLinkRef.current = null;
    if (!id || publicComicRoute) return; // /c/<slug> is its own reader; ?view=read on it means nothing
    if (readerDeepLinkId(window.location.search) !== id) return;
    void navigateToReader(id, 'home');
  }, [authLoading]);

  // Ensure public reader fallback still hydrates if needed.
  useEffect(() => {
    if (authLoading) return;
    if (currentView !== 'reader' || !activeProjectId) return;

    const localProject = projects.find((project) => project.id === activeProjectId);
    if (localProject) {
      if (publicProject) setPublicProject(null);
      return;
    }

    if (publicProject?.id === activeProjectId) return;

    const loadPublic = async () => {
      setIsHydratingProject(true);
      try {
        const project = await getPublicProject(activeProjectId);
        if (project) {
          setPublicProject(project);
        } else {
          setSystemError('Comic not found or private.');
          setCurrentView('gallery');
        }
      } catch (e) {
        console.error(e);
        setSystemError('Failed to load comic.');
      } finally {
        setIsHydratingProject(false);
      }
    };

    void loadPublic();
  }, [currentView, activeProjectId, projects, authLoading, publicProject]);

  // Resume pending reader target right after successful login.
  useEffect(() => {
    if (authLoading) return;
    if (!user || currentView !== 'auth' || !pendingReaderTarget) return;

    const target = pendingReaderTarget;
    setPendingReaderTarget(null);
    void navigateToReader(target.id, target.returnView);
  }, [user, currentView, pendingReaderTarget, authLoading]);

  // Default auth redirect when no pending comic intent exists.
  useEffect(() => {
    if (!user || currentView !== 'auth' || pendingReaderTarget || isHydratingProject) return;
    setViewNow('dashboard');
  }, [user, currentView, pendingReaderTarget, isHydratingProject]);

  // Reading is free for everyone — a logged-out reader session is allowed to stay open.
  // Login is only required for creating/saving and for social actions (like, comment, share).

  const handleAuthCallbackContinue = () => {
    if (authLink.status === 'error') {
      setCurrentView('auth');
      authLink.reset();
      return;
    }

    if (authLink.flow === 'recovery') {
      setOpenSecurityPasswordReset(true);
      openSettings('security', 'home');
      authLink.reset();
      return;
    }

    if (pendingReaderTarget) {
      const target = pendingReaderTarget;
      setPendingReaderTarget(null);
      void navigateToReader(target.id, target.returnView);
    } else {
      setCurrentView('dashboard');
    }

    authLink.reset();
  };

  const handleNavigate = (view: string, id?: string) => {
    setNewComicRequested(false);
    if (view === 'reader' && id) {
      void navigateToReader(id, currentView);
      return;
    }

    if (view === 'profile' && id) {
      // One entry for the profile, written by the URL sync with its username (so Back and Forward onto it show it
      // again); a reader's ?view=read&id= goes with it. Back returns to the view it was opened from.
      if (currentView === 'profile' && viewedProfile === id) return;
      navRef.current.pushFor = 'profile';
      setViewedProfile(id);
      setCurrentView('profile');
      return;
    }

    if (view === 'settings') {
      // Settings' own entry carries its address (the URL sync, openSettings): no second entry to clear a reader's params.
      openSettings(isSettingsTab(id) ? id : undefined);
      return;
    }

    if (view === 'comicstudio' && id) {
      // The comic's own entry carries its address (the URL sync): no second entry to clear a reader's params.
      openComicStudio(id);
      return;
    }

    if (view === 'home') {
      handleBackToHome();
      return;
    }

    if (
      view === 'dashboard' ||
      view === 'images' ||
      view === 'auth' ||
      view === 'learn' ||
      view === 'gallery' ||
      view === 'models' ||
      view === 'chat' ||
      view === 'privacy' ||
      view === 'terms'
    ) {
      // Already there: no duplicate entry. My comics asked for from its own New comic form is the list again.
      if (view === currentView && !pendingView && (view !== 'models' || window.location.pathname === '/models')) {
        if (view === 'dashboard' && newComicForm) setMyComicsVisit((n) => n + 1);
        return;
      }
      if (view === 'models') {
        // The public catalog has a real, shareable URL of its own (its view manages it): one entry, reader params cleared.
        setCurrentView('models');
        try {
          const url = new URL(window.location.href);
          url.pathname = '/models';
          url.searchParams.delete('view');
          url.searchParams.delete('id');
          window.history.pushState({}, '', url);
        } catch { /* history unavailable; navigation still works via state */ }
        return;
      }
      // One new entry for the view, written by the URL sync once it shows (with a reader's ?view=read&id= gone, and the
      // entries of sheets that closed on the way popped first). It used to push twice (clearReaderUrlParams + pushState).
      navRef.current.pushFor = view;
      setCurrentView(view as AppView);
    }
  };

  const handleBrowseComicsLibrary = () => {
    // The header's Library destination closes a bundled sample too, even when the app view is unchanged.
    const url = new URL(window.location.href);
    if (url.searchParams.has('sample')) {
      url.searchParams.delete('sample');
      url.searchParams.set('view', 'gallery');
      window.history.pushState({}, '', url);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
    if (currentView !== 'gallery') handleNavigate('gallery');
  };

  const handleStartCreating = () => {
    // Route through the existing auth/product gate. Opening the form does not create a project.
    setLibraryPicks({});
    rememberOriginalLook();
    handleNavigate('dashboard');
    setNewComicRequested(true);
  };

  const goToAuth = (mode: 'signin' | 'signup' = 'signin') => {
    setAuthInitialMode(mode);
    setAuthRequest((n) => n + 1);
    handleNavigate('auth');
  };

  // dr-chatlink: Chat's comic cards. "Open in Comic Studio" fills in New comic for this account (sessionStorage, never the
  // URL) and opens it, as the comic workspace on either host; "Open" opens the person's own comic. Nothing is created,
  // spent, published or shared here: the comic is made only when they send it from New comic.
  const [chatIdeaPick, setChatIdeaPick] = useState(false);
  // The chat idea makes the dashboard the comic workspace only for that New comic trip (as a Library pick does).
  useEffect(() => {
    if (chatIdeaPick && currentView !== 'dashboard' && currentView !== 'chat') setChatIdeaPick(false);
  }, [chatIdeaPick, currentView]);
  useChatComicRequests((request) => {
    if (!user) return false;
    if (request.kind === 'idea') {
      if (!seedComicIdeaDraft(user.id, { name: request.name, idea: request.idea })) return false;
      setChatIdeaPick(true);
      handleStartCreating();
      return true;
    }
    if (!projects.some((p) => p.id === request.id)) return false;
    openComicStudio(request.id);
    return true;
  });

  // A Studio path, once someone is signed in (held in this tab while signed out, with a Library pick, which
  // rememberOriginalLook keeps). New comic opens with the path's words and chips in it (never sent: Make my comic is the
  // person's tap); a comic's step held over the sign-in opens when that comic does. Only a path not yet used is
  // held: a sign-out after it was applied holds nothing and clears this tab's hold, so a shared device's next account
  // (a new page after Google's redirect, or this one) never gets the last person's idea, look or step.
  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      if (studioPathApplied.current) {
        // A sign-out (someone was signed in on this page): the path's words and a Library pick go with them.
        forgetHeldStudioPath();
        rememberOriginalLook();
        setLibraryPicks({});
        setNewComicIdea(undefined);
        return;
      }
      holdStudioPath(studioPath);
      if (libraryPick) rememberOriginalLook(libraryPick.slug, libraryPick.kind);
      return;
    }
    if (studioPathApplied.current) return;
    studioPathApplied.current = true;
    const accountId = user.id;
    const held = takeHeldStudioPath();
    const seed = studioPath.newComic ?? held.newComic;
    const params = new URLSearchParams(window.location.search);
    const heldTask = !studioPath.task && held.task && params.get('id') === held.task.id && !params.has('task') ? held.task : null;
    if (heldTask) {
      void import('./components/comicstudio/home/workspaceTaskTarget')
        .then(({ requestTaskTarget }) => {
          if (accountRef.current === accountId) requestTaskTarget(accountId, heldTask.id, heldTask.task as never);
        })
        .catch(() => undefined);
    }
    if (!seed) return;
    void import('./services/studioPathSeed')
      .then(({ newComicIdea }) => newComicIdea(seed))
      .then((idea) => {
        if (!idea || accountRef.current !== accountId) return;
        // The comic workspace for this New comic trip (as Chat's Make this a comic and a Library pick do).
        setChatIdeaPick(true);
        handleNavigate('dashboard');
        setNewComicIdea(idea);
        setNewComicRequested(true);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user?.id]);

  const handleStartChatWithModel = (model: { id: string; name: string; source: 'openrouter' | 'nvidia' }) => {
    setPendingChatModel(model);
    clearReaderUrlParams();
    setCurrentView('chat');
  };

  // Comic Studio v4 is a full-bleed workspace keyed by project id. It loads (and owns)
  // its document through /api/comic, so nothing is hydrated client-side first; the server
  // enforces ownership and the studio shows a friendly not-found when the id isn't ours.
  const openComicStudio = (id: string) => {
    setOpeningId(id);
    setPublicProject(null);
    setActiveProjectId(id);
    setCurrentView('comicstudio');
  };

  // Leaving the studio: back to the dashboard with a fresh project list, so the card shows
  // the title, cover thumbnail and page progress the server mirrored while the user worked.
  // (A system Back leaves for the view of the entry it landed on: leaveStudioTo.)
  const leaveStudioTo = (view: AppView) => {
    setActiveProjectId(null);
    setCurrentView(view);
    void reloadProjects();
  };
  // Inside a v2 app, the studio's own Back at its root closes the app's workspace instead (`nav.leave`, appBridge
  // leaveStudio); anything else, or an app that cannot, leaves for My comics as before (in the tap, outside the app).
  const leaveComicStudio = () => {
    const bridge = appBridgeRef.current;
    if (bridge) bridge.leaveStudio(() => leaveStudioTo('dashboard'));
    else leaveStudioTo('dashboard');
  };

  // System Back and Forward (Android Back, an iOS edge swipe, the browser's buttons): App follows the entry the browser
  // landed on (services/appHistory.ts entryRoute). A sheet's entry keeps the studio's address, so Back over a sheet
  // changes nothing here (the back stack closes the sheet); an entry that no longer says this comic leaves the studio
  // for its view (a reader's entry reopens that comic in the reader; the catalog's /models and a chat share's path show
  // their view); a comic's entry opens it through the deep-link path (sign-in, a missing comic, a classic project).
  // App's own traversals land here too: their write runs instead, a tick later (after the back stack has read the entry
  // it landed on).
  const popStateRef = useRef<() => void>(() => undefined);
  popStateRef.current = () => {
    if (!appHistory) {
      void loadAppHistory().then(() => appHistory && popStateRef.current());
      return;
    }
    appHistory.followPopState(navRef.current, {
      view: currentView,
      projectId: activeProjectId,
      profile: viewedProfile,
      restorable: RESTORABLE_VIEWS,
      openWorkspace: (target) => setPendingStudioTarget({ id: target.id, view: target.view, source: target.source }),
      // A reader's entry (?view=read&id=…): that comic in the reader again, closing to where the reader was opened from.
      openReader: (id) => {
        if (currentView === 'comicstudio') void reloadProjects();
        void navigateToReader(id, returnView);
      },
      // A profile's entry (its username rides in the entry's state): that profile again.
      openProfile: (username) => {
        setViewedProfile(username);
        if (currentView === 'comicstudio') leaveStudioTo('profile');
        else setCurrentView('profile');
      },
      showView: (next, tab) => {
        const view = next as AppView;
        if (view === 'settings' && isSettingsTab(tab)) setSettingsTab(tab);
        // ('shared': a /share/<token> entry is the link this page loaded with, whose token App already holds.)
        if (currentView === 'comicstudio') leaveStudioTo(view);
        else setCurrentView(view);
      }
    });
  };
  useEffect(() => {
    const onPopState = () => popStateRef.current();
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // New comics start in the conversational studio. The server creates the projects row +
  // the comic_docs row in one call; failures reject with a user-safe message the dashboard
  // shows inline (offline, expired session, studio storage unavailable…).
  const handleCreateProject = async (name: string, mode: NewComicMode = 'studio', initialIdea?: string, directorCreationId?: string, start?: 'handmade' | 'simple', drawings?: readonly PreparedImage[], fixed?: number): Promise<void> => {
    if (mode === 'studio') {
      const accountId = user?.id;
      // The Comic Studio API and document normalization are needed only after explicit creation.
      const { createStudioProject, loadStudioProject, uploadStudioRef } = await import('./components/comicstudio/studioApi');
      const draftStart = directorCreationId ? await import('./components/comicstudio/live/startDirectorDraft') : null;
      if (!accountId || accountRef.current !== accountId) return;
      // The Full form's drawings (STY-2, style-from-drawings.md § New comic): they go to the new comic's Style and lead
      // its look (the server keeps `styleLead` only where caps.styleSamples is on, as the form showed the tray).
      const styleDrawings = start === undefined && drawings?.length ? drawings : undefined;
      // "Start a comic like this" (STY-5): the new comic starts with that Studio Original's real look, free, while the idea
      // still holds the look's Art direction line, from the Full form or Make my comic alike (a handmade book, or Make my
      // comic with drawings of their own, has its own look).
      const styleSource = createStyleSource(libraryPicks.lookSlug, initialIdea, start, drawings?.length ?? 0);
      const { projectId, doc: created, look } = await createStudioProject({
        title: name.trim() || undefined,
        ...(directorCreationId && initialIdea ? { directorIdea: initialIdea.trim(), creationId: directorCreationId } : {}),
        ...(start === 'handmade' ? { start } : {}),
        ...(styleDrawings ? { styleLead: true as const } : {}),
        ...(styleSource ? { styleSource } : {})
      }, accountId);
      if (accountRef.current !== accountId) return;
      // The comic exists either way; a look that could not come along says why, once.
      if (look && look.ok === false) toast({ title: look.words });
      let doc = created;
      if (styleDrawings) {
        // Uploaded before the studio opens (two at a time, nothing spent); one that cannot come along is left out, and
        // the Style tab shows the ones that came. Draft it for me then starts on the comic as it is now (the read first);
        // Work step by step opens on the Style tab.
        const [{ bringDrawingsToStyle }, { requestTaskTarget }] = await Promise.all([
          import('./components/comicstudio/start/uploadDrawings'),
          import('./components/comicstudio/home/workspaceTaskTarget')
        ]);
        const next = await bringDrawingsToStyle(projectId, created, styleDrawings, !!draftStart, {
          upload: uploadStudioRef,
          load: (id) => loadStudioProject(id),
          openOnStyle: () => requestTaskTarget(accountId, projectId, 'style'),
          live: () => accountRef.current === accountId
        });
        if (!next) return;
        doc = next;
      }
      if (draftStart && doc.directorDraft) {
        setFirstIdea(null);
        // Resume opens an already-running or completed plan without starting a second job.
        draftStart.startDirectorDraft(accountId, doc);
      } else if (start === 'simple' && initialIdea?.trim()) {
        // Make my comic (KID-4): the ready drawings go to the new comic's inbox first, then the comic opens and its
        // first message (the words and the drawings, marked a Simple start) goes out on its own. A drawing that cannot
        // come along is left out and said once in the studio.
        const { uploadDrawingsToInbox } = await import('./components/comicstudio/start/uploadDrawings');
        const sent = drawings?.length ? await uploadDrawingsToInbox(projectId, drawings, uploadStudioRef) : { inboxPaths: [], dropped: 0 };
        if (accountRef.current !== accountId) return;
        // Typing help's count (KID-5) goes with the words it was about, as the first message's hint.fixed.
        const fixes = typeof fixed === 'number' && fixed > 0 ? Math.floor(fixed) : 0;
        setFirstIdea({ accountId, projectId, id: projectId, text: initialIdea, send: { start: 'simple', ...(sent.inboxPaths.length ? { inboxPaths: sent.inboxPaths } : {}), ...(sent.dropped ? { dropped: sent.dropped } : {}), ...(fixes ? { fixed: fixes } : {}) } });
      } else {
        // An idea typed for a new comic goes out once on its own, whichever way it was started.
        setFirstIdea(initialIdea?.trim() ? { accountId, projectId, id: projectId, text: initialIdea, send: {} } : null);
      }
      openComicStudio(projectId);
      // The server created the listing row; pick it up in the background so every way
      // back to the dashboard lists the new comic.
      void reloadProjects();
      return;
    }
    const pipelineMode = mode === 'pagestudio' ? 'pagestudio' : 'classic';
    const newProject = createProject(name.trim() || 'Untitled comic');
    updateProject(newProject.id, (prev) => ({
      state: { ...prev.state, pipelineMode }
    }));
    setActiveProjectId(newProject.id);
    setCurrentView(pipelineMode === 'pagestudio' ? 'pagestudio' : 'editor');
  };

  // Classic editor banner → "Open this story in the new studio": the banner already
  // created the imported v4 project; open it (and list it, as for a new comic).
  const handleOpenInNewStudio = (newProjectId: string) => {
    openComicStudio(newProjectId);
    void reloadProjects();
  };

  const handleOpenProject = (id: string, expectedPipelineMode?: 'classic' | 'pagestudio') => {
    // v4 studio comics skip the classic asset hydration entirely (their assets are signed
    // by the studio itself) and always open the studio, whatever pipeline was requested.
    if (isStudioV4Project(projects.find((project) => project.id === id))) {
      openComicStudio(id);
      return;
    }
    setIsHydratingProject(true);
    setOpeningId(id);
    const asked = ++moves.current;
    // Stored projects may carry legacy pipeline modes (e.g. the retired 'comicforge'
    // engine) — resolveProjectView coerces anything unknown to the classic editor so old
    // projects still open.
    const routeTo = (project: Project | undefined) => {
      const view = resolveProjectView(project, expectedPipelineMode);
      if (view === 'comicstudio') openComicStudio(id);
      else setCurrentView(view);
    };
    void resolveProjectOpen(() => hydrateProjectAssets(id), () => projects.find((candidate) => candidate.id === id))
      .then((opened) => {
        // The comic's full state did not load (EGRESS-DB E1: the library holds only its card). Stay on the library:
        // the hook has said "Couldn't load this comic. Try again.", and a workspace on a card would show a comic
        // with pieces missing and refuse every change. Opening it again retries.
        if (opened.outcome === 'stayed') return;
        // The person went somewhere else while it loaded: they are not pulled back.
        if (moves.current !== asked) return;
        if (opened.outcome === 'opened' && activeProjectId && !projects.find((project) => project.id === activeProjectId)) {
          setPublicProject(null);
        }
        setActiveProjectId(id);
        // Route off the freshly hydrated project (not the stale render-time snapshot), so a migrated/updated
        // pipelineMode opens the correct workspace. When only the image signing failed, the comic is whole and
        // still opens, best-effort, from the copy in memory.
        routeTo(opened.project);
      })
      .finally(() => setIsHydratingProject(false));
  };

  useEffect(() => {
    // A share link never turns into a studio deep link (or a sign-in page for one).
    if (publicComicRoute) return;
    // App's own traversal is landing (leaving or switching a comic): the address bar still shows the comic it is
    // leaving, which must not be read as a link to open it again.
    if (navRef.current.traversal) return;
    let target = pendingStudioTarget;
    if (!target) {
      const params = new URLSearchParams(window.location.search);
      const studioTarget = resolveStudioDeepLink(params);
      if (studioTarget) {
        target = { id: studioTarget.id, view: studioTarget.view, source: studioTarget.source };
        if (studioTarget.source === 'board') {
          const normalized = normalizeStudioDeepLinkUrl(new URL(window.location.href), studioTarget);
          window.history.replaceState({}, '', normalized);
        }
        setPendingStudioTarget(target);
      }
    }
    if (!target) return;
    if (authLoading) return;

    if (!user) {
      if (currentView !== 'auth') setViewNow('auth');
      return;
    }

    if (currentView === target.view && activeProjectId === target.id) {
      setPendingStudioTarget(null);
      return;
    }

    // A studio link opens by its id at once: the comic loads itself, and a classic comic behind such a link goes to its
    // own editor when the list names it (the workspace guard below).
    if (target.view === 'comicstudio' && !projectsLoaded) {
      setPendingStudioTarget(null);
      openComicStudio(target.id);
      return;
    }
    if (!projectsLoaded) return;

    setPendingStudioTarget(null);
    const route = routeStudioDeepLink(projects, target);
    if (route.kind === 'missing') {
      setSystemError('Comic project not found for this editor link.');
      return;
    }
    if (route.kind === 'comicstudio') {
      openComicStudio(route.id);
      return;
    }
    handleOpenProject(route.project.id, route.pipelineMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingStudioTarget, authLoading, user?.id, projectsLoaded, projects, currentView, activeProjectId]);

  // Workspace guards. 'comicstudio' needs a project id (nothing to show without one), and a
  // v4 comic must never sit in the classic editor/Page Studio: they would render an empty
  // wizard over it and their autosave would rewrite the server-mirrored listing state.
  useEffect(() => {
    if (currentView === 'comicstudio' && !activeProjectId) {
      setViewNow(user ? 'dashboard' : 'home');
      return;
    }
    if (currentView === 'comicstudio' && activeProjectId) {
      // A classic comic behind a studio link: its own editor, from My comics (where it stays if it cannot open).
      const listed = projects.find((project) => project.id === activeProjectId);
      if (listed && !isStudioV4Project(listed)) {
        setActiveProjectId(null);
        setCurrentView('dashboard');
        handleOpenProject(listed.id);
      }
      return;
    }
    if ((currentView === 'editor' || currentView === 'pagestudio') && activeProjectId) {
      if (isStudioV4Project(projects.find((project) => project.id === activeProjectId))) setCurrentView('comicstudio');
    }
  }, [currentView, activeProjectId, projects, user]);

  // The tab names the view on screen (services/pageTitle.ts): a signed-out visit to a protected view reads as the
  // sign-in page it shows. An open comic and the comic readers name the tab themselves (viewTitle is null there).
  // Not before auth resolves: until then the page's own head (the edge's on the comics host) is the title.
  const titleView: AppView = !user && PROTECTED_VIEWS.has(currentView) ? 'auth' : currentView;
  // Product gate (product_access): confined accounts only reach their active studios.
  // Catches every entry path (nav clicks, URL ?view= restore, internal setCurrentView).
  // null access = unrestricted or still loading → always allow; admins are never gated.
  const gatedProductLabel = (() => {
    if (!user || isAdmin || !allowedProducts) return null;
    if (!(titleView in VIEW_PRODUCT)) return null;
    const product = VIEW_PRODUCT[titleView];
    if (!product || allowedProducts.has(product)) return null;
    return PRODUCT_LABELS[product];
  })();
  // My comics on the comics workspace shows its New comic form (ProjectDashboard reports it).
  const [newComicForm, setNewComicForm] = useState(false);
  const [myComicsVisit, setMyComicsVisit] = useState(0);
  const [imagesHeld, setImagesHeld] = useState(false);
  const titleProject = activeProjectId
    ? projects.find((project) => project.id === activeProjectId) ?? (publicProject?.id === activeProjectId ? publicProject : undefined)
    : undefined;
  const titleContext: ViewTitleContext = {
    comicsHost: comicsHost.active,
    authMode: authInitialMode,
    comicTitle: titleProject?.name ?? null,
    studioReader: titleView === 'reader' && isStudioV4Project(titleProject),
    profileName: viewedProfile,
    newComic: titleView === 'dashboard' && newComicForm,
    gated: Boolean(gatedProductLabel)
  };
  const tabKey = JSON.stringify([titleView, titleContext]);
  const titleRef = useRef({ view: titleView, ctx: titleContext });
  titleRef.current = { view: titleView, ctx: titleContext };
  useEffect(() => {
    if (!authLoading) nameTab(titleRef.current.view, titleRef.current.ctx);
  }, [tabKey, authLoading]);

  const handleReadProject = (id: string) => {
    void navigateToReader(id, currentView);
  };

  const handleCloseReader = () => {
    const fallbackView: AppView = publicProject ? 'gallery' : 'dashboard';
    const nextView = returnView && returnView !== 'reader' ? returnView : fallbackView;
    setCurrentView(nextView);
    setActiveProjectId(null);
    clearReaderUrlParams({ replace: true });
  };

  // Stable identities: AccountSettings keys data-loading effects on these callbacks, so
  // inline arrows here would re-trigger its profile fetch (and a full content blank) on
  // every App re-render.
  const handleDobCompletionStatusChange = useCallback((needsCompletion: boolean) => {
    setNeedsDobCompletion(needsCompletion);
  }, []);
  const handlePasswordResetHandled = useCallback(() => setOpenSecurityPasswordReset(false), []);

  const handleSignedOut = () => {
    forgetPlaces();
    forgetAdminAccess();
    moves.current += 1;
    setActiveProjectIdNow(null);
    setPublicProjectNow(null);
    setViewedProfileNow(null);
    setReturnView('home');
    setSettingsReturnView('home');
    setNeedsDobCompletion(false);
    setOpenSecurityPasswordReset(false);
    authLink.reset();
    setPendingReaderTarget(null);
    setPendingStudioTarget(null);
    // Inside the iOS app the sign-out stays one (the Studio never asks the app to sign it straight back in, on this page
    // or the next) and a signed-out Studio is its sign-in page, not the marketing landing.
    const inApp = inAppWebView();
    if (inApp) noteAppSignOut();
    setViewNow(inApp ? 'auth' : 'home');
    clearReaderUrlParams();
  };

  // The account menu (components/account): every settings link asks here, so Settings opens inside the app with this
  // view as Back's destination (openSettings keeps the Back Settings had when a request comes from inside it).
  useAccountSettingsListener((tab, opts) => openSettings(tab, currentView, opts.resume ?? null));
  // Who the account menu shows (session data only), whether it lists the Admin console (display only: the server
  // enforces every admin route), and the same signed-out handler Settings calls.
  const signedOutRef = useRef(handleSignedOut);
  signedOutRef.current = handleSignedOut;
  const staff = adminAccess.isAdmin || adminAccess.isModerator;
  const account = useMemo<AccountContextValue>(
    () => ({ person: accountPersonOf(user), staff, onSignedOut: () => signedOutRef.current() }),
    [user, staff]
  );

  if (systemError) {
    return <SystemErrorScreen message={systemError} onRetry={() => window.location.reload()} onDismiss={() => setSystemError(null)} />;
  }

  // The share reader paints at once from its boot card; it never waits for auth or key checks
  // (owner detection catches up through identityReady).
  const publicComicActive = currentView === 'publiccomic' && !!publicComicRoute;
  // A reader's link has no screen to keep while its comic loads; everywhere else the screen stays (TopProgress says so).
  const openingReaderLink = currentView === 'home'
    ? !!readerDeepLinkRef.current || pendingView === 'reader' || (isHydratingProject && !!readerDeepLinkId(window.location.search))
    : isHydratingProject && currentView !== 'reader' && !!readerDeepLinkId(window.location.search);
  // This browser has a session: the page it is about to show, in outline, while the session is confirmed. Never anything
  // of the account's before then.
  const bootOutline = ((authLoading && hadSession) || comicsHost.toDashboard) && !openingReaderLink && !comicsHost.leaving
    ? currentView === 'home' ? (comicsHost.active && shouldBootToDashboard(window.location) ? 'dashboard' : null)
      : OUTLINED_AT_BOOT.has(currentView) ? currentView : null
    : null;
  if (bootOutline) return <ViewSkeleton view={bootOutline} framed={comicsHost.active && bootOutline === 'dashboard'} header />;
  if (!publicComicActive && (openingReaderLink || authLoading || comicsHost.leaving || appSignIn === 'asking')) {
    return <AppLoader label={comicsHost.leaving ? 'Opening DreamStream…' : openingReaderLink ? 'Opening project…' : appSignIn === 'asking' ? 'Signing you in…' : 'Loading…'} />;
  }

  // Protection: studio/creation views require an authenticated user. Reading stays open to all.
  // ventures (the Operator Console) only works signed in, so send visitors to sign in first
  // instead of letting them reach a console that fails every call with 401.
  const isProtectedViewStrict = PROTECTED_VIEWS.has(currentView);
  const effectiveView: AppView = !user && isProtectedViewStrict ? 'auth' : currentView;

  const activeProject = activeProjectId ? getProject(activeProjectId) : undefined;
  // The editor is a focused, full-screen workspace with its own
  // back/title bars, so we hide the global site header there (was a 3rd stacked header).
  // The v4 Comic Studio is full-bleed too (its own header with back, title and Read).
  // The comics host's own chrome for this view (components/comicshost/hostRouting.ts, unit-tested there): whether the
  // suite header steps aside, whether App draws ComicsHeader, whether the floating widgets may show.
  const chrome = comicsChromeFor(effectiveView, { active: comicsHost.active, signedIn: !!user });
  const comicsChrome = chrome.owns;
  const comicsDashboard = comicsHost.active && effectiveView === 'dashboard';
  // My comics inside the comic workspace (always on the comics host; on the main site for a Library pick or a chat idea):
  // the frame draws its own header, so the site's steps aside. One header, never two.
  const comicWorkspace = comicsHost.active || !!libraryPick || chatIdeaPick;
  // An account without this studio sees a card in its place, which has no header of its own: the site's stays above it.
  const gateHeader = Boolean(gatedProductLabel) && !chrome.header && !inAppWebView();
  const showSharedHeader = gateHeader || chrome.suiteHeader && !(effectiveView === 'dashboard' && comicWorkspace) && !['reader', 'shared', 'editor', 'pagestudio', 'comicstudio', 'images', 'publiccomic', 'chat'].includes(effectiveView);
  const showSharedLegalLinks = !comicsDashboard && effectiveView !== 'home' && effectiveView !== 'reader' && effectiveView !== 'shared' && effectiveView !== 'pagestudio' && effectiveView !== 'comicstudio' && effectiveView !== 'images' && effectiveView !== 'chat' && effectiveView !== 'publiccomic';
  // Where the floating Universal Assistant appears (services/assistantChrome.ts).
  const assistant = assistantChrome(effectiveView);
  // The comics host's own views (the landing; signed out, sign-in, Privacy, Terms and the Library) carry no floating
  // widgets, as the studio carries none: nothing sits over the art or the sign-in form.
  const showUniversalAssistant = assistant.mounted && chrome.widgets && !comicsDashboard;
  // The New comic form fills its page, and on a phone Make my comic is docked where the two floating buttons sit: both step
  // aside while it is open (an assistant or feedback window already open stays).
  const newComicOpen = effectiveView === 'dashboard' && newComicForm;
  // The quick-finder works app-wide (including the chat view — select an answer to
  // explain it), except on the bare auth/share screens.
  const showQuickFinder = effectiveView !== 'auth-callback' && effectiveView !== 'auth' && effectiveView !== 'shared' && effectiveView !== 'publiccomic';
  // The global "Send feedback" pill (bottom-right). Hidden on the immersive chat
  // surface (it has its own inline feedback) and on the bare auth-callback / shared
  // viewer screens.
  // The v4 Comic Studio keeps its composer docked at the bottom, where the pill would sit on it.
  const showFeedbackWidget = chrome.widgets && !comicsDashboard && !newComicOpen && effectiveView !== 'auth-callback' && effectiveView !== 'shared' && effectiveView !== 'chat' && effectiveView !== 'comicstudio' && effectiveView !== 'images' && effectiveView !== 'publiccomic';
  // Owner detection needs no request: the signed-in user's own listing rows carry their share slug.
  const publicComicIsOwner =
    !!publicComicRoute?.slug &&
    !!user &&
    projects.some((project) => isStudioV4Project(project) && (project.state as unknown as { shareSlug?: unknown })?.shareSlug === publicComicRoute.slug);
  const publicComicIdentityReady = !authLoading && (!user || projectsLoaded);
  // The Comic Studio side panel's destinations, the same inside a comic and around Images (components/comicstudio/panel).
  // The project list is the panel's list once it has loaded; a reload (leaving a comic) keeps the one it had.
  const comicPanelLinks = { projects, projectsLoaded: projectsLoaded || projects.length > 0, projectsFailed: libraryState === 'offline', accountId: user?.id, onOpenStudioWork: openComicStudio,
    onNewComic: handleStartCreating, onImages: () => handleNavigate('images'), onChat: () => handleNavigate('chat'), onLibrary: handleBrowseComicsLibrary,
    onOpenProject: handleOpenProject };

  // Back on a legal page inside the app: to Settings, which opened it, or to where these pages belong when nothing did.
  const leaveLegalPage = () => {
    if (appHistory?.navMetaOf(window.history.state).below) window.history.back();
    else if (user) setCurrentView('dashboard');
    else goToAuth('signin');
  };

  // The studio menu, the same in every studio (components/nav): where you are, and App's way to each place.
  const studioNav: StudioNavValue = {
    current: placeOfView(effectiveView, comicsHost.active),
    signedIn: !!user,
    staff: isAdmin,
    open: (view) => (view === 'gallery' ? handleBrowseComicsLibrary() : handleNavigate(view)),
    goHome: handleBackToHome,
    signIn: () => goToAuth('signin'),
    navigate: handleNavigate
  };

  return (
    <ErrorBoundary>
      <AccountProvider value={account}>
      <StudioNavProvider value={studioNav}>
      <PendingViewContext.Provider value={pendingView}>
      <TopProgress active={pendingView !== null || isHydratingProject} />
      {/* The comics host's own views sit on the skin's paper and own their ink (appRootClass), as the landing does. */}
      <div data-slot="app-root" className={appRootClass(effectiveView, Boolean(gatedProductLabel), comicsChrome || comicsDashboard)}>
        {/* The app's one toast slot: every app toast renders here (portalled to <body>, above the tab bar). */}
        <ToastHost />
        {user && saveIssue && (
          <ErrorState
            variant="inline"
            title={saveIssue.conflict ? `“${saveIssue.name}” changed elsewhere` : `“${saveIssue.name}” has unsaved changes`}
            description={saveIssue.conflict
              ? 'Keep your edits in a private library copy. The other version will stay in the original comic.'
              : 'Keep this tab open. Saving will resume when the connection returns, or you can retry now.'}
            retryLabel={saveIssue.conflict ? 'Save a private copy' : 'Retry saving'}
            onRetry={() => void recoverSave(saveIssue.id)}
          />
        )}
        {/* Alerts (notify NF-4): a chime and a toast when work lands while the person is elsewhere; signed-in only. */}
        <AlertsHost accountId={user?.id ?? null} onOpenComic={handleOpenProject} onOpenChat={() => handleNavigate('chat')} />
        {showSharedHeader && (
          <StaticSiteHeader
            isAuthenticated={!!user}
            currentView={effectiveView}
            gated={Boolean(gatedProductLabel)}
            onGoHome={handleBackToHome}
            onSignIn={() => goToAuth('signin')}
            onRequestAccess={() => goToAuth('signup')}
            onOpenProfile={() => openSettings('profile')}
            onNavigate={handleNavigate}
          />
        )}
        {/* The public Comic Studio journey keeps its header before and after sign-in. The landing renders its own. */}
        {chrome.header && (
          <ComicsHeader
            signedIn={!!user}
            page="other"
            current={chrome.current}
            onGoHome={handleBackToHome}
            onSignIn={() => goToAuth('signin')}
            onRequestAccess={() => goToAuth('signup')}
            onOpenComics={() => handleNavigate('dashboard')}
            onBrowseGallery={handleBrowseComicsLibrary}
            onBack={inAppWebView() && (effectiveView === 'privacy' || effectiveView === 'terms') ? leaveLegalPage : undefined}
          />
        )}

        {gatedProductLabel ? (
          <ProductGateScreen
            productLabel={gatedProductLabel}
            canStream={!!allowedProducts?.has('stream_studio')}
            onGoHome={handleBackToHome}
          />
        ) : (
        <Suspense fallback={<ViewSkeleton key={effectiveView} view={effectiveView} framed={comicsDashboard} />}>
          {/* The tab's name, once the view on screen has committed (keyed: every view change). */}
          <ViewTitle key={titleView} view={titleView} ctx={titleContext} tabKey={tabKey} />
          <ViewBoundary
            resetKeys={[effectiveView, activeProjectId, user?.id]}
            workIsSaved={!saveIssue}
            back={effectiveView === 'home' ? undefined : user && effectiveView !== 'dashboard'
              ? { label: 'Back to My comics', onClick: () => setCurrentView('dashboard') }
              : { label: 'Back to home', onClick: handleBackToHome }}
          >
          {/* Views */}
          {effectiveView === 'home' && (comicsHost.active ? (
            <ComicsLanding
              key={user?.id ?? 'guest'}
              tourAccountId={user?.id}
              signedIn={!!user}
              onSignIn={() => goToAuth('signin')}
              onRequestAccess={() => goToAuth('signup')}
              onOpenComics={() => handleNavigate('dashboard')}
              onStartCreating={handleStartCreating}
              onBrowseGallery={handleBrowseComicsLibrary}
              onOpenPrivacy={() => setCurrentView('privacy')}
              onOpenTerms={() => setCurrentView('terms')}
            />
          ) : (
            <HomePage
              onEnterStudio={() => (user ? setCurrentView('dashboard') : setCurrentView('auth'))}
              onViewComics={() => setCurrentView('gallery')}
              onOpenPrivacy={() => setCurrentView('privacy')}
              onOpenTerms={() => setCurrentView('terms')}
              onNavigate={handleNavigate}
            />
          ))}

          {effectiveView === 'auth' && (() => {
            const authPage = (
            <AuthPage
              key={`auth-${authRequest}`}
              initialMode={authInitialMode}
              onModeChange={setAuthInitialMode}
              returnToOriginal={newComicRequested && libraryPick?.kind === 'look' ? libraryPick.slug : undefined}
              returnToWorkspace={currentView === 'images' ? 'images' : currentView === 'chat'
                ? (new URLSearchParams(window.location.search).get('voice') === '1' ? 'voice' : 'chat') : undefined}
              pendingInviteCode={getPendingInviteCode()}
              checkAppleAvailability={appleSignInAvailable}
              onLoginSuccess={() => {
                if (pendingReaderTarget) {
                  const target = pendingReaderTarget;
                  setPendingReaderTarget(null);
                  void navigateToReader(target.id, target.returnView);
                  return;
                }
                setCurrentView(currentView === 'images' || currentView === 'chat' ? currentView : 'dashboard');
              }}
              onOpenPrivacy={() => setCurrentView('privacy')}
              onOpenTerms={() => setCurrentView('terms')}
            />
            );
            // On the web the sign-in page, as always. Inside the app a v2 app that hosts the studio signs in natively
            // first (auth.required, components/auth/AppSignInGate); a v1 app and a sign-out get the page at once.
            if (!inAppWebView()) return authPage;
            return <InAppSignIn bridge={appBridgeRef.current}>{authPage}</InAppSignIn>;
          })()}

          {effectiveView === 'auth-callback' && (
            <AuthCallbackPage
              status={authLink.status === 'idle' ? 'verifying' : authLink.status}
              message={authLink.message || undefined}
              flowType={authLink.flow}
              email={authLink.email}
              currentEmail={user?.email ?? null}
              // Signed out here, but an account's data is still on this device (its session ended
              // with its tab): the step must still say that continuing removes it.
              otherAccountOnDevice={!user && !!getLocalOwner()}
              onContinue={handleAuthCallbackContinue}
              onConfirm={authLink.confirm}
              onDecline={authLink.decline}
            />
          )}

          {effectiveView === 'gallery' && (
            <PublicGallery
              onBack={handleBackToHome}
              onRequireAuth={() => setCurrentView('auth')}
              onUseOriginalLook={(slug) => {
                if (!originalLook(slug)) return;
                setLibraryPicks((now) => withLibraryPick(now, { slug, kind: 'look' }));
                rememberOriginalLook(slug);
                if (user) handleNavigate('dashboard');
                else goToAuth('signup');
                setNewComicRequested(true);
              }}
              // "Use this page design" (LAY-5): signed-in readers only; New comic opens with its Design, Layout and Page shape.
              onUseOriginalDesign={user ? (slug) => {
                if (!originalDesign(slug)) return;
                // The look picked before stays: the comic still starts in it (createStyleSource).
                setLibraryPicks((now) => withLibraryPick(now, { slug, kind: 'design' }));
                rememberOriginalLook(slug, 'design');
                handleNavigate('dashboard');
                setNewComicRequested(true);
              } : undefined}
              myComics={user && (projectsLoaded || projects.length > 0) ? projects : null}
              onUseLookIn={(slug, projectId) => {
                const key = publishedOriginalKey(slug);
                if (!key || !user || !projects.some((p) => p.id === projectId)) return;
                setPendingLook({ accountId: user.id, projectId, key });
                openComicStudio(projectId);
              }}
              onReadComic={(id) => {
                void navigateToReader(id, 'gallery');
              }}
            />
          )}

          {effectiveView === 'models' && (
            <ModelLibrary onBack={handleBackToHome} onStartChat={handleStartChatWithModel} />
          )}

          {effectiveView === 'chat' && (
            // Keyed by account: a session for another account (another tab, a confirmed link)
            // remounts the chat with THAT account's rows and memory — never A's chats under B.
            <main>
              <AIChatPlatform key={user?.id ?? 'signed-out'} projects={projects} onBack={() => setCurrentView(user ? 'dashboard' : 'home')} />
            </main>
          )}

          {effectiveView === 'ventures' && (
            <Suspense fallback={<div className="min-h-screen bg-neutral-950" />}>
              <OperatorConsoleView isAdmin={isAdmin} onBack={() => setCurrentView(user ? 'dashboard' : 'home')} />
            </Suspense>
          )}

          {effectiveView === 'privacy' && (
            <PrivacyPolicy onBack={() => (user ? setCurrentView('dashboard') : setCurrentView('home'))} />
          )}

          {effectiveView === 'terms' && (
            <TermsOfService onBack={() => (user ? setCurrentView('dashboard') : setCurrentView('home'))} />
          )}

          {effectiveView === 'dashboard' && (
            <ProjectDashboard
              key={user?.id ?? 'signed-out'}
              accountId={user?.id}
              comicWorkspace={comicWorkspace}
              initialLookBrief={libraryPick && newComicRequested ? lookBriefOf(libraryPick.slug, libraryPick.kind) : undefined}
              initialIdea={newComicRequested ? newComicIdea : undefined}
              projects={projects}
              projectsLoaded={projectsLoaded}
              nudge={user && needsDobCompletion ? <ProfileNudge key={user.id} userId={user.id} onAdd={() => openSettings('profile')} /> : undefined}
              projectsFailed={libraryState === 'offline'}
              onReloadProjects={() => void reloadProjects()}
              // On the way back here, the search and the place in the list are still there. Opened afresh, it starts at the top.
              comingBack={() => !!appHistory?.isWayBack(navRef.current, 'dashboard')}
              openingId={isHydratingProject || (pendingView && COMIC_VIEWS.has(pendingView)) ? openingId : null}
              openNewComic={newComicRequested}
              onNewComicOpened={consumeNewComicRequest}
              onNewComicFormChange={setNewComicForm}
              listAsked={myComicsVisit}
              onCreateProject={handleCreateProject}
              onOpenProject={handleOpenProject}
              onOpenStudioWork={openComicStudio}
              onDeleteProject={deleteProject}
              onDuplicateProject={duplicateProject}
              onReadProject={handleReadProject}
              onUpdateProject={updateProject}
              onMakeProjectPrivate={makeProjectPrivate}
              onNavigate={handleNavigate}
            />
          )}

          {(effectiveView === 'images' || (effectiveView === 'settings' && settingsReturnView === 'images') || (imagesHeld && !inAppWebView())) && user && (
            // Keep private reference images and the generation retry key in memory during a trip to API settings, and a
            // picture being drawn (or its references) while the person looks at another studio.
            <KeptView active={effectiveView === 'images'}>
              {/* Images sits in the same frame and side panel as New comic, on either address. */}
              <ImageWorkspace key={user.id} userId={user.id} onBack={() => handleNavigate('dashboard')} panel={comicPanelLinks} onHold={setImagesHeld} />
            </KeptView>
          )}

          {effectiveView === 'learn' && (
            <LearnHub />
          )}

          {effectiveView === 'editor' && activeProject && !isStudioV4Project(activeProject) && (
            <ComicEditor
              project={activeProject}
              onUpdate={(updates) => updateProject(activeProject.id, updates)}
              onStartGeneration={startGeneration}
              onStopGeneration={stopGeneration}
              onBack={() => setCurrentView('dashboard')}
              onOpenInNewStudio={handleOpenInNewStudio}
            />
          )}

          {effectiveView === 'comicstudio' && activeProjectId && (
            // Full-bleed: the studio lays itself out in a viewport-tall box (h-screen is the
            // fallback where dynamic viewport units aren't supported).
            <div className="h-screen w-full overflow-hidden" style={{ height: 'var(--app-h, 100dvh)' }}>
              <StudioErrorBoundary onBack={leaveComicStudio}>
                <ComicStudio key={`${user?.id}:${activeProjectId}`} projectId={activeProjectId} onBack={leaveComicStudio}
                  initialIdea={firstIdea && firstIdea.accountId === user?.id && firstIdea.projectId === activeProjectId ? firstIdea : undefined}
                  onInitialIdeaConsumed={consumeFirstIdea}
                  initialLook={pendingLook && pendingLook.accountId === user?.id && pendingLook.projectId === activeProjectId ? pendingLook.key : undefined}
                  onInitialLookConsumed={consumePendingLook}
                  panel={{ ...comicPanelLinks, onAllComics: leaveComicStudio }} />
              </StudioErrorBoundary>
            </div>
          )}

          {effectiveView === 'pagestudio' && activeProject && !isStudioV4Project(activeProject) && (
            <PageStudio
              project={activeProject}
              onUpdate={(updater) => updateProject(activeProject.id, updater)}
              onBack={() => setCurrentView('dashboard')}
            />
          )}

          {effectiveView === 'reader' && (
            <ComicReader
              project={projects.find((project) => project.id === activeProjectId) || publicProject!}
              onClose={handleCloseReader}
              onUpdateProject={updateProject}
              isReadOnly={!!publicProject}
              onNavigate={handleNavigate}
              onOpenPrivacy={() => setCurrentView('privacy')}
              onOpenTerms={() => setCurrentView('terms')}
              onOpenFaq={handleOpenFaq}
            />
          )}

          {effectiveView === 'profile' && viewedProfile && (
            <PublicProfile
              username={viewedProfile}
              onNavigate={handleNavigate}
            />
          )}

          {effectiveView === 'settings' && (
            <main>
            <AccountSettings
              // Keyed by account: settings held from mount are never saved into another account.
              key={user?.id ?? 'signed-out'}
              onClose={() => {
                // Back returns to the place the person left: the view, the New comic form, My comics for an address.
                const back = settingsBackTarget({ returnView: settingsReturnView, resume: settingsResume, hasActiveProject: !!activeProjectId, comicsHost: comicsHost.active, signedIn: !!user });
                const show = () => {
                  setSettingsResume(null);
                  if (back.newComic) setNewComicRequested(true);
                  setCurrentView(back.view);
                };
                // A view with an address of its own (a reader, the catalog) under Settings' entry: back over Settings'
                // entry first, so a reader's back layer goes on the reader's own entry (services/appHistory.ts returnOver).
                if (appHistory?.returnOver(navRef.current, back.view, show)) return;
                show();
              }}
              initialTab={settingsTab}
              initialTabRequestId={settingsTabRequestId}
              onSignedOut={handleSignedOut}
              requireDobCompletion={needsDobCompletion}
              onDobCompletionStatusChange={handleDobCompletionStatusChange}
              openPasswordReset={openSecurityPasswordReset}
              onPasswordResetHandled={handlePasswordResetHandled}
              onNavigate={handleNavigate}
            />
            </main>
          )}

          {effectiveView === 'publiccomic' && publicComicRoute && (
            // Full-bleed and sized to the visible height; the reader pads its own safe areas.
            <div className="w-full overflow-hidden bg-[var(--ds-canvas)]" style={{ height: 'var(--app-h, 100dvh)' }}>
              <Suspense fallback={<div className="h-full w-full bg-[var(--ds-canvas)]" role="status" aria-label="Opening the comic" />}>
                <PublicComicReader
                  source={{ kind: 'slug', slug: publicComicRoute.slug, embed: publicComicRoute.embed }}
                  isOwner={publicComicIsOwner}
                  identityReady={publicComicIdentityReady}
                  libraryReaderId={user?.id ?? null}
                />
              </Suspense>
            </div>
          )}

          {FontLab && effectiveView === 'fontlab' && <FontLab />}

          {effectiveView === 'shared' && shareToken && (
            <SharedViewer
              shareToken={shareToken}
              onNavigate={handleNavigate}
              onOpenPrivacy={() => setCurrentView('privacy')}
              onOpenTerms={() => setCurrentView('terms')}
              onOpenFaq={handleOpenFaq}
            />
          )}
          </ViewBoundary>
        </Suspense>
        )}

        {showSharedLegalLinks && (
          <LegalMicroLinks
            onOpenPrivacy={() => setCurrentView('privacy')}
            onOpenTerms={() => setCurrentView('terms')}
            // The comics host has no FAQ page (its landing has no #home-faq), so its legal line offers none.
            onOpenFaq={comicsHost.active ? undefined : handleOpenFaq}
          />
        )}

        {showUniversalAssistant && (
          <Suspense fallback={null}>
            <UniversalAssistant
              key={user?.id ?? 'guest'}
              currentView={effectiveView}
              hideLauncher={assistant.hideLauncher || newComicOpen}
              activeProject={activeProject}
              projects={projects}
              onUpdateProject={updateProject}
              onSignIn={() => goToAuth('signin')}
            />
          </Suspense>
        )}

        <FeedbackWidget key={user?.id ?? 'guest'} showLauncher={showFeedbackWidget} ownerId={user?.id} surface={effectiveView} />

        {showQuickFinder && (
          <Suspense fallback={null}>
            <QuickFinder
              // Queued, not timed: Chat takes it once its chats are loaded, in a new chat (or after the open chat's draft).
              onAskInChat={(prompt) => {
                queueChatSeed(prompt);
                setCurrentView('chat');
              }}
              inStudio={effectiveView === 'comicstudio'}
            />
          </Suspense>
        )}

        {user && (
          <Suspense fallback={null}>
            <AccountDeletionGate key={user.id} view={effectiveView} onKept={() => void reloadProjects()} />
          </Suspense>
        )}

        <AppStatusBar technical={diagnosticsAdmin} />
      </div>
      </PendingViewContext.Provider>
      </StudioNavProvider>
      </AccountProvider>
    </ErrorBoundary>
  );
};

export default App;
