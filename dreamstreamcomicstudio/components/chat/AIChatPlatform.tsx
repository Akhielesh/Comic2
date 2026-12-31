import { MAX_INLINE_ATTACHMENT_CHARS } from '../../shared/attachmentLimits';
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
import { ChatConversation, CONTINUE_MESSAGE } from './ChatConversation';
import { DraftOwnerContext, dropComposerDraft, readComposerDraft } from '../../services/composerDrafts';
import { identityKey } from '../../services/sessionIdentity';
import { ChatModelPicker } from './ChatModelPicker';
import { ChatProjectModal } from './ChatProjectModal';
import { ChatSettingsModal } from './ChatSettingsModal';
import { listCustomAgents } from '../../services/chatAgents';
import { ChatPanelContext } from './panelContext';
import { applyAgentStep } from './agentActivity';
import { AllowanceBanner } from './AllowanceBanner';
import { UsageMeter } from '../usage/UsageMeter';
import { MediaPanel, type MediaPanelData } from './MediaPanel';
import type { PlaygroundData } from './MultiFilePlayground';
import type { ChatArtifact, MapArtifact, AgentActivityEvent, AgentActivityStep, Design3DArtifact } from '../../apiTypes';
import { CANVAS_BG, SIDEBAR_BG, GLASS, HEADING, INK, MUTED, ACCENT_TEXT, CONTROL_BTN, SCRIM, Z } from './studioDesign';
import { IconButton } from '../ds/IconButton';
import { isImeComposing } from '../ds/enterKey';
import { persistUiState, resolveInitialUiState } from '../../services/viewState';
import { useIsAdmin } from '../../hooks/useIsAdmin';
import { isFreeOnly, setFreeOnly } from '../../services/freeOnlyMode';
import {
  connectedDataNoticeOf,
  connectorMarkerFor,
  isConnectorToolName,
  isFreeModel,
  mayRunOnFreeModel,
  standardModelStep,
  stoppedTurnMarker,
  turnCarriesConnectorData,
  type ConnectedDataAction
} from './connectorPrivacy';
import { requestAccountSettings } from '../account/accountNav';
import type { TurnFailureAction } from './TurnNotice';
import { useStableActions } from './useStableActions';
import { fetchModelSpeed, pickFasterModel } from '../../services/modelSpeed';
import { ArtifactTurnsContext, withoutSettledCards, type ArtifactTurnRef, type ArtifactTurnsValue } from './artifacts/ChatArtifacts';
import { namedOutcomes, type OutcomeSource } from './artifacts/cardOutcomes';
import { shownGithubCards } from './artifacts/githubCards';
import {
  abortStream,
  beginStream,
  clearTurnLive,
  dropHotSession,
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
  onAsk?: (text: string) => void;
}
const pickExport = <P,>(m: Record<string, unknown>, name: string): { default: React.ComponentType<P> } => ({
  default: ((m as { default?: unknown }).default ?? m[name]) as React.ComponentType<P>
});

/**
 * Slim header for the non-chat views: the sidebar toggle, the view title and the user's usage
 * left (P1-LIMITS) — one calm meter, percent + friendly units, never dollars. The meter renders
 * nothing for admins / exempt accounts / while the usage backend is unavailable, and is the
 * compact 44 px gauge on phones so the row never overflows at 320–360 px.
 */
