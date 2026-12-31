import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Sparkles, BookOpen, HelpCircle, FileText, Languages, CalendarPlus, MessageSquare,
  Copy, Check, Loader2, ChevronDown, ArrowUpRight
} from 'lucide-react';
import { sendChatMessageStream } from '../services/chatApi';
import type { ChatClientContext } from '../apiTypes';
import { DetailPopover, type PopoverAnchor } from './chat/artifacts/kit';
import { cn } from '../lib/utils';
import { ACCENT_SOFT_BG, DENSITY, FOCUS_RING, MUTED, OVERLAY, RADIUS_CONTROL, TONE_TEXT, WRAP_TEXT, Z } from './chat/studioDesign';
import { composeInStudio } from './comicstudio/conversation/composerBus';

/** A quiet text button inside the finder: ink on hover, the 44 px floor under a coarse pointer, the ink focus ring. */
const QF_BUTTON = cn('inline-flex items-center transition-colors duration-[var(--ds-motion-fast)] ease-[var(--ds-ease)] hover:bg-[var(--ds-hover)] disabled:opacity-40', RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING);

// ============================================================================
// QuickFinder — the global "Ask the AI about this" quick-finder
// ============================================================================
// Highlight text anywhere → a slim toolbar floats by the selection. Right-click
// anywhere (on selected text or page content) → a smart menu. Pick an action and
// the answer streams INLINE in a small, easily-closed popover (Escape / click-out /
// ✕), so it works on every view without leaving what you're doing — with a one-tap
// "Open in full chat" escalation. "Add to calendar" routes into chat so the calendar
// tools (with confirmation) take over. Smooth, fast, and non-intrusive: the auto pill
// stays out of the way while you're typing in a field; right-click still offers it.
//
// The right-click menu never covers another one: a surface that answered the right-click itself (a timeline clip, a
// page card, an Android long-press) prevented the default, and comic art (board pages, timeline, reader pages) opts out
// with [data-no-quickfinder], so the browser's own menu (Save image, Copy image) comes back there. A text selection
// still gets the slim pill everywhere but in the file reader, which has its own menu for marked words. In Comic Studio
// "Ask the Director" writes into the Director's composer, after its draft, instead of leaving the comic.
// ============================================================================

interface QFAction {
  id: string;
  label: string;
  Icon: React.FC<{ className?: string }>;
  build: (text: string) => string;
  /** Show in the slim inline pill (the highest-value few). */
  quick?: boolean;
  /** Route into the full chat instead of answering inline. */
  chat?: boolean;
}

const Q = (t: string) => `"""\n${t.trim().slice(0, 4000)}\n"""`;

const ACTIONS: QFAction[] = [
  { id: 'explain', label: 'Explain', Icon: Sparkles, quick: true, build: (t) => `Explain this clearly and simply, in a few sentences:\n\n${Q(t)}` },
  { id: 'define', label: 'Define / meaning', Icon: BookOpen, quick: true, build: (t) => `Define this and give its meaning in plain language (the sense that fits this context):\n\n${Q(t)}` },
  { id: 'what', label: 'What is this?', Icon: HelpCircle, build: (t) => `What is this? Briefly say what it refers to and why it matters:\n\n${Q(t)}` },
  { id: 'summarize', label: 'Summarize', Icon: FileText, build: (t) => `Summarize this concisely — the key points only:\n\n${Q(t)}` },
  { id: 'translate', label: 'Translate', Icon: Languages, build: (t) => `Detect the language and translate this to English (if it is already English, translate to Spanish). Give just the translation:\n\n${Q(t)}` },
  { id: 'calendar', label: 'Add to calendar', Icon: CalendarPlus, chat: true, build: (t) => `Add this to my calendar — create the event (I'll confirm before it saves): ${t.trim().slice(0, 500)}` },
  { id: 'ask', label: 'Ask the chat', Icon: MessageSquare, chat: true, build: (t) => `About this:\n\n${Q(t)}\n\n` }
];

/** In Comic Studio "Ask the chat" asks the Director instead (the comic stays open; the words join its composer). */
const STUDIO_ASK: QFAction = { id: 'ask', label: 'Ask the Director', Icon: MessageSquare, build: (t) => `About this:\n\n${Q(t)}\n\n` };
const actionsFor = (inStudio?: boolean): QFAction[] => (inStudio ? ACTIONS.map((a) => (a.id === 'ask' ? STUDIO_ASK : a)) : ACTIONS);

const isEditable = (node: EventTarget | null): boolean => {
  let el = node as HTMLElement | null;
  while (el) {
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) return true;
    el = el.parentElement;
  }
  return false;
};

// Don't intercept inside our own UI, nor inside any open popover/modal (DetailPopover —
// incl. our menu/panel — and app modals set role="dialog"). DetailPopover portals to
// <body>, so a wrapping element can't contain it; the role check is what actually works.
const inQuickFinder = (node: EventTarget | null): boolean =>
  Boolean((node as HTMLElement | null)?.closest?.('[data-quickfinder], [role="dialog"]'));

