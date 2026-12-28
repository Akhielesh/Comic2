import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, PanelLeftOpen, PanelLeftClose, ChevronDown, Sparkles, Pencil, Check, X, Hash, Braces } from 'lucide-react';
import type { ChatSession, ChatAttachment, ChatTurn } from '../../services/chatStorage';
import { serializeDebugBundle } from '../../services/chatDebug';
import type { ChatReasoningLevel } from '../../apiTypes';
import type { ChatModelFeatures } from '../../services/chatFeatures';
import type { ChatConnector } from '../../services/chatConnectors';
import type { CatalogModel } from '../../services/modelCatalog';
import type { McpServerConfig } from '../../apiTypes';
import { estimateTokens } from '../../services/chatUtils';
import { ChatMessageView } from './ChatMessageView';
import { ChatComposer, type IncomingAttachment } from './ChatComposer';
import { ChatContextMeter } from './ChatContextMeter';
import { ChatModelSuggester } from './ChatModelSuggester';
import { ChatModelChip } from './ChatModelChip';
import { FollowUpChips } from './FollowUpChips';
import type { ConnectedDataAction } from './connectorPrivacy';
import { CHAT_COLUMN } from './chatColumn';
import { useStickToBottom } from './useStickToBottom';
import { useStableActions } from './useStableActions';
import type { TurnFailureAction } from './TurnNotice';
import { cn } from '../../lib/utils';
import { IconButton } from '../ds/IconButton';
import { LiveDot } from '../ds/LiveDot';
import { isImeComposing } from '../ds/enterKey';
import type { ChatSendOptions, ChatSendResult } from './ChatComposer';
import {
  CANVAS_BG, GLASS, HAIRLINE, MENU, MUTED, INK, TRANSITION, SHADOW_SOFT,
  CONTROL_BTN, HEADING, ACCENT_TEXT, ACCENT_SOFT_BG, HOVER_LIFT, DENSITY, TONE_TEXT, FADE_IN, FOCUS_RING, OVERLAY, RADIUS_ROUND
} from './studioDesign';

interface ChatConversationProps {
  session: ChatSession;
  features: ChatModelFeatures;
  busy: boolean;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  /** Show the model picker button (Settings can hide it; default true). */
  showModelSelector?: boolean;
  onOpenModelPicker: () => void;
  /** The model locked in Settings when it answers this chat (the chip and the empty state name it, never "Auto"). */
  lockedModel?: { id: string; name: string; source: string } | null;
  /** A send from the box carries the id the chat gives its turn, and says `false` when the chat refused it. */
  onSend: (text: string, attachments: ChatAttachment[], opts?: ChatSendOptions) => ChatSendResult;
  seedText?: string;
  onSeedConsumed?: () => void;
  /** A file for the composer to attach once (the Library's "Use in chat"). */
  seedAttachment?: IncomingAttachment | null;
  onSeedAttachmentConsumed?: () => void;
  onStop: () => void;
  /** This chat was opened by "Talk by voice": the composer opens on its "Tap to talk" sheet. */
  voiceEntry?: boolean;
  onVoiceEntryDone?: () => void;
  /** Turn reading answers aloud on or off for this chat (its switch shows once the chat has the setting). */
  onSpokenRepliesChange?: (on: boolean) => void;
  onBranch: (turnId: string, chooseNewModel: boolean) => void;
  onRegenerate: (turnId: string) => void;
  onEditUserMessage: (turnId: string, newText: string) => void;
  onSelectVariant: (turnId: string, index: number) => void;
  /** An action on a calm connected-data notice turn (components/chat/connectorPrivacy.ts). */
  onNoticeAction?: (turnId: string, action: ConnectedDataAction) => void;
  /** A way forward from a failed or slow answer other than a plain Retry (TurnNotice.tsx). */
  onFailureAction?: (turnId: string, action: TurnFailureAction) => void;
  onReasoningChange: (level: ChatReasoningLevel) => void;
  onDreamstreamToggle: (on: boolean) => void;
  onToggleConnector: (connector: ChatConnector, on: boolean) => void;
  mcpServers: McpServerConfig[];
  onToggleMcpServer: (id: string, on: boolean) => void;
  onRenameTitle: (title: string) => void;
  /** Catalog (text models) for the "help me pick" suggester in the empty state. */
  suggestModels: CatalogModel[];
  onStartWithModel: (model: CatalogModel, goal: string) => void;
  /**
   * Rendered first in the header's right-hand cluster (e.g. the usage meter). Keep it compact on
   * phones — the header row is one line at 320–360 px.
   */
  headerAccessory?: React.ReactNode;
}