export const StudioViewHeader: React.FC<{
  title: string;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  sidebarFoldsItself?: boolean;
  compactMeter: boolean;
}> = ({ title, sidebarOpen, onToggleSidebar, sidebarFoldsItself = false, compactMeter }) => (
  <div className={`relative z-20 flex min-w-0 items-center gap-2 sm:gap-3 px-3 sm:px-4 py-3 border-b border-[var(--ds-hairline)] ${GLASS}`}>
    {sidebarFoldsItself ? null : (
      <button
        onClick={onToggleSidebar}
        className={`${CONTROL_BTN} p-2 sm:p-1.5 tap-target shrink-0`}
        title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
        aria-label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
      >
        {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
      </button>
    )}
    <span className={`min-w-0 truncate text-sm ${HEADING}`}>{title}</span>
    <UsageMeter compact={compactMeter} className="ml-auto" />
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
import type { ChatMemoryResponse, ChatReasoningLevel, ChatRequestMessage, ChatMessagePart, GithubRunArtifact, GithubWorkspaceArtifact } from '../../apiTypes';
import { isRunFinished } from '../../shared/github';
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
import { sendChatMessageStream, runSwarmStream, updateChatMemory, generateChatTitle, friendlyChatError, fetchFollowUps } from '../../services/chatApi';
import { classifyChatFailure, INTERRUPTED_COPY, interruptedNoticeOf, type ChatTurnFailure } from '../../services/chatErrors';
import { noteModelAttempt } from '../../services/modelHealth';
import type { ChatArtifactEvent, ChatAttempt, ChatFinalReceipt, ChatPhase, ChatStatusEvent } from '../../shared/chatStream';
import { countsForHealth } from '../../shared/modelHealth';
import { buildMessages as followUpMessages, cleanFollowUps, isAnswerTurn, withFollowUps } from './followUps';
import { listDashboards, OPEN_DASHBOARD_EVENT, requestOpenDashboard } from '../../services/customDashboards';
import { runRecipe } from '../../services/recipes';
import type { LibraryItem } from '../../services/chatLibrary';
import { gatherClientContext } from '../../services/clientContext';
// Lightweight, read-only DreamStream workspace context (Comic Studio comics by their mirror facts).
import { ChatComicsContext } from './artifacts/chatComicsContext';
import { buildDreamStreamContext } from '../../services/assistantRows';
import { CHAT_CONNECTORS, toggleConnector, type ChatConnector } from '../../services/chatConnectors';
import { recommendModels, detectTools } from '../../services/chatSuggest';
import { isSourceInScope } from '../../services/sourceGovernance';
import type { ModelSourceId } from '../../services/modelSelection';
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
  deriveSessionTitle,
  getChatMemory,
  getChatSession,
  isChatSessionVisible,
  shownVariantIndex,
  getLastActiveChatSessionId,
  isChatMemoryConnected,
  isChatOwnedBy,
  markChatMemoryConnected,
  listChatProjects,
  onChatSeedQueued,
  takeChatSeeds,
  listChatSessions,
  saveChatProject,
  saveChatSession,
  setChatMemory,
  setLastActiveChatSessionId,
  syncFromCloud,
  wasDeletedThisSession,
  type ChatArtifactState,
  type ChatAttachment,
  type ChatProject,
  type ChatSession,
  type ChatTurn,
  type ChatTurnInterruption,
  type ChatTurnVariant
} from '../../services/chatStorage';

interface AIChatPlatformProps {
  onBack: () => void;
  /** The user's projects — used to build sanitized DreamStream context when the connector is on. */
  projects: Project[];
}

// Decode a base64 data: URL back to its text (UTF-8 safe). Used to inline 'text'
// (pasted-block) attachments into the message so the model reads them.
const decodeTextAttachment = (dataUrl: string): string => {
  try {
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    return decodeURIComponent(escape(atob(b64)));
  } catch {
    return '';
  }
};

/** A run began on this turn, and this answer of it has no response time: it was cut off. One that finished has it. */
const neverFinished = (turn: ChatTurn, answer: Pick<ChatTurnVariant, 'durationMs'> = turn): boolean =>
  typeof turn.startedAt === 'number' && typeof answer.durationMs !== 'number';

/** The model stopped part-way, or no model could write the answer to what the tools did. */
const brokeOff = (answer: Pick<ChatTurnVariant, 'partial' | 'finishReason'>): boolean => answer.partial === true || answer.finishReason === 'cut';

/** The cards that show where work in a repository stands: the branch with its changes, and the runs. */
const isRepoWorkCard = (a: ChatArtifact): boolean => a.type === 'github_workspace' || a.type === 'github_run';

/**
 * Where work in a repository stood when its turn was cut off, in one line for the next request, with a sentence for
 * each repository: the cards show it to the person, and the model reads only words. Empty for every other turn. The
 * server knows the line by "Work so far in" (server/src/ai/chatIntent.ts REPO_ANSWER_RE).
 */
export const repoWorkSoFar = (turn: ChatTurn): string => {
  const cut = turn.stopped || turn.interrupted || turn.failure || brokeOff(turn) || neverFinished(turn);
  // A regenerate that got nowhere shows the finished version it set out from.
  const finished = turn.variants?.some((v) => !v.error && v.content.trim() && v.content === turn.content && !neverFinished(turn, v) && !brokeOff(v));
  if (turn.role !== 'assistant' || !cut || finished) return '';
  // A card's data has been through storage, and what it names came from GitHub: short words on one line, or nothing.
  const word = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 200) : '');
  // The cards as they are shown: one for each branch, with the newest commit and pull request any of them names. Each
  // repository has its own newest ones, the one with the last card first.
  const repos = new Map<string, { repo: string; work?: Partial<GithubWorkspaceArtifact>; run?: Partial<GithubRunArtifact> }>();
  for (const card of shownGithubCards(turn.artifacts || []).reverse()) {
    const kind = card?.type === 'github_workspace' ? 'work' : card?.type === 'github_run' ? 'run' : null;
    const data = (card?.data ?? {}) as Record<string, unknown>;
    const repo = word(data.repo);
    if (!kind || !repo) continue;
    const key = repo.toLowerCase();
    repos.set(key, { repo, [kind]: data, ...repos.get(key) });
  }
  const lines = [...repos.values()].flatMap(({ repo, work = {}, run = {} }) => {
    const [branch, base, sha, runId, runBranch] = [work.branch, work.baseBranch, work.commit?.sha, run.runId, run.branch].map(word);
    const ended = run.status && isRunFinished(run.status) ? word(run.status).replace('_', ' ') : 'not finished when this stopped';
    const facts = [
      branch && `branch ${branch}${base && base !== branch ? ` (from ${base})` : ''}`,
      sha && `commit ${sha.slice(0, 7)}`,
      Number.isInteger(work.pull?.number) && `pull request #${work.pull?.number}`,
      runId && `run ${runId}${runBranch && runBranch !== branch ? ` on branch ${runBranch}` : ''}: ${ended}`
    ].filter(Boolean);
    return facts.length ? [`Work so far in ${repo}: ${facts.join(', ')}.`] : [];
  });
  return lines.length ? `Stopped before finishing. ${lines.join(' ')}` : '';
};

/**
 * One stored turn as a request message. An assistant turn that connected-account content entered
 * carries `connectorData: true` (the server's mark on its reply, or a connector tool among its tool
 * events), so the server refuses a free-model turn of this chat without a lookup
 * (components/chat/connectorPrivacy.ts).
 */
export const toRequestMessage = (turn: ChatTurn): ChatRequestMessage => {
  const soFar = repoWorkSoFar(turn);
  // The words of a turn that failed or was refused are for the person (TurnNotice.tsx), not the model's own.
  if (soFar) return { role: turn.role, content: [turn.error || turn.notice ? '' : turn.content.trim(), soFar].filter(Boolean).join('\n\n'), connectorData: true };
  const atts = turn.attachments || [];
  // Pasted long-text chips are folded back into the prompt so the model sees every word.
  let text = turn.content || '';
  for (const a of atts) {
    if (a.kind !== 'text') continue;
    const body = decodeTextAttachment(a.dataUrl);
    if (body) text += `${text ? '\n\n' : ''}[Pasted text — ${a.name}]\n"""\n${body}\n"""`;
  }
  // Only true images go to the model as image parts; documents (PDFs/CSVs) are
  // viewer-/tool-only, and 'text' was just inlined above.
  const imageAtts = atts.filter((a) => a.kind === 'image');
  if (imageAtts.length > 0) {
    const parts: ChatMessagePart[] = [];
    if (text) parts.push({ type: 'text', text });
    for (const att of imageAtts) parts.push({ type: 'image_url', image_url: { url: att.dataUrl } });
    return { role: turn.role, content: parts, ...connectorMarkerFor(turn) };
  }
  return { role: turn.role, content: text, ...connectorMarkerFor(turn) };
};

/**
 * A turn that is part of the conversation the model sees: not a failed attempt, not a notice, not one stopped before a
 * word. Work it left in a repository counts whatever became of the turn, also when a retry of it was refused.
 */
