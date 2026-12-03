import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PanelLeftOpen, PanelLeftClose, ChevronDown, Sparkles, Pencil, Check, X, Hash, Braces } from 'lucide-react';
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
import { IconButton } from '../ds/IconButton';
import { isImeComposing } from '../ds/enterKey';
import type { ChatSendOptions, ChatSendResult } from './ChatComposer';
import {
  CANVAS_BG, GLASS, HAIRLINE, MENU, MUTED, INK, TRANSITION, SHADOW_SOFT,
  CONTROL_BTN, PILL, HEADING, ACCENT_TEXT, ACCENT_SOFT_BG, HOVER_LIFT, DENSITY, TONE_TEXT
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

const SUGGESTIONS = [
  'Compare three options in a Markdown table',
  'Explain a concept with a code example',
  'Draft a plan with numbered steps',
  // No "(turn on Web)": there is no Web switch to turn on, and the words would go to the model. The server grounds a
  // real question on the live web by itself (OpenRouter turns, and the web_search tool is always on the table).
  'Summarize the latest on a topic'
];

/**
 * Each chat's reading position for this tab: a scrollTop, or 'bottom' (follow the latest message).
 *
 * Why not components/ds/useScrollRestore: that hook remembers a number and waits for a list to grow into it. A chat's
 * position is mostly "the latest message", which no number can hold (the thread grows while the person is away, and a
 * stored offset would reopen above the new replies), and the 'bottom' it stores also drives "Jump to latest" and keeps
 * a reader on the newest reply as the pane changes height. The two share the rules that matter: restore in a layout
 * effect before anything listens, save only from real scroll events, at most once a frame, and flush on close.
 */
export const CHAT_SCROLL_KEY = 'ds.chat.scroll.v1';
type SavedScroll = number | 'bottom';
const readScrollStore = (): Record<string, SavedScroll> => {
  try {
    const raw = JSON.parse(window.sessionStorage.getItem(CHAT_SCROLL_KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Record<string, SavedScroll>) : {};
  } catch {
    return {};
  }
};
const readSavedScroll = (id: string): SavedScroll | undefined => {
  const v = readScrollStore()[id];
  return v === 'bottom' || (typeof v === 'number' && Number.isFinite(v) && v >= 0) ? v : undefined;
};
const writeSavedScroll = (id: string, v: SavedScroll) => {
  try {
    const store = readScrollStore();
    store[id] = v;
    window.sessionStorage.setItem(CHAT_SCROLL_KEY, JSON.stringify(store));
  } catch {
    /* private mode — position just isn't remembered */
  }
};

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

/** An answer that finished normally (withAnswer gave it its response time): not stopped, cut off, failed or a notice. */
const finishedAnswer = (t: ChatTurn): boolean =>
  t.role === 'assistant' && !t.error && !t.notice && typeof t.durationMs === 'number' && Boolean(t.content.trim());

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
  const scrollRef = useRef<HTMLDivElement>(null);
  // The newest turns, for a send that answers late (the box asks whether its turn is in the chat).
  const turnsRef = useRef(session.turns);
  turnsRef.current = session.turns;
  const hasTurn = React.useCallback((turnId: string) => turnsRef.current.some((t) => t.id === turnId), []);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(session.title);
  const [atBottom, setAtBottom] = useState(true);
  // Reading the latest message (within 120 px of the end), as of the last restore or scroll.
  const pinnedRef = useRef(true);

  // Consider "at bottom" when within 120px of the end, so we don't yank the view
  // up while the user is reading scrollback.
  const isNearBottom = (el: HTMLDivElement) => el.scrollHeight - el.scrollTop - el.clientHeight < 120;

  const scrollToBottom = (behavior: ScrollBehavior = 'smooth') => {
    const el = scrollRef.current;
    // Optional call: environments without scrolling (jsdom: the QA harness test mounts every scene) have no scrollTo.
    el?.scrollTo?.({ top: el.scrollHeight, behavior });
  };

  // Where I left off. On mount and on a session switch the saved reading position comes back BEFORE anything
  // listens or paints (a layout effect, declared first): a saved number restores it; 'bottom', or nothing saved
  // (a first open), lands on the latest message. Tab switches, Home and Library and reloads remount this view.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const saved = readSavedScroll(session.id);
    el.scrollTop = typeof saved === 'number' ? saved : el.scrollHeight;
    pinnedRef.current = typeof saved !== 'number' || isNearBottom(el);
    setAtBottom(pinnedRef.current);
  }, [session.id]);

  // Then only real scroll events save it (and toggle "Jump to latest"). Nothing is saved at mount: the 0 a fresh
  // scroller starts at is not the person's position. A fling fires a scroll event every frame, so the store is written
  // at most once a frame (the position as of the last event), and a position still waiting is written when this chat
  // closes or another one opens. The value is taken at the event, never re-read at cleanup, when the scroller may
  // already hold the next chat's restored position.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const id = session.id;
    let pending: SavedScroll | null = null;
    let frame: number | null = null;
    const flush = () => {
      frame = null;
      if (pending === null) return;
      writeSavedScroll(id, pending);
      pending = null;
    };
    const onScroll = () => {
      const nearBottom = isNearBottom(el);
      pinnedRef.current = nearBottom;
      setAtBottom(nearBottom);
      pending = nearBottom ? 'bottom' : el.scrollTop;
      if (typeof window.requestAnimationFrame !== 'function') flush();
      else if (frame === null) frame = window.requestAnimationFrame(flush);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    // The thread's pane changes height under the reader (the composer grows with a long draft or attachments, the
    // phone keyboard opens): someone reading the latest message stays on it. An observer, never a timer.
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      if (pinnedRef.current) el.scrollTop = el.scrollHeight;
    });
    resize?.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      resize?.disconnect();
      if (frame !== null) window.cancelAnimationFrame(frame);
      flush();
    };
  }, [session.id]);

  // Auto-scroll on new content only when the user is already near the bottom.
  const lastTurnContent = session.turns[session.turns.length - 1]?.content;
  useEffect(() => {
    const el = scrollRef.current;
    if (el && isNearBottom(el)) scrollToBottom();
  }, [session.turns.length, lastTurnContent, busy]);

  // Keyboard handling (phones): when the on-screen keyboard opens/closes the visual
  // viewport resizes — keep the thread pinned to the latest message if the user was
  // already at the bottom, so the conversation doesn't end up "stuck" behind the
  // keyboard mid-thread.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
      const el = scrollRef.current;
      if (el && isNearBottom(el)) scrollToBottom('auto');
    };
    vv.addEventListener('resize', onResize);
    return () => vv.removeEventListener('resize', onResize);
  }, []);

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
        ref={scrollRef}
        className={`absolute inset-0 overflow-y-auto overflow-x-hidden overscroll-contain [-webkit-overflow-scrolling:touch] px-3 sm:px-4 py-5 ${CANVAS_BG}`}
      >
        {/* The reading column: the composer's width from 1440 px (CHAT_COLUMN), so the two line up. An empty chat's
            column is at least the thread's height and its welcome sits in the middle on auto margins: when the welcome
            is taller than the thread (a 320×568 phone, a phone on its side) the column grows and it starts at the top,
            reachable by scrolling, instead of a centred box spilling its top above the scroller where nothing can reach
            it. */}
        <div data-chat-column="" className={`${CHAT_COLUMN} space-y-5 ${session.turns.length === 0 ? 'flex min-h-full flex-col' : ''}`}>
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
                  onClick={() => onSend(s, [])}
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
            <ChatMessageView
              key={turn.id}
              turn={turn}
              sessionId={session.id}
              busy={busy}
              onBranch={turn.role === 'assistant' && !turn.error ? (chooseNew) => onBranch(turn.id, chooseNew) : undefined}
              onRegenerate={turn.role === 'assistant' ? () => onRegenerate(turn.id) : undefined}
              onEdit={turn.role === 'user' ? (text) => onEditUserMessage(turn.id, text) : undefined}
              onSelectVariant={(index) => onSelectVariant(turn.id, index)}
              onNoticeAction={turn.notice && onNoticeAction ? (action) => onNoticeAction(turn.id, action) : undefined}
              isLast={i === session.turns.length - 1}
              generating={turn.id === generatingTurnId}
              autoSpeak={turn.id === speakTurnId}
            />
          ))
        )}

        {/* Proactive follow-up suggestions after the latest completed answer. */}
        {session.turns.length > 0 && (
          <FollowUpChips session={session} busy={busy} onSend={(text) => onSend(text, [])} />
        )}
        </div>
      </div>

      {/* Jump-to-latest — a quiet arrow-only button; hidden whenever the user is
          already reading the latest part of the thread. */}
      {!atBottom && session.turns.length > 0 && (
        <button
          onClick={() => scrollToBottom()}
          className={`absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex h-9 w-9 items-center justify-center rounded-full ${DENSITY.coarseSquare} ${PILL} ${SHADOW_SOFT} hover:bg-[var(--ds-raised)] animate-fade-in`}
          title="Jump to latest"
          aria-label="Jump to latest"
        >
          <ChevronDown className="w-4 h-4" />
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
        enabledMcpServers={session.mcpServers || []}
        onReasoningChange={onReasoningChange}
        onDreamstreamToggle={onDreamstreamToggle}
        onToggleConnector={onToggleConnector}
        onToggleMcpServer={onToggleMcpServer}
        onSend={onSend}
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