/** The file reader has its own menu for marked words: it asks in the open chat and links back to the page. */
const inReader = (node: Node | EventTarget | null): boolean => {
  const el = node instanceof Element ? node : ((node as Node | null)?.parentElement ?? null);
  return Boolean(el?.closest('[data-reader-root]'));
};

/** Comic art and studio surfaces that keep the browser's own menu (Save image) or their own. */
const optedOut = (node: EventTarget | null): boolean => Boolean((node as HTMLElement | null)?.closest?.('[data-no-quickfinder]'));

const selectionText = (): string => {
  try {
    return (window.getSelection()?.toString() || '').trim();
  } catch {
    return '';
  }
};

const pointAnchor = (x: number, y: number): PopoverAnchor => ({ top: y, left: x, bottom: y, right: x, width: 0 });

// ---------------------------------------------------------------- result pane --
const ResultPanel: React.FC<{ prompt: string; onAskInChat: () => void }> = ({ prompt, onAskInChat }) => {
  const [text, setText] = useState('');
  const [status, setStatus] = useState<'loading' | 'done' | 'error'>('loading');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    let acc = '';
    (async () => {
      try {
        let clientContext: ChatClientContext | undefined;
        try {
          const mod = await import('../services/clientContext');
          clientContext = await mod.gatherClientContext().catch(() => undefined);
        } catch { /* context is best-effort */ }
        await sendChatMessageStream(
          { messages: [{ role: 'user', content: prompt }], ...(clientContext ? { clientContext } : {}) },
          {
            signal: ctrl.signal,
            onReset: () => { acc = ''; setText(''); },
            onDelta: (d) => { acc += d; setText(acc); }
          }
        );
        setStatus('done');
      } catch (e) {
        if (!ctrl.signal.aborted) {
          setText(acc || (e as Error)?.message || 'Couldn’t get an answer — try opening the full chat.');
          setStatus('error');
        }
      }
    })();
    return () => ctrl.abort();
  }, [prompt]);

  const copy = () => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }).catch(() => {});
  };

  return (
    <div className="w-[22rem] max-w-full">
      {status === 'loading' && !text ? (
        <div className={cn('flex items-center gap-2 py-2 text-[13px]', MUTED)}>
          <Loader2 className="h-4 w-4 animate-spin text-[var(--ds-ink)] motion-reduce:animate-none" /> Thinking…
        </div>
      ) : (
        <div className={cn('whitespace-pre-wrap text-[13px] leading-relaxed', WRAP_TEXT, status === 'error' ? TONE_TEXT.danger : 'text-[var(--ds-ink)]')}>
          {text}
          {status === 'loading' && <span className="ds-caret ml-0.5" aria-hidden="true" />}
        </div>
      )}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--ds-hairline-soft)] pt-2.5">
        <button onClick={copy} disabled={!text} className={cn(QF_BUTTON, 'gap-1.5 px-2 py-1 text-[12px] font-medium hover:text-[var(--ds-ink)]', MUTED)}>
          {copied ? <Check className={cn('h-3.5 w-3.5', TONE_TEXT.success)} /> : <Copy className="h-3.5 w-3.5" />} {copied ? 'Copied' : 'Copy'}
        </button>
        <button onClick={onAskInChat} className={cn(QF_BUTTON, ACCENT_SOFT_BG, 'gap-1.5 px-2.5 py-1 text-[12px] font-semibold text-[var(--ds-ink)]')}>
          Open in full chat <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};

