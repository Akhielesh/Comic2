import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Braces, Check, Download, Hash, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pencil, X } from 'lucide-react';
import { shownVariantIndex, type ChatSession, type ChatAttachment, type ChatTurn } from '../../services/chatStorage';
import { serializeDebugBundle } from '../../services/chatDebug';
import { answeredBy } from './turnStage';
import { exportChat } from './exportChat';
import type { ChatReasoningLevel } from '../../apiTypes';
import type { ChatModelFeatures } from '../../services/chatFeatures';
import type { ChatConnector } from '../../services/chatConnectors';
import type { McpServerConfig } from '../../apiTypes';
import { estimateTokens } from '../../services/chatUtils';
import { ChatMessageView } from './ChatMessageView';
import { ChatComposer, type IncomingAttachment } from './ChatComposer';
import { ChatContextMeter } from './ChatContextMeter';
import { StartScreen } from './StartScreen';
import { ChatModelChip } from './ChatModelChip';
import { FollowUpChips } from './FollowUpChips';
import type { ConnectedDataAction } from './connectorPrivacy';
import { CHAT_COLUMN } from './chatColumn';
import { ChatPictures, useChatPictures } from './chatPictures';
import { useStickToBottom } from './useStickToBottom';
import { useStableActions } from './useStableActions';
import type { TurnFailureAction } from './TurnNotice';
import { cn } from '../../lib/utils';
import { announce } from '../ds/announce';
import { IconButton } from '../ds/IconButton';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../ds/Menu';
import { LiveDot } from '../ds/LiveDot';
import { isImeComposing } from '../ds/enterKey';
import type { ChatSendOptions, ChatSendResult } from './ChatComposer';
import {
  CANVAS_BG, GLASS, FIELD, MUTED, INK, TRANSITION, DENSITY, TONE_TEXT, FADE_IN, FOCUS_RING,
  OVERLAY, RADIUS_CONTROL, RADIUS_ROUND
} from './studioDesign';

interface ChatConversationProps {
  session: ChatSession;
  features: ChatModelFeatures;
  busy: boolean;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  /** The sidebar is open beside the chat with its own button to fold it: a second one here would say the same. */
  sidebarFoldsItself?: boolean;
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
  /**
   * Rendered first in the header's right-hand cluster (e.g. the usage meter). Keep it compact on
   * phones — the header row is one line at 320–360 px.
   */
  headerAccessory?: React.ReactNode;
}

/** One empty list for every chat without its own servers (a new one each render would redraw the composer). */
const NO_SERVERS: string[] = [];