/** One empty list for every chat without its own servers (a new one each render would redraw the composer). */
const NO_SERVERS: string[] = [];

const SUGGESTIONS = [
  'Compare three options in a Markdown table',
  'Explain a concept with a code example',
  'Draft a plan with numbered steps',
  // No "(turn on Web)": there is no Web switch to turn on, and the words would go to the model. The server grounds a
  // real question on the live web by itself (OpenRouter turns, and the web_search tool is always on the table).
  'Summarize the latest on a topic'
];

// Copy a chat handle for support/analysis. The PRIMARY action copies just the short
// session ID (one click) — that alone is enough to look the chat up. The big JSON
// debug bundle is a discreet secondary (the caret), for when the chat isn't synced.
const ChatDebugMenu: React.FC<{ session: ChatSession }> = ({ session }) => {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<'id' | 'bundle' | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const copy = async (kind: 'id' | 'bundle') => {
    try {
      await navigator.clipboard.writeText(kind === 'id' ? session.id : serializeDebugBundle(session));
      setDone(kind);
      setTimeout(() => setDone(null), 1500);
    } catch {
      /* clipboard unavailable */
    }
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative flex items-center">
      {/* Primary: copy the short session ID. Phones (< sm) get the caret menu only — its first
          item is the same "Copy chat ID" — so the header row fits beside the usage meter. */}
      <button
        onClick={() => copy('id')}
        title={`Copy chat ID (${session.id})`}
        aria-label="Copy chat ID"
        className={`hidden sm:flex items-center gap-1 rounded-l-xl border border-r-0 border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-2 py-1.5 sm:py-1 ${DENSITY.coarse} text-[11px] font-semibold ${MUTED} ${TRANSITION} hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]`}
      >
        {done === 'id' ? <Check className="h-3.5 w-3.5 text-[var(--ds-success-text)]" /> : <Hash className="h-3.5 w-3.5" />}
        {done === 'id' ? 'Copied' : 'ID'}
      </button>
      {/* Secondary: the full debug bundle */}
      <button
        onClick={() => setOpen((v) => !v)}
        title="Chat ID and debug options"
        aria-label="Chat ID and debug options"
        // A disclosure (plain buttons inside), not an ARIA menu — so no aria-haspopup="menu",
        // which would promise arrow-key menu navigation the popup doesn't have.
        aria-expanded={open}
        className={`tap-target flex items-center justify-center gap-0.5 rounded-xl sm:rounded-l-none sm:rounded-r-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] px-1.5 sm:px-1 py-1.5 sm:py-1 ${DENSITY.coarseSquare} ${MUTED} ${TRANSITION} hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]`}
      >
        {done === 'id' ? <Check className="h-3.5 w-3.5 text-[var(--ds-success-text)] sm:hidden" /> : <Hash className="h-3.5 w-3.5 sm:hidden" />}
        <ChevronDown className="h-3.5 w-3.5" />
      </button>
      {open && (
        <div className={`absolute right-0 top-full z-30 mt-1 w-56 overflow-hidden ${MENU} animate-fade-in`}>
          <button onClick={() => copy('id')} className={`flex w-full items-center gap-2 px-3 py-2 ${DENSITY.coarse} text-left text-xs font-semibold hover:bg-[var(--ds-hover)]`}>
            <Hash className="h-3.5 w-3.5 shrink-0" /> Copy chat ID
          </button>
          <button onClick={() => copy('bundle')} className={`flex w-full items-center gap-2 border-t border-[var(--ds-hairline)] px-3 py-2 ${DENSITY.coarse} text-left text-xs font-semibold hover:bg-[var(--ds-hover)]`}>
            <Braces className="h-3.5 w-3.5 shrink-0" /> Copy full debug bundle
            <span className="ml-auto text-[9px] font-normal text-[var(--ds-muted)]">large</span>
          </button>
          <div className={`border-t border-[var(--ds-hairline)] bg-[var(--ds-well)] px-3 py-1.5 text-[10px] leading-snug ${MUTED}`}>
            The ID alone is enough to look up a synced chat. The bundle is for unsynced chats.
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * The assistant turn a running generation is writing: the one it started last (runGeneration stamps `startedAt` on a
 * new answer and on one it regenerates in place, always after the person's newest message), while it has no response
 * time yet. Null when that turn is already finished (the answer landed a moment before the stream closed) or has not
 * been added yet (an earlier answer, stopped before the newest message, is never mistaken for it).
 */
export const generatingTurnOf = (turns: readonly ChatTurn[]): string | null => {
  let asked = -Infinity;
  let newest: ChatTurn | null = null;
  for (const t of turns) {
    if (t.role === 'user') asked = Math.max(asked, t.createdAt || 0);
    if (t.role !== 'assistant' || typeof t.startedAt !== 'number') continue;
    if (!newest || t.startedAt >= (newest.startedAt as number)) newest = t;
  }
  if (!newest || typeof newest.durationMs === 'number' || (newest.startedAt as number) < asked) return null;
  return newest.id;
};

interface TurnRowActions {
  branch: (turnId: string, chooseNewModel: boolean) => void;
  regenerate: (turnId: string) => void;
  edit: (turnId: string, newText: string) => void;
  selectVariant: (turnId: string, index: number) => void;
  notice: (turnId: string, action: ConnectedDataAction) => void;
  failure: (turnId: string, action: TurnFailureAction) => void;
  goOn: () => void;
}

/**
 * One turn of the thread. Memoized on plain values and one set of actions that never changes, so an answer streaming
 * in renders its own row and leaves the rest of a long chat alone.
 */
const TurnRow = React.memo<{
  turn: ChatTurn;
  sessionId: string;
  busy: boolean;
  isLast: boolean;
  generating: boolean;
  autoSpeak: boolean;
  canUseAuto: boolean;
  nextModelId?: string | null;
  nextModelName?: string;
  actions: TurnRowActions;
}>(({ turn, actions, nextModelId, nextModelName, ...rest }) => {
  const id = turn.id;
  const handlers = useMemo(() => ({
    onBranch: (chooseNew: boolean) => actions.branch(id, chooseNew),
    onRegenerate: () => actions.regenerate(id),
    onEdit: (text: string) => actions.edit(id, text),
    onSelectVariant: (index: number) => actions.selectVariant(id, index),
    onNoticeAction: (action: ConnectedDataAction) => actions.notice(id, action),
    onFailureAction: (action: TurnFailureAction) => actions.failure(id, action)
  }), [actions, id]);
  const answer = turn.role === 'assistant';
  return (
    <ChatMessageView
      {...rest}
      turn={turn}
      onBranch={answer && !turn.error ? handlers.onBranch : undefined}
      onRegenerate={answer ? handlers.onRegenerate : undefined}
      onEdit={answer ? undefined : handlers.onEdit}
      onSelectVariant={handlers.onSelectVariant}
      onNoticeAction={turn.notice ? handlers.onNoticeAction : undefined}
      onFailureAction={answer ? handlers.onFailureAction : undefined}
      onContinue={answer && rest.isLast ? actions.goOn : undefined}
      nextModel={nextModelId ? { id: nextModelId, name: nextModelName } : null}
    />
  );
});
TurnRow.displayName = 'TurnRow';

/** What "Continue" sends: a message like any other, there to read in the chat. */
export const CONTINUE_MESSAGE = 'Continue from where you stopped.';

/** An answer that finished normally (withAnswer gave it its response time): not stopped, cut off, failed or a notice. */
const finishedAnswer = (t: ChatTurn): boolean =>
  t.role === 'assistant' && !t.error && !t.notice && !t.failure && !t.interrupted &&
  typeof t.durationMs === 'number' && Boolean(t.content.trim());

export const ChatConversation: React.FC<ChatConversationProps> = ({
  session,
  features,
  busy,
  sidebarOpen,
  onToggleSidebar,
  showModelSelector,
  onOpenModelPicker,
  lockedModel,
  onSend,
  seedText,
  onSeedConsumed,
  seedAttachment,
  onSeedAttachmentConsumed,
  onStop,
  voiceEntry,
  onVoiceEntryDone,
  onSpokenRepliesChange,
  onBranch,
  onRegenerate,
  onEditUserMessage,
  onSelectVariant,
  onNoticeAction,
  onFailureAction,
  onReasoningChange,
  onDreamstreamToggle,
  onToggleConnector,
  mcpServers,
  onToggleMcpServer,
  onRenameTitle,
  suggestModels,
  onStartWithModel,
  headerAccessory
}) => {
  // The newest turns, for a send that answers late (the box asks whether its turn is in the chat).
  const turnsRef = useRef(session.turns);
  turnsRef.current = session.turns;
  const hasTurn = React.useCallback((turnId: string) => turnsRef.current.some((t) => t.id === turnId), []);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(session.title);
  const lastTurn = session.turns[session.turns.length - 1];
  const { scrollerRef, contentRef, atBottom, missed, pin, jump } = useStickToBottom(
    session.id,
    `${session.turns.length}:${lastTurn?.id ?? ''}:${lastTurn?.durationMs ?? ''}`
  );
  // Sending, retrying and editing always bring the new answer into view.
  const send = (...message: Parameters<typeof onSend>): ChatSendResult => {
    pin();
    return onSend(...message);
  };

  const actions = useStableActions({
    branch: (turnId: string, chooseNewModel: boolean) => onBranch(turnId, chooseNewModel),
    regenerate: (turnId: string) => { pin(); onRegenerate(turnId); },
    edit: (turnId: string, text: string) => { pin(); onEditUserMessage(turnId, text); },
    selectVariant: (turnId: string, index: number) => onSelectVariant(turnId, index),
    notice: (turnId: string, action: ConnectedDataAction) => onNoticeAction?.(turnId, action),
    failure: (turnId: string, action: TurnFailureAction) => {
      if (action === 'faster' || action === 'use-auto') pin();
      onFailureAction?.(turnId, action);
    },
    goOn: () => { send(CONTINUE_MESSAGE, []); },
    send
  });

  const modelLabel = lockedModel?.name || session.modelName || session.modelId || 'Auto (free)';

  // The answer this chat is writing now: the assistant turn the running generation started last (a new answer at the
  // end, or an earlier one being regenerated in place), while it has no response time yet. Only that answer hides
  // Listen; every other answer keeps it (and a reading of it) while this one streams.
  const generatingTurnId = useMemo(() => (busy ? generatingTurnOf(session.turns) : null), [busy, session.turns]);

  // A chat with spoken replies reads its new answer once, the moment it lands: when this chat's generation ends (busy
  // goes true -> false for the SAME chat; a switch to an idle chat is not an answer landing), the answer that was
  // generating is read if it finished normally (it has its response time). A reply the person stopped, a cut-off or
  // failed one, and a notice are never read by themselves.
  const [speakTurnId, setSpeakTurnId] = useState<string | null>(null);
  const answering = useRef<{ chat: string; turn: string | null }>({ chat: session.id, turn: null });
  useEffect(() => {
    // Another chat: its answers were read (or not) where they landed; coming back never reads one again.
    if (answering.current.chat !== session.id) {
      answering.current = { chat: session.id, turn: null };
      setSpeakTurnId(null);
    }
    if (busy) {
      // A new generation: the last answer read is no longer the newest, and this one is remembered for its end.
      setSpeakTurnId(null);
      if (generatingTurnId) answering.current.turn = generatingTurnId;
      return;
    }
    const turnId = answering.current.turn;
    answering.current.turn = null;
    if (!turnId || !session.spokenReplies) return;
    const done = session.turns.find((t) => t.id === turnId);
    if (done && finishedAnswer(done)) setSpeakTurnId(done.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, session.id, generatingTurnId]);

  const usedTokens = useMemo(
    () => session.turns.reduce((sum, t) => sum + estimateTokens(t.content) + (t.attachments?.length || 0) * 800, 0),
    [session.turns]
  );

  const commitTitle = () => {
    const next = titleDraft.trim();
    if (next && next !== session.title) onRenameTitle(next);
    setEditingTitle(false);
  };

  return (
    <div className={`flex-1 flex flex-col min-w-0 min-h-0 h-full ${CANVAS_BG}`}>
      {/* Header. `relative z-20` is load-bearing: GLASS's backdrop-blur creates a
          stacking context, and without an explicit z-index the positioned messages
          container below paints OVER the header's dropdowns (session/debug menu,
          context meter popover) — they open but appear "covered" by the thread. */}
      <div className={`relative z-20 flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-3 border-b border-[var(--ds-hairline)] ${GLASS}`}>
        <button
          onClick={onToggleSidebar}
          className={`${CONTROL_BTN} p-2 sm:p-1.5 tap-target grid shrink-0 place-items-center ${DENSITY.coarseSquare}`}
          title={sidebarOpen ? 'Hide chats' : 'Show chats'}
          aria-label={sidebarOpen ? 'Hide chats' : 'Show chats'}
          aria-expanded={sidebarOpen}
        >
          {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
        </button>

        {showModelSelector !== false && (
          // The chip shrinks into whatever the one-line header (toggle · model · context meter and
          // chat-ID menu) leaves on a 320 px phone: its name and status lines stretch to the chip's
          // width, so a name that fits is never cut, and a long pinned model name ends in an ellipsis
          // with no overlap.
          <div className="flex min-w-0">
            <ChatModelChip
              modelId={session.modelId}
              modelName={session.modelName}
              source={session.source}
              autoMode={session.autoMode}
              lockedSource={session.lockedSource}
              locked={lockedModel}
              onClick={onOpenModelPicker}
            />
          </div>
        )}

        {/* Editable session title */}
        <div className="flex-1 min-w-0 hidden sm:flex items-center">
          {editingTitle ? (
            <div className="flex items-center gap-1 w-full max-w-sm">
              <input
                autoFocus
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onKeyDown={(e) => {
                  // An open IME composition (Japanese, Chinese, Korean…) owns Enter (it picks a candidate, never
                  // renames) and Escape (it cancels the composition, not the rename).
                  if (isImeComposing(e)) return;
                  if (e.key === 'Enter') commitTitle();
                  if (e.key === 'Escape') setEditingTitle(false);
                }}
                aria-label="Chat title"
                className={`flex-1 min-w-0 text-sm font-semibold ${HAIRLINE} rounded-xl bg-[var(--ds-surface-soft)] px-2 py-1 outline-none focus:border-[var(--ds-focus)] focus:ring-1 focus:ring-[var(--ds-focus)]`}
              />
              <IconButton label="Save title" size="sm" onClick={commitTitle} className={TONE_TEXT.success}><Check className="size-4" /></IconButton>
              <IconButton label="Cancel rename" size="sm" onClick={() => setEditingTitle(false)} className={MUTED}><X className="size-4" /></IconButton>
            </div>
          ) : (
            <button
              onClick={() => { setTitleDraft(session.title); setEditingTitle(true); }}
              className={`group flex items-center gap-1.5 min-w-0 ${DENSITY.coarseSquare} ${MUTED} hover:text-[var(--ds-ink)] ${TRANSITION}`}
              title="Rename this chat"
            >
              <span className="font-semibold text-sm truncate">{session.title}</span>
              <Pencil className="w-3.5 h-3.5 shrink-0 hover-reveal" />
            </button>
          )}
        </div>

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2 shrink-0">
          {headerAccessory}
          <ChatDebugMenu session={session} />
          <ChatContextMeter usedTokens={usedTokens} contextLength={features.contextLength} features={features} />
          <div className={`hidden lg:flex items-center gap-1.5 text-[11px] ${MUTED}`}>
            {session.dreamstreamAccess && <span className={`px-1.5 py-0.5 rounded-full ${HAIRLINE} ${ACCENT_SOFT_BG} font-semibold ${ACCENT_TEXT}`}>DreamStream</span>}
            {features.vision && <span className={`px-1.5 py-0.5 rounded-full ${HAIRLINE}`}>Vision</span>}
            {features.reasoning && <span className={`px-1.5 py-0.5 rounded-full ${HAIRLINE}`}>Reasoning</span>}
          </div>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 relative min-h-0">
      {/* Thread is the ONLY vertical scroller; overscroll-contain stops the rubber-band
          from bleeding into the page, overflow-x-hidden stops wide artifacts/code from
          causing page-level horizontal scroll on phones. */}
      <div
        ref={scrollerRef}
        className={`absolute inset-0 overflow-y-auto overflow-x-hidden overscroll-contain [-webkit-overflow-scrolling:touch] px-3 sm:px-4 py-5 ${CANVAS_BG}`}
      >
        {/* The reading column: the composer's width from 1440 px (CHAT_COLUMN), so the two line up. An empty chat's
            column is at least the thread's height and its welcome sits in the middle on auto margins: when the welcome
            is taller than the thread (a 320×568 phone, a phone on its side) the column grows and it starts at the top,
            reachable by scrolling, instead of a centred box spilling its top above the scroller where nothing can reach
            it. */}
        <div ref={contentRef} data-chat-column="" className={`${CHAT_COLUMN} space-y-5 ${session.turns.length === 0 ? 'flex min-h-full flex-col' : ''}`}>
        {session.turns.length === 0 ? (
          <div data-chat-empty="" className="m-auto flex w-full max-w-md flex-col items-center text-center">
            <div className={`w-16 h-16 ${GLASS} ${HAIRLINE} ${SHADOW_SOFT} rounded-2xl flex items-center justify-center mb-4`}>
              <Sparkles className={`w-8 h-8 ${ACCENT_TEXT}`} />
            </div>
            <h2 className={`text-3xl ${HEADING} mb-1`}>Chat Studio</h2>
            <p className={`${MUTED} text-sm mb-5`}>
              Chat with <span className={`font-semibold ${INK}`}>{modelLabel}</span>. Ask anything — answers render with
              tables, code, links and images. Switch models anytime.
            </p>
            <div className="grid sm:grid-cols-2 gap-2 w-full">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s, [])}
                  className={`text-left text-xs font-medium ${GLASS} ${HAIRLINE} ${SHADOW_SOFT} rounded-xl px-3 py-2 ${DENSITY.coarse} coarse:text-[13px] ${TRANSITION} hover:bg-[var(--ds-raised)] ${HOVER_LIFT}`}
                >
                  {s}
                </button>
              ))}
            </div>

            <div className="w-full mt-4 flex flex-col items-center">
              <ChatModelSuggester models={suggestModels} onStart={onStartWithModel} />
            </div>
          </div>
        ) : (
          session.turns.map((turn, i) => (
            <TurnRow
              key={turn.id}
              turn={turn}
              sessionId={session.id}
              busy={busy}
              isLast={i === session.turns.length - 1}
              generating={turn.id === generatingTurnId}
              autoSpeak={turn.id === speakTurnId}
              canUseAuto={!session.autoMode && !lockedModel}
              nextModelId={lockedModel?.id ?? session.modelId}
              nextModelName={lockedModel?.name ?? session.modelName}
              actions={actions}
            />
          ))
        )}

        {/* Proactive follow-up suggestions after the latest completed answer. */}
        {session.turns.length > 0 && (
          <FollowUpChips session={session} busy={busy} onSend={(text) => send(text, [])} />
        )}
        </div>
      </div>

      {!atBottom && session.turns.length > 0 && (
        <button
          type="button"
          onClick={jump}
          aria-label={busy ? 'Answering. Jump to latest' : missed ? 'New reply. Jump to latest' : 'Jump to latest'}
          title="Jump to latest"
          className={cn(
            'absolute bottom-3 left-1/2 z-10 flex h-9 -translate-x-1/2 items-center justify-center gap-2 text-[13px] font-medium',
            OVERLAY, RADIUS_ROUND, 'hover:bg-[var(--ds-overlay-hover)]', DENSITY.coarseSquare, FOCUS_RING, FADE_IN,
            busy || missed ? 'px-3.5' : 'w-9'
          )}
        >
          {busy ? <LiveDot className="text-[var(--ds-ink)]" /> : null}
          {busy ? 'Answering' : missed ? 'New reply' : null}
          <ArrowDown aria-hidden className="size-4" />
        </button>
      )}
      </div>

      <ChatComposer
        // This chat's own draft (AIChatPlatform keys this view by chat, so nothing typed here follows into another).
        draftId={session.id}
        hasTurn={hasTurn}
        busy={busy}
        features={features}
        reasoningLevel={session.reasoningLevel}
        dreamstreamAccess={session.dreamstreamAccess}
        enabledTools={session.tools}
        toolsSupported={session.source !== 'nvidia'}
        mcpServers={mcpServers}
        enabledMcpServers={session.mcpServers || NO_SERVERS}
        onReasoningChange={onReasoningChange}
        onDreamstreamToggle={onDreamstreamToggle}
        onToggleConnector={onToggleConnector}
        onToggleMcpServer={onToggleMcpServer}
        onSend={actions.send}
        seedText={seedText}
        onSeedConsumed={onSeedConsumed}
        seedAttachment={seedAttachment}
        onSeedAttachmentConsumed={onSeedAttachmentConsumed}
        onStop={onStop}
        voiceEntry={voiceEntry}
        onVoiceEntryDone={onVoiceEntryDone}
        spokenReplies={session.spokenReplies}
        onSpokenRepliesChange={onSpokenRepliesChange}
      />
    </div>
  );
};