export const isHistoryTurn = (turn: ChatTurn): boolean =>
  (!turn.notice && !turn.error && !(turn.stopped && !turn.content.trim())) || repoWorkSoFar(turn) !== '';

/** The steps a cut-off turn keeps: settled, and without what a connected account was asked or answered. */
const settledSteps = (steps: AgentActivityStep[] | undefined): AgentActivityStep[] | undefined =>
  steps?.length
    ? steps.map((step) => {
        const settled: AgentActivityStep = step.status === 'running' ? { ...step, status: 'done' } : step;
        return isConnectorToolName(step.tool) ? { tool: settled.tool, status: settled.status, round: settled.round, id: settled.id } : settled;
      })
    : undefined;

/**
 * The assistant turn a generation leaves when it ended early with whatever had arrived: its partial answer stays and
 * is sent back as history, so it keeps a connected-content marker when the stream's `meta` said the turn may carry
 * connected content, or its live steps show a connector tool (connectorPrivacy.ts stoppedTurnMarker). Anything still
 * running on it is settled.
 */
export const toCutTurn = (turn: ChatTurn, metaConnectorPrivacy = false): ChatTurn => ({
  ...turn,
  ...stoppedTurnMarker({
    metaConnectorPrivacy,
    artifacts: [...(turn.artifacts ?? []), ...(turn.activity?.length ? [{ type: 'agent_activity', data: { steps: turn.activity } }] : [])]
  }),
  artifacts: settleLiveTrace(turn.artifacts),
  activity: settledSteps(turn.activity)
});

/**
 * The answer a regenerate set out from, when it got nowhere: that version shows again, and stays the answer. One that
 * was itself cut off in the middle of repository work keeps what was reached since: the turn still holds those cards.
 */
const keptVersion = (turn: ChatTurn): ChatTurn | null => {
  if (turn.content.trim()) return null;
  const shown = turn.variants?.[shownVariantIndex(turn)];
  if (!shown || shown.error) return null;
  const kept = applyVariant(turn, shown);
  if (!repoWorkSoFar(kept)) return kept;
  return { ...kept, artifacts: settleLiveTrace([...(kept.artifacts || []).filter((a) => !isRepoWorkCard(a)), ...(turn.artifacts || [])]) };
};

/**
 * The turn the person STOPPED: what had arrived, and the fact that they stopped it. A regenerate stopped before a word
 * leaves the version it set out from, as if it had not been asked for (one that was cut off itself is still cut off).
 */
export const toStoppedTurn = (turn: ChatTurn, metaConnectorPrivacy = false): ChatTurn => {
  const kept = keptVersion(turn);
  if (kept) return repoWorkSoFar(kept) ? { ...kept, stopped: true } : kept;
  return { ...toCutTurn(turn, metaConnectorPrivacy), stopped: true };
};

/**
 * The turn a failed generation leaves. The cause is data for its card (TurnNotice.tsx FailureNotice), never words in
 * the answer. With some words or cards already here the turn stays an answer (and history); with nothing it is an
 * error turn, which keeps it out of the history and lets older app versions show it as failed. A failed regenerate
 * keeps the version it set out from, with the card under it.
 */
export const toFailedTurn = (turn: ChatTurn, failure: ChatTurnFailure, metaConnectorPrivacy = false): ChatTurn => {
  if (turn.content.trim()) return { ...toCutTurn(turn, metaConnectorPrivacy), failure };
  const kept = keptVersion(turn);
  if (kept) return { ...kept, failure };
  return {
    ...turn,
    artifacts: settleLiveTrace(turn.artifacts),
    activity: undefined,
    content: '',
    failure,
    error: true,
    reasoning: undefined,
    durationMs: undefined
  };
};

/**
 * The assistant turn a connected-data refusal leaves (connectorPrivacy.ts connectedDataNoticeOf): the
 * server's copy as a calm notice, with what the attempt had started cleared. Never an error turn.
 */
export const toNoticeTurn = (
  turn: ChatTurn,
  notice: { kind: NonNullable<ChatTurn['notice']>['kind']; message: string }
): ChatTurn => ({
  ...turn,
  artifacts: settleLiveTrace(turn.artifacts),
  activity: undefined,
  content: notice.message,
  notice: { kind: notice.kind },
  error: undefined,
  reasoning: undefined,
  durationMs: undefined
});

/**
 * The assistant turn a reply that ended without a new answer leaves, after the server took it
 * (services/chatErrors.ts interruptedNoticeOf; chatStorage.ts ChatTurnInterruption):
 *  - a regenerate: the version that was shown comes back (still the answer, still history), with a
 *    short note under it, so the person never loses a good answer behind a paid Retry;
 *  - a first answer: the calm card with Retry. Marked `error` too, so it stays out of the history and
 *    an older app version renders it as a failed turn instead of breaking on a kind it doesn't know.
 */
export const toInterruptedTurn = (
  turn: ChatTurn,
  cut: { kind: ChatTurnInterruption['kind']; message: string; lightRetry?: boolean }
): ChatTurn => {
  const interrupted: ChatTurnInterruption = { kind: cut.kind, ...(cut.lightRetry ? { lightRetry: true } : {}) };
  const kept = keptVersion(turn);
  if (kept) return { ...kept, interrupted };
  return {
    ...turn,
    artifacts: settleLiveTrace(turn.artifacts),
    activity: undefined,
    content: cut.message,
    error: true,
    interrupted,
    notice: undefined,
    reasoning: undefined,
    durationMs: undefined
  };
};

/** What only the last run left on a turn: gone when another version is shown or a new run starts. */
const CLEARED = {
  notice: undefined,
  interrupted: undefined,
  stopped: undefined,
  failure: undefined,
  activity: undefined
} satisfies Partial<ChatTurn>;

// Project a stored variant's fields onto the visible assistant turn (used when
// finalizing a new answer and when the user flips between regenerated versions).
export const applyVariant = (turn: ChatTurn, v: ChatTurnVariant): ChatTurn => ({
  ...turn,
  content: v.content,
  model: v.model,
  requestedModel: v.requestedModel,
  reasoningLevel: v.reasoningLevel,
  webSearch: v.webSearch,
  reasoning: v.reasoning,
  citations: v.citations,
  toolEvents: v.toolEvents,
  images: v.images,
  artifacts: v.artifacts,
  notices: v.notices,
  durationMs: v.durationMs,
  error: v.error,
  connectorData: v.connectorData,
  followUps: v.followUps,
  attempts: v.attempts,
  finishReason: v.finishReason,
  partial: v.partial,
  ...CLEARED
});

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

