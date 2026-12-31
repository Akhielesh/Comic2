import { MAX_IMAGE_ATTACHMENTS, MAX_INLINE_ATTACHMENT_CHARS, MAX_REQUEST_CHARS } from '../../shared/attachmentLimits';
import React, { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Box, Code2, Loader2, Map as MapIcon, Maximize2, Minimize2, PanelLeftClose, PanelLeftOpen, PlayCircle, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { initTheme, syncThemeColorMeta } from '../../services/theme';
import { getLockedChatModel, getShowChatModelSelector, onAppSettingsChanged } from '../../services/appSettings';
import { applyLockedChatModel } from '../../services/chatModelResolve';
import { hasVoiceEntry, takeVoiceEntry } from '../../services/voiceEntry';
import { readAloudSupported } from '../../services/readAloud';
import { isModelSourceUsable } from '../../services/apiKeys';
import type { IncomingAttachment } from './ChatComposer';
import { ChatSidebar } from './ChatSidebar';
import { ChatConversation } from './ChatConversation';
import { changeComposerDraft, DraftOwnerContext, dropComposerDraft, readComposerDraft } from '../../services/composerDrafts';
import { identityKey } from '../../services/sessionIdentity';
import { ChatModelPicker } from './ChatModelPicker';
import { ChatProjectModal } from './ChatProjectModal';
import { ChatSettingsModal } from './ChatSettingsModal';
import { useAccountsLinked, useChatSettingsRequests } from './chatSettingsLink';
import { listCustomAgents } from '../../services/chatAgents';
import { ChatPanelContext } from './panelContext';
import { applyAgentStep } from './agentActivity';
import { AllowanceBanner } from './AllowanceBanner';
import { ChatSourcesHost } from '../usage/sources/ChatSourcesHost';
import { SourceChip } from '../usage/sources/SourceChip';
import { followChatSpend } from '../usage/sources/chatSources';
import { answeringProvider } from '../../services/chatPayer';
import { MediaPanel, type MediaPanelData } from './MediaPanel';
import type { PlaygroundData } from './MultiFilePlayground';
import type { ChatArtifact, MapArtifact, AgentActivityEvent, Design3DArtifact } from '../../apiTypes';
import { CANVAS_BG, SIDEBAR_BG, GLASS, HEADING, INK, MUTED, ACCENT_TEXT, CONTROL_BTN, SCRIM, Z } from './studioDesign';
import { IconButton } from '../ds/IconButton';
import { isImeComposing } from '../ds/enterKey';
import { persistUiState, resolveInitialUiState } from '../../services/viewState';
import { useIsAdmin } from '../../hooks/useIsAdmin';
import { isFreeOnly, setFreeOnly } from '../../services/freeOnlyMode';
import {
  connectedDataNoticeOf,
  isFreeModel,
  mayRunOnFreeModel,
  standardModelStep,
  turnCarriesConnectorData,
  type ConnectedDataAction
} from './connectorPrivacy';
import { requestAccountSettings } from '../account/accountNav';
import type { TurnFailureAction } from './TurnNotice';
import { useStableActions } from './useStableActions';
import { livePatchOf } from './turnStage';
import {
  applyVariant, CLEARED, CONTINUE_MESSAGE, isBlankRun, mayStillBeKept, newRun, notKept, pendingAnswerOf, savableSession, settleLoadedTurns,
  signVersion, signWords, toFailedTurn, toInterruptedTurn, toNoticeTurn, toStoppedTurn, toWholeTurn, withAnswer, withPending, withoutPending
} from './answerRun';
import { isHistoryTurn, toRequestMessage } from './context/requestMessages';
import { requestHistory, roomOf, withReceipt } from './context/contextPlan';
import { useChatContextControls } from './context/useChatContextControls';
import { fetchModelSpeed, pickFasterModel } from '../../services/modelSpeed';
import { ArtifactTurnsContext, withoutSettledCards, type ArtifactTurnRef, type ArtifactTurnsValue } from './artifacts/ChatArtifacts';
import { namedOutcomes, type OutcomeSource } from './artifacts/cardOutcomes';
import {
  abortStream,
  beginStream,
  clearTurnLive,
  dropHotSession,
  endedByLeaving,
  endStream,
  getHotSession,
  getTurnLive,
  hotSessions,
  isStreaming,
  holdHotSession,
  markAnswerSeen,
  putHotSession,
  retainChatView,
  setTurnLive,
  streamingIds,
  subscribeChatStreams,
  unseenAnswerIds
} from '../../services/chatStreams';
import { mergeChats, versionOf } from '../../services/chatMerge';
import { CHAT_OPEN_EVENT, chatAnswered, watchChatSeen } from '../../services/alerts/chatAlerts';
import { setLooking } from '../../services/alerts/bus';
import { lastDesignArtifact, newestChatDesign } from '../../services/chatDesign3d';

import { StartScreenContext, type StartScreenData } from './StartScreen';
import type { ChatHomeProps } from './ChatHome';
import type { LibraryViewProps } from './LibraryView';

const MapPanel = lazy(() => import('./MapPanel'));
const MultiFilePlayground = lazy(() => import('./MultiFilePlayground'));
// The 3D design panel, and three.js behind it, load when a design is first opened beside the chat.
const Design3DPanel = lazy(() => import('./artifacts/design3d/Design3DPanel'));

// ---------------------------------------------------------------------------
// Studio views (built in parallel — exact prop contracts, see each file).
// `pickExport` tolerates both default and named exports from those modules.
// ---------------------------------------------------------------------------

type StudioView = 'chat' | 'home' | 'library' | 'dashboards' | 'gallery';

interface DashboardsViewProps {
  /** Renders the sidebar toggle inside the dashboards top bar (its own header is
   *  hidden for this view to reclaim the vertical space). */
  sidebarControl?: React.ReactNode;
  /** Hand a pasted link / "ask …" from the dashboard bar off to a new chat. */
  onAsk?: (text: string, tripIds: string[]) => void;
}
const pickExport = <P,>(m: Record<string, unknown>, name: string): { default: React.ComponentType<P> } => ({
  default: ((m as { default?: unknown }).default ?? m[name]) as React.ComponentType<P>
});

/**
 * Slim header for the non-chat views: the sidebar toggle, the view title and what is left on the source that
 * answers (components/usage/sources/SourceChip), which a chat shows beside its model.
 */
export const StudioViewHeader: React.FC<{
  title: string;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  sidebarFoldsItself?: boolean;
}> = ({ title, sidebarOpen, onToggleSidebar, sidebarFoldsItself = false }) => (
  <div className={`relative z-20 flex min-w-0 items-center gap-2 sm:gap-3 px-3 sm:px-4 py-3 border-b border-[var(--ds-hairline)] ${GLASS}`}>
    {sidebarFoldsItself ? null : (
      <button
        onClick={onToggleSidebar}
        className={`${CONTROL_BTN} p-2 sm:p-1.5 tap-target shrink-0`}
        title={sidebarOpen ? 'Hide chats' : 'Show chats'}
        aria-label={sidebarOpen ? 'Hide chats' : 'Show chats'}
      >
        {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
      </button>
    )}
    <span className={`min-w-0 truncate text-sm ${HEADING}`}>{title}</span>
    <SourceChip className="ml-auto" />
  </div>
);

const ChatHome = lazy(() => import('./ChatHome').then((m) => pickExport<ChatHomeProps>(m, 'ChatHome')));
const LibraryView = lazy(() => import('./LibraryView').then((m) => pickExport<LibraryViewProps>(m, 'LibraryView')));
import { FloatingVideoDock } from './FloatingVideoDock';
const DashboardsView = lazy(() => import('./DashboardsView').then((m) => pickExport<DashboardsViewProps>(m, 'DashboardsView')));
const GalleryStudio = lazy(() => import('./GalleryStudio').then((m) => pickExport<{ sidebarControl?: React.ReactNode; onTry?: (prompt: string) => void }>(m, 'GalleryStudio')));
const CommandPalette = lazy(() => import('./CommandPalette').then((m) => pickExport<CommandPaletteProps>(m, 'CommandPalette')));
import { deriveAutoFeatures, deriveModelFeatures } from '../../services/chatFeatures';
import { getCapabilities } from '../../services/modelCapabilities';
import { fetchModelCatalog, prettyModelLabel, sourceLabel, type CatalogModel } from '../../services/modelCatalog';
import { setActiveModelInfo } from '../../services/activeModelBeacon';
import type { ChatMemoryResponse, ChatReasoningLevel, ChatRequestMessage } from '../../apiTypes';
import type { Project } from '../../types';
import { cn } from '../../lib/utils';
import type { CommandPaletteProps } from './CommandPalette';
import type { CommandContext } from './commandActions';
import { exportChat } from './exportChat';
import { requestComicFromChat } from '../../services/chatComicLink';
import { loadThemePreference, setThemePreference } from '../../services/theme';
import { voiceInputSupported } from '../../hooks/useDictation';
import { useFormFactor } from '../comicstudio/mobile/useFormFactor';
import { Dialog, DialogContent, DialogTitle } from '../ds/Dialog';
import { SplitPane } from '../ds/SplitPane';
import { toast } from '../ds/Toast';
import { useListStepsAside, useReaderPane } from '../reader/useReaderPane';
import { useReaderDesk } from './useReaderDesk';
import { askedHere, rememberAsked } from '../../services/askedRuns';
import { resumeChatTurn, stopChatTurn, TurnNotKeptError, type TurnLink } from '../../services/turnStream';
import { onPageHidden, onReturn } from '../../services/resume';
import { requestSignIn } from '../../services/signInRequest';
import { sendChatMessageStream, runSwarmStream, updateChatMemory, generateChatTitle, friendlyChatError, fetchFollowUps } from '../../services/chatApi';
import { classifyChatFailure, INTERRUPTED_COPY, interruptedNoticeOf } from '../../services/chatErrors';
import { noteModelAttempt } from '../../services/modelHealth';
import type { ChatArtifactEvent, ChatAttempt, ChatPhase, ChatStatusEvent } from '../../shared/chatStream';
import { countsForHealth } from '../../shared/modelHealth';
import { buildMessages as followUpMessages, cleanFollowUps, isAnswerTurn, withFollowUps } from './followUps';
import { listDashboards, OPEN_DASHBOARD_EVENT, requestOpenDashboard } from '../../services/customDashboards';
import type { LibraryItem } from '../../services/chatLibrary';
import { keepFromAnswer } from '../../services/library/fromAnswer';
import { noteAsked, warmReferences } from '../../services/library/reference';
import { attachmentsForSend, filesForRequest, pagePictures, tellHand, warmFiles } from '../../services/chatFiles';
import { FileCitesProvider } from './files/FileCites';
import { gatherClientContext } from '../../services/clientContext';
// Lightweight, read-only DreamStream workspace context (Comic Studio comics by their mirror facts).
import { ChatComicsContext } from './artifacts/chatComicsContext';
import { buildDreamStreamContext } from '../../services/assistantRows';
import { CHAT_CONNECTORS, toggleConnector, type ChatConnector } from '../../services/chatConnectors';
import { recommendModels, detectTools } from '../../services/chatSuggest';
import { isSourceInScope } from '../../services/sourceGovernance';
import { getLockedSource, getPreferredSource, type ModelSourceId } from '../../services/modelSelection';
import { listAllMcpServers, getMcpServersByIds, onMcpServersChanged } from '../../services/mcpServers';
import { recordToolEvents } from '../../services/toolAnalytics';
import { captureError, captureEvent } from '../../services/telemetry';
import type { McpServerConfig } from '../../apiTypes';
import {
  branchSession,
  consumePendingChatModel,
  createChatProject,
  createEmptySession,
  deleteChatProject,
  deleteChatSession,
  getChatMemory,
  getChatSession,
  isChatSessionVisible,
  shownVariantIndex,
  getLastActiveChatSessionId,
  isChatMemoryConnected,
  isChatOwnedBy,
  markChatMemoryConnected,
  listChatProjects,
  onChatRowChanged,
  onChatSeedQueued,
  refreshChatSession,
  restoreChatProject,
  restoreChatSession,
  takeChatSeeds,
  listChatSessions,
  saveChatProject,
  saveChatSession,
  saveChatSessionHere,
  setChatMemory,
  setLastActiveChatSessionId,
  syncFromCloud,
  wasDeletedThisSession,
  type ChatArtifactState,
  type PendingAnswer,
  type ChatAttachment,
  type ChatProject,
  type ChatSession,
  type ChatTurn
} from '../../services/chatStorage';
import { deriveSessionTitle, quietTitle } from '../../services/chatTitle';

interface AIChatPlatformProps {
  onBack: () => void;
  /** The user's projects — used to build sanitized DreamStream context when the connector is on. */
  projects: Project[];
}

// How a stored turn becomes a request message (components/chat/context/requestMessages.ts).
export { isHistoryTurn, toRequestMessage };
// What an answer that is on its way, was cut or has finished leaves on its turn (components/chat/answerRun.ts).
export { applyVariant, savableSession, settleLoadedTurns, toFailedTurn, toInterruptedTurn, toNoticeTurn, toStoppedTurn, withAnswer };


/**
 * The persona plus the long-term memory block. Memory distilled from connected-account content
 * (`memoryConnected`) is left out of a turn that may run on a free model (`freeTurn`): free models
 * never receive connected content, and the server can only strip this block for users who still
 * have a connection (docs/DATA_CONNECTORS.md). The persona is always kept.
 */
export const composeSystemPrompt = (
  memory: string,
  persona?: string,
  privacy: { memoryConnected?: boolean; freeTurn?: boolean } = {}
): string | undefined => {
  const parts: string[] = [];
  if (persona && persona.trim()) parts.push(persona.trim());
  const withholdMemory = Boolean(privacy.memoryConnected && privacy.freeTurn);
  if (memory && memory.trim() && !withholdMemory) {
    // Inject stored memory WITH a relevance guard. Without this the model forced every
    // stored fact onto every question — e.g. applying a stale "10 years of job-search
    // experience" note to a student's biology question. Memory is background, not a lens.
    parts.push(
      `Background facts about the user (from earlier conversations) — use ONLY when they are clearly relevant to the current question:\n${memory.trim()}\n\n` +
        `Relevance rules: treat these as optional background, never a frame. If a fact does not obviously apply to what the user is asking right now, ignore it — do NOT bend the answer to fit it, and do not assume the user's profile/role/experience unless the current message implies it. If stored facts seem to contradict the current message, trust the current message.`
    );
  }
  return parts.length ? parts.join('\n\n') : undefined;
};

/** One empty list, so what is given to children stays the same between renders. */
const NO_TURNS: readonly ChatTurn[] = [];
/** The models a turn asked in vain, for the day's record; undefined when there were none. */
const missedModels = (attempts?: readonly ChatAttempt[]) => {
  const missed = (attempts ?? []).filter((a) => !a.ok && countsForHealth(a)).map((a) => ({ model: a.model, code: a.code }));
  return missed.length ? missed : undefined;
};

/**
 * The system prompt of one turn: the persona and the user's long-term memory, except that memory
 * flagged as distilled from connected-account content stays out of a turn that may run on a free
 * model (an OpenRouter or Auto turn with Free only on, or a free model named:
 * connectorPrivacy.ts mayRunOnFreeModel). A direct-provider turn keeps it: it never runs on a free
 * model, and the server strips flagged memory itself where that provider is not confirmed for it.
 */
export const turnSystemPrompt = (
  userId: string | undefined,
  persona: string | undefined,
  model: { id?: string; isFree?: boolean; source?: string }
): string | undefined =>
  composeSystemPrompt(getChatMemory(userId), persona, {
    memoryConnected: isChatMemoryConnected(userId),
    freeTurn: mayRunOnFreeModel({ freeOnly: isFreeOnly(), model: model.id, modelIsFree: model.isFree, source: model.source })
  });

/**
 * What "Use a standard model" does (the calm notice), from the model the resend would actually use
 * (connectorPrivacy.ts standardModelStep): Auto's free pick → resend on Auto's best standard pick,
 * Free only left as it is; a free model the user chose (or a direct provider) → the model picker;
 * no model named under Free only → Free only off, then resend; already standard → resend.
 */
export type StandardModelAction =
  | { kind: 'pick-model' }
  | { kind: 'resend'; freeOnlyOff: boolean; overrideModel?: CatalogModel };

export const standardModelAction = (input: {
  freeOnly: boolean;
  /** The chat is on Auto and no model is locked in Settings. */
  auto: boolean;
  /** The resend's model and source, resolved as a send resolves them (resolveRequest). */
  reqModel?: string;
  reqSource?: string;
  /** The catalog says the resend's model is free (a $0 model without the `:free` suffix). */
  modelIsFree?: boolean;
  /** The refused message: Auto picks the standard model for it. */
  text: string;
  /** The models Auto may pick from (in scope, the chat's locked source). */
  candidates: CatalogModel[];
}): StandardModelAction => {
  const step = standardModelStep({
    freeOnly: input.freeOnly,
    model: input.reqModel,
    modelIsFree: input.modelIsFree,
    auto: input.auto,
    source: input.reqSource
  });
  if (step === 'pick-model') return { kind: 'pick-model' };
  if (step === 'free-only-off') return { kind: 'resend', freeOnlyOff: true };
  if (step === 'resend') return { kind: 'resend', freeOnlyOff: false };
  const standard = input.candidates.filter((m) => !isFreeModel(m.id, m.isFree));
  const best = recommendModels(input.text || 'general question', standard, 1)[0]?.model;
  return best ? { kind: 'resend', freeOnlyOff: false, overrideModel: best } : { kind: 'pick-model' };
};

/**
 * Keep what POST /api/chat/memory answered: the merged memory when it changed (returned, so the UI
 * can show it), and the connected-content flag when the server set it — sticky until the memory is
 * cleared, even when this exchange added nothing new.
 */
export const storeMemoryUpdate = (userId: string, current: string, res: ChatMemoryResponse): string | null => {
  const updated = typeof res.memory === 'string' ? res.memory : '';
  const changed = Boolean(updated.trim()) && updated.trim() !== current.trim();
  if (changed) setChatMemory(updated, userId);
  if (res.connectorData === true) markChatMemoryConnected(userId);
  return changed ? updated : null;
};

/** What a card's button allows for one turn, and no setting keeps. */
interface OneTurn {
  /** Any model of any service, past a model or service held in Settings. */
  anySource?: true;
  /** A paid model, while Free only is on. */
  paidModel?: true;
}

/** The models this person's chats use, newest chat first, each once. */
export const recentModelIds = (sessions: readonly ChatSession[]): string[] =>
  Array.from(new Set(
    sessions
      .filter((s) => s.modelId && !s.autoMode && s.turns.length > 0)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .map((s) => s.modelId as string)
  )).slice(0, 6);

/** Whether the chat list would show the same rows for both (an answer streaming in changes none of this). */
export const sameSidebarRows = (a: readonly ChatSession[], b: readonly ChatSession[]): boolean =>
  a === b ||
  (a.length === b.length &&
    a.every((s, i) => {
      const t = b[i];
      return s === t || (s.id === t.id && s.title === t.title && s.projectId === t.projectId && s.updatedAt === t.updatedAt &&
        s.parentSessionId === t.parentSessionId && s.turns.length > 0 === t.turns.length > 0);
    }));

/** A turn's recorded card outcomes, with the answer versions their cards stand in. */
const outcomeSourceOf = (t: ChatTurn): OutcomeSource => ({
  variant: shownVariantIndex(t),
  versions: t.variants?.map((v) => v.artifacts),
  artifactState: t.artifactState
});

/** What the acting cards of a chat depend on, in order (its words are not among them). */
const artifactTurnsKey = (session: ChatSession | null, busy: boolean): unknown[] => {
  if (!session) return [];
  let lastUser = -1;
  session.turns.forEach((t, i) => {
    if (t.role === 'user') lastUser = i;
  });
  const key: unknown[] = [session.id, busy, lastUser];
  session.turns.forEach((t, i) => {
    if (t.role === 'assistant' && t.artifacts?.length) key.push(i, t.id, t.artifacts, t.artifactState, t.variants, shownVariantIndex(t));
  });
  return key;
};
const sameKey = (a: unknown[], b: unknown[]): boolean => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

/** The models Auto may pick from: in scope, and from the chat's locked source when it has one. */
export const autoCandidatesOf = (catalog: Map<string, CatalogModel>, lockedSource?: string | null): CatalogModel[] =>
  Array.from(catalog.values()).filter((m) => {
    if (lockedSource && m.source !== lockedSource) return false;
    return isSourceInScope(m.source);
  });

/** Each chat's running answer, whichever mounted view started it: a retry waits for its own chat's one only. */
const runningAnswers = new Map<string, Promise<void>>();
/** The runs this page has looked for already, so one that is not there is not asked for again by itself. */
const lookedFor = new Set<string>();
/** The run each answer's turn is written by: one that was stopped for another ends without touching what that one writes. */
const turnWriters = new Map<string, string>();
/** How long an answer the server no longer has is looked for in the account's own copy of the chat. */
const LOOK_ELSEWHERE_MS = 6_000;
/** An answer being written is saved here (this device only) at most this often. */
const PARTIAL_SAVE_MS = 5_000;

export const AIChatPlatform: React.FC<AIChatPlatformProps> = ({ onBack, projects }) => {
  const { user } = useAuth();
  // Whose drafts the chats' message boxes keep (services/composerDrafts.ts): this account's, or a guest's.
  const draftOwner = identityKey(user?.id);
  /**
   * Whether something is being written in a chat: words, files, or a note about files a reload didn't keep. A new chat
   * lives only in memory until its first message (handleNew), so a chat with a draft counts as in use: it is kept when
   * synced history arrives, and the chat that was open comes back with its words after a reload or a visit elsewhere.
   */
  const hasChatDraft = (id: string): boolean => {
    const d = readComposerDraft({ owner: draftOwner, surface: 'chat', id });
    return !!(d.text.trim() || d.attachments.length || d.lost.length || d.waiting);
  };
  // Apply the persisted light/dark theme to <html> as soon as the studio mounts,
  // and take it off again when leaving so the rest of the app stays light.
  useEffect(() => {
    initTheme();
    return () => {
      document.documentElement.classList.remove('dark');
      syncThemeColorMeta();
    };
  }, []);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  // The newest session list, readable synchronously (CHAT-0, bug B4). Every change to the list goes
  // through commitSessions, which computes from this ref — never inside a React updater — so a save
  // computed from it also runs after this view unmounts (a reply finishing in the background).
  const sessionsRef = useRef<ChatSession[]>([]);
  // False once this view unmounted: a late write then reads its base from IndexedDB, never from the
  // stale list this view held.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    // While this view is mounted chatStreams keeps recent chats hot; once no view is, only the chats
    // a write may still arrive for (a reply streaming, a calendar write) stay in memory.
    const release = retainChatView();
    return () => {
      aliveRef.current = false;
      release();
    };
  }, []);
  const initializedRef = useRef(false);
  // The rows exactly as loaded at mount: a background cloud sync may replace these (it decided which
  // side changed); a row this view changed since keeps the newer copy.
  const loadedRowsRef = useRef<WeakSet<ChatSession>>(new WeakSet());
  const [projectsList, setProjectsList] = useState<ChatProject[]>([]);
  const [projectModal, setProjectModal] = useState<{ editing: ChatProject | null } | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  // Which main view fills the area right of the sidebar. Selecting/creating a chat
  // always lands back on 'chat'; a null active session falls back to 'home'.
  // Continuity: a reload restores the last view (URL ?cview= → session memory),
  // so refreshing on Dashboards no longer bounces the user back to the default.
  const isStudioView = (v: string): v is StudioView => v === 'chat' || v === 'home' || v === 'library' || v === 'dashboards' || v === 'gallery';
  // "Talk by voice" opens on a chat; the flag is read once and leaves the address bar (services/voiceEntry.ts).
  const [view, setView] = useState<StudioView>(() =>
    hasVoiceEntry() ? 'chat' : resolveInitialUiState('chat.view', 'cview', isStudioView, 'chat'));
  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => {
    persistUiState('chat.view', 'cview', view === 'chat' ? null : view);
  }, [view]);
  // A live-board card in a reply ("Open dashboard") switches to Dashboards on that board.
  useEffect(() => {
    const onOpen = () => setView('dashboards');
    window.addEventListener(OPEN_DASHBOARD_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_DASHBOARD_EVENT, onOpen);
  }, []);
  // Admin-only surfaces (Tools, System, Gallery): false until the server's one answer for this account says otherwise.
  const isAdmin = useIsAdmin();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [catalog, setCatalog] = useState<Map<string, CatalogModel>>(new Map());
  // Per-session generation state, so several chats can stream at the same time and a
  // busy chat never blocks (or gets stopped by) another. `busyIds` = sessions whose
  // answer is currently generating — kept in services/chatStreams (module scope), so a view mounted
  // while a reply from an earlier view is still streaming shows it busy and cannot send over it.
  const busyIds = useSyncExternalStore(subscribeChatStreams, streamingIds, streamingIds);
  // Chats whose answer landed while the person was elsewhere (an ink dot in the list until opened; notify NF-3).
  const unseenIds = useSyncExternalStore(subscribeChatStreams, unseenAnswerIds, unseenAnswerIds);
  // Sidebar starts open on desktop, closed on phones so the conversation owns the
  // whole screen (on mobile it opens as an overlay drawer, not an inline column).
  const [listOpen, setListOpen] = useState(
    () => typeof window === 'undefined' || window.matchMedia('(min-width: 768px)').matches
  );
  const [showModelPicker, setShowModelPicker] = useState(false);
  // The in-chat model picker can be hidden from Settings (model controlled there instead).
  const [showModelSelector, setShowModelSelector] = useState(() => getShowChatModelSelector());
  // The model locked in Settings (live): it answers Auto chats, so the chip, the header pill and the features say so.
  const [lockedModel, setLockedModel] = useState(() => getLockedChatModel());
  useEffect(
    () =>
      onAppSettingsChanged(() => {
        const show = getShowChatModelSelector();
        setShowModelSelector(show);
        // A hidden selector never leaves a picker flag behind (it would lock the page and pop up later).
        if (!show) setShowModelPicker(false);
        setLockedModel(getLockedChatModel());
      }),
    []
  );
  const [initialized, setInitialized] = useState(false);
  /** Whether the account has been asked for its chats: until then an empty list says so, not that there are none. */
  const [accountChats, setAccountChats] = useState<'asking' | 'here' | 'unreached'>('asking');
  const [memory, setMemory] = useState('');
  // Text to prefill the composer with (e.g. clicking a skill chip in the empty state).
  const [composerSeed, setComposerSeed] = useState('');
  // A file for the composer to attach once (the Library's "Use in chat"), handed over with the chat it opens.
  const [composerAttachment, setComposerAttachment] = useState<IncomingAttachment | null>(null);
  // The chat a "Talk by voice" entry opened: its composer shows the "Tap to talk" sheet until it is used or closed.
  const [voiceEntryId, setVoiceEntryId] = useState<string | null>(null);
  /** The chat "New chat" just opened: on a computer its message box takes the keyboard. */
  const [typeInId, setTypeInId] = useState<string | null>(null);
  // Chats the person started on purpose (New chat, a handoff): kept through the background cloud merge even while
  // still empty (it drops untouched placeholders).
  const keepBlankRef = useRef<Set<string>>(new Set());
  const [settingsTab, setSettingsTab] = useState<'general' | 'memory' | 'agents' | 'tools' | 'connectors' | 'gallery' | null>(null);
  /** The accounts a next-steps card opened Settings for: once one of them is linked, Settings closes and the card goes on. */
  const [accountsWanted, setAccountsWanted] = useState<string[]>([]);
  const [customAgents, setCustomAgents] = useState(() => listCustomAgents());
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>(() => listAllMcpServers());
  const [panel, setPanel] = useState<ChatArtifact | null>(null);
  const [panelFullscreen, setPanelFullscreen] = useState(false);
  const coarse = useFormFactor().coarse;
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches
  );
  // Bumped when a generation ends, so DreamStream usage (ChatSourcesHost) is read again once, shortly
  // after something may have been spent (event-driven — never a timer).
  const [usageRefreshKey, setUsageRefreshKey] = useState(0);
  const noteGeneration = (on: boolean) => {
    if (!on) setUsageRefreshKey((k) => k + 1);
  };

  /**
   * Apply a change to the session list, computed from the newest list (sessionsRef), and mirror every
   * changed row that chatStreams keeps hot, so a view mounted later — or a reply finishing after this
   * one unmounted — starts from what this view shows.
   */
  const commitSessions = (fn: (prev: ChatSession[]) => ChatSession[]) => {
    const prev = sessionsRef.current;
    const next = fn(prev);
    if (next === prev) return;
    sessionsRef.current = next;
    setSessions(next);
    const before = new Map(prev.map((s) => [s.id, s] as const));
    for (const s of next) {
      if (before.get(s.id) !== s && getHotSession(s.id)) putHotSession(s, { notify: false });
    }
  };

  /** The newest copy of a chat: the hot copy (always, while it streams) or this view's, by time. */
  const latestSession = (id: string): ChatSession | undefined => {
    const hot = getHotSession(id);
    const mine = sessionsRef.current.find((s) => s.id === id);
    if (!hot) return mine;
    if (!mine || isStreaming(id)) return hot;
    return (hot.updatedAt || 0) >= (mine.updatedAt || 0) ? hot : mine;
  };

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // With hardly any room beside an open file the list of chats is a drawer, as on a phone, and opened there on its own.
  const listAside = useListStepsAside(view === 'chat') && isDesktop;
  const [listOver, setListOver] = useState(false);
  if (listOver && !listAside) setListOver(false);
  const [sidebarOpen, setSidebarOpen] = listAside ? [listOver, setListOver] : [listOpen, setListOpen];
  const sidebarFloats = !isDesktop || listAside;

  // The drawer and Settings lock the page behind them (iOS scrolls it otherwise); dialogs do that for themselves.
  const overlayOpen =
    (sidebarOpen && sidebarFloats) ||
    Boolean(settingsTab);
  useEffect(() => {
    if (!overlayOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [overlayOpen]);

  // Escape closes the phone drawer — unless a menu inside it (which marks the key handled) or a
  // dialog over it takes the key first, or an IME composition owns it (a rename's Escape that cancels
  // a half-typed candidate, components/ds/enterKey.ts).
  const drawerOpen = sidebarOpen && sidebarFloats;
  // Open beside the page, the sidebar has its own button to fold it; the page's header then needs no second one.
  const sidebarFoldsItself = sidebarOpen && !sidebarFloats;
  const sidebarControl = sidebarFoldsItself ? undefined : (
    <button
      onClick={() => setSidebarOpen((v) => !v)}
      className={`${CONTROL_BTN} p-2 sm:p-1.5 tap-target shrink-0`}
      title={sidebarOpen ? 'Hide chats' : 'Show chats'}
    >
      {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
    </button>
  );
  const panelOverAll = Boolean(panel && (!isDesktop || panelFullscreen));
  const dialogOpen = showModelPicker || Boolean(projectModal) || Boolean(settingsTab) || paletteOpen || panelOverAll;
  useEffect(() => {
    if (!drawerOpen || dialogOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || isImeComposing(e)) return;
      setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen, dialogOpen]);

  useEffect(() => onMcpServersChanged(() => setMcpServers(listAllMcpServers())), []);

  // ⌘K / Ctrl-K toggles the command palette from anywhere in the studio.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleToggleMcpServer = (id: string, on: boolean) => {
    if (!activeId) return;
    updateSession(activeId, (s) => {
      const current = s.mcpServers || [];
      return { ...s, mcpServers: on ? Array.from(new Set([...current, id])) : current.filter((x) => x !== id), updatedAt: Date.now() };
    });
  };

  // Load catalog (best-effort) for model-feature derivation + display names.
  useEffect(() => {
    let active = true;
    fetchModelCatalog({ modality: 'text' })
      .then((res) => {
        if (!active) return;
        const map = new Map<string, CatalogModel>();
        for (const m of res.models || []) map.set(m.id, m);
        setCatalog(map);
      })
      .catch(() => {
        /* features fall back to safe defaults */
      });
    return () => {
      active = false;
    };
  }, []);

  // Bootstrap sessions + any pending "Chat with this model" handoff from the Library.
  //
  // LOCAL-FIRST: the chat opens from IndexedDB immediately (sub-second) and the user's
  // last-open session is restored; cloud sync runs in the BACKGROUND and merges in any
  // remote sessions when it lands. The old flow blocked the whole screen on cloud sync
  // for up to 6s — that "loads… then resets" feeling on every entry.
  //
  // CRITICAL: this must ALWAYS finish (set `initialized`) within a few seconds, even if
  // IndexedDB hangs/fails — otherwise the render gate below (`!initialized`) strands the
  // user on the loading spinner forever (the long-standing "chat never loads" bug). So
  // every await is time-bounded, writes are fire-and-forget, and a finally block
  // guarantees we open at least an empty local chat.
  useEffect(() => {
    let active = true;
    // Resolve to `fallback` if `p` doesn't settle within `ms` (and never reject).
    const settleWithin = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
      Promise.race([p.catch(() => fallback), new Promise<T>((res) => setTimeout(() => res(fallback), ms))]);

    (async () => {
      try {
        const [loaded, storedProjects] = await Promise.all([
          settleWithin(listChatSessions(), 4000, [] as ChatSession[]),
          settleWithin(listChatProjects(), 4000, [] as ChatProject[])
        ]);
        if (!active) return;
        // A reply an earlier view started may still be streaming (or just finished): its newest copy
        // is in chatStreams, not yet (or only just) in IndexedDB. Start from it.
        const stored = withHotCopies(loaded.map((s) => (isStreaming(s.id) ? s : settleLoadedTurns(s))));
        loadedRowsRef.current = new WeakSet(stored);
        setMemory(getChatMemory(user?.id));
        setCustomAgents(listCustomAgents(user?.id));
        setProjectsList(storedProjects);

        // The chat the user was last in. A new chat that never got its first message isn't stored (see below), so
        // when it still has a draft (Never lose a draft, G20) it opens again, blank, under the same id: its words and
        // files are kept under that id, and come back with it.
        const lastId = getLastActiveChatSessionId();
        const unsent =
          lastId && !stored.some((s) => s.id === lastId) && !wasDeletedThisSession(lastId) && hasChatDraft(lastId)
            ? createEmptySession({ id: lastId })
            : null;
        const pending = consumePendingChatModel();
        // Handoffs queued while this view loaded (QuickFinder's "Ask the chat"; a "Talk by voice" entry): each opens
        // a NEW chat now that the chats are loaded, so nothing is dropped and no chat's draft is overwritten.
        const seeds = takeChatSeeds();
        const voice = takeVoiceEntry();
        const voiceExtra: Partial<ChatSession> = voice && readAloudSupported() ? { spokenReplies: true } : {};
        // Reopen the chat the user was last in (reload/tab-discard continuity);
        // fall back to the most recent session only when that one no longer exists.
        const restored = stored.length ? (lastId && stored.some((s) => s.id === lastId) ? lastId : stored[0].id) : null;
        let handoffId: string | null = null;
        if (pending) {
          const session = createEmptySession({
            modelId: pending.id,
            modelName: pending.name,
            source: pending.source,
            ...voiceExtra
          });
          void saveChatSession(session).catch(() => {});
          commitSessions(() => [session, ...(unsent ? [unsent] : []), ...stored]);
          setActiveId(session.id);
          handoffId = session.id;
        } else if (seeds.length || voice) {
          // The new chat keeps the settings of the chat that would have opened (its tools, sources, model choice); an
          // unsent chat with a draft stays in the list beside it, its words kept for when the person goes back.
          const session = freshSessionFrom(unsent ?? stored.find((s) => s.id === restored), voiceExtra);
          keepBlankRef.current.add(session.id);
          commitSessions(() => [session, ...(unsent ? [unsent] : []), ...stored]);
          setActiveId(session.id);
          handoffId = session.id;
        } else if (unsent) {
          commitSessions(() => [unsent, ...stored]);
          setActiveId(unsent.id);
        } else if (stored.length > 0 && restored) {
          commitSessions(() => stored);
          setActiveId(restored);
        } else {
          // In-memory placeholder ONLY — deliberately not written to storage/cloud.
          // A new device with cloud history would otherwise mint an empty "New chat"
          // and push it to every other device before sync even ran; an untouched
          // placeholder gets saved on the first real message (updateSession) instead.
          const session = createEmptySession();
          commitSessions(() => [session]);
          setActiveId(session.id);
        }
        if (seeds.length) {
          setComposerSeed(seeds.join('\n\n'));
          setView('chat');
        }
        if (voice && handoffId) setVoiceEntryId(handoffId);
      } catch {
        // Last resort: never strand the user on the spinner — open a fresh local chat.
        if (active) {
          const session = createEmptySession();
          commitSessions(() => [session]);
          setActiveId(session.id);
        }
      } finally {
        if (active) {
          initializedRef.current = true;
          // Words that arrived while the chats were loading (their notice was skipped above, waiting for this).
          commitSessions(withHotCopies);
          setInitialized(true);
        }
      }

      // Background cloud sync (no-op when signed out / table missing): merge remote
      // sessions/projects into the open list without touching the user's active chat.
      try {
        const reached = await settleWithin(syncFromCloud().then((ok) => ok !== false), 12_000, false);
        if (!active) return;
        const [mergedRaw, mergedProjects] = await Promise.all([
          settleWithin(listChatSessions(), 4000, null as ChatSession[] | null),
          settleWithin(listChatProjects(), 4000, null as ChatProject[] | null)
        ]);
        if (!active) return;
        const merged = mergedRaw?.filter((s) => !wasDeletedThisSession(s.id)).map((s) => (isStreaming(s.id) ? s : settleLoadedTurns(s))) ?? null;
        if (merged && merged.length > 0) {
          commitSessions((prev) => {
            // Never regress what the user can see: keep the in-memory copy when it is at
            // least as new (covers a chat that is streaming right now), keep local-only
            // sessions the user actually USED, and add everything new from the cloud.
            // Untouched placeholders (zero turns) are dropped the moment real history
            // arrives — the invariant-repair effect below moves the user into it — except
            // a chat the person started on purpose (New chat, a handoff: keepBlankRef).
            // A row this view never touched takes the synced copy as is: the sync decided which
            // side changed, and an edit from a device whose clock runs behind carries an OLDER
            // time (CHAT-0, nav V.3-a).
            const prevById = new Map(prev.map((s) => [s.id, s] as const));
            const mergedIds = new Set(merged.map((s) => s.id));
            const reconciled = merged.map((remote) => {
              const local = prevById.get(remote.id);
              if (!local) return remote;
              if (isStreaming(local.id)) return local;
              if (loadedRowsRef.current.has(local)) return remote;
              return local.updatedAt >= remote.updatedAt ? local : remote;
            });
            // One this view never touched that the sync took away was deleted on another device.
            const goneElsewhere = (s: ChatSession) => loadedRowsRef.current.has(s) && s.id !== activeIdRef.current;
            // A new chat with a draft in its box is in use too (its words are kept under its id), and so is one the
            // person started on purpose (keepBlankRef).
            const localOnly = prev.filter(
              (s) => !mergedIds.has(s.id) && !goneElsewhere(s) && (s.turns.length > 0 || hasChatDraft(s.id) || keepBlankRef.current.has(s.id))
            );
            return [...localOnly, ...reconciled];
          });
          catchUp.look();
        }
        if (mergedProjects && mergedProjects.length > 0) {
          // Union by id — never wipe a project that exists only in memory (e.g. its
          // IndexedDB write failed silently); cloud copies win for shared ids.
          setProjectsList((prev) => {
            const mergedIds = new Set(mergedProjects.map((p) => p.id));
            const localOnly = prev.filter((p) => !mergedIds.has(p.id) && !wasDeletedThisSession(p.id));
            return [...mergedProjects.filter((p) => !wasDeletedThisSession(p.id)), ...localOnly];
          });
        }
        setAccountChats(reached ? 'here' : 'unreached');
      } catch {
        /* cloud sync is best-effort; local chat already works */
        if (active) setAccountChats('unreached');
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeId) || null,
    [sessions, activeId]
  );

  // The file being read: beside the chat, or over everything (components/reader).
  const reader = useReaderPane({
    wide: isDesktop,
    inChat: view === 'chat' && Boolean(activeSession),
    elsewhere: view !== 'chat',
    touch: coarse,
    taken: Boolean(panel),
    onOpened: () => { setPanel(null); setPanelFullscreen(false); },
    onShowChat: () => (openSession() ? setView('chat') : void startFreshChat())
  });
  useReaderDesk({
    owner: draftOwner,
    chatFor: (id) => (id && latestSession(id) ? id : viewRef.current === 'chat' && openSession() ? openSession()!.id : startFreshChat().id),
    send: (text, attachments, opts) => handleSend(text, attachments, opts),
    again: (chatId, answerId) => void handleRegenerate(answerId, undefined, chatId),
    open: (id) => {
      if (!sessionsRef.current.some((s) => s.id === id)) return false;
      setActiveId(id);
      setView('chat');
      return true;
    }
  });
  // Whether the CURRENTLY VIEWED chat is generating (drives the composer/stop UI).
  // Other chats may still be generating in the background.
  const busy = activeId ? busyIds.has(activeId) : false;

  // What each acting artifact (calendar write, clarify answers) knows about its turn: whether the
  // conversation moved on past it, and its recorded outcome (CHAT-0, settle §6). Looked up by the
  // turn's own artifacts array, the one ChatMessageView renders.
  // The same value until one of the facts it carries changes: every card in the chat reads it, and a new one for each
  // word of a streaming answer re-rendered them all.
  const artifactKeyRef = useRef<unknown[]>([]);
  const nextArtifactKey = artifactTurnsKey(activeSession, busy);
  if (!sameKey(artifactKeyRef.current, nextArtifactKey)) artifactKeyRef.current = nextArtifactKey;
  const artifactTurns = useMemo<ArtifactTurnsValue>(() => {
    const byArtifacts = new Map<unknown, ArtifactTurnRef>();
    if (activeSession) {
      let lastUser = -1;
      activeSession.turns.forEach((t, i) => {
        if (t.role === 'user') lastUser = i;
      });
      activeSession.turns.forEach((t, i) => {
        if (t.role !== 'assistant' || !t.artifacts || t.artifacts.length === 0) return;
        byArtifacts.set(t.artifacts, {
          sessionId: activeSession.id,
          turnId: t.id,
          passed: i < lastUser,
          busy,
          ...outcomeSourceOf(t),
          settle: (key, state) => settleArtifact(activeSession.id, t.id, key, state)
        });
      });
    }
    return { turnFor: (artifacts) => byArtifacts.get(artifacts) ?? null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artifactKeyRef.current]);
  // Latest active id, readable from inside async generation closures (which capture a
  // stale activeId) so a background chat doesn't hijack the shared side panel.
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  useEffect(() => {
    // Persist which chat is open so a reload restores it instead of the newest session.
    if (activeId) setLastActiveChatSessionId(activeId);
  }, [activeId]);

  // Alerts (notify NF-3): the open chat is the one being looked at (an answer there never alerts while the tab is in
  // front), opening it clears its "new answer" dot, and coming back to the tab clears it too.
  useEffect(() => {
    if (!activeId || view !== 'chat') return;
    setLooking({ app: 'chat', id: activeId }, 'chat');
    markAnswerSeen(activeId);
    return () => setLooking(null, 'chat');
  }, [activeId, view]);
  useEffect(() => watchChatSeen(), []);
  // An alert's Open while Chat is on screen: switch to that chat (sessionsRef holds the newest list).
  useEffect(() => {
    const onOpen = (event: Event) => {
      const id = (event as CustomEvent<{ id?: unknown }>).detail?.id;
      if (typeof id !== 'string' || !sessionsRef.current.some((s) => s.id === id)) return;
      setActiveId(id);
      setView('chat');
    };
    window.addEventListener(CHAT_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(CHAT_OPEN_EVENT, onOpen);
  }, []);

  // Invariant repair: the open chat must exist in the list. Covers every path that can
  // remove it (background cloud merge dropping an untouched placeholder, deletes) by
  // moving the user to their last-open session, else the newest one.
  useEffect(() => {
    if (!initialized || sessions.length === 0) return;
    if (activeId && sessions.some((s) => s.id === activeId)) return;
    const lastId = getLastActiveChatSessionId();
    setActiveId(lastId && sessions.some((s) => s.id === lastId) ? lastId : sessions[0].id);
  }, [initialized, sessions, activeId]);

  // A chat with books from the library or with files on its messages: have their words at hand for the next question.
  useEffect(() => {
    if (!activeSession) return;
    void warmReferences(activeSession.turns).then(tellHand);
    void warmFiles(activeSession.turns);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSession?.id]);

  const resolvedModel = activeSession?.modelId ? catalog.get(activeSession.modelId) || null : null;
  // The Settings lock when it answers THIS chat (an Auto chat, or one with no pinned model: applyLockedChatModel,
  // the same rule resolveRequest sends by). The chip, the header pill and the features then come from it.
  const sessionLock = activeSession
    ? applyLockedChatModel({
        locked: lockedModel,
        hasOverride: false,
        autoMode: Boolean(activeSession.autoMode),
        sessionModelId: activeSession.modelId
      })
    : null;
  const lockInfo = useMemo(
    () =>
      sessionLock
        ? { id: sessionLock.id, source: sessionLock.source, name: lockedModel?.name || catalog.get(sessionLock.id)?.name || prettyModelLabel(sessionLock.id) }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessionLock?.id, sessionLock?.source, lockedModel?.name, catalog]
  );
  // Publish the chat's REAL model to global chrome (header usage pill) — without this
  // the pill could only show the comic-generation defaults ("Auto") while in chat.
  const beaconAuto = !activeSession || Boolean(activeSession.autoMode) || !activeSession.modelId;
  const beaconModelId = activeSession?.modelId;
  const beaconSource = activeSession?.source;
  useEffect(() => {
    const auto = beaconAuto;
    setActiveModelInfo(
      lockInfo
        ? {
            surface: 'chat',
            label: `Locked · ${lockInfo.name}`,
            detail: isModelSourceUsable(lockInfo.source) ? sourceLabel(lockInfo.source) : `${sourceLabel(lockInfo.source)} · no key`
          }
        : {
            surface: 'chat',
            label: auto ? 'Auto · best model per message' : resolvedModel?.name || prettyModelLabel(beaconModelId),
            detail: !auto && (resolvedModel?.source || beaconSource)
              ? sourceLabel(resolvedModel?.source || beaconSource)
              : undefined
          }
    );
    return () => setActiveModelInfo(null);
  }, [beaconAuto, beaconModelId, beaconSource, resolvedModel, lockInfo]);
  // What this chat can do: the locked model's features, the pinned model's, or Auto's (Auto takes pictures whenever a
  // model it may pick can see them; a picture then goes to one of them).
  const autoMode = Boolean(activeSession?.autoMode);
  const autoLockedSource = activeSession?.lockedSource;
  const features = useMemo(() => {
    if (lockInfo) return deriveModelFeatures(catalog.get(lockInfo.id) ?? null);
    if (resolvedModel) return deriveModelFeatures(resolvedModel);
    if (autoMode) return deriveAutoFeatures(autoCandidatesOf(catalog, autoLockedSource));
    return deriveModelFeatures(null);
  }, [lockInfo, resolvedModel, autoMode, autoLockedSource, catalog]);

  /**
   * Change one chat and save it (CHAT-0, bug B4). The new copy is computed from the newest copy
   * (latestSession) and saved OUTSIDE any React updater: an updater never runs once this view has
   * unmounted, which is how a reply that finished in the background used to be lost. The copy is also
   * kept hot in chatStreams, so a view mounted meanwhile merges it instead of saving a stale copy
   * over it. After this view unmounted, a chat it no longer holds hot is changed from IndexedDB.
   */
  const updateSession = (id: string, updater: (s: ChatSession) => ChatSession) => {
    if (wasDeletedThisSession(id)) return;
    if (!aliveRef.current && !getHotSession(id)) {
      // Held hot until saved: a second late change made meanwhile builds on this one.
      const release = holdHotSession(id);
      void (async () => {
        // The account left this page, so its row is not read out any more: this view's own copy, which says whose it is.
        const mine = sessionsRef.current.find((s) => s.id === id);
        const left = mine?.ownerUserId && !isChatSessionVisible(mine) ? mine : undefined;
        const stored = await (left ?? getChatSession(id));
        if (!stored) return;
        const fresh = getHotSession(id) ?? stored; // a newer copy may have landed meanwhile
        const next = updater(fresh);
        if (next === fresh) return;
        if (!left) putHotSession(next);
        await saveChatSession(savableSession(next));
      })()
        .catch(() => {})
        .finally(release);
      return;
    }
    const base = latestSession(id);
    if (!base) return;
    const next = updater(base);
    if (next === base) return;
    // Other views hear about it only when this one is gone (one chat view is mounted at a time). Before this view's own
    // list, which mirrors its rows there silently: the other way round, the change is no longer news to anyone.
    putHotSession(next, { notify: !aliveRef.current });
    commitSessions((prev) => (prev.some((s) => s.id === id) ? prev.map((s) => (s.id === id ? next : s)) : prev));
    void saveChatSession(savableSession(next));
  };

  /** The model a chat's next question goes to, and its source (the server picks both in Auto). */
  const nextModelOf = (s: ChatSession): { id?: string; source?: string } => {
    const lock = applyLockedChatModel({ locked: getLockedChatModel(), hasOverride: false, autoMode: Boolean(s.autoMode), sessionModelId: s.modelId });
    if (lock) return lock;
    if (!s.autoMode && s.modelId) return { id: s.modelId, source: s.source ?? undefined };
    return { source: s.lockedSource ?? s.source ?? undefined };
  };
  // How full each chat is for its model, and the summary that makes room (components/chat/context).
  const contextControls = useChatContextControls({
    // Nobody's once another account signed in here: a summary still being written then goes no further.
    session: (id) => {
      const s = latestSession(id);
      return s && isChatSessionVisible(s) ? s : undefined;
    },
    change: updateSession,
    room: (s) => {
      const { id } = nextModelOf(s);
      return roomOf(id ? catalog.get(id)?.contextLength : undefined, s.context);
    },
    source: (s) => nextModelOf(s).source
  });

  /** This view's list with every newer hot copy merged in (and hot chats it lacks added). */
  const withHotCopies = (list: ChatSession[]): ChatSession[] => {
    let changed = false;
    const ids = new Set(list.map((s) => s.id));
    const out = list.map((s) => {
      const hot = getHotSession(s.id);
      if (!hot || hot === s) return s;
      if (isStreaming(s.id) || (hot.updatedAt || 0) >= (s.updatedAt || 0)) {
        changed = true;
        return hot;
      }
      return s;
    });
    const missing = hotSessions().filter(
      (h) => !ids.has(h.id) && h.turns.length > 0 && !wasDeletedThisSession(h.id) && isChatSessionVisible(h)
    );
    if (missing.length) changed = true;
    return changed ? [...missing.reverse(), ...out] : list;
  };

  // Another view (one that has unmounted, with a reply still streaming) changed a chat: show it.
  useEffect(
    () =>
      subscribeChatStreams(() => {
        if (!initializedRef.current) return; // the load merges hot copies itself
        commitSessions(withHotCopies);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  /**
   * A chat changed under this view: another tab or another device saved it (services/chatStorage.ts). What came is taken
   * into the copy on screen, so nothing is asked, or saved, from one that lacks it.
   */
  const takeRow = (row: ChatSession, replaced?: number) => {
    if (!initializedRef.current || wasDeletedThisSession(row.id) || !isChatSessionVisible(row)) return;
    const mine = latestSession(row.id);
    if (!mine || mine.rev === row.rev) return;
    const writing = isStreaming(row.id);
    const joined = !writing && replaced !== undefined && mine.updatedAt === replaced
      ? row
      : { ...mergeChats(mine, row, writing ? pendingAnswerOf(mine)?.turnId : undefined), rev: row.rev };
    const next = writing ? joined : settleLoadedTurns(joined);
    putHotSession(next, { notify: !aliveRef.current });
    commitSessions((prev) => prev.map((s) => (s.id === row.id ? next : s)));
  };
  useEffect(
    () => onChatRowChanged(({ session, replaced }) => takeRow(session, replaced)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  /** Record (or clear) the outcome of an acting artifact on its turn — CHAT-0, settle §6. */
  const settleArtifact = (sessionId: string, turnId: string, key: string, state: ChatArtifactState | null) =>
    updateSession(sessionId, (s) => ({
      ...s,
      turns: s.turns.map((t) => {
        if (t.id !== turnId) return t;
        const next = { ...(t.artifactState || {}) };
        if (state) next[key] = state;
        else delete next[key];
        return { ...t, artifactState: Object.keys(next).length ? next : undefined };
      }),
      updatedAt: Date.now()
    }));

  const handleNew = () => {
    // BUG FIX: "New chat" used to mint AND persist a fresh empty session on every click,
    // so repeatedly tapping it (or tapping it without ever typing) piled up identical
    // "New chat" rows in the sidebar. Two changes fix that:
    //   1) If an untouched, blank chat already exists, just focus it instead of making
    //      another — clicking "New chat" can never produce more than one empty row.
    //   2) A brand-new chat is an IN-MEMORY placeholder only (not written to storage /
    //      cloud); it gets persisted on the first real message (via updateSession in
    //      handleSend), exactly like the initial seed session. An unused new chat never
    //      clutters the list or syncs to other devices.
    const blank =
      activeSession && activeSession.turns.length === 0
        ? activeSession
        : sessionsRef.current.find((s) => s.turns.length === 0);
    if (blank) {
      // Asked for now, also when it was only the empty chat a new device starts with: it stays when the chats arrive.
      keepBlankRef.current.add(blank.id);
      setActiveId(blank.id);
      setView('chat');
    }
    setTypeInId((blank ?? startFreshChat()).id);
  };

  // Home's message box writes in a blank chat: the untouched one, else a new one like the chat that was open. It joins
  // the sidebar and is saved with its first message, like any new chat. Before paint, so Home never opens on an old chat.
  const homeNeedsBlank = initialized && view === 'home' && (!activeSession || activeSession.turns.length > 0);
  useLayoutEffect(() => {
    if (!homeNeedsBlank) return;
    const blank = sessionsRef.current.find((s) => s.turns.length === 0);
    const session = blank ?? freshSessionFrom(openSession());
    keepBlankRef.current.add(session.id);
    if (!blank) commitSessions((prev) => [session, ...prev]);
    setActiveId(session.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [homeNeedsBlank]);

  /** The chat that is open now, from the newest list (safe inside a subscription made at mount). */
  const openSession = (): ChatSession | null =>
    (activeIdRef.current && sessionsRef.current.find((s) => s.id === activeIdRef.current)) || null;

  /** A new chat (not saved until its first message) that behaves like `base` (`extra` on top). */
  function freshSessionFrom(base: ChatSession | null | undefined, extra: Partial<ChatSession> = {}): ChatSession {
    return createEmptySession({
      ...(base
        ? {
            modelId: base.modelId,
            modelName: base.modelName,
            source: base.source,
            reasoningLevel: base.reasoningLevel,
            webSearch: base.webSearch,
            // Preserve the Auto-vs-pinned choice so a new chat behaves like the last.
            autoMode: base.autoMode,
            lockedSource: base.lockedSource,
            tools: [...base.tools],
            // Carry over the user's enabled MCP servers/sources too — losing them on
            // every new chat was why source selections "never stuck".
            mcpServers: [...(base.mcpServers || [])]
          }
        : {}),
      ...extra
    });
  }

  /** Open a NEW chat with the open chat's settings (never a reused blank one) and show it. */
  const startFreshChat = (extra: Partial<ChatSession> = {}): ChatSession => {
    const session = freshSessionFrom(openSession(), extra);
    keepBlankRef.current.add(session.id);
    commitSessions((prev) => [session, ...prev]);
    setActiveId(session.id);
    setView('chat');
    return session;
  };

  // Start a brand-new chat from Home (optionally with seed text for the composer). The draft travels with the chat
  // (`composerSeed`), so it is in the box from the composer's first frame (no timed event to miss).
  const handleStartChat = (seedText?: string) => {
    handleNew();
    if (seedText) setComposerSeed(seedText);
  };

  // A question from a board. A trip can only be changed in the chat that planned it, so a trip's board goes back there,
  // after whatever was being written in it. A chat changes the last trip it planned and no other (services/tripContext),
  // so where another one came after it, and for any other board, it is a new chat: that one is told the trip in words.
  const handleAskFromBoard = (text: string, tripIds: string[], about?: () => string) => {
    const lastTrip = (s: ChatSession) => (s.turns.flatMap((t) => t.artifacts ?? []).filter((a) => a.type === 'trip_board').at(-1)?.data as { tripId?: string } | undefined)?.tripId;
    const planned = tripIds.length > 0 && sessionsRef.current.find((s) => tripIds.includes(lastTrip(s) ?? ''));
    if (!planned) return handleStartChat([text, about?.()].filter(Boolean).join('\n\n'));
    setActiveId(planned.id);
    setView('chat');
    setComposerSeed(text);
  };

  // A handoff queued while this view is open (QuickFinder's "Ask the chat"): reading a chat, it goes after that
  // chat's draft; anywhere else (Home, Library…) it opens a new chat with it. Before the load, the load takes it.
  useEffect(
    () =>
      onChatSeedQueued(() => {
        if (!initializedRef.current) return;
        const seeds = takeChatSeeds();
        if (!seeds.length) return;
        const text = seeds.join('\n\n');
        if (viewRef.current === 'chat' && openSession()) {
          window.dispatchEvent(new CustomEvent('dreamstream:compose', { detail: { text, append: true } }));
          return;
        }
        startFreshChat();
        setComposerSeed(text);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  /** A chat whose answer is being written now, as pressing Stop would leave it. */
  const stoppedHere = (s: ChatSession): ChatSession => {
    const run = pendingAnswerOf(s);
    if (!run) return s;
    return {
      ...s,
      turns: s.turns.map((t) => (t.id === run.turnId
        ? signVersion(toStoppedTurn(signWords(t, getTurnLive(run.turnId)), run.connectorPrivacy), run.runId, t.variants?.length ?? 0)
        : withoutPending(t, run.runId)))
    };
  };

  const handleDelete = (id: string) => {
    const scope = { owner: draftOwner, surface: 'chat' as const, id };
    const kept = latestSession(id);
    // An answer still being written is stopped with the chat: what came back would otherwise pass for a finished one.
    const gone = kept && isStreaming(id) ? stoppedHere(kept) : kept;
    abortStream(id);
    // Forget what was being written in it. A message that waited for that answer goes back in the box, before the rest.
    const { waiting, ...written } = readComposerDraft<ChatAttachment>(scope);
    const draft = {
      ...written,
      text: [waiting?.text, written.text].filter(Boolean).join('\n\n'),
      attachments: [...(waiting?.attachments ?? []), ...written.attachments]
    };
    const wasOpen = activeId === id;
    dropComposerDraft(scope);
    const taken = deleteChatSession(id);
    dropHotSession(id);
    const next = sessionsRef.current.filter((s) => s.id !== id);
    const fresh = next.length === 0 ? createEmptySession() : null;
    if (fresh) {
      void saveChatSession(fresh);
      commitSessions(() => [fresh]);
      setActiveId(fresh.id);
    } else {
      commitSessions(() => next);
      if (wasOpen) setActiveId(next[0].id);
    }
    if (!gone || (!gone.turns.length && !draft.text && !draft.attachments.length)) return;
    toast({
      title: 'Chat deleted',
      message: gone.title,
      action: {
        label: 'Undo',
        onClick: () => {
          if (!isChatSessionVisible(gone)) return; // somebody else signed in meanwhile
          const back = { ...settleLoadedTurns(gone), updatedAt: Date.now() };
          void restoreChatSession(back, taken);
          if (!aliveRef.current) putHotSession(back); // the page was left and opened again: the view that is there shows it
          if (draft.text || draft.attachments.length) changeComposerDraft(scope, () => draft);
          // The empty chat that stood in for the last one goes again, if nothing was begun in it. Only this view's own
          // list can say so: once the page was left, the chat may be in use in the view that is there now.
          const standIn = fresh && aliveRef.current && !latestSession(fresh.id)?.turns.length && !hasChatDraft(fresh.id) ? fresh.id : null;
          if (standIn) void deleteChatSession(standIn);
          commitSessions((prev) => (prev.some((s) => s.id === id) ? prev : [back, ...prev.filter((s) => s.id !== standIn)]));
          if (wasOpen || standIn) setActiveId(id);
        }
      }
    });
  };

  const handleRename = (id: string, title: string) => {
    // A manual rename locks the title — the AI auto-title must never clobber it.
    updateSession(id, (s) => ({ ...s, title, titleAuto: false, updatedAt: Date.now() }));
  };

  // After the first message, name the chat from what the user is actually trying to do
  // (a concise AI title) instead of the first 48 chars. Fire-and-forget + guarded: it
  // only adopts the result while the title is still auto (a manual rename wins).
  const autoTitleSession = async (sessionId: string, firstMessage: string, source?: ModelSourceId | null) => {
    try {
      const { title } = await generateChatTitle([{ role: 'user', content: firstMessage }], source ?? undefined);
      const next = title.trim();
      if (!next) return;
      updateSession(sessionId, (s) => (s.titleAuto === false ? s : quietTitle({ ...s, title: next, titleAuto: true, updatedAt: Date.now() })));
    } catch {
      /* keep the deterministic fallback title */
    }
  };

  const handleMoveToProject = (sessionId: string, projectId: string | null) => {
    updateSession(sessionId, (s) => ({ ...s, projectId, updatedAt: Date.now() }));
  };

  const handleSaveProject = (name: string, icon: string, color: string) => {
    const editing = projectModal?.editing;
    if (editing) {
      const updated: ChatProject = { ...editing, name, icon, color, updatedAt: Date.now() };
      void saveChatProject(updated);
      setProjectsList((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    } else {
      const project = createChatProject(name, icon, color);
      void saveChatProject(project);
      setProjectsList((prev) => [...prev, project]);
    }
    setProjectModal(null);
  };

  const handleDeleteProject = (projectId: string) => {
    const gone = projectsList.find((p) => p.id === projectId);
    const held = new Set(sessionsRef.current.filter((s) => s.projectId === projectId).map((s) => s.id));
    const unfiled = deleteChatProject(projectId);
    setProjectsList((prev) => prev.filter((p) => p.id !== projectId));
    // Reflect the unfiling locally (storage does the same).
    commitSessions((prev) => prev.map((s) => (s.projectId === projectId ? { ...s, projectId: null } : s)));
    if (!gone) return;
    toast({
      title: 'Project deleted',
      message: held.size ? `${gone.name}. Its ${held.size === 1 ? 'chat is' : `${held.size} chats are`} still in your list.` : gone.name,
      action: {
        label: 'Undo',
        onClick: () => {
          if (!isChatSessionVisible(gone)) return;
          setProjectsList((prev) => (prev.some((p) => p.id === projectId) ? prev : [...prev, gone].sort((a, b) => a.createdAt - b.createdAt)));
          // The unfiling writes each chat: filing them again comes after it. One moved elsewhere meanwhile stays there.
          void unfiled.then(() => restoreChatProject(gone)).then(() => {
            for (const s of sessionsRef.current) if (held.has(s.id) && !s.projectId) handleMoveToProject(s.id, projectId);
          });
        }
      }
    });
  };

  const handleSelectModel = (model: CatalogModel) => {
    setCatalog((prev) => (prev.has(model.id) ? prev : new Map(prev).set(model.id, model)));
    const supportsReasoning = getCapabilities(model).reasoning;
    if (activeId) {
      updateSession(activeId, (s) => ({
        ...s,
        autoMode: false,
        modelId: model.id,
        modelName: model.name,
        source: model.source,
        webSearch: model.source === 'openrouter' ? s.webSearch : false,
        reasoningLevel: supportsReasoning ? s.reasoningLevel : ('none' as ChatReasoningLevel),
        updatedAt: Date.now()
      }));
    }
    setShowModelPicker(false);
  };

  const handleSelectAuto = (lockedSource: ModelSourceId | null) => {
    if (activeId) {
      updateSession(activeId, (s) => ({
        ...s,
        autoMode: true,
        lockedSource,
        modelId: null,
        modelName: lockedSource ? `Auto · ${sourceLabel(lockedSource)}` : 'Auto',
        source: null,
        onlyThisModel: undefined,
        updatedAt: Date.now()
      }));
    }
    setShowModelPicker(false);
  };

  /** The chat's own model or an honest "it cannot", never another model in its place. */
  const handleOnlyThisModel = (on: boolean) => {
    if (activeId) updateSession(activeId, (s) => ({ ...s, onlyThisModel: on || undefined, updatedAt: Date.now() }));
  };

  // Choose a model: the picker, or — when Settings hides the in-chat selector — Settings → General → Model, where the
  // model is controlled then (setting the picker flag with the picker hidden showed nothing and locked the page).
  const openModelChoice = () => {
    if (showModelSelector) setShowModelPicker(true);
    else setSettingsTab('general');
  };

  const handleBranch = (turnId: string, chooseNewModel: boolean) => {
    if (!activeSession) return;
    const branched = branchSession(latestSession(activeSession.id) ?? activeSession, turnId);
    void saveChatSession(branched);
    commitSessions((prev) => [branched, ...prev]);
    setActiveId(branched.id);
    // "Branch + new model" opens the model choice on the freshly-branched session.
    if (chooseNewModel) openModelChoice();
  };

  useChatSettingsRequests(({ tab, accounts = [] }) => {
    setAccountsWanted(accounts);
    setSettingsTab(tab);
  });
  useAccountsLinked((ids) => {
    if (!accountsWanted.some((id) => ids.includes(id))) return;
    setAccountsWanted([]);
    setSettingsTab(null);
  });
  const closeSettings = () => {
    setAccountsWanted([]);
    setSettingsTab(null);
  };

  // Open the full settings panel (Memory / Agents / Tools) on the Memory tab.
  const handleEditMemory = () => setSettingsTab('memory');

  const handleStop = () => {
    if (!activeId) return;
    abortStream(activeId);
  };

  // Resolve which model/source/tools to use for a message. In Auto mode the app
  // picks the best model + the right tools per message; otherwise it uses the
  // session's pinned model (or a suggester override).
  // The models Auto may pick from: in scope, and from the chat's locked source when it has one.
  const autoCandidates = (): CatalogModel[] => autoCandidatesOf(catalog, activeSession?.lockedSource);

  const resolveRequest = (
    text: string,
    overrideModel?: CatalogModel,
    chat: ChatSession | null | undefined = openSession(),
    once?: OneTurn
  ): { reqModel?: string; reqSource?: ModelSourceId; reqTools: string[] } => {
    // The newest copy: a model chosen a moment ago (a failure card's way forward) counts for this request.
    const activeSession = chat;
    // "Retry with Auto": any model of any service, past a model or service held in Settings, for this turn alone.
    if (once?.anySource) return { reqTools: Array.from(new Set([...(activeSession?.tools || []), ...detectTools(text)])) };
    let reqModel = overrideModel ? overrideModel.id : activeSession?.modelId || undefined;
    let reqSource: ModelSourceId | undefined = overrideModel ? overrideModel.source : activeSession?.source || undefined;
    let reqTools = activeSession?.tools || [];
    if (activeSession?.autoMode && !overrideModel) {
      // Auto = the SERVER routes every turn (routes/chat.ts prepareChat): a fast model for quick
      // questions, a strong tool-capable model for real work, health-aware fallbacks, the free chain
      // under Free only. The client used to pin a model per message from a keyword scorer that
      // rewarded "free" and "huge context" — so Auto silently ran most chats on slow, rate-limited
      // free models (no connected accounts, no web grounding), a different one each message. That
      // was the inconsistency. Now Auto sends no model; a locked source still scopes the pick.
      reqModel = undefined;
      reqSource = activeSession.lockedSource || undefined;
      // Auto-enable the relevant tools, but HONOR the user's explicit connector/tool
      // toggles: auto-detection ADDS tools it thinks are relevant, it never silently
      // discards the ones the user turned on. (Previously Auto mode overwrote the user's
      // selection every message, so the toggles felt ignored / "always auto-enabled".)
      reqTools =
        reqSource === 'nvidia'
          ? []
          : Array.from(new Set([...(activeSession.tools || []), ...detectTools(text)]));
    }
    // A model locked in Settings fills in for Auto chats (and chats with no pinned model) —
    // that's what makes "lock the model from settings" take effect as a default. But it must
    // NEVER replace a model the user explicitly pinned on THIS chat: that silent swap was the
    // bug where switching between chats surfaced the wrong (previous/locked) model. A one-off
    // suggester/branch override still wins over both. (See services/chatModelResolve.ts.)
    const effectiveLock = applyLockedChatModel({
      locked: getLockedChatModel(),
      hasOverride: Boolean(overrideModel),
      autoMode: Boolean(activeSession?.autoMode),
      sessionModelId: activeSession?.modelId
    });
    if (effectiveLock) {
      reqModel = effectiveLock.id;
      reqSource = effectiveLock.source as ModelSourceId;
    }
    return { reqModel, reqSource, reqTools };
  };

  // Auto-memory: after each exchange, distill durable facts about the user and merge them
  // into their long-term memory in the background (logged-in users only). Runs from the
  // FIRST exchange — the previous "every other, skip the first" throttle meant something the
  // user said up front (name, location, what they're building) wasn't remembered until later.
  // It's cheap (a small, fast model call) and best-effort.
  const updateMemoryInBackground = (
    priorTurns: ChatTurn[],
    answerText: string,
    chatOwner: string | undefined,
    answerConnectorData = false,
    /**
     * The model source this turn ran on (reqSource, as the auto-title gets it): the merge runs on that
     * provider and its key, under the server's connected-account gates. In Auto (the session has no
     * source, locked or not) that is the source Auto picked, not the server's own pick.
     */
    source?: string
  ) => {
    if (!user?.id || !answerText.trim()) return;
    // Facts learned from a chat go into its OWNER's memory only: a chat still on screen after
    // another tab switched this browser to a different account must not teach that account.
    if (!isChatOwnedBy(chatOwner, user.id)) return;
    const recent: ChatRequestMessage[] = priorTurns
      .filter(isHistoryTurn)
      .slice(-5)
      .map(toRequestMessage);
    recent.push({ role: 'assistant', content: answerText, ...(answerConnectorData ? { connectorData: true } : {}) });
    const current = getChatMemory(user.id);
    void updateChatMemory(recent, current, { memoryConnected: isChatMemoryConnected(user.id), source })
      .then((res) => {
        const next = storeMemoryUpdate(user.id, current, res);
        if (next) setMemory(next);
      })
      .catch(() => {
        /* memory is best-effort */
      });
  };

  // Follow-up chips are bought ONCE per fresh answer (code-chat-followups-rebought): right after it is
  // finalized, for that answer version, and stored on it with the chat. FollowUpChips only renders
  // them, so opening, switching back to or reloading a chat never pays for them again. Only for the
  // chat's latest answer, the one chips show under: regenerating an older answer buys none. Best-effort:
  // a failure (or used-up usage: the server answers with none) leaves the answer without chips.
  const loadFollowUps = async (sessionId: string, turnId: string, source?: string) => {
    try {
      const s = latestSession(sessionId);
      const idx = s ? s.turns.findIndex((t) => t.id === turnId) : -1;
      const turn = s && idx >= 0 ? s.turns[idx] : undefined;
      if (!s || idx !== s.turns.length - 1 || !isAnswerTurn(turn)) return;
      const version = shownVariantIndex(turn);
      const res = await fetchFollowUps(followUpMessages({ turns: s.turns.slice(0, idx + 1) }), source);
      const chips = cleanFollowUps(res?.suggestions);
      updateSession(sessionId, (cur) => ({
        ...cur,
        turns: cur.turns.map((t) => (t.id === turnId ? withFollowUps(t, version, chips) : t)),
        updatedAt: Date.now()
      }));
    } catch {
      /* best-effort: no chips */
    }
  };

  // Core streaming generation, shared by first-send, regenerate and edit-resend.
  // `regenerateTurnId` reuses (and archives the prior answer of) an existing
  // assistant turn; otherwise a fresh assistant turn is appended.
  const runGeneration = (opts: Parameters<typeof generate>[0]): Promise<void> => {
    const run = generate(opts).finally(() => {
      if (runningAnswers.get(opts.sessionId) === run) runningAnswers.delete(opts.sessionId);
    });
    runningAnswers.set(opts.sessionId, run);
    return run;
  };
  const generate = async (opts: {
    sessionId: string;
    baseTurns: ChatTurn[];
    reqModel?: string;
    reqSource?: ModelSourceId;
    reqTools: string[];
    regenerateTurnId?: string;
    /** This run only: the thinking level (a light Retry of a "No answer came back" notice). */
    reasoningLevel?: ChatReasoningLevel;
    /** The run its question is already marked with (a message just sent). */
    run?: PendingAnswer;
    /** Nothing is asked: the answer of this run is picked up from the server, which may still be writing it. */
    pickUp?: PendingAnswer;
    /** What the person allowed for this run alone, on a card's button. */
    once?: OneTurn;
  }) => {
    const { sessionId, baseTurns, reqModel, reqSource, reqTools, regenerateTurnId, pickUp } = opts;
    // Bind to the TARGET session (captured at send time), not whatever chat happens to
    // be active when an async tick resolves — so switching/creating chats mid-stream
    // never crosses settings or output between conversations.
    const session = latestSession(sessionId);
    if (!session) return;

    // Busy and abortable from module scope: the reply keeps streaming (and is saved) if this view
    // unmounts, and a view mounted meanwhile sees the chat busy (services/chatStreams).
    const controller = new AbortController();
    putHotSession(session, { notify: false });
    beginStream(sessionId, controller);
    // Per-turn timing for observability (the chat_turn telemetry event below).
    const turnStartedAt = pickUp?.startedAt ?? Date.now();
    // This run, marked on its question until it has ended: a dropped connection, a reload or another device joins the
    // same answer under its id. Closing the connection no longer ends it on the server, so Stop (and deleting the chat)
    // is said there too.
    const run: PendingAnswer = pickUp ?? opts.run ?? newRun(regenerateTurnId);
    // The page that asked buys what follows an answer (its summary, chips and memory), also when it was reloaded meanwhile.
    if (!pickUp) rememberAsked(run.runId);
    const asksHere = !pickUp || askedHere(run.runId);
    lookedFor.add(run.runId);
    controller.signal.addEventListener('abort', () => {
      if (!(pickUp && endedByLeaving(controller.signal))) stopChatTurn(run.runId);
    }, { once: true });
    // The answer text on screen so far (a refusal after some of it streamed is not a notice).
    let streamedText = '';
    // The stream's `meta` said this turn may carry connected content: a reply the user stops (or that
    // is cut off) before `final` keeps that mark on its partial answer (toStoppedTurn).
    let metaConnectorPrivacy = pickUp?.connectorPrivacy === true;
    // Every word has been sent and only the receipt is still to come.
    let answerDone = false;

    // Live updates (deltas, traces) without a save: the final updateSession saves the whole turn.
    const setSessionState = (updater: (s: ChatSession) => ChatSession) => {
      const base = latestSession(sessionId);
      if (!base) return;
      const next = updater(base);
      putHotSession(next, { notify: !aliveRef.current });
      commitSessions((prev) => prev.map((s) => (s.id === sessionId ? next : s)));
    };

    // Reuse the existing assistant turn (regenerate) or append a fresh placeholder.
    const aiTurnId = run.turnId;
    turnWriters.set(aiTurnId, run.runId);
    const writes = () => turnWriters.get(aiTurnId) === run.runId;
    const tellLive = (patch: Parameters<typeof setTurnLive>[1]) => { if (writes()) setTurnLive(aiTurnId, patch); };
    // What has arrived is saved here every few seconds, and when the page is put away: closing it loses nothing.
    let partialSave: ReturnType<typeof setTimeout> | undefined;
    const savePartial = () => {
      clearTimeout(partialSave);
      partialSave = undefined;
      const now = latestSession(sessionId);
      if (now && isStreaming(sessionId)) void saveChatSessionHere(savableSession(now));
    };
    const offHidden = onPageHidden(() => { if (partialSave) savePartial(); });
    const patchTurn = (fn: (t: ChatTurn) => ChatTurn) => {
      if (!writes()) return;
      setSessionState((s) => ({ ...s, turns: s.turns.map((t) => (t.id === aiTurnId ? fn(t) : t)) }));
      partialSave ??= setTimeout(savePartial, PARTIAL_SAVE_MS);
    };
    /** The run is over: `fn` gives its turn as it stays, and the question no longer waits for it. Saved once, everywhere. */
    const endTurn = (fn: (t: ChatTurn) => ChatTurn, also?: (s: ChatSession) => Partial<ChatSession>) => {
      clearTimeout(partialSave);
      partialSave = undefined;
      if (!writes()) return;
      updateSession(sessionId, (s) => ({
        ...s,
        ...also?.(s),
        turns: s.turns.map((t) => (t.id === aiTurnId ? signVersion(fn(t), run.runId, t.variants?.length ?? 0) : withoutPending(t, run.runId))),
        updatedAt: Date.now()
      }));
    };

    // What the run is doing, for the line above the answer (TurnActivity). Kept out of the turn: it is never saved,
    // and a new stage re-renders that line alone. A version 1 server sends no `status`; the same facts are read from
    // the events it does send.
    let statusSeen = false;
    const nameFor = (id: string | undefined): string | undefined => (id ? catalog.get(id)?.name || prettyModelLabel(id) : undefined);
    tellLive({ phase: 'preparing', startedAt: turnStartedAt, phaseAt: turnStartedAt, modelName: nameFor(reqModel), model: reqModel });
    const enter = (phase: ChatPhase) => {
      if (getTurnLive(aiTurnId)?.phase !== phase) tellLive({ phase, ...(phase === 'writing' ? { fromName: undefined, reason: undefined } : {}) });
    };
    const onMeta = (meta: { connectorPrivacy?: boolean; model?: string }) => {
      if (meta.connectorPrivacy === true && !metaConnectorPrivacy) {
        metaConnectorPrivacy = true;
        setSessionState((s) => ({ ...s, turns: s.turns.map((t) => (t.pendingAnswer?.runId === run.runId ? { ...t, pendingAnswer: { ...t.pendingAnswer, connectorPrivacy: true } } : t)) }));
      }
      const model = meta.model || reqModel;
      tellLive({ accepted: true, model, modelName: nameFor(model), ...(statusSeen ? {} : { phase: 'asking' as const }) });
    };
    const onStatus = (e: ChatStatusEvent) => {
      statusSeen = true;
      tellLive(livePatchOf(e, nameFor));
    };
    // The server is starting, or this answer is being joined again after a drop.
    const onLink = (link: TurnLink) => {
      if (getTurnLive(aiTurnId)?.link !== (link === 'live' ? undefined : link)) tellLive({ link: link === 'live' ? undefined : link });
    };
    let attemptsNoted = 0;
    const onAttempt = (attempt: ChatAttempt) => {
      const before = getTurnLive(aiTurnId)?.attempts ?? [];
      // A picked-up answer tells its attempts again: each counts once.
      if (before.length >= attemptsNoted) {
        attemptsNoted = before.length + 1;
        noteModelAttempt(attempt);
      }
      tellLive({ attempts: [...before, attempt] });
    };
    const onAnswerDone = () => {
      answerDone = true;
      flushText();
      tellLive({ answerDone: true });
    };

    // Words arrive far faster than a screen can show them: everything that came since the last frame lands in one
    // update. Hidden tabs draw no frames, so a short timer stands in there. Flushed at once before anything that is
    // not a word (a reset, a step, the end), so the order on screen is the order it was sent in.
    let pendingText = '';
    let pendingThought = '';
    let cancelFrame: (() => void) | null = null;
    // What this answer costs, taken off the balance of the key it was sent with (services/sourceBalances.ts).
    let spend: ReturnType<typeof followChatSpend> | null = null;
    const flushText = () => {
      cancelFrame?.();
      cancelFrame = null;
      if (!pendingText && !pendingThought) return;
      const text = pendingText;
      const thought = pendingThought;
      pendingText = '';
      pendingThought = '';
      patchTurn((t) => ({
        ...t,
        ...(text ? { content: t.content + text } : {}),
        ...(thought ? { reasoning: (t.reasoning || '') + thought } : {})
      }));
    };
    const scheduleFlush = () => {
      if (cancelFrame) return;
      if (typeof requestAnimationFrame !== 'function' || document.hidden) {
        const id = setTimeout(flushText, 60);
        cancelFrame = () => clearTimeout(id);
      } else {
        const id = requestAnimationFrame(flushText);
        cancelFrame = () => cancelAnimationFrame(id);
      }
    };
    const wasThere = session.turns.some((t) => t.id === aiTurnId);
    if (wasThere) {
      setSessionState((s) => ({
        ...s,
        turns: s.turns.map((t) =>
          t.id === aiTurnId && pickUp && !t.error && (!t.variants?.length || t.variants[shownVariantIndex(t)]?.runId === run.runId)
            ? // What had arrived stays on screen until the answer is told again.
              { ...t, ...CLEARED, startedAt: turnStartedAt, durationMs: undefined }
            : t.id === aiTurnId
            ? // The previous version's chips stay on that version (a stopped regenerate shows none).
              {
                ...t, ...CLEARED, artifactState: namedOutcomes(outcomeSourceOf(t), t.artifacts),
                content: '', reasoning: undefined, error: false, followUps: undefined, startedAt: turnStartedAt, durationMs: undefined,
                artifacts: undefined, images: undefined, citations: undefined, toolEvents: undefined, notices: undefined, model: undefined,
                requestedModel: undefined, attempts: undefined, finishReason: undefined, partial: undefined,
                openTasks: undefined, gathered: undefined
              }
            : t
        )
      }));
    } else {
      setSessionState((s) => ({
        ...s,
        turns: [...s.turns, { id: aiTurnId, role: 'assistant', content: '', createdAt: turnStartedAt, startedAt: turnStartedAt }]
      }));
    }
    setSessionState((s) => ({ ...s, turns: withPending(s.turns, run) }));
    // A message just sent was saved with its mark already.
    if (!pickUp && !opts.run) {
      const asked = latestSession(sessionId);
      if (asked) void saveChatSession(savableSession(asked));
    }

    try {
      // The older turns go as their summary once the model needs the room (components/chat/context/contextPlan.ts).
      const context = latestSession(sessionId)?.context;
      const { messages: reqMessages, contextSummary } = requestHistory(baseTurns, context, roomOf(reqModel ? catalog.get(reqModel)?.contextLength : undefined, context));
      // Situational context (date/timezone/locale/units/coarse location) so the model
      // isn't flying blind on "today"/"latest"/"near me". Never prompts for permission.
      const clientContext = await gatherClientContext().catch(() => undefined);
      // Files attached to the CURRENT user turn — sent so server-side tools (run_python)
      // can read/convert/process them. Only THIS turn's files, not the whole history.
      // 'text' (pasted-block) attachments are skipped — they're already inlined into the
      // message by toRequestMessage, so sending them again would duplicate the payload.
      const currentUserTurn = [...baseTurns].reverse().find((t) => t.role === 'user');
      let imageIndex = 0;
      const turnAttachments = (currentUserTurn?.attachments || [])
        // A file too large for a message has no bytes on it: its words go below.
        .filter((a) => a.kind !== 'text' && a.dataUrl)
        .map((a) => ({
          name: a.name,
          mimeType: a.mimeType,
          ...(a.kind === 'image' ? { messageImageIndex: imageIndex++ } : { dataUri: a.dataUrl })
        }));
      // The current images travel once, as message parts. Keep recent pictures from prior turns
      // while they fit the same inline budget; their originals remain in local conversation history.
      let imageChars = turnAttachments.reduce((n, file) => n + ('dataUri' in file ? file.dataUri.length : 0), 0);
      for (let i = reqMessages.length - 1; i >= 0; i--) {
        const message = reqMessages[i];
        if (Array.isArray(message.content)) {
          message.content = message.content.map(part => {
            if (part.type !== 'image_url') return part;
            const length = part.image_url.url.length;
            if (i < reqMessages.length - 1 && imageChars + length > MAX_INLINE_ATTACHMENT_CHARS) return { type: 'text', text: '[Earlier image omitted to fit this request.]' };
            imageChars += length;
            return part;
          });
        }
      }
      // Pages of a scan go as pictures, when the answering model can look at them, on this request only.
      const answering = reqModel ? catalog.get(reqModel) : undefined;
      const seesPictures = reqModel ? Boolean(answering && getCapabilities(answering).imageInput) : deriveAutoFeatures(autoCandidatesOf(catalog, reqSource)).vision;
      const looks = seesPictures && currentUserTurn ? await pagePictures(baseTurns, currentUserTurn.content).catch(() => []) : [];
      const asksNow = reqMessages[reqMessages.length - 1];
      let imagesNow = Array.isArray(asksNow.content) ? asksNow.content.filter((part) => part.type === 'image_url').length : 0;
      for (const url of looks.flatMap((l) => l.pictures)) {
        if (imageChars + url.length > MAX_INLINE_ATTACHMENT_CHARS || imagesNow >= MAX_IMAGE_ATTACHMENTS) break;
        imagesNow += 1;
        imageChars += url.length;
        asksNow.content = [...(typeof asksNow.content === 'string' ? [{ type: 'text' as const, text: asksNow.content }] : asksNow.content), { type: 'image_url', image_url: { url } }];
      }
      // All the words of the chat's files, so the model can ask for the parts that are not in the messages.
      const inMessages = reqMessages.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : m.content.reduce((sum, part) => sum + (part.type === 'text' ? part.text.length : 0), 0)), 0);
      const { files, again } = await filesForRequest(baseTurns, {
        room: MAX_REQUEST_CHARS - imageChars - inMessages * 1.2,
        bytes: MAX_INLINE_ATTACHMENT_CHARS - imageChars,
        pictures: looks
      }).catch(() => ({ files: [], again: [] }));
      // The trip on this chat's board, so "make it 7 nights" changes that trip. Loaded only for a chat that has one.
      const trip = baseTurns.some((t) => t.artifacts?.some((a) => a.type === 'trip_board'))
        ? await import('../../services/tripContext').then((m) => m.tripContextOf(baseTurns)).catch(() => undefined)
        : undefined;
      // "Continue" carries what the unfinished answer above it had already found, so nothing is looked up twice.
      const unfinished = currentUserTurn?.content === CONTINUE_MESSAGE ? baseTurns[baseTurns.indexOf(currentUserTurn) - 1] : undefined;
      // The newest 3D design this chat shows, as it stands before this answer (a regenerate: before the answer being
      // replaced), so `build_3d_design` changes it part by part instead of starting again.
      const design3d = newestChatDesign(baseTurns);
      const reqBody = {
        messages: reqMessages,
        ...(contextSummary ? { contextSummary } : {}),
        // The same id on a Retry: the server ends a run of this turn it may still be serving first.
        turnId: aiTurnId,
        runId: run.runId,
        ...(unfinished?.gathered?.length ? { gathered: unfinished.gathered } : {}),
        model: reqModel,
        source: reqSource,
        ...(opts.once?.anySource ? { routing: 'auto' as const } : {}),
        ...(opts.once?.paidModel ? { allowPaidTurn: true as const } : {}),
        // "Only this model" (the picker) is about the chat's own model, not one picked for a single turn.
        ...(session.onlyThisModel && reqModel && reqModel === session.modelId ? { onlyThisModel: true } : {}),
        reasoningLevel: opts.reasoningLevel ?? session.reasoningLevel,
        webSearch: session.webSearch,
        systemPrompt: turnSystemPrompt(user?.id, session.systemPrompt, {
          id: reqModel,
          isFree: reqModel ? catalog.get(reqModel)?.isFree : undefined,
          source: reqSource
        }),
        // The long-term memory is flagged as distilled from connected content: the server keeps it off
        // every turn that withholds connected content, and a paid turn carrying it denies data collection.
        ...(isChatMemoryConnected(user?.id) ? { memoryConnected: true } : {}),
        // The board card saves what it is given (artifacts/LiveBoardCard), so an answer may bring one.
        clientContext: { ...clientContext, savesBoards: true },
        ...(reqTools.length ? { tools: reqTools } : {}),
        // Custom agents only matter to the swarm (mode or tool); send them only then.
        ...((session.swarm || reqTools.includes('run_agent_swarm')) && customAgents.length ? { customAgents } : {}),
        ...((session.mcpServers || []).length ? { mcpServers: getMcpServersByIds(session.mcpServers || []) } : {}),
        ...(turnAttachments.length || again.length ? { attachments: [...turnAttachments, ...again].slice(0, MAX_IMAGE_ATTACHMENTS) } : {}),
        ...(files.length ? { files } : {}),
        ...(trip ? { trip } : {}),
        ...(design3d ? { design3d } : {}),
        ...(session.dreamstreamAccess ? { dreamstreamContext: buildDreamStreamContext(projects) } : {})
      };
      const onDelta = (chunk: string) => {
        streamedText += chunk;
        pendingText += chunk;
        if (!statusSeen) enter('writing');
        scheduleFlush();
      };
      // The reasoning trace streams too, so the person sees the model thinking.
      const onReasoning = (chunk: string) => {
        pendingThought += chunk;
        if (!statusSeen && !streamedText) enter('thinking');
        scheduleFlush();
      };
      // A new round is starting after tools ran: what was written before them (narration) is cleared, so it doesn't
      // pile up above the real answer.
      const onReset = () => {
        flushText();
        streamedText = '';
        if (!statusSeen) enter('asking');
        patchTurn((t) => ({ ...t, content: '', reasoning: undefined }));
      };

      // Live plan/agent trace → a swarm_trace artifact on the turn (shared by the swarm
      // path and swarm-backed recipes like /research and /market).
      const onTrace = (trace: unknown) => {
        flushText();
        if (!statusSeen && !streamedText) enter('tools');
        patchTurn((t) => ({ ...t, artifacts: [{ type: 'swarm_trace', data: trace }, ...((t.artifacts || []).filter((a) => a.type !== 'swarm_trace'))] }));
      };

      // Each tool as it starts and settles: shown by the line above the answer, and kept on the turn only until the
      // server's own list of what ran arrives with the final.
      const onAgentStep = (event: AgentActivityEvent) => {
        flushText();
        if (!statusSeen) enter('tools');
        patchTurn((t) => ({ ...t, activity: applyAgentStep(t.activity ? { steps: t.activity, done: false } : undefined, event).steps }));
      };

      // A card that is ready before the answer is. The final's list replaces these.
      const early = new Map<string, ChatArtifactEvent>();
      const onArtifact = (event: ChatArtifactEvent) => {
        flushText();
        early.set(event.key, event);
        const ready = Array.from(early.values()).sort((x, y) => x.round - y.round || x.index - y.index).map((e) => e.artifact as ChatArtifact);
        patchTurn((t) => ({ ...t, artifacts: [...(t.artifacts || []).filter((a) => a.type === 'swarm_trace'), ...ready] }));
      };

      // The answer is told again from its start (it was joined after a drop or a reload): forget what was collected.
      const onResumed = () => {
        cancelFrame?.();
        cancelFrame = null;
        pendingText = '';
        pendingThought = '';
        streamedText = '';
        answerDone = false;
        early.clear();
        tellLive({ attempts: [], answerDone: false });
        patchTurn((t) => ({ ...t, content: '', reasoning: undefined, activity: undefined, artifacts: undefined }));
      };

      // Three ways to an answer: one already under way, the agent swarm, or a normal stream.
      // Auto sends no source (the server routes, OpenRouter first), so the swarm runs there too.
      const useSwarm = Boolean(session.swarm) && (reqSource === 'openrouter' || !reqSource);
      const handlers = { signal: controller.signal, onMeta, onStatus, onAttempt, onArtifact, onAnswerDone, onDelta, onReasoning, onReset, onAgentStep, onTrace, onLink, onResumed };
      spend = followChatSpend(reqSource, isAdmin);
      const res = pickUp
        ? await resumeChatTurn(run.runId, handlers)
        : useSwarm
          ? await runSwarmStream(reqBody, handlers)
          : await sendChatMessageStream(reqBody, handlers);
      flushText();
      // An answer picked up may already be in the balance (another page counted it): that is looked up, not taken off again.
      if (pickUp) spend.ended(true, res);
      else spend.answered(res);

      // Finalize: snapshot this answer as a variant and show it as the active one.
      const took = Date.now() - turnStartedAt;
      // An answer picked up later was ready before now: its own attempts say how long it took.
      const worked = pickUp ? res.attempts?.reduce((ms, a) => ms + a.ms, 0) : undefined;
      endTurn((t) => withAnswer(t, res, worked ? Math.min(worked, took) : took), (s) => withReceipt(s, res.context));
      // Now the label card is in the chat: the list of chats must not name the medicine.
      updateSession(sessionId, quietTitle);
      // The answer is saved: a chime and a toast if the person is elsewhere (a question or a confirm says so, unless it
      // was settled while the answer was still arriving).
      const landed = latestSession(sessionId)?.turns.find((t) => t.id === aiTurnId);
      const artifacts = landed?.artifacts
        ? withoutSettledCards({ sessionId, turnId: aiTurnId, passed: false, busy: false, settle: () => {}, ...outcomeSourceOf(landed) }, landed.artifacts)
        : res.artifacts;
      chatAnswered({ sessionId, turnId: aiTurnId, artifacts });
      // Fold the tools that ran into local usage analytics (Settings → Tools).
      recordToolEvents(res.toolEvents);
      const asked = res.attempts;
      // Per-turn observability: capture a COMPACT success event (no message content) so
      // chat quality/latency/model/tool patterns are analyzable in the admin dashboard.
      captureEvent({
        eventType: 'chat_turn',
        severity: 'info',
        source: 'ai_chat',
        sessionId,
        metadata: {
          model: res.model,
          requestedModel: res.requestedModel || reqModel,
          source: reqSource,
          reasoningLevel: session.reasoningLevel,
          webSearch: Boolean(session.webSearch),
          swarm: Boolean(session.swarm),
          pickedUp: Boolean(pickUp),
          regenerate: Boolean(regenerateTurnId),
          latencyMs: Date.now() - turnStartedAt,
          toolCount: res.toolEvents?.length || 0,
          toolsFailed: res.toolEvents?.filter((e) => !e.ok).length || 0,
          citations: res.citations?.length || 0,
          notices: res.notices?.length || 0,
          contentLength: (res.text || '').length,
          empty: !((res.text || '').trim()),
          // What the server's model health starts from after it has slept (services/telemetryAnalytics.ts).
          ttftMs: asked?.find((a) => a.ok)?.ttftMs,
          missed: missedModels(asked)
        }
      });
      const mapArtifact = res.artifacts?.find((a) => a.type === 'map');
      // Only a panel that is already open beside the chat changes to the new map: it never opens by itself over the
      // answer being read.
      if (mapArtifact && sessionId === activeIdRef.current && window.matchMedia('(min-width: 1024px)').matches) {
        setPanel((open) => (open?.type === 'map' ? mapArtifact : open));
      }
      // The same for a 3D design open beside the chat: it follows the design the answer left (its last one), so the
      // object the person is turning is the one they just asked to change.
      const designArtifact = lastDesignArtifact(res.artifacts);
      if (designArtifact && sessionId === activeIdRef.current && window.matchMedia('(min-width: 1024px)').matches) {
        setPanel((open) => (open?.type === 'design_3d' ? designArtifact : open));
      }
      // Learn durable facts about the user from this exchange (background, throttled).
      // Neither this nor the chips nor the summary for an answer that was asked elsewhere: that page buys them for it.
      if (asksHere) updateMemoryInBackground(baseTurns, res.text || '', session.ownerUserId, res.connectorData === true, reqSource);
      // Free books and papers this answer found go to the person's library (services/library/autoSave.ts).
      void keepFromAnswer(res, { chatId: sessionId, turnId: aiTurnId, connected: res.connectorData === true });
      // The chips for this answer, bought once (on the source the turn ran on, as the memory merge).
      if (asksHere && (res.text || '').trim()) void loadFollowUps(sessionId, aiTurnId, reqSource);
      // Room for the next question, made now so that nobody waits for it then.
      if (asksHere) void contextControls.afterAnswer(sessionId);
    } catch (err) {
      flushText();
      if (controller.signal.aborted) {
        // The account left a page that had only joined this answer: it goes on where it was asked, and nothing is said here.
        if (pickUp && endedByLeaving(controller.signal)) return;
        // Stopped mid-run: settle the live agent trace so its card doesn't spin forever, and keep the
        // connected-content mark on the partial answer that stays (it is sent back as history).
        endTurn((t) => toStoppedTurn(signWords(t, getTurnLive(aiTurnId)), metaConnectorPrivacy));
        return;
      }
      if (err instanceof TurnNotKeptError) {
        // The server no longer has it. Another page or device may have finished it meanwhile: what it saved is the answer.
        await Promise.race([refreshChatSession(sessionId), new Promise((r) => setTimeout(r, LOOK_ELSEWHERE_MS))]);
        const stored = await getChatSession(sessionId);
        const there = stored?.turns.find((t) => t.id === aiTurnId);
        // What this page said about it when the connection was lost is not an answer.
        const saidHere = there?.interrupted?.runId === run.runId;
        if (stored && there && !saidHere && pendingAnswerOf(stored)?.runId !== run.runId) {
          setSessionState((s) => ({
            ...mergeChats({ ...s, turns: s.turns.filter((t) => t.id !== aiTurnId).map((t) => withoutPending(t, run.runId)) }, stored),
            rev: stored.rev
          }));
          return;
        }
        const lost = (s: ChatSession): ChatSession => ({
          ...s,
          turns: s.turns.flatMap((raw) => {
            const t = withoutPending(raw, run.runId);
            if (t.id !== aiTurnId) return [t];
            if (!wasThere && isBlankRun(t)) return [];
            return [notKept(toInterruptedTurn(t, { kind: 'connection-lost', message: INTERRUPTED_COPY['connection-lost'] }, metaConnectorPrivacy), run.runId)];
          })
        });
        // Shown, not saved: it may still be running where it was asked. Nothing of it here leaves the question as it was.
        // This page's own card is saved again, so it stops offering an answer that nobody has.
        if (saidHere) updateSession(sessionId, (s) => ({ ...lost(s), updatedAt: Date.now() }));
        else setSessionState(lost);
        return;
      }
      // The calm refusals of connected-account privacy (a free model would have received this
      // chat's connected content, or usage is used up and the free fallback is off for it): nothing
      // was sent or spent, so the turn becomes an info notice with two ways forward — never an
      // error turn, never "Couldn't complete that", never part of the history sent back.
      const notice = streamedText.trim() ? null : connectedDataNoticeOf(err);
      if (notice) {
        captureEvent({
          eventType: 'chat_connected_data_notice',
          severity: 'info',
          source: 'ai_chat',
          sessionId,
          metadata: { kind: notice.kind, requestedModel: reqModel, source: reqSource, swarm: Boolean(session.swarm) }
        });
        endTurn((t) => toNoticeTurn(t, notice));
        return;
      }
      // The server took the turn and then the connection dropped, or the model answered with nothing
      // (code-chat-silent-rerun). Nothing is re-run behind the person's back: with no answer on screen
      // the turn becomes a calm notice with Retry, or, for a regenerate, the earlier answer comes back
      // with a note (toInterruptedTurn). A partial answer stays (with its own Retry) and its note says
      // the rest didn't arrive. Either way an interruption, not a failure (info, not chat_failed).
      const cut = interruptedNoticeOf(err);
      const partialCut = Boolean(cut && streamedText.trim());
      if (cut) {
        // Every word had arrived and only the receipt was lost: a whole answer, with nothing to say about it.
        const whole = partialCut && answerDone;
        captureEvent({
          eventType: 'chat_turn_interrupted',
          severity: 'info',
          source: 'ai_chat',
          sessionId,
          metadata: {
            kind: cut.kind,
            partial: partialCut,
            whole,
            requestedModel: reqModel,
            source: reqSource,
            reasoningLevel: session.reasoningLevel,
            swarm: Boolean(session.swarm),
            latencyMs: Date.now() - turnStartedAt
          }
        });
        const answeredBy = getTurnLive(aiTurnId)?.model;
        // What arrived stays history, like a stopped answer: it keeps the connected-content mark.
        endTurn((t) =>
          whole
            ? toWholeTurn(t, { model: answeredBy, durationMs: Date.now() - turnStartedAt }, metaConnectorPrivacy)
            : toInterruptedTurn(signWords(t, getTurnLive(aiTurnId)), { ...cut, runId: cut.canPickUp ? run.runId : undefined }, metaConnectorPrivacy)
        );
        chatAnswered({ sessionId, turnId: aiTurnId, ...(whole ? {} : { failed: true }) });
        return;
      }
      const live = getTurnLive(aiTurnId);
      const failedModel = live?.model ?? reqModel;
      const failure = classifyChatFailure(err, {
        online: typeof navigator === 'undefined' ? undefined : navigator.onLine,
        model: failedModel,
        modelName: live?.modelName ?? nameFor(failedModel)
      });
      // Record the failed chat (with its session/turn + model) so every failure is
      // collected for analysis, not just shown to the user and forgotten.
      captureError(err, {
        eventType: 'chat_failed',
        source: 'ai_chat',
        sessionId,
        message: friendlyChatError(err),
        metadata: {
          turnId: aiTurnId,
          kind: failure.kind,
          code: failure.code,
          model: failure.model,
          failedModel: failure.model,
          missed: missedModels(failure.attempts?.slice(0, -1)),
          // The person's key or this message was the cause, not the model: the day's record of models leaves it out.
          ...(failure.attempts?.length && !countsForHealth(failure.attempts[failure.attempts.length - 1]) ? { aboutModel: false } : {}),
          requestedModel: reqModel,
          source: reqSource,
          reasoningLevel: session.reasoningLevel,
          webSearch: Boolean(session.webSearch),
          swarm: Boolean(session.swarm),
          latencyMs: Date.now() - turnStartedAt
        }
      });
      endTurn((t) => toFailedTurn(t, failure, metaConnectorPrivacy));
      chatAnswered({ sessionId, turnId: aiTurnId, failed: true });
    } finally {
      cancelFrame?.();
      clearTimeout(partialSave);
      offHidden();
      spend?.ended(getTurnLive(aiTurnId)?.accepted === true);
      if (writes()) {
        turnWriters.delete(aiTurnId);
        clearTurnLive(aiTurnId);
      }
      endStream(sessionId, controller);
      noteGeneration(false);
    }
  };

  /**
   * Send a message: `model` overrides the chat's model for this turn, `turnId` is the id the composer gave it (so a
   * late answer can be matched to the turn). `false` when nothing was sent (the composer gets its draft back).
   */
  const handleSend = async (text: string, attachments: ChatAttachment[], opts: { model?: CatalogModel; turnId?: string; chatId?: string } = {}): Promise<boolean> => {
    const overrideModel = opts.model;
    // A question from the reader names its chat: another one may be open by the time it goes.
    const activeSession = opts.chatId ? latestSession(opts.chatId) : openSession();
    if (!activeSession) return false;
    if (!text && attachments.length === 0) return false;

    const sessionId = activeSession.id;
    // `busy` is React state and flips a tick late, so a mobile double-tap (touchend +
    // click) can fire two sends before it updates — which is how a chat ends up with two
    // identical user turns. The stream registry is set synchronously when a generation starts
    // (and outlives this view), so it's the reliable guard against a duplicate in-flight send.
    if (isStreaming(sessionId)) return false;
    // The newest turns, not this render's: a card may have just recorded its outcome on its turn
    // (the clarify card records "sent" and then posts its answers in the same tick).
    const current = latestSession(sessionId) ?? activeSession;
    const { reqModel, reqSource, reqTools } = resolveRequest(text, overrideModel, activeSession);
    // Files, and books from the library, go with the passages that fit this question.
    attachments = attachmentsForSend(attachments, current.turns, text, sessionId);

    // Marked with the run that answers it before anything is sent, and saved with that mark.
    const run = newRun();
    const userTurn: ChatTurn = {
      id: typeof opts.turnId === 'string' && opts.turnId ? opts.turnId : crypto.randomUUID(),
      role: 'user',
      content: text,
      attachments: attachments.length ? attachments : undefined,
      createdAt: Date.now(),
      pendingAnswer: run
    };
    const isFirst = current.turns.length === 0;
    const baseTurns = [...current.turns, userTurn];

    updateSession(sessionId, (s) => ({
      ...s,
      turns: [...s.turns.map((t) => withoutPending(t)), userTurn],
      title: isFirst && text ? deriveSessionTitle(text) : s.title,
      titleAuto: isFirst && text ? true : s.titleAuto,
      updatedAt: Date.now()
    }));

    // Kick off the AI title from the user's intent (non-blocking) the moment we have
    // their first message — the deterministic title shows instantly, the better one
    // swaps in a beat later.
    if (isFirst && text) void autoTitleSession(sessionId, text, reqSource);
    void noteAsked(attachments, { chatId: sessionId, turnId: userTurn.id });

    await runGeneration({ sessionId, baseTurns, reqModel, reqSource, reqTools, run });
    return true;
  };

  /** The last question again, when nothing answers it any more: the same words, sent on the person's tap. */
  const handleAnswerLast = async () => {
    const open = openSession();
    if (!open || isStreaming(open.id)) return;
    const { turns } = latestSession(open.id) ?? open;
    const last = turns[turns.length - 1];
    if (last?.role !== 'user') return;
    const { reqModel, reqSource, reqTools } = resolveRequest(last.content);
    await runGeneration({ sessionId: open.id, baseTurns: turns, reqModel, reqSource, reqTools });
  };

  // Library → "Use in a new chat": open a fresh chat and hand the composer the picked
  // file as an attachment. The composer listens for `dreamstream:attach` and adds it to
  // the draft so the user can ask about it. Works for both uploaded files (data URLs) and
  // generated/searched images (remote URLs — vision models accept those too).
  //
  // Always a NEW chat with the open chat's settings (a reused blank chat could carry any model). A picture into a chat
  // that could not see it (pinned to a model that cannot, or Auto limited to a source with no model that can) starts on
  // Auto over every source instead, which picks one that can. The file travels with the chat (`composerAttachment`),
  // so it is attached as the composer opens.
  const handleUseLibraryItem = (item: LibraryItem) => {
    const image = item.kind !== 'file';
    const base = openSession();
    const pinned = base && !base.autoMode && base.modelId ? catalog.get(base.modelId) : undefined;
    // What the new chat would see with these settings (the features rule above): a chat with no model of its own and
    // no Auto sees nothing.
    const sees = pinned
      ? getCapabilities(pinned).imageInput
      : base && !base.autoMode
        ? false
        : deriveAutoFeatures(autoCandidatesOf(catalog, base?.lockedSource)).vision;
    const blind = image && !sees;
    startFreshChat(blind ? { autoMode: true, lockedSource: null, modelId: null, modelName: 'Auto', source: null } : {});
    setComposerAttachment({
      name: item.name,
      mimeType: item.mimeType || (image ? 'image/*' : 'application/octet-stream'),
      dataUrl: item.url,
      kind: image ? 'image' : 'document',
      ...(item.connected ? { connected: true as const } : {})
    });
  };

  // Regenerate an assistant turn: re-run the prompt that produced it, keeping the
  // prior answer(s) as selectable versions.
  const handleRegenerate = async (turnId: string, overrideModel?: CatalogModel, chatId?: string, once?: OneTurn) => {
    // (A "No answer came back" notice on a medium/high-thinking turn retries once with light thinking.)
    // The stream registry, not this render's `busy`: a retry that first stopped a run arrives here a moment later,
    // for the chat it was tapped in (`chatId`), which may not be the one on screen by then.
    const activeSession = chatId ? latestSession(chatId) : openSession();
    if (!activeSession || isStreaming(activeSession.id)) return;
    const turns = (latestSession(activeSession.id) ?? activeSession).turns;
    const idx = turns.findIndex((t) => t.id === turnId);
    if (idx < 0 || turns[idx].role !== 'assistant') return;

    // Preserve the existing answer as version 1 if it isn't already tracked (older
    // turns predate variant history), so regenerating never discards it. A notice, or the card of
    // a reply that never came, is not an answer: re-running it replaces it.
    const target = turns[idx];
    const wasAnswer = !target.error && !target.notice && Boolean(target.content.trim() || target.artifacts?.length || target.images?.length);
    if ((!target.variants || target.variants.length === 0) && wasAnswer) {
      const seed = versionOf(target);
      updateSession(activeSession.id, (s) => ({
        ...s,
        turns: s.turns.map((t) => (t.id === turnId ? { ...t, variants: [seed], activeVariant: 0 } : t))
      }));
    }

    // The conversation up to (but excluding) this assistant turn is the prompt context.
    const baseTurns = turns.slice(0, idx);
    const lastUser = [...baseTurns].reverse().find((t) => t.role === 'user');
    const { reqModel, reqSource, reqTools } = resolveRequest(lastUser?.content || '', overrideModel, activeSession, once);
    const reasoningLevel = target.interrupted?.kind === 'no-answer' && target.interrupted.lightRetry ? ('none' as ChatReasoningLevel) : undefined;
    await runGeneration({ sessionId: activeSession.id, baseTurns, reqModel, reqSource, reqTools, regenerateTurnId: turnId, reasoningLevel, once });
  };

  /** Look on the server for the answer of a run this page is not (or no longer) following. Nothing is asked again. */
  const pickUpAnswer = (session: ChatSession, pending: PendingAnswer): Promise<void> => {
    const at = session.turns.findIndex((t) => t.id === pending.turnId);
    // The service it was most likely asked on: what follows the answer runs there too, as after any other answer.
    const { reqSource } = resolveRequest('', undefined, session);
    return runGeneration({ sessionId: session.id, baseTurns: at < 0 ? session.turns : session.turns.slice(0, at), reqSource, reqTools: [], pickUp: pending });
  };

  /** The run behind a "Connection lost" card, while the server may still keep its answer. */
  const lostRunOf = (t: ChatTurn | undefined): PendingAnswer | null => {
    if (!t?.interrupted?.runId) return null;
    const pending: PendingAnswer = { turnId: t.id, runId: t.interrupted.runId, startedAt: t.startedAt ?? t.createdAt, ...(t.connectorData ? { connectorPrivacy: true } : {}) };
    return mayStillBeKept(pending) ? pending : null;
  };

  /**
   * Answers that a reload, another device or a lost connection left on the server come back by themselves. Called when the
   * chats have loaded, after the sync, and when the person comes back: never on a clock.
   */
  const lookForAnswers = () => {
    for (const row of sessionsRef.current) {
      const session = latestSession(row.id) ?? row;
      if (isStreaming(session.id) || !isChatSessionVisible(session)) continue;
      const pending = pendingAnswerOf(session);
      const left = pending && mayStillBeKept(pending) && !lookedFor.has(pending.runId) ? pending : null;
      // One this page followed until the connection was gone: another look each time the person is back.
      const lost = session.id === activeIdRef.current ? lostRunOf(session.turns[session.turns.length - 1]) : null;
      const run = left ?? lost;
      if (run) void pickUpAnswer(session, run);
    }
  };

  /**
   * "Send when I am back online": each message the person asked that for goes out once, in the chat it belongs to. A chat
   * with several sends them in the order they were written, each after the answer to the one before.
   */
  const sendWaiting = async () => {
    for (const { id } of sessionsRef.current) {
      for (;;) {
        const session = latestSession(id);
        const waiting = session?.turns.find((t) => t.failure?.waiting);
        if (!session || !waiting || !isChatSessionVisible(session)) break;
        if (isStreaming(id)) {
          const running = runningAnswers.get(id);
          if (!running) break;
          await running.catch(() => {});
          continue;
        }
        setWaiting(id, waiting.id, false);
        await handleRegenerate(waiting.id, undefined, id);
        // The connection went again before it left: it and the ones after it wait on.
        if (latestSession(id)?.turns.find((t) => t.id === waiting.id)?.failure?.kind === 'offline') {
          setWaiting(id, waiting.id, true);
          return;
        }
      }
    }
  };
  const setWaiting = (sessionId: string, turnId: string, on: boolean) => updateSession(sessionId, (s) => ({
    ...s,
    turns: s.turns.map((t) => {
      if (t.id !== turnId || !t.failure) return t;
      const { waiting: _was, ...failure } = t.failure;
      return { ...t, failure: on ? { ...failure, waiting: true as const } : failure };
    })
  }));

  const catchUp = useStableActions({
    look: () => lookForAnswers(),
    back: (online: boolean) => {
      if (!online) return;
      lookForAnswers();
      void sendWaiting();
    },
    // What another tab or device added to a chat meanwhile: the open one, once for each return, and one that is chosen in
    // the list, which holds it as this page last saw it. An answer being written there is then followed here.
    fresh: (online: boolean, id = activeIdRef.current) => {
      if (online && id) void refreshChatSession(id).then(() => lookForAnswers());
    }
  });
  useEffect(() => {
    if (!initialized) return undefined;
    catchUp.back(typeof navigator === 'undefined' || navigator.onLine !== false);
    return onReturn((info) => {
      catchUp.back(info.online);
      catchUp.fresh(info.online);
    });
  }, [initialized, catchUp]);

  /**
   * The ways forward a failed or slow answer offers besides Retry (TurnNotice.tsx), each on the person's tap.
   *  - faster: a measured quicker model that costs no more than the one that was asked; none known opens the picker.
   *    On an answer still being written, that run is stopped first.
   *  - use-auto: this chat goes back to Auto, and the message is sent again, this once past a model or service held in
   *    Settings (that is what could not answer).
   *  - allow-paid: Free only stays on; this one message may go to a paid model.
   *  - choose-model: the picker; the card's Retry then names the chosen model.
   *  - pick-up: the server may still have the answer; asking for it again costs nothing.
   *  - when-online: a message that never left the device is sent once, when the connection is back (cancel-wait: not).
   */
  /** Chats a quicker model is being looked for in: a second tap asks for nothing more. */
  const findingFaster = useRef(new Set<string>());
  const handleFailureAction = async (turnId: string, action: TurnFailureAction) => {
    const open = openSession();
    if (!open) return;
    if (action === 'open-keys') {
      requestAccountSettings('settings');
      return;
    }
    if (action === 'choose-model') {
      openModelChoice();
      return;
    }
    if (action === 'use-auto') {
      handleSelectAuto(null);
      await handleRegenerate(turnId, undefined, open.id, { anySource: true });
      return;
    }
    if (action === 'allow-paid') {
      await handleRegenerate(turnId, undefined, open.id, { paidModel: true });
      return;
    }
    if (action === 'new-chat') {
      handleNew();
      setView('chat');
      return;
    }
    if (action === 'sign-in') {
      requestSignIn();
      return;
    }
    if (action === 'when-online' || action === 'cancel-wait') {
      setWaiting(open.id, turnId, action === 'when-online');
      return;
    }
    const turn = open.turns.find((t) => t.id === turnId);
    if (action === 'pick-up') {
      const lost = lostRunOf(turn);
      if (lost && !isStreaming(open.id)) await pickUpAnswer(latestSession(open.id) ?? open, lost);
      return;
    }
    if (findingFaster.current.has(open.id)) return;
    findingFaster.current.add(open.id);
    const writingThis = () => isStreaming(open.id) && pendingAnswerOf(latestSession(open.id) ?? open)?.turnId === turnId;
    const running = writingThis();
    if (running) setTurnLive(turnId, { findingFaster: true });
    try {
      const slowId = getTurnLive(turnId)?.model ?? turn?.failure?.model ?? turn?.model ?? open.modelId ?? undefined;
      const faster = pickFasterModel(slowId, autoCandidatesOf(catalog).filter((m) => isModelSourceUsable(m.source)), await fetchModelSpeed(), {
        freeOnly: isFreeOnly(),
        // A chat with connected-account content is never sent to a free model (connectorPrivacy.ts).
        avoidFree: open.turns.some(turnCarriesConnectorData)
      });
      // The answer ended while one was looked for: it is there to read, and nothing more is asked.
      if (running && !writingThis()) return;
      if (!faster) {
        openModelChoice();
        return;
      }
      if (isStreaming(open.id)) abortStream(open.id);
      await runningAnswers.get(open.id)?.catch(() => {});
      void handleRegenerate(turnId, faster, open.id);
    } finally {
      findingFaster.current.delete(open.id);
      if (getTurnLive(turnId)?.findingFaster) setTurnLive(turnId, { findingFaster: undefined });
    }
  };

  // The calm connected-data notice's actions (connectorPrivacy.ts CONNECTED_DATA_ACTIONS).
  //  - "Use a standard model": resolved from the model the resend would actually use
  //    (standardModelAction): Auto's free pick is replaced by Auto's best standard pick and the
  //    refused message is sent again (Free only stays as it is); a free model the user chose (pinned,
  //    or locked in Settings) opens the model picker; with no model named, Free only chose the free
  //    model, so it is turned off and the message sent again; a model that is already standard (the
  //    user just picked one) sends it again.
  //  - "New chat": a fresh chat with no connected content keeps working on free models.
  //  - "API keys": Settings → API keys (the usage refusal's other way forward).
  const handleNoticeAction = (turnId: string, action: ConnectedDataAction) => {
    if (action === 'new-chat') {
      handleNew();
      setView('chat');
      return;
    }
    if (action === 'api-keys') {
      try {
        requestAccountSettings('settings');
      } catch {
        /* navigation unavailable */
      }
      return;
    }
    if (!activeSession) return;
    const idx = activeSession.turns.findIndex((t) => t.id === turnId);
    if (idx < 0) return;
    const lastUser = [...activeSession.turns.slice(0, idx)].reverse().find((t) => t.role === 'user');
    const text = lastUser?.content || '';
    const lock = applyLockedChatModel({
      locked: getLockedChatModel(),
      hasOverride: false,
      autoMode: Boolean(activeSession.autoMode),
      sessionModelId: activeSession.modelId
    });
    const { reqModel, reqSource } = resolveRequest(text);
    const plan = standardModelAction({
      freeOnly: isFreeOnly(),
      auto: Boolean(activeSession.autoMode) && !lock,
      reqModel,
      reqSource,
      modelIsFree: reqModel ? catalog.get(reqModel)?.isFree : undefined,
      text,
      candidates: autoCandidates()
    });
    if (plan.kind === 'pick-model') {
      openModelChoice();
      return;
    }
    if (plan.freeOnlyOff) setFreeOnly(false);
    void handleRegenerate(turnId, plan.overrideModel);
  };

  // Edit a user message and resend: replace its text, drop everything after it, and
  // generate a fresh answer.
  const handleEditUserMessage = async (turnId: string, newText: string) => {
    const activeSession = openSession();
    if (!activeSession || isStreaming(activeSession.id)) return;
    const text = newText.trim();
    if (!text) return;
    const turns = (latestSession(activeSession.id) ?? activeSession).turns;
    const idx = turns.findIndex((t) => t.id === turnId);
    if (idx < 0 || turns[idx].role !== 'user') return;

    const sessionId = activeSession.id;
    const run = newRun();
    // The passages that went with the old words were chosen for them: choose again. What was added for them goes.
    const kept = (turns[idx].attachments ?? []).filter((a) => a.library?.part !== 'more' && a.file?.part !== 'more');
    const attachments = attachmentsForSend(kept, turns.slice(0, idx), text, sessionId);
    const editedTurn: ChatTurn = { ...turns[idx], content: text, attachments: attachments.length ? attachments : undefined, pendingAnswer: run, editedAt: run.startedAt };
    const baseTurns = [...turns.slice(0, idx), editedTurn];
    const dropped = turns.slice(idx + 1).map((t) => t.id);
    updateSession(sessionId, (s) => ({ ...s, turns: baseTurns, removedTurns: [...(s.removedTurns ?? []), ...dropped], updatedAt: Date.now() }));

    const { reqModel, reqSource, reqTools } = resolveRequest(text);
    await runGeneration({ sessionId, baseTurns, reqModel, reqSource, reqTools, run });
  };

  // Switch which regenerated version of an assistant turn is shown.
  const handleSelectVariant = (turnId: string, index: number) => {
    if (!activeSession) return;
    updateSession(activeSession.id, (s) => ({
      ...s,
      turns: s.turns.map((t) => {
        if (t.id !== turnId || !t.variants || !t.variants[index]) return t;
        return { ...applyVariant(t, t.variants[index]), variants: t.variants, activeVariant: index };
      }),
      updatedAt: Date.now()
    }));
  };

  // On phones the chat list floats over the conversation, so choosing anything in it closes it.
  const closeOnMobile = () => { if (sidebarFloats) setSidebarOpen(false); };
  const { putListAway } = useStableActions({ putListAway: () => setSidebarOpen(false) });
  const openChat = (id: string) => {
    setActiveId(id);
    setView('chat');
    catchUp.fresh(navigator.onLine !== false, id);
  };
  const patchActive = (patch: Partial<ChatSession> | ((s: ChatSession) => Partial<ChatSession>)) => {
    if (activeId) updateSession(activeId, (s) => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch), updatedAt: Date.now() }));
  };
  const sidebarActions = useStableActions({
    onSelect: (id: string) => { openChat(id); closeOnMobile(); },
    onNew: () => { handleNew(); closeOnMobile(); },
    onDelete: handleDelete,
    onRename: handleRename,
    onMoveToProject: handleMoveToProject,
    onNewProject: () => setProjectModal({ editing: null }),
    onEditProject: (project: ChatProject) => setProjectModal({ editing: project }),
    onDeleteProject: handleDeleteProject,
    onEditMemory: () => { handleEditMemory(); closeOnMobile(); },
    onBack,
    onOpenSearch: () => { setPaletteOpen(true); closeOnMobile(); },
    onOpenLibrary: () => { setView('library'); closeOnMobile(); },
    onOpenDashboards: () => { setView('dashboards'); closeOnMobile(); },
    onOpenGallery: () => { setView('gallery'); closeOnMobile(); },
    onOpenTools: () => { if (!isAdmin) return; setSettingsTab('tools'); closeOnMobile(); }
  });
  const chatActions = useStableActions({
    onToggleSidebar: () => setSidebarOpen((v) => !v),
    onOpenModelPicker: openModelChoice,
    onSend: handleSend,
    onSeedConsumed: () => setComposerSeed(''),
    onSeedAttachmentConsumed: () => setComposerAttachment(null),
    onStop: handleStop,
    onVoiceEntryDone: () => setVoiceEntryId(null),
    onTypeHereDone: () => setTypeInId(null),
    onSpokenRepliesChange: (on: boolean) => patchActive({ spokenReplies: on }),
    onBranch: handleBranch,
    onRegenerate: (turnId: string) => void handleRegenerate(turnId),
    onEditUserMessage: handleEditUserMessage,
    onSelectVariant: handleSelectVariant,
    onNoticeAction: handleNoticeAction,
    onFailureAction: (turnId: string, action: TurnFailureAction) => void handleFailureAction(turnId, action),
    onAnswerLast: () => void handleAnswerLast(),
    onReasoningChange: (level: ChatReasoningLevel) => patchActive({ reasoningLevel: level }),
    onDreamstreamToggle: (on: boolean) => patchActive({ dreamstreamAccess: on }),
    onToggleConnector: (connector: ChatConnector, on: boolean) => patchActive((s) => ({ tools: toggleConnector(connector, s.tools, on) })),
    onToggleMcpServer: handleToggleMcpServer,
    onRenameTitle: (title: string) => { if (activeId) handleRename(activeId, title); }
  });
  const paletteActions = useStableActions({
    newChat: handleNew,
    talk: () => {
      const chat = startFreshChat(readAloudSupported() ? { spokenReplies: true } : {});
      setVoiceEntryId(chat.id);
    },
    chooseModel: () => {
      if (!openSession()) handleNew();
      setView('chat');
      openModelChoice();
    },
    exportChat: () => { const chat = openSession(); if (chat) exportChat(chat); },
    openView: (v: 'home' | 'library' | 'dashboards' | 'gallery') => setView(v),
    openSettings: () => setSettingsTab('general'),
    openBoard: requestOpenDashboard,
    openComic: (id: string) => { requestComicFromChat({ kind: 'open', id }); },
    resume: openChat,
    ask: (text: string) => handleStartChat(text)
  });
  const hasWords = Boolean(activeSession?.turns.length);
  // Read when the box opens: the boards and the theme are the device's, not this view's state.
  const commands = useMemo<CommandContext | null>(() => {
    if (!paletteOpen) return null;
    return {
      ...paletteActions,
      talk: voiceInputSupported() ? paletteActions.talk : undefined,
      exportChat: hasWords ? paletteActions.exportChat : undefined,
      setTheme: (theme) => setThemePreference(theme),
      theme: loadThemePreference(),
      boards: listDashboards().map((b) => ({ id: b.id, name: b.name })),
      comics: projects.map((p) => ({ id: p.id, name: p.name || 'Untitled comic' }))
    };
  }, [paletteOpen, hasWords, projects, paletteActions]);
  const sidebarRowsRef = useRef(sessions);
  if (!sameSidebarRows(sidebarRowsRef.current, sessions)) sidebarRowsRef.current = sessions;

  if (!initialized) {
    return (
      <div className={`h-[100dvh] flex items-center justify-center ${CANVAS_BG}`}>
        <Loader2 className={`w-8 h-8 animate-spin ${ACCENT_TEXT}`} />
      </div>
    );
  }

  // No open session → land on Home (also covers the brief tick after a delete).
  const resolvedView: StudioView = view === 'chat' && !activeSession ? 'home' : view;
  // One name across every studio (PATCH /api/account/name keeps display_name current).
  const meta = user?.user_metadata as Record<string, unknown> | undefined;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
  const accountName =
    str(meta?.display_name) ||
    str([meta?.first_name, meta?.last_name].filter((v) => typeof v === 'string' && v.trim()).join(' ')) ||
    str(meta?.full_name) ||
    str(meta?.name) ||
    user?.email?.split('@')[0] ||
    undefined;

  // What the start screen (Home, an empty chat) reads and opens.
  const startScreen: StartScreenData = {
    userName: accountName,
    sessions,
    generatingIds: busyIds,
    unseenIds,
    comics: projects,
    onOpenChat: (id) => { setActiveId(id); setView('chat'); },
    onUseTools: (category) => {
      const connector = CHAT_CONNECTORS.find((c) => c.category === category);
      // A chat on a pinned model only: Auto picks its tools from the message.
      if (!connector || !activeSession || activeSession.autoMode || activeSession.source === 'nvidia') return;
      updateSession(activeSession.id, (s) => ({ ...s, tools: toggleConnector(connector, s.tools, true) }));
    }
  };

  const isPlayground = panel?.type === 'playground';
  const panelTitle = (panel?.data as { title?: string } | undefined)?.title
    || (panel?.type === 'map' ? 'Map' : panel?.type === 'design_3d' ? '3D design' : 'Preview');

  const closePanel = () => {
    setPanel(null);
    setPanelFullscreen(false);
  };

  const PanelIcon = isPlayground ? Code2 : panel?.type === 'media' ? PlayCircle : panel?.type === 'design_3d' ? Box : MapIcon;
  // Beside the chat on a wide screen; over everything on a phone, or when it is made full screen.
  const panelInline = Boolean(panel) && !panelOverAll;
  const panelContent = panel && (
    <div className={cn('flex h-full min-h-0 w-full min-w-0 flex-col', CANVAS_BG)}>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--ds-hairline)] px-3 py-2">
        <span className={cn('flex min-w-0 items-center gap-2 text-[length:var(--ds-text-base)] font-medium', INK)}>
          <PanelIcon aria-hidden className={cn('size-4 shrink-0', MUTED)} />
          <span className="truncate">{panelTitle}</span>
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {/* Phones always show the panel full screen; on desktop it can expand. */}
          {isDesktop && (
            <IconButton
              label={panelFullscreen ? 'Exit full screen' : 'Full screen'}
              onClick={() => setPanelFullscreen((v) => !v)}
            >
              {panelFullscreen
                ? <Minimize2 className="size-4" />
                : <Maximize2 className="size-4" />}
            </IconButton>
          )}
          <IconButton label={`Close ${panelTitle}`} onClick={closePanel}>
            <X className="size-4" />
          </IconButton>
        </div>
      </div>
      <div className={`flex-1 min-h-0 ${CANVAS_BG}`}>
        {panel.type === 'media' ? (
          <MediaPanel data={panel.data as MediaPanelData} />
        ) : (
          <Suspense fallback={<div className="flex items-center justify-center h-full"><Loader2 className={`w-6 h-6 animate-spin ${ACCENT_TEXT}`} /></div>}>
            {panel.type === 'map' && <MapPanel data={panel.data as MapArtifact} />}
            {panel.type === 'playground' && <MultiFilePlayground data={panel.data as PlaygroundData} />}
            {panel.type === 'design_3d' && <Design3DPanel data={panel.data as Design3DArtifact} />}
          </Suspense>
        )}
      </div>
    </div>
  );

  return (
    <ChatPanelContext.Provider value={setPanel}>
    <div className={`h-[100dvh] flex flex-col overflow-hidden ${CANVAS_BG} ${INK}`}>
      {/* The usage alert: a slim strip above the whole shell, only when usage is nearly gone or used up (the chip by
          the model shows how much is left the rest of the time). */}
      <AllowanceBanner />
      {reader.strip}
      {/* What is left on the source that answers this chat, and the list of all of them. */}
      <ChatSourcesHost
        provider={answeringProvider(activeSession && { ...activeSession, source: resolvedModel?.source || activeSession.source }, {
          model: lockInfo, lockedSource: getLockedSource(), preferredSource: getPreferredSource('text')
        })}
        ownerId={user?.id ?? null}
        admin={isAdmin}
        refreshKey={usageRefreshKey}
        onPickModel={chatActions.onOpenModelPicker}
      />
      <div className="flex-1 min-h-0 flex overflow-hidden">
      {sidebarOpen && (() => {
        const sidebar = (
          <ChatSidebar
            sessions={sidebarRowsRef.current}
            projects={projectsList}
            activeId={activeId}
            generatingIds={busyIds}
            unseenIds={unseenIds}
            hasMemory={Boolean(memory.trim())}
            isAdmin={isAdmin}
            view={resolvedView}
            userName={accountName}
            userEmail={user?.email || undefined}
            accountChats={user ? accountChats : undefined}
            {...sidebarActions}
            onPutAway={sidebarFloats ? putListAway : undefined}
          />
        );
        if (!sidebarFloats) return sidebar;
        return (
          <div className={cn('fixed inset-0 flex', Z.sheet)}>
            <div
              className={cn('absolute inset-0 animate-fade-in touch-none', SCRIM)}
              onClick={() => setSidebarOpen(false)}
              aria-hidden
            />
            {/* Drawer panel: paints the top notch area (safe-area inset) in the sidebar
                color and scrolls internally — the page behind is scroll-locked. */}
            <div
              className={`relative h-full max-w-[85vw] border-r border-[var(--ds-hairline)] animate-slide-in-left overscroll-contain pt-[env(safe-area-inset-top)] ${SIDEBAR_BG}`}
            >
              {sidebar}
            </div>
          </div>
        );
      })()}

      <StartScreenContext.Provider value={startScreen}>
      <FileCitesProvider chatId={activeSession?.id} turns={activeSession?.turns ?? NO_TURNS}>
      <SplitPane
        id={reader.beside ? 'chat-reader' : 'chat-panel'}
        label={reader.beside ? 'Resize the reader' : `Resize ${panelTitle}`}
        show={reader.beside || panelInline ? 'both' : 'start'}
        coarse={coarse}
        defaultSizes={reader.beside ? [45, 55] : [60, 40]}
        endMinPx={reader.beside ? 360 : 320}
        endMaxPx={reader.beside ? undefined : 760}
        endFloats={Boolean(reader.node) && !panelInline && !reader.beside}
        startInert={reader.cover}
        className="flex-1"
        end={<>{reader.node}{panelInline ? panelContent : null}</>}
        start={resolvedView === 'chat' && activeSession ? (
      <ArtifactTurnsContext.Provider value={artifactTurns}>
      {/* dr-chatlink: a comic status card shows the same comic's cover and freshest status from this list. */}
      <ChatComicsContext.Provider value={projects}>
      <DraftOwnerContext.Provider value={draftOwner}>
      {/* One view per chat: switching chats mounts the next one fresh (its own draft, title editor and notes), so
          nothing typed or opened in one chat can be sent to, or rename, another. */}
      <ChatConversation
        key={activeSession.id}
        session={activeSession}
        features={features}
        busy={busy}
        sidebarOpen={sidebarOpen}
        sidebarFoldsItself={sidebarFoldsItself}
        showModelSelector={showModelSelector}
        lockedModel={lockInfo}
        seedText={composerSeed}
        seedAttachment={composerAttachment}
        voiceEntry={voiceEntryId === activeSession.id}
        typeHere={typeInId === activeSession.id}
        mcpServers={mcpServers}
        contextControls={contextControls}
        {...chatActions}
      />
      </DraftOwnerContext.Provider>
      </ChatComicsContext.Provider>
      </ArtifactTurnsContext.Provider>
      ) : (
      <div className={`flex-1 flex flex-col min-w-0 min-h-0 h-full ${CANVAS_BG}`}>
        {/* Slim header for the non-chat views — keeps the sidebar toggle reachable.
            `relative z-20` lifts it above the scrolling content below. Dashboards
            skip it entirely (the toggle moves into their own sticky bar) so the
            board content starts at the very top — no wasted title strip. */}
        {resolvedView !== 'dashboards' && resolvedView !== 'gallery' && resolvedView !== 'library' && (
        <StudioViewHeader
          title="Home"
          sidebarOpen={sidebarOpen}
          sidebarFoldsItself={sidebarFoldsItself}
          onToggleSidebar={() => setSidebarOpen((v) => !v)}
        />
        )}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain [-webkit-overflow-scrolling:touch]">
          <Suspense
            fallback={
              <div className="h-full flex items-center justify-center">
                <Loader2 className={`w-6 h-6 animate-spin ${ACCENT_TEXT}`} />
              </div>
            }
          >
            {resolvedView === 'home' && (
              <DraftOwnerContext.Provider value={draftOwner}>
                <ChatHome
                  composer={activeSession && activeSession.turns.length === 0 ? {
                    draftId: activeSession.id,
                    hasTurn: (turnId) => Boolean(latestSession(activeSession.id)?.turns.some((t) => t.id === turnId)),
                    busy,
                    features,
                    reasoningLevel: activeSession.reasoningLevel,
                    dreamstreamAccess: activeSession.dreamstreamAccess,
                    enabledTools: activeSession.tools,
                    toolsSupported: activeSession.source !== 'nvidia',
                    mcpServers,
                    enabledMcpServers: activeSession.mcpServers || [],
                    onReasoningChange: (level) => updateSession(activeSession.id, (s) => ({ ...s, reasoningLevel: level, updatedAt: Date.now() })),
                    onDreamstreamToggle: (on) => updateSession(activeSession.id, (s) => ({ ...s, dreamstreamAccess: on, updatedAt: Date.now() })),
                    onToggleConnector: (connector, on) => updateSession(activeSession.id, (s) => ({ ...s, tools: toggleConnector(connector, s.tools, on), updatedAt: Date.now() })),
                    onToggleMcpServer: handleToggleMcpServer,
                    // The words go in the new chat, and the person goes with them.
                    onSend: (text, attachments, opts) => { setView('chat'); return handleSend(text, attachments, opts); },
                    onStop: handleStop
                  } : undefined}
                />
              </DraftOwnerContext.Provider>
            )}
            {resolvedView === 'library' && (
              <LibraryView
                sessions={sessions}
                comics={projects}
                onOpenSource={openChat}
                onUseInChat={handleUseLibraryItem}
                onUseReference={(file) => { startFreshChat(); setComposerAttachment(file); }}
                sidebarControl={sidebarControl}
              />
            )}
            {resolvedView === 'dashboards' && (
              <DashboardsView
                onAsk={handleAskFromBoard}
                sidebarControl={sidebarControl}
              />
            )}
            {resolvedView === 'gallery' && (
              <GalleryStudio
                onTry={(prompt) => { handleStartChat(prompt); setView('chat'); }}
                sidebarControl={sidebarControl}
              />
            )}
          </Suspense>
          {/* Always-on-top mini video player — follows the user across views. */}
          <FloatingVideoDock />
        </div>
      </div>
      )}
      />
      </FileCitesProvider>
      </StartScreenContext.Provider>

      <Dialog open={panelOverAll} onOpenChange={(open) => { if (!open) closePanel(); }}>
        <DialogContent
          hideClose aria-describedby={undefined} scrimClassName="p-0"
          className={cn('flex h-[var(--app-h,100dvh)] max-h-none max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 p-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]', CANVAS_BG)}
        >
          <DialogTitle className="sr-only">{panelTitle}</DialogTitle>
          {panelContent}
        </DialogContent>
      </Dialog>

      {/* Command palette — platform-level, opened via ⌘K/Ctrl-K or the sidebar Search row. */}
      {commands && (
        <Suspense fallback={null}>
          <CommandPalette
            open
            onClose={() => setPaletteOpen(false)}
            sessions={sessions}
            onResume={paletteActions.resume}
            onAsk={paletteActions.ask}
            commands={commands}
          />
        </Suspense>
      )}

      {showModelPicker && activeSession && showModelSelector && (
        <ChatModelPicker
          selectedModelId={activeSession.modelId}
          hasMessages={activeSession.turns.length > 0}
          conversationHasImages={activeSession.turns.some((t) => t.attachments?.some((a) => a.kind === 'image'))}
          autoMode={activeSession.autoMode}
          lockedSource={activeSession.lockedSource}
          recentIds={recentModelIds(sessions)}
          onSelect={handleSelectModel}
          onSelectAuto={handleSelectAuto}
          onlyThisModel={Boolean(activeSession.onlyThisModel)}
          onOnlyThisModel={handleOnlyThisModel}
          onClose={() => setShowModelPicker(false)}
        />
      )}

      {projectModal && (
        <ChatProjectModal
          project={projectModal.editing}
          onSave={handleSaveProject}
          onClose={() => setProjectModal(null)}
        />
      )}

      {settingsTab && (
        <ChatSettingsModal
          userId={user?.id}
          isAdmin={isAdmin}
          initialTab={settingsTab}
          accountsWanted={accountsWanted}
          onMemoryChange={setMemory}
          onAgentsChange={setCustomAgents}
          onClose={closeSettings}
        />
      )}
      </div>
    </div>
    </ChatPanelContext.Provider>
  );
};
