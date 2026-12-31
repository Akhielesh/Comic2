// The start screen: what Chat shows before the first message, on Home and in an empty chat. A greeting, the real message
// box (on Home it is part of this screen; in a chat it is the chat's own box below), a way in for each common need, and
// what the person was in the middle of.
//
// Everything here is already on the device (chats, boards, the comics the app has loaded): opening it asks the server
// for nothing. A starter only fills the box, with its first part selected; only the person sends.

import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppWindow, ArrowRight, BookImage, ChefHat, GraduationCap, LayoutDashboard, Mail, MessageCircle, MessageCircleReply, PieChart, Plane, type LucideIcon } from 'lucide-react';
import type { ToolCategory } from '../../toolCatalog';
import type { Project } from '../../types';
import { requestComicFromChat } from '../../services/chatComicLink';
import type { ChatSession } from '../../services/chatStorage';
import { DraftOwnerContext, readComposerDraft } from '../../services/composerDrafts';
import { listDashboards, onDashboardsChanged, requestOpenDashboard, type CustomDashboard } from '../../services/customDashboards';
import { cn } from '../../lib/utils';
import { RevealImage } from '../ds/CoverImage';
import { isImeComposing } from '../ds/enterKey';
import { useFormFactor } from '../comicstudio/mobile/useFormFactor';
import { ChatComposer } from './ChatComposer';
import { buildStartCards, type StartCard, type StartCardKind } from './startCards';
import { blanksIn, nextBlank, STARTERS, type Starter, type StarterId } from './starters';
import {
  ARROW_NUDGE,
  DENSITY,
  FOCUS_RING,
  HAIRLINE,
  HEADING,
  HUE_SOFT_BG,
  HUE_TEXT,
  LIFT,
  MUTED,
  PRESS,
  RADIUS_CONTROL,
  RADIUS_PANEL,
  RADIUS_PILL,
  RISE_IN,
  SECTION_TITLE,
  TEXT_2XL,
  TWO_LINE_TEXT,
  WRAP_TEXT
} from './studioDesign';

// ── What it needs ────────────────────────────────────────────────────────────

export interface StartScreenData {
  userName?: string;
  sessions: readonly ChatSession[];
  /** Chats being answered now, and chats whose answer landed unseen (services/chatStreams). */
  generatingIds?: ReadonlySet<string>;
  unseenIds?: ReadonlySet<string>;
  /** The comics the app has already loaded; null while it has not. */
  comics?: readonly Project[] | null;
  onOpenChat: (id: string) => void;
  /** Switch on the tools a starter needs, for a chat with a pinned model. */
  onUseTools?: (category: ToolCategory) => void;
}

/** Provided once by the chat shell, so `<StartScreen />` can go anywhere under it with no props. */
export const StartScreenContext = createContext<StartScreenData | null>(null);

export type StartComposerProps = React.ComponentProps<typeof ChatComposer>;

export interface StartScreenProps {
  /** Home: the message box to show inside the screen. Left out in a chat, which has its own box below. */
  composer?: StartComposerProps;
  className?: string;
}

// ── Reading the device ───────────────────────────────────────────────────────

/** The board DashboardsView had open last (it writes this key). */
const LAST_BOARD_KEY = 'ds.dashboards.active.v1';
const lastBoardId = (): string | null => {
  try {
    return window.localStorage.getItem(LAST_BOARD_KEY);
  } catch {
    return null;
  }
};

const useBoards = (): CustomDashboard[] => {
  const [boards, setBoards] = useState(listDashboards);
  useEffect(() => onDashboardsChanged(() => setBoards(listDashboards())), []);
  return boards;
};

/** The time now, read again when the person comes back to the tab (never on a timer). */
const useNow = (): number => {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const onShow = () => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, []);
  return now;
};

/** Only this many chats, newest first, are checked for a message left unsent. */
const DRAFT_SCAN = 30;

const NO_SESSIONS: readonly ChatSession[] = [];

const useStartCards = (data: StartScreenData | null, now: number): StartCard[] => {
  const boards = useBoards();
  const owner = useContext(DraftOwnerContext);
  const sessions = data?.sessions ?? NO_SESSIONS;
  const { generatingIds, unseenIds, comics } = data ?? {};
  return useMemo(() => {
    const draftIds = new Set<string>();
    if (owner) {
      const recent = sessions.filter((s) => s.turns.length > 0).sort((a, b) => b.updatedAt - a.updatedAt);
      for (const s of recent.slice(0, DRAFT_SCAN)) {
        const draft = readComposerDraft({ owner, surface: 'chat', id: s.id });
        if (draft.text.trim() || draft.attachments.length) draftIds.add(s.id);
      }
    }
    return buildStartCards({ now, sessions, generatingIds, unseenIds, draftIds, boards, lastBoardId: lastBoardId(), comics: comics ?? [] });
  }, [now, sessions, generatingIds, unseenIds, comics, boards, owner]);
};

// ── The message box, from outside it ─────────────────────────────────────────