/** The models a turn asked in vain, for the day's record; undefined when there were none. */
const missedModels = (attempts?: readonly ChatAttempt[]) => {
  const missed = (attempts ?? []).filter((a) => !a.ok && countsForHealth(a)).map((a) => ({ model: a.model, code: a.code }));
  return missed.length ? missed : undefined;
};

/** What a finished generation returns (a chat, swarm or recipe reply). */
type AnswerPayload = {
  text?: string;
  model?: string;
  requestedModel?: string;
  reasoningLevel?: ChatReasoningLevel;
  webSearch?: boolean;
  reasoning?: string;
  citations?: ChatTurnVariant['citations'];
  toolEvents?: ChatTurnVariant['toolEvents'];
  images?: ChatTurnVariant['images'];
  artifacts?: ChatTurnVariant['artifacts'];
  notices?: ChatTurnVariant['notices'];
  connectorData?: boolean;
} & ChatFinalReceipt;

/**
 * The turn a finished generation leaves: the answer becomes a new version, shown as the active one.
 * The server's `connectorData` mark is kept on that version (and so on the turn), so the answer goes
 * back marked in every later request (toRequestMessage). A generation that finished with nothing at all to show is not
 * an answer: the turn says so instead. `carried`: the cards of the work this answer went on with, which stand before
 * its own (cards of one branch are shown as one, artifacts/githubCards.ts).
 */