// ------------------------------------------------------------------- menu list --
const MenuList: React.FC<{ onPick: (a: QFAction) => void; inStudio?: boolean }> = ({ onPick, inStudio }) => (
  <div className="w-52">
    {actionsFor(inStudio).map((a) => (
      <button
        key={a.id}
        onClick={() => onPick(a)}
        className={cn(QF_BUTTON, 'flex w-full gap-2.5 px-2.5 py-2 text-left text-[13px] text-[var(--ds-ink)]')}
      >
        <a.Icon className="h-4 w-4 shrink-0 text-[var(--ds-muted)]" />
        <span className="flex-1">{a.label}</span>
        {a.chat && <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[var(--ds-faint)]" />}
      </button>
    ))}
  </div>
);

// --------------------------------------------------------------------- widget ---
export const QuickFinder: React.FC<{
  /** Open the prompt in Chat (queued for Chat: services/chatStorage.ts queueChatSeed). */
  onAskInChat: (prompt: string) => void;
  /** Comic Studio is open: "Ask the Director" goes to its composer. */
  inStudio?: boolean;
}> = ({ onAskInChat, inStudio = false }) => {
  const [pill, setPill] = useState<{ anchor: PopoverAnchor; text: string } | null>(null);
  const [menu, setMenu] = useState<{ anchor: PopoverAnchor; text: string } | null>(null);
  const [panel, setPanel] = useState<{ anchor: PopoverAnchor; title: string; prompt: string } | null>(null);
  const lastText = useRef('');

  const closeAll = useCallback(() => { setPill(null); setMenu(null); setPanel(null); }, []);

  const run = useCallback((a: QFAction, text: string, anchor: PopoverAnchor) => {
    setPill(null);
    setMenu(null);
    if (inStudio && a.id === 'ask') {
      composeInStudio({ text: a.build(text), append: true, focus: true });
      setPanel(null);
      return;
    }
    if (a.chat) {
      onAskInChat(a.build(text));
      setPanel(null);
      return;
    }
    setPanel({ anchor, title: a.label, prompt: a.build(text) });
  }, [onAskInChat, inStudio]);

  useEffect(() => {
    // Show the slim pill after a text selection (but not while editing a field, and not
    // when the selection is inside our own UI).
    const onMouseUp = (e: MouseEvent) => {
      if (inQuickFinder(e.target)) return;
      window.setTimeout(() => {
        const text = selectionText();
        if (text.length < 3 || text.length > 6000 || isEditable(e.target)) {
          setPill(null);
          return;
        }
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        // By where the words are: the press may have ended outside of the reader.
        if (inReader(sel.anchorNode)) return setPill(null);
        const rect = sel.getRangeAt(0).getBoundingClientRect();
        if (!rect || (rect.width === 0 && rect.height === 0)) return;
        lastText.current = text;
        setMenu(null);
        setPanel(null);
        setPill({ text, anchor: { top: rect.top, left: rect.left, bottom: rect.bottom, right: rect.right, width: rect.width } });
      }, 0);
    };

    // Right-click → our smart menu (preserve the native menu inside empty editable fields).
    const onContextMenu = (e: MouseEvent) => {
      // Someone else's menu answered it (a timeline clip, a page card, a long-press), or comic art keeps the browser's.
      if (e.defaultPrevented || optedOut(e.target)) return;
      if (inQuickFinder(e.target) || inReader(e.target)) return;
      const text = selectionText();
      if (isEditable(e.target) && !text) return; // let paste/spellcheck work in inputs
      e.preventDefault();
      setPill(null);
      setPanel(null);
      lastText.current = text;
      setMenu({ text, anchor: pointAnchor(e.clientX, e.clientY) });
    };

    // A new mousedown that isn't on our UI dismisses the pill (a fresh selection follows).
    const onMouseDown = (e: MouseEvent) => {
      if (!inQuickFinder(e.target)) setPill(null);
    };
    const onScroll = () => setPill(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPill(null); };

    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mouseup', onMouseUp);
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const quickActions = ACTIONS.filter((a) => a.quick);

  return (
    <>
      {/* Slim selection toolbar */}
      {pill && createPortal(
        <div
          data-quickfinder
          // Top of the ladder (Z.tooltip), as before: the toolbar floats over whatever the selection sits in.
          className={cn(OVERLAY, 'fixed flex items-center gap-0.5 p-1', Z.tooltip)}
          style={{
            top: Math.max(8, pill.anchor.top - 44),
            left: Math.min(Math.max(8, (pill.anchor.left + pill.anchor.right) / 2 - 90), (typeof window !== 'undefined' ? window.innerWidth : 360) - 196)
          }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {quickActions.map((a) => (
            <button
              key={a.id}
              onClick={() => run(a, pill.text, pill.anchor)}
              className={cn(QF_BUTTON, 'gap-1 px-2 py-1 text-[12px] font-medium text-[var(--ds-ink)]')}
            >
              <a.Icon className={cn('h-3.5 w-3.5', MUTED)} /> {a.label}
            </button>
          ))}
          <button
            onClick={() => { setMenu({ text: pill.text, anchor: pill.anchor }); setPill(null); }}
            aria-label="More actions"
            className={cn(QF_BUTTON, 'px-1.5 py-1 hover:text-[var(--ds-ink)]', MUTED)}
          >
            <ChevronDown className="h-4 w-4" />
          </button>
        </div>,
        document.body
      )}

      {/* Right-click / "more" menu (DetailPopover sets role="dialog" → self-exempt) */}
      {menu && (
        <DetailPopover anchor={menu.anchor} onClose={() => setMenu(null)} width={224}>
          <MenuList inStudio={inStudio} onPick={(a) => run(a, menu.text, menu.anchor)} />
        </DetailPopover>
      )}

      {/* Inline streamed answer */}
      {panel && (
        <DetailPopover anchor={panel.anchor} onClose={() => setPanel(null)} title={panel.title} width={360}>
          <ResultPanel prompt={panel.prompt} onAskInChat={() => { onAskInChat(panel.prompt); setPanel(null); }} />
        </DetailPopover>
      )}
    </>
  );
};