const chatBox = (): HTMLTextAreaElement | null => document.querySelector<HTMLTextAreaElement>('[data-chat-composer] textarea');

/** Select the next part to fill in, from the caret on. False when there is none. */
const selectBlank = (from: number): boolean => {
  const el = chatBox();
  const blank = el && nextBlank(el.value, from);
  if (!el || !blank) return false;
  el.focus();
  el.setSelectionRange(blank.start, blank.end);
  return true;
};

/**
 * The parts left in the box, and Tab to walk them: while a starter's sentence still has a part to fill in, Tab selects
 * the next one instead of leaving the box (Shift+Tab always leaves, and so does Tab once they are all filled in).
 * A tap or a click inside a part selects all of it, so typing replaces it (a phone has no Tab).
 */
const useBlanks = (): { left: number; refresh: () => void } => {
  const [left, setLeft] = useState(0);
  const refresh = () => setLeft(blanksIn(chatBox()?.value ?? '').length);
  useEffect(() => {
    refresh(); // a sentence kept from an earlier visit
    const inBox = (e: Event) => e.target instanceof HTMLTextAreaElement && e.target === chatBox();
    const onInput = (e: Event) => {
      if (inBox(e)) refresh();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || isImeComposing(e) || !inBox(e)) return;
      if (selectBlank((e.target as HTMLTextAreaElement).selectionEnd)) e.preventDefault();
    };
    const onClick = (e: MouseEvent) => {
      if (!inBox(e)) return;
      const el = e.target as HTMLTextAreaElement;
      if (el.selectionStart !== el.selectionEnd) return;
      const part = blanksIn(el.value).find((b) => b.start < el.selectionStart && el.selectionStart < b.end);
      if (part) el.setSelectionRange(part.start, part.end);
    };
    window.addEventListener('input', onInput);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('input', onInput);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('click', onClick);
    };
  }, []);
  return { left, refresh };
};

// ── Parts ────────────────────────────────────────────────────────────────────

const greetingFor = (now: number): string => {
  const hour = new Date(now).getHours();
  return hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 18 ? 'Good afternoon' : 'Good evening';
};

const STARTER_ICON: Record<StarterId, LucideIcon> = { trip: Plane, spending: PieChart, cook: ChefHat, study: GraduationCap, email: Mail, website: AppWindow, comic: BookImage };

/** An icon and a tint per kind of thing. Chats stay ink; a trip, a board and a comic each keep one hue. */
const CARD_LOOK: Record<StartCardKind, { icon: LucideIcon; tint: string }> = {
  answer: { icon: MessageCircleReply, tint: 'bg-[var(--ds-well-strong)] text-[var(--ds-ink)]' },
  chat: { icon: MessageCircle, tint: 'bg-[var(--ds-well-strong)] text-[var(--ds-ink)]' },
  trip: { icon: Plane, tint: `${HUE_SOFT_BG[2]} ${HUE_TEXT[2]}` },
  board: { icon: LayoutDashboard, tint: `${HUE_SOFT_BG[3]} ${HUE_TEXT[3]}` },
  comic: { icon: BookImage, tint: `${HUE_SOFT_BG[4]} ${HUE_TEXT[4]}` }
};

const SURFACE = `${RADIUS_PANEL} ${HAIRLINE} bg-[var(--ds-surface)] text-left`;