/** Everything about the chat itself that is not needed while talking: its name, a copy to keep, and its id for support. */
const ChatMoreMenu: React.FC<{ session: ChatSession; onRename: () => void }> = ({ session, onRename }) => {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(t);
  }, [copied]);
  const copy = (words: string, done: string) => {
    navigator.clipboard?.writeText(words).then(() => { setCopied(true); announce(done); }, () => announce('Copying is not allowed here.'));
  };
  // A rename moves the focus to the title's box, so the menu must not take it back as it closes.
  const renaming = useRef(false);
  return (
    <Menu>
      <MenuTrigger asChild>
        <IconButton label="More for this chat" className={MUTED}>
          {copied ? <Check className="size-4" /> : <MoreHorizontal className="size-4" />}
        </IconButton>
      </MenuTrigger>
      <MenuContent align="end" className="w-60" onCloseAutoFocus={(e) => {
        if (!renaming.current) return;
        renaming.current = false;
        e.preventDefault();
        onRename();
      }}>
        <MenuItem onSelect={() => { renaming.current = true; }}><Pencil aria-hidden /> Rename</MenuItem>
        <MenuItem disabled={session.turns.length === 0} onSelect={() => exportChat(session)}><Download aria-hidden /> Save as a file</MenuItem>
        <MenuSeparator />
        <MenuItem onSelect={() => copy(session.id, 'Chat ID copied')}><Hash aria-hidden /> Copy chat ID</MenuItem>
        <MenuItem onSelect={() => copy(serializeDebugBundle(session), 'Details copied')}><Braces aria-hidden /> Copy details for support</MenuItem>
      </MenuContent>
    </Menu>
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

/**
 * An answer that finished normally (withAnswer gave it its response time): not stopped, cut off, failed or a notice.
 * A card or a picture is an answer too.
 */
const finishedAnswer = (t: ChatTurn): boolean =>
  t.role === 'assistant' && !t.error && !t.notice && !t.failure && !t.interrupted &&
  typeof t.durationMs === 'number' && Boolean(t.content.trim() || t.artifacts?.length || t.images?.length);

export const ChatConversation: React.FC<ChatConversationProps> = ({
  session,
  features,
  busy,
  sidebarOpen,
  onToggleSidebar,
  sidebarFoldsItself = false,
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
  headerAccessory
}) => {
  // The newest turns, for a send that answers late (the box asks whether its turn is in the chat).
  const turnsRef = useRef(session.turns);
  turnsRef.current = session.turns;
  const hasTurn = React.useCallback((turnId: string) => turnsRef.current.some((t) => t.id === turnId), []);
  // A page built in this chat may show any picture of it.
  const pictures = useChatPictures(session.turns);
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
    openModelPicker: () => onOpenModelPicker(),
    send
  });

  // Whose name the welcome says: a pinned or locked model, else Auto.
  const pinnedName = lockedModel?.name || (session.autoMode ? '' : session.modelName || session.modelId || '');

  // The answer this chat is writing now: the assistant turn the running generation started last (a new answer at the
  // end, or an earlier one being regenerated in place), while it has no response time yet. Only that answer hides
  // Listen; every other answer keeps it (and a reading of it) while this one streams.
  const generatingTurnId = useMemo(() => (busy ? generatingTurnOf(session.turns) : null), [busy, session.turns]);
  // That answer, remembered past the end of its run, with the versions it had: Retry may be on any answer of the chat,
  // and one that was stopped or failed can leave the version it set out from, which looks finished. Set while
  // rendering, because the message box hears of the end before this component's own effects run.
  const run = useRef<{ chat: string; turn: string; versions: number } | null>(null);
  if (run.current && run.current.chat !== session.id) run.current = null;
  if (generatingTurnId) {
    run.current = { chat: session.id, turn: generatingTurnId, versions: session.turns.find((t) => t.id === generatingTurnId)?.variants?.length ?? 0 };
  }
  /** The answer the last run brought: finished, and new. */
  const newAnswer = (turns: readonly ChatTurn[]): ChatTurn | undefined => {
    const asked = run.current;
    const t = asked ? turns.find((x) => x.id === asked.turn) : turns[turns.length - 1];
    if (!t || !finishedAnswer(t)) return undefined;
    // No version was added and the words are those of the one it set out from: that one came back. (Words that all came
    // before the connection was lost are an answer too, though they are not saved as a version.)
    const cameBack = asked && t.variants?.length && t.variants.length <= asked.versions && t.variants[shownVariantIndex(t)]?.content === t.content;
    return cameBack ? undefined : t;
  };

  // A chat with spoken replies reads its new answer once, the moment it lands: when this chat's generation ends (busy
  // goes true -> false for the SAME chat; a switch to an idle chat is not an answer landing), the answer that was
  // generating is read if it finished normally (it has its response time). A reply the person stopped, a cut-off or
  // failed one, and a notice are never read by themselves.
  const [speakTurnId, setSpeakTurnId] = useState<string | null>(null);
  const spokenChat = useRef(session.id);
  useEffect(() => {
    // Another chat: its answers were read (or not) where they landed; coming back never reads one again.
    if (spokenChat.current !== session.id) {
      spokenChat.current = session.id;
      setSpeakTurnId(null);
    }
    // A new generation: the last answer read is no longer the newest.
    if (busy) return setSpeakTurnId(null);
    if (!run.current) return;
    const done = newAnswer(session.turns);
    run.current = null;
    if (session.spokenReplies && done?.content.trim()) setSpeakTurnId(done.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, session.id, generatingTurnId]);

  const usedTokens = useMemo(
    () => session.turns.reduce((sum, t) => sum + estimateTokens(t.content) + (t.attachments?.length || 0) * 800, 0),
    [session.turns]
  );

  // The model behind the newest answer that has one.
  let lastModel = '';
  for (let i = session.turns.length - 1; i >= 0 && !lastModel; i--) if (session.turns[i].role === 'assistant' && session.turns[i].content) lastModel = answeredBy(session.turns[i]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const answerLanded = React.useCallback(() => Boolean(newAnswer(turnsRef.current)), []);
  // Kept between renders: a new element each time would redraw the message box with every word of an answer.
  const modelControl = useMemo(
    () => (showModelSelector === false ? null : (
      <ChatModelChip
        modelId={session.modelId}
        modelName={session.modelName}
        source={session.source}
        autoMode={session.autoMode}
        lockedSource={session.lockedSource}
        lastAnsweredBy={lastModel || undefined}
        locked={lockedModel}
        onClick={actions.openModelPicker}
      />
    )),
    [showModelSelector, session.modelId, session.modelName, session.source, session.autoMode, session.lockedSource, lastModel, lockedModel, actions]
  );
  const startRename = () => { setTitleDraft(session.title); setEditingTitle(true); };

  const commitTitle = () => {
    const next = titleDraft.trim();
    if (next && next !== session.title) onRenameTitle(next);
    setEditingTitle(false);
  };

  return (
    <div className={`flex-1 flex flex-col min-w-0 min-h-0 h-full ${CANVAS_BG}`}>
      {/* `relative z-20`: the thread below is positioned, and would paint over the usage popover without it. */}
      <div className={`relative z-20 flex items-center gap-1 sm:gap-2 px-2 sm:px-3 py-2 border-b border-[var(--ds-hairline)] ${GLASS}`}>
        {sidebarFoldsItself ? null : (
          <IconButton label={sidebarOpen ? 'Hide chats' : 'Show chats'} aria-expanded={sidebarOpen} onClick={onToggleSidebar} className={MUTED}>
            {sidebarOpen ? <PanelLeftClose className="size-4" /> : <PanelLeftOpen className="size-4" />}
          </IconButton>
        )}

        <div className="flex min-w-0 flex-1 items-center">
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
                className={cn(FIELD, DENSITY.coarse, 'h-8 min-w-0 flex-1 px-2 text-base font-medium sm:text-[length:var(--ds-text-base)]')}
              />
              <IconButton label="Save title" size="sm" onClick={commitTitle} className={TONE_TEXT.success}><Check className="size-4" /></IconButton>
              <IconButton label="Cancel rename" size="sm" onClick={() => setEditingTitle(false)} className={MUTED}><X className="size-4" /></IconButton>
            </div>
          ) : (
            <button
              type="button"
              onClick={startRename}
              className={cn('flex min-w-0 items-center px-1.5 py-1', RADIUS_CONTROL, INK, 'hover:bg-[var(--ds-hover)]', TRANSITION, FOCUS_RING, DENSITY.coarse)}
              title="Rename this chat"
            >
              <span className="truncate text-[length:var(--ds-text-base)] font-medium">{session.title}</span>
            </button>
          )}
        </div>

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2 shrink-0">
          {headerAccessory}
          <ChatMoreMenu session={session} onRename={startRename} />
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
        {/* The reading column: the composer's width (CHAT_COLUMN), so the two line up. An empty chat's
            column is at least the thread's height and its welcome sits in the middle on auto margins: when the welcome
            is taller than the thread (a 320×568 phone, a phone on its side) the column grows and it starts at the top,
            reachable by scrolling, instead of a centred box spilling its top above the scroller where nothing can reach
            it. */}
        <div ref={contentRef} data-chat-column="" className={`${CHAT_COLUMN} space-y-6 ${session.turns.length === 0 ? 'flex min-h-full flex-col' : ''}`}>
        {session.turns.length === 0 ? (
          <StartScreen />
        ) : (
          <ChatPictures.Provider value={pictures}>
            {session.turns.map((turn, i) => (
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
            ))}
          </ChatPictures.Provider>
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

      <div className="px-3"><div className={cn(CHAT_COLUMN, 'px-3 empty:hidden')}><ChatContextMeter usedTokens={usedTokens} contextLength={features.contextLength} /></div></div>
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
        answerLanded={answerLanded}
        modelControl={modelControl}
        voiceEntry={voiceEntry}
        onVoiceEntryDone={onVoiceEntryDone}
        spokenReplies={session.spokenReplies}
        onSpokenRepliesChange={onSpokenRepliesChange}
      />
    </div>
  );
};