export const withAnswer = (t: ChatTurn, res: AnswerPayload, durationMs: number, now = Date.now(), carried: ChatArtifact[] = []): ChatTurn => {
  // How an answer ended, and who answered instead, have their own lines here; the notices older clients read would
  // say both twice.
  const ownLine = res.partial === true || res.finishReason === 'length' || res.finishReason === 'cut';
  const switched = res.attempts?.some((a) => !a.ok) === true;
  const notices = res.notices?.filter((n) => !(ownLine && n.tool === 'answer_end') && !(switched && n.tool === 'model_switched'));
  const content = res.text || t.content || '';
  if (!content.trim() && !res.artifacts?.length && !res.images?.length && !res.notices?.length) {
    return toInterruptedTurn(t, { kind: 'no-answer', message: INTERRUPTED_COPY['no-answer'] });
  }
  const variant: ChatTurnVariant = {
    content,
    model: res.model,
    requestedModel: res.requestedModel,
    reasoningLevel: res.reasoningLevel,
    webSearch: res.webSearch,
    reasoning: res.reasoning,
    citations: res.citations,
    toolEvents: res.toolEvents,
    images: res.images,
    artifacts: settleLiveTrace(carried.length ? [...carried, ...(res.artifacts ?? [])] : res.artifacts),
    notices: notices?.length ? notices : undefined,
    durationMs,
    createdAt: now,
    ...(res.attempts?.length ? { attempts: res.attempts } : {}),
    ...(res.finishReason === 'length' || res.finishReason === 'cut' ? { finishReason: res.finishReason } : {}),
    ...(res.partial === true ? { partial: true } : {}),
    ...(res.connectorData === true ? { connectorData: true } : {})
  };
  const variants = [...(t.variants || []), variant];
  return { ...applyVariant(t, variant), variants, activeVariant: variants.length - 1 };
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

// When a turn ends — finishes, errors, or is STOPPED — any LIVE trace card must stop
// showing "working…": settle still-running/pending work to a terminal state so the
// `swarm_trace` and `agent_activity` cards never spin forever after the answer is done
// or the run was aborted. (On a clean finish the trace is usually replaced by the
// server's final artifacts anyway; this guards the abort/error paths that keep it.)
const settleLiveTrace = <T extends { type: string; data: unknown }>(artifacts?: T[]): T[] | undefined =>
  artifacts?.map((a) => {
    if (a.type === 'swarm_trace') {
      const d = (a.data || {}) as { agents?: { status?: string }[] };
      if (!Array.isArray(d.agents)) return a;
      return { ...a, data: { ...d, agents: d.agents.map((g) => (g?.status === 'running' || g?.status === 'pending' ? { ...g, status: 'done' } : g)) } } as T;
    }
    if (a.type === 'agent_activity') {
      const d = (a.data || {}) as { steps?: { status?: string }[]; done?: boolean };
      const steps = Array.isArray(d.steps) ? d.steps.map((s) => (s?.status === 'running' ? { ...s, status: 'done' } : s)) : d.steps;
      return { ...a, data: { ...d, steps, done: true } } as T;
    }
    return a;
  });

/** An assistant turn a run started and has put nothing on yet. */
const isBlankRun = (t: ChatTurn): boolean =>
  t.role === 'assistant' && !t.content && !t.artifacts?.length && !t.images?.length && !t.notices?.length &&
  !t.error && !t.notice && !t.interrupted && !t.failure && !t.stopped && typeof t.durationMs !== 'number';

/**
 * The copy of a chat worth saving while an answer is on its way: without an answer that has nothing on it yet (a page
 * closed then would leave an empty bubble for good), and with a regenerated answer's earlier version in its place.
 */
export const savableSession = (s: ChatSession): ChatSession => {
  if (!s.turns.some(isBlankRun)) return s;
  return {
    ...s,
    turns: s.turns.flatMap((t) => {
      if (!isBlankRun(t)) return [t];
      const shown = t.variants?.[shownVariantIndex(t)];
      return shown ? [applyVariant(t, shown)] : [];
    })
  };
};

/**
 * A chat as it was left, with nothing running: an answer that never got anything (its page closed on it) says so and
 * offers Retry, and steps still marked as running are settled. Skipped for a chat still being answered.
 */
export const settleLoadedTurns = (s: ChatSession): ChatSession => {
  if (!s.turns.some((t) => isBlankRun(t) || t.activity?.some((step) => step.status === 'running'))) return s;
  return {
    ...s,
    turns: s.turns.map((t) =>
      isBlankRun(t)
        ? toInterruptedTurn(t, { kind: 'connection-lost', message: INTERRUPTED_COPY['connection-lost'] })
        : t.activity ? { ...t, activity: settledSteps(t.activity) } : t
    )
  };
};

/** The models Auto may pick from: in scope, and from the chat's locked source when it has one. */
export const autoCandidatesOf = (catalog: Map<string, CatalogModel>, lockedSource?: string | null): CatalogModel[] =>
  Array.from(catalog.values()).filter((m) => {
    if (lockedSource && m.source !== lockedSource) return false;
    return isSourceInScope(m.source);
  });

/** Each chat's running answer, whichever mounted view started it: a retry waits for its own chat's one only. */
const runningAnswers = new Map<string, Promise<void>>();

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
    return !!(d.text.trim() || d.attachments.length || d.lost.length);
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
  const [sidebarOpen, setSidebarOpen] = useState(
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
  const [memory, setMemory] = useState('');
  // Text to prefill the composer with (e.g. clicking a skill chip in the empty state).
  const [composerSeed, setComposerSeed] = useState('');
  // A file for the composer to attach once (the Library's "Use in chat"), handed over with the chat it opens.
  const [composerAttachment, setComposerAttachment] = useState<IncomingAttachment | null>(null);
  // The chat a "Talk by voice" entry opened: its composer shows the "Tap to talk" sheet until it is used or closed.
  const [voiceEntryId, setVoiceEntryId] = useState<string | null>(null);
  // Chats the person started on purpose (New chat, a handoff): kept through the background cloud merge even while
  // still empty (it drops untouched placeholders).
  const keepBlankRef = useRef<Set<string>>(new Set());
  const [settingsTab, setSettingsTab] = useState<'general' | 'memory' | 'agents' | 'tools' | 'gallery' | null>(null);
  const [customAgents, setCustomAgents] = useState(() => listCustomAgents());
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>(() => listAllMcpServers());
  const [panel, setPanel] = useState<ChatArtifact | null>(null);
  const [panelFullscreen, setPanelFullscreen] = useState(false);
  const coarse = useFormFactor().coarse;
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches
  );
  // Bumped when a generation ends, so the header usage meter re-reads usage left once, shortly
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

  // The drawer and Settings lock the page behind them (iOS scrolls it otherwise); dialogs do that for themselves.
  const overlayOpen =
    (sidebarOpen && !isDesktop) ||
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
  const drawerOpen = sidebarOpen && !isDesktop;
  // Open beside the page, the sidebar has its own button to fold it; the page's header then needs no second one.
  const sidebarFoldsItself = sidebarOpen && isDesktop;
  const sidebarControl = sidebarFoldsItself ? undefined : (
    <button
      onClick={() => setSidebarOpen((v) => !v)}
      className={`${CONTROL_BTN} p-2 sm:p-1.5 tap-target shrink-0`}
      title={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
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
        await settleWithin(syncFromCloud().then(() => true), 12_000, false);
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
            // A new chat with a draft in its box is in use too (its words are kept under its id), and so is one the
            // person started on purpose (keepBlankRef).
            const localOnly = prev.filter(
              (s) => !mergedIds.has(s.id) && (s.turns.length > 0 || hasChatDraft(s.id) || keepBlankRef.current.has(s.id))
            );
            return [...localOnly, ...reconciled];
          });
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
      } catch {
        /* cloud sync is best-effort; local chat already works */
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
        const stored = await getChatSession(id);
        if (!stored) return;
        const fresh = getHotSession(id) ?? stored; // a newer copy may have landed meanwhile
        const next = updater(fresh);
        if (next === fresh) return;
        putHotSession(next);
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
      setActiveId(blank.id);
      setView('chat');
      return;
    }
    startFreshChat();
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

  const handleDelete = (id: string) => {
    // Stop any in-flight generation for the chat being removed, and forget what was being written in it.
    abortStream(id);
    dropComposerDraft({ owner: draftOwner, surface: 'chat', id });
    void deleteChatSession(id);
    dropHotSession(id);
    const next = sessionsRef.current.filter((s) => s.id !== id);
    if (next.length === 0) {
      const fresh = createEmptySession();
      void saveChatSession(fresh);
      commitSessions(() => [fresh]);
      setActiveId(fresh.id);
      return;
    }
    commitSessions(() => next);
    if (activeId === id) setActiveId(next[0].id);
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
      updateSession(sessionId, (s) => (s.titleAuto === false ? s : { ...s, title: next, titleAuto: true, updatedAt: Date.now() }));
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
    void deleteChatProject(projectId);
    setProjectsList((prev) => prev.filter((p) => p.id !== projectId));
    // Reflect the unfiling locally (storage does the same).
    commitSessions((prev) => prev.map((s) => (s.projectId === projectId ? { ...s, projectId: null } : s)));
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
        updatedAt: Date.now()
      }));
    }
    setShowModelPicker(false);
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
    chat: ChatSession | null | undefined = openSession()
  ): { reqModel?: string; reqSource?: ModelSourceId; reqTools: string[] } => {
    // The newest copy: a model chosen a moment ago (a failure card's way forward) counts for this request.
    const activeSession = chat;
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
    /** When set, run a recipe (a `/`-skill) instead of a normal chat completion. */
    recipeRun?: { recipeId: string; values: Record<string, unknown> };
    /** This run only: the thinking level (a light Retry of a "No answer came back" notice). */
    reasoningLevel?: ChatReasoningLevel;
    /** The turn being replaced, when it was cut off in the middle of repository work: this run goes on with that work. */
    carryOn?: ChatTurn;
  }) => {
    const { sessionId, baseTurns, reqModel, reqSource, reqTools, regenerateTurnId, recipeRun, carryOn } = opts;
    // Its branch and its runs stay on screen while the work goes on, and after it.
    const carried = (carryOn?.artifacts ?? []).filter(isRepoWorkCard);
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
    const turnStartedAt = Date.now();
    // The answer text on screen so far (a refusal after some of it streamed is not a notice).
    let streamedText = '';
    // The stream's `meta` said this turn may carry connected content: a reply the user stops (or that
    // is cut off) before `final` keeps that mark on its partial answer (toStoppedTurn).
    let metaConnectorPrivacy = false;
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
    const aiTurnId = regenerateTurnId || crypto.randomUUID();
    const patchTurn = (fn: (t: ChatTurn) => ChatTurn) =>
      setSessionState((s) => ({ ...s, turns: s.turns.map((t) => (t.id === aiTurnId ? fn(t) : t)) }));

    // What the run is doing, for the line above the answer (TurnActivity). Kept out of the turn: it is never saved,
    // and a new stage re-renders that line alone. A version 1 server sends no `status`; the same facts are read from
    // the events it does send.
    let statusSeen = false;
    const nameFor = (id: string | undefined): string | undefined => (id ? catalog.get(id)?.name || prettyModelLabel(id) : undefined);
    setTurnLive(aiTurnId, { phase: 'preparing', startedAt: turnStartedAt, phaseAt: turnStartedAt, modelName: nameFor(reqModel), model: reqModel });
    const enter = (phase: ChatPhase) => {
      if (getTurnLive(aiTurnId)?.phase !== phase) setTurnLive(aiTurnId, { phase, ...(phase === 'writing' ? { fromName: undefined, reason: undefined } : {}) });
    };
    const onMeta = (meta: { connectorPrivacy?: boolean; model?: string }) => {
      if (meta.connectorPrivacy === true) metaConnectorPrivacy = true;
      const model = meta.model || reqModel;
      setTurnLive(aiTurnId, { accepted: true, model, modelName: nameFor(model), ...(statusSeen ? {} : { phase: 'asking' as const }) });
    };
    const onStatus = (e: ChatStatusEvent) => {
      statusSeen = true;
      setTurnLive(aiTurnId, {
        phase: e.phase,
        ...(e.model ? { model: e.model, modelName: e.modelName || nameFor(e.model) } : {}),
        ...(e.phase === 'asking' || e.phase === 'switching' ? { expectedMs: e.expectedMs } : {}),
        ...(e.coldStart !== undefined ? { coldStart: e.coldStart } : {}),
        ...(e.tools ? { tools: e.tools } : {}),
        ...(e.phase === 'switching' ? { fromName: e.fromName || nameFor(e.from), reason: e.reason } : {}),
        ...(e.phase === 'writing' ? { fromName: undefined, reason: undefined } : {})
      });
    };
    const onAttempt = (attempt: ChatAttempt) => {
      noteModelAttempt(attempt);
      setTurnLive(aiTurnId, { attempts: [...(getTurnLive(aiTurnId)?.attempts ?? []), attempt] });
    };
    const onAnswerDone = () => {
      answerDone = true;
      flushText();
      setTurnLive(aiTurnId, { answerDone: true });
    };

    // Words arrive far faster than a screen can show them: everything that came since the last frame lands in one
    // update. Hidden tabs draw no frames, so a short timer stands in there. Flushed at once before anything that is
    // not a word (a reset, a step, the end), so the order on screen is the order it was sent in.
    let pendingText = '';
    let pendingThought = '';
    let cancelFrame: (() => void) | null = null;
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
    if (regenerateTurnId) {
      setSessionState((s) => ({
        ...s,
        turns: s.turns.map((t) =>
          t.id === aiTurnId
            ? // The previous version's chips stay on that version (a stopped regenerate shows none).
              {
                ...t, ...CLEARED, artifactState: namedOutcomes(outcomeSourceOf(t), t.artifacts),
                content: '', reasoning: undefined, error: false, followUps: undefined, startedAt: turnStartedAt, durationMs: undefined,
                artifacts: carried.length ? carried : undefined, images: undefined, citations: undefined, toolEvents: undefined, notices: undefined, model: undefined,
                requestedModel: undefined, attempts: undefined, finishReason: undefined, partial: undefined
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

    try {
      const reqMessages = baseTurns.filter(isHistoryTurn).map(toRequestMessage);
      // Situational context (date/timezone/locale/units/coarse location) so the model
      // isn't flying blind on "today"/"latest"/"near me". Never prompts for permission.
      const clientContext = await gatherClientContext().catch(() => undefined);
      // Files attached to the CURRENT user turn — sent so server-side tools (run_python)
      // can read/convert/process them. Only THIS turn's files, not the whole history.
      // 'text' (pasted-block) attachments are skipped — they're already inlined into the
      // message by toRequestMessage, so sending them again would duplicate the payload.
      const currentUserTurn = [...baseTurns].reverse().find((t) => t.role === 'user');
      let imageIndex = 0;
      // A run that goes on with cut-off work ends in a message of its own: the pictures stay with the one they came with.
      const turnAttachments = (currentUserTurn?.attachments || [])
        .filter((a) => a.kind !== 'text' && !(carryOn && a.kind === 'image'))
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
      if (carryOn) reqMessages.push(toRequestMessage(carryOn), { role: 'user', content: CONTINUE_MESSAGE });
      // The newest 3D design this chat shows, as it stands before this answer (a regenerate: before the answer being
      // replaced), so `build_3d_design` changes it part by part instead of starting again.
      const design3d = newestChatDesign(baseTurns);
      const reqBody = {
        messages: reqMessages,
        // The same id on a Retry: the server ends a run of this turn it may still be serving first.
        turnId: aiTurnId,
        model: reqModel,
        source: reqSource,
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
        ...(turnAttachments.length ? { attachments: turnAttachments } : {}),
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
        patchTurn((t) => ({ ...t, artifacts: [...(t.artifacts || []).filter((a) => a.type === 'swarm_trace'), ...carried, ...ready] }));
      };

      // Three generation paths: a `/`-skill recipe, the agent swarm, or a normal stream.
      // Auto sends no source (the server routes, OpenRouter first), so the swarm runs there too.
      const useSwarm = Boolean(session.swarm) && (reqSource === 'openrouter' || !reqSource);
      const res = recipeRun
        ? await (async () => {
            const outcome = await runRecipe(
              {
                recipeId: recipeRun.recipeId,
                values: recipeRun.values,
                messages: reqMessages,
                model: reqSource === 'openrouter' ? reqModel : undefined,
                source: 'openrouter',
                systemPrompt: reqBody.systemPrompt,
                ...(reqBody.memoryConnected ? { memoryConnected: true } : {})
              },
              { onDelta, onTrace, onMeta },
              controller.signal
            );
            if (outcome.error) throw new Error(outcome.error);
            return {
              text: outcome.text,
              model: outcome.model || reqModel || 'recipe',
              requestedModel: reqModel,
              reasoningLevel: session.reasoningLevel,
              webSearch: session.webSearch,
              reasoning: undefined as string | undefined,
              citations: outcome.citations,
              toolEvents: outcome.toolEvents,
              images: outcome.images,
              artifacts: outcome.artifacts,
              notices: outcome.notices,
              connectorData: outcome.connectorData
            };
          })()
        : useSwarm
          ? await runSwarmStream(reqBody, { signal: controller.signal, onMeta, onStatus, onAttempt, onArtifact, onAnswerDone, onDelta, onReasoning, onTrace })
          : await sendChatMessageStream(reqBody, { signal: controller.signal, onMeta, onStatus, onAttempt, onArtifact, onAnswerDone, onDelta, onReasoning, onReset, onAgentStep });
      flushText();

      // Finalize: snapshot this answer as a variant and show it as the active one.
      updateSession(sessionId, (s) => ({
        ...s,
        turns: s.turns.map((t) => (t.id === aiTurnId ? withAnswer(t, res, Date.now() - turnStartedAt, Date.now(), carried) : t)),
        updatedAt: Date.now()
      }));
      // The answer is saved: a chime and a toast if the person is elsewhere (a question or a confirm says so, unless it
      // was settled while the answer was still arriving).
      const landed = latestSession(sessionId)?.turns.find((t) => t.id === aiTurnId);
      const artifacts = landed?.artifacts
        ? withoutSettledCards({ sessionId, turnId: aiTurnId, passed: false, busy: false, settle: () => {}, ...outcomeSourceOf(landed) }, landed.artifacts)
        : res.artifacts;
      chatAnswered({ sessionId, turnId: aiTurnId, artifacts });
      // Fold the tools that ran into local usage analytics (Settings → Tools).
      recordToolEvents(res.toolEvents);
      const asked = 'attempts' in res ? res.attempts : undefined;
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
          recipe: recipeRun?.recipeId,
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
      updateMemoryInBackground(baseTurns, res.text || '', session.ownerUserId, res.connectorData === true, reqSource);
      // The chips for this answer, bought once (on the source the turn ran on, as the memory merge).
      if ((res.text || '').trim()) void loadFollowUps(sessionId, aiTurnId, reqSource);
    } catch (err) {
      flushText();
      if (controller.signal.aborted) {
        // Stopped mid-run: settle the live agent trace so its card doesn't spin forever, and keep the
        // connected-content mark on the partial answer that stays (it is sent back as history).
        updateSession(sessionId, (s) => ({
          ...s,
          turns: s.turns.map((t) => (t.id === aiTurnId ? toStoppedTurn(t, metaConnectorPrivacy) : t)),
          updatedAt: Date.now()
        }));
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
          metadata: { kind: notice.kind, requestedModel: reqModel, source: reqSource, swarm: Boolean(session.swarm), recipe: recipeRun?.recipeId }
        });
        updateSession(sessionId, (s) => ({
          ...s,
          turns: s.turns.map((t) => (t.id === aiTurnId ? toNoticeTurn(t, notice) : t)),
          updatedAt: Date.now()
        }));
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
            recipe: recipeRun?.recipeId,
            latencyMs: Date.now() - turnStartedAt
          }
        });
        const answeredBy = getTurnLive(aiTurnId)?.model;
        updateSession(sessionId, (s) => ({
          ...s,
          turns: s.turns.map((t) => {
            if (t.id !== aiTurnId) return t;
            if (whole) return { ...toCutTurn(t, metaConnectorPrivacy), model: answeredBy, durationMs: Date.now() - turnStartedAt };
            // The partial answer stays history, like a stopped one: it keeps the connected-content mark.
            if (partialCut) return { ...toCutTurn(t, metaConnectorPrivacy), interrupted: { kind: cut.kind, partial: true } };
            return toInterruptedTurn(t, cut);
          }),
          updatedAt: Date.now()
        }));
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
      updateSession(sessionId, (s) => ({
        ...s,
        turns: s.turns.map((t) => (t.id === aiTurnId ? toFailedTurn(t, failure, metaConnectorPrivacy) : t)),
        updatedAt: Date.now()
      }));
      chatAnswered({ sessionId, turnId: aiTurnId, failed: true });
    } finally {
      cancelFrame?.();
      clearTurnLive(aiTurnId);
      endStream(sessionId, controller);
      noteGeneration(false);
    }
  };

  /**
   * Send a message: `model` overrides the chat's model for this turn, `turnId` is the id the composer gave it (so a
   * late answer can be matched to the turn). `false` when nothing was sent (the composer gets its draft back).
   */
  const handleSend = async (text: string, attachments: ChatAttachment[], opts: { model?: CatalogModel; turnId?: string } = {}): Promise<boolean> => {
    const overrideModel = opts.model;
    const activeSession = openSession();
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
    const { reqModel, reqSource, reqTools } = resolveRequest(text, overrideModel);

    const userTurn: ChatTurn = {
      id: typeof opts.turnId === 'string' && opts.turnId ? opts.turnId : crypto.randomUUID(),
      role: 'user',
      content: text,
      attachments: attachments.length ? attachments : undefined,
      createdAt: Date.now()
    };
    const isFirst = current.turns.length === 0;
    const baseTurns = [...current.turns, userTurn];

    updateSession(sessionId, (s) => ({
      ...s,
      turns: [...s.turns, userTurn],
      title: isFirst && text ? deriveSessionTitle(text) : s.title,
      titleAuto: isFirst && text ? true : s.titleAuto,
      updatedAt: Date.now()
    }));

    // Kick off the AI title from the user's intent (non-blocking) the moment we have
    // their first message — the deterministic title shows instantly, the better one
    // swaps in a beat later.
    if (isFirst && text) void autoTitleSession(sessionId, text, reqSource);

    await runGeneration({ sessionId, baseTurns, reqModel, reqSource, reqTools });
    return true;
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
      kind: image ? 'image' : 'document'
    });
  };

  // Regenerate an assistant turn: re-run the prompt that produced it, keeping the
  // prior answer(s) as selectable versions.
  const handleRegenerate = async (turnId: string, overrideModel?: CatalogModel, chatId?: string) => {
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
      const seed: ChatTurnVariant = {
        content: target.content,
        model: target.model,
        requestedModel: target.requestedModel,
        reasoningLevel: target.reasoningLevel,
        webSearch: target.webSearch,
        reasoning: target.reasoning,
        citations: target.citations,
        toolEvents: target.toolEvents,
        images: target.images,
        artifacts: target.artifacts,
        notices: target.notices,
        durationMs: target.durationMs,
        createdAt: target.createdAt,
        connectorData: target.connectorData,
        ...(target.followUps ? { followUps: target.followUps } : {}),
        ...(target.attempts ? { attempts: target.attempts } : {}),
        ...(target.finishReason ? { finishReason: target.finishReason } : {}),
        ...(target.partial ? { partial: true } : {})
      };
      updateSession(activeSession.id, (s) => ({
        ...s,
        turns: s.turns.map((t) => (t.id === turnId ? { ...t, variants: [seed], activeVariant: 0 } : t))
      }));
    }

    // The conversation up to (but excluding) this assistant turn is the prompt context. Work in a repository that was
    // cut off is not started over: the request says where it stood and asks to go on.
    const carryOn = repoWorkSoFar(target) ? target : undefined;
    const baseTurns = turns.slice(0, idx);
    const lastUser = [...baseTurns].reverse().find((t) => t.role === 'user');
    const { reqModel, reqSource, reqTools } = resolveRequest(lastUser?.content || '', overrideModel, activeSession);
    const reasoningLevel = target.interrupted?.kind === 'no-answer' && target.interrupted.lightRetry ? ('none' as ChatReasoningLevel) : undefined;
    await runGeneration({ sessionId: activeSession.id, baseTurns, reqModel, reqSource, reqTools, regenerateTurnId: turnId, reasoningLevel, carryOn });
  };

  /**
   * The ways forward a failed or slow answer offers besides Retry (TurnNotice.tsx), each on the person's tap.
   *  - faster: a measured quicker model that costs no more than the one that was asked; none known opens the picker.
   *    On an answer still being written, that run is stopped first.
   *  - use-auto: this chat goes back to Auto, and the message is sent again.
   *  - choose-model: the picker; the card's Retry then names the chosen model.
   */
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
      await handleRegenerate(turnId);
      return;
    }
    const turn = open.turns.find((t) => t.id === turnId);
    const slowId = getTurnLive(turnId)?.model ?? turn?.failure?.model ?? turn?.model ?? open.modelId ?? undefined;
    const faster = pickFasterModel(slowId, autoCandidatesOf(catalog).filter((m) => isModelSourceUsable(m.source)), await fetchModelSpeed(), {
      freeOnly: isFreeOnly(),
      // A chat with connected-account content is never sent to a free model (connectorPrivacy.ts).
      avoidFree: open.turns.some(turnCarriesConnectorData)
    });
    if (!faster) {
      openModelChoice();
      return;
    }
    if (isStreaming(open.id)) {
      abortStream(open.id);
      await runningAnswers.get(open.id)?.catch(() => {});
    }
    await handleRegenerate(turnId, faster, open.id);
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
    const editedTurn: ChatTurn = { ...turns[idx], content: text };
    const baseTurns = [...turns.slice(0, idx), editedTurn];
    updateSession(sessionId, (s) => ({ ...s, turns: baseTurns, updatedAt: Date.now() }));

    const { reqModel, reqSource, reqTools } = resolveRequest(text);
    await runGeneration({ sessionId, baseTurns, reqModel, reqSource, reqTools });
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
  const closeOnMobile = () => { if (!isDesktop) setSidebarOpen(false); };
  const openChat = (id: string) => { setActiveId(id); setView('chat'); };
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
    onEditMemory: handleEditMemory,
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
    onSpokenRepliesChange: (on: boolean) => patchActive({ spokenReplies: on }),
    onBranch: handleBranch,
    onRegenerate: (turnId: string) => void handleRegenerate(turnId),
    onEditUserMessage: handleEditUserMessage,
    onSelectVariant: handleSelectVariant,
    onNoticeAction: handleNoticeAction,
    onFailureAction: (turnId: string, action: TurnFailureAction) => void handleFailureAction(turnId, action),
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
      {/* The usage alert: a slim strip above the whole shell, only when usage is nearly gone or used up (the header's
          chip shows how much is left the rest of the time). */}
      <AllowanceBanner />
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
            {...sidebarActions}
          />
        );
        if (isDesktop) return sidebar;
        return (
          <div className={cn('fixed inset-0 flex md:hidden', Z.sheet)}>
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
      <SplitPane
        id="chat-panel"
        label={`Resize ${panelTitle}`}
        show={panelInline ? 'both' : 'start'}
        coarse={coarse}
        defaultSizes={[60, 40]}
        endMinPx={320}
        endMaxPx={760}
        className="flex-1"
        end={panelInline ? panelContent : null}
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
        mcpServers={mcpServers}
        {...chatActions}
        // Usage left (P1-LIMITS) in the chat header too: the compact 44 px gauge on phones and
        // tablets, the pill on desktop; nothing for admins / exempt accounts / an unavailable backend.
        headerAccessory={<UsageMeter compact={!isDesktop} refreshKey={usageRefreshKey} />}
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
          compactMeter={!isDesktop}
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
                onOpenSource={(sessionId) => { setActiveId(sessionId); setView('chat'); }}
                onUseInChat={handleUseLibraryItem}
                sidebarControl={sidebarControl}
              />
            )}
            {resolvedView === 'dashboards' && (
              <DashboardsView
                onAsk={(text) => handleStartChat(text)}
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
          conversationHasImages={activeSession.turns.some((t) => (t.attachments?.length || 0) > 0)}
          autoMode={activeSession.autoMode}
          lockedSource={activeSession.lockedSource}
          recentIds={recentModelIds(sessions)}
          onSelect={handleSelectModel}
          onSelectAuto={handleSelectAuto}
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
          onMemoryChange={setMemory}
          onAgentsChange={setCustomAgents}
          onClose={() => setSettingsTab(null)}
        />
      )}
      </div>
    </div>
    </ChatPanelContext.Provider>
  );
};