const ForYouCard: React.FC<{ card: StartCard; onOpen: (card: StartCard) => void }> = ({ card, onOpen }) => {
  const { icon: Icon, tint } = CARD_LOOK[card.kind];
  return (
    <button type="button" onClick={() => onOpen(card)} data-start-card={card.kind} className={`${cn('group flex h-full w-full min-w-0 items-center gap-3 p-3', SURFACE, LIFT, PRESS)} ${FOCUS_RING}`}>
      <span aria-hidden className={cn('relative grid size-11 shrink-0 place-items-center overflow-hidden', RADIUS_CONTROL, tint)}>
        <Icon className="size-5" />
        {card.cover ? <RevealImage src={card.cover} revealKey={card.cover} alt="" fallback={null} className="absolute inset-0 size-full" /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block text-sm font-medium leading-5 text-[var(--ds-ink)]', TWO_LINE_TEXT)}>{card.title}</span>
        <span className={cn('block text-[13px] leading-5', MUTED, TWO_LINE_TEXT)}>{card.why}</span>
      </span>
      <ArrowRight aria-hidden className={cn('size-4 shrink-0', MUTED, ARROW_NUDGE)} />
    </button>
  );
};

const StarterButton: React.FC<{ starter: Starter; detailed: boolean; onPick: (starter: Starter) => void }> = ({ starter, detailed, onPick }) => {
  const Icon = STARTER_ICON[starter.id];
  if (!detailed) {
    return (
      <button
        type="button"
        onClick={() => onPick(starter)}
        title={starter.hint}
        className={`${cn('inline-flex min-h-9 w-full min-w-0 items-center gap-2 px-3 py-1.5 text-left text-[13px] font-medium leading-4 text-[var(--ds-ink)] transition-colors duration-[var(--ds-motion-medium)] hover:bg-[var(--ds-hover)]', RADIUS_PILL, HAIRLINE, 'bg-[var(--ds-surface)]', PRESS, DENSITY.coarse)} ${FOCUS_RING}`}
      >
        <Icon aria-hidden className={cn('size-4 shrink-0', MUTED)} />
        <span className={WRAP_TEXT}>{starter.label}</span>
      </button>
    );
  }
  return (
    <button type="button" onClick={() => onPick(starter)} className={`${cn('flex h-full w-full min-w-0 items-start gap-3 p-3', SURFACE, LIFT, PRESS)} ${FOCUS_RING}`}>
      <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center bg-[var(--ds-well-strong)] text-[var(--ds-ink)]', RADIUS_CONTROL)}>
        <Icon className="size-[18px]" />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium leading-5 text-[var(--ds-ink)]">{starter.label}</span>
        <span className={cn('block text-[13px] leading-5', MUTED)}>{starter.hint}</span>
      </span>
    </button>
  );
};

// ── The screen ───────────────────────────────────────────────────────────────

export const StartScreen: React.FC<StartScreenProps> = ({ composer, className }) => {
  const data = useContext(StartScreenContext);
  const now = useNow();
  const cards = useStartCards(data, now);
  const { left, refresh } = useBlanks();
  const { coarse } = useFormFactor();
  // The first Send with parts still in brackets goes to the part instead; the second sends what is there.
  const held = useRef(false);

  const pick = (starter: Starter) => {
    held.current = false;
    if (starter.toolCategory) data?.onUseTools?.(starter.toolCategory);
    window.dispatchEvent(new CustomEvent('dreamstream:compose', { detail: { text: starter.template } }));
    // After the box's own frame, which fills it and puts the caret at the end. The sentence just added is the last one
    // in the box, after anything already written there.
    requestAnimationFrame(() => {
      selectBlank(Math.max(0, chatBox()?.value.lastIndexOf(starter.template) ?? 0));
      refresh();
    });
  };

  const open = (card: StartCard) => {
    if (card.open.to === 'chat') data?.onOpenChat(card.open.id);
    else if (card.open.to === 'board') requestOpenDashboard(card.open.id);
    else requestComicFromChat({ kind: 'open', id: card.open.id });
  };

  const send: StartComposerProps['onSend'] = (text, attachments, opts) => {
    if (!composer) return false;
    if (!held.current && blanksIn(text).length > 0) {
      held.current = true;
      requestAnimationFrame(() => {
        selectBlank(0);
        refresh();
      });
      return false;
    }
    return composer.onSend(text, attachments, opts);
  };

  const firstName = data?.userName?.trim().split(/\s+/)[0];
  const detailed = cards.length === 0;
  // Always there, so the ideas do not move when it speaks, and always on the side the message box is on.
  const hint = (
    <p role="status" className={cn('m-0 min-h-5 text-[13px] leading-5', MUTED, composer ? 'mb-2' : 'mt-1.5')}>
      {left > 0 ? `${left === 1 ? 'One part' : `${left} parts`} in brackets to fill in. ${coarse ? 'Tap one to replace it.' : 'Tab moves to the next.'}` : ''}
    </p>
  );

  return (
    <div data-chat-empty="" className={cn('m-auto w-full max-w-3xl min-w-0', className)}>
      <header className={cn(RISE_IN, 'px-3')}>
        <p className={cn('m-0 text-[13px] leading-5', MUTED)}>{new Date(now).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <h2 className={cn('m-0 text-balance [overflow-wrap:anywhere]', HEADING, TEXT_2XL, composer && 'sm:text-[length:var(--ds-text-3xl)] sm:leading-9')}>
          {greetingFor(now)}
          {firstName ? `, ${firstName}` : ''}
        </h2>
      </header>

      {composer ? (
        <div className="mt-4">
          <ChatComposer {...composer} onSend={send} />
        </div>
      ) : null}

      <section aria-label="Ideas to start with" className={cn('px-3', composer ? '-mt-1' : 'mt-5')}>
        {composer ? hint : null}
        <ul className={cn('m-0 grid list-none gap-2 p-0', detailed ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3')}>
          {STARTERS.map((s) => (
            <li key={s.id} className="min-w-0">
              <StarterButton starter={s} detailed={detailed} onPick={pick} />
            </li>
          ))}
        </ul>
        {composer ? null : hint}
      </section>

      {cards.length > 0 ? (
        <section aria-labelledby="start-for-you" className={cn('px-3', composer ? 'mt-5' : 'mt-1.5')}>
          <h3 id="start-for-you" className={SECTION_TITLE}>
            For you
          </h3>
          <ul className="ds-stagger m-0 mt-2 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2">
            {cards.map((card) => (
              <li key={card.id} className="min-w-0">
                <ForYouCard card={card} onOpen={open} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
};
