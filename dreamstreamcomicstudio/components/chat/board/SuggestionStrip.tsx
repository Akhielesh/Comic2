// One change the board has a reason to offer, with Apply and Not now. It arrives quietly once the tiles have settled, never
// while the person is in the middle of something, and what it did can be undone from the same place.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Archive, ArrowUpToLine, CalendarClock, Check, ChevronDown, CirclePlus, CloudRain, CloudUpload, Copy, GraduationCap, Luggage, MapPin, MoreHorizontal, Minimize2, Receipt, RefreshCw, Sunrise, TrendingUp, TriangleAlert, Unplug, Wallet, type LucideIcon
} from 'lucide-react';
import { cn } from '../../../lib/utils';
import type { BoardSuggestion, TidyMode } from '../../../shared/board/types';
import { saveToAccount, useWaitingForAccount } from '../../../services/board/accountCopy';
import { boardHistory, undoChange } from '../../../services/board/commit';
import { acceptSuggestion, claimTidy, dismissSuggestion, isDismissed, recordShown } from '../../../services/board/signals';
import { isRearrangement, pickForVisit, suggest, touchedTiles } from '../../../services/board/suggest';
import { claimBoards, isUnclaimed } from '../../../services/customDashboards';
import { claimTripsOf } from '../../../services/board/tripBoard';
import { announce } from '../../ds/announce';
import { Button } from '../../ds/Button';
import { Collapse } from '../../ds/Collapse';
import { IconButton } from '../../ds/IconButton';
import { Menu, MenuContent, MenuTrigger } from '../../ds/Menu';
import { claimPlayed } from '../../ds/playedOnce';
import { FADE_IN, INK, MUTED, TRANSITION, WRAP_TEXT } from '../studioDesign';
import type { SuggestionStripProps } from './slots';
import { TidyMenuItems } from './TidyMenu';
import { useBoardSense } from './useBoardSense';

const ICON: Record<string, LucideIcon> = {
  broken: Unplug, duplicate: Copy, trip_soon: Luggage, trip_today: MapPin, trip_over: Archive, big_move: TrendingUp, event_near: CalendarClock, wet_day: CloudRain, missing_piece: CirclePlus,
  used_most: ArrowUpToLine, ignored: Minimize2, budget_over: Wallet, bill_due: Receipt, exam_near: GraduationCap, time_of_day: Sunrise, frozen_copy: RefreshCw
};

/** How long a receipt stays, unless it is being pointed at. The change keeps its place in the board's history after that. */
export const RECEIPT_MS = 8000;

/** What a Not now to keeping the board in the account is remembered under. */
const KEEP = 'keep:account';

interface ReceiptState {
  text: string;
  entryId?: string;
  suggestion?: BoardSuggestion;
  /** Not a check mark: this did not happen, or not yet. */
  icon?: LucideIcon;
  /** Still under way, so it stays until the answer is known. */
  busy?: boolean;
}

/** The icon draws itself in the first time it is seen, and is simply there after that. */
const Mark: React.FC<{ icon: LucideIcon; playKey?: string }> = ({ icon: Icon, playKey }) => {
  const [draw] = useState(() => !!playKey && claimPlayed(playKey));
  return (
    <span aria-hidden="true" className={cn('flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--ds-well)]', INK)}>
      <Icon className={cn('size-4', draw && 'ds-draw')} />
    </span>
  );
};

const Row: React.FC<{
  icon: LucideIcon;
  playKey?: string;
  title: string;
  reason?: string;
  actions: React.ReactNode;
  point?: (on: boolean) => void;
}> = ({ icon, playKey, title, reason, actions, point }) => (
  <div
    className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 sm:flex-nowrap"
    onMouseEnter={() => point?.(true)}
    onMouseLeave={() => point?.(false)}
    onFocus={() => point?.(true)}
    onBlur={(e) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) point?.(false);
    }}
  >
    <Mark icon={icon} playKey={playKey} />
    <p className={cn('m-0 min-w-0 flex-1 basis-[calc(100%-3.25rem)] text-pretty text-[length:var(--ds-text-base)] leading-5 sm:max-w-[84ch] sm:flex-[0_1_auto]', WRAP_TEXT)}>
      <span className={cn('font-medium', INK)}>{title}</span>
      {reason ? (
        <>
          {' '}
          <span className={MUTED}>{reason}</span>
        </>
      ) : null}
    </p>
    <div className="flex w-full items-center gap-1 pl-11 sm:w-auto sm:pl-0">{actions}</div>
  </div>
);

/** The person got here with the keyboard, so the focus must not vanish with the button they pressed. */
const keyboardIn = (el: HTMLElement | null): boolean => {
  const at = document.activeElement;
  if (!el || !at || !el.contains(at)) return false;
  try {
    return at.matches(':focus-visible');
  } catch {
    return false;
  }
};

const Strip: React.FC<SuggestionStripProps> = ({ board, summaries, busy, onApply, onHighlight }) => {
  const { settled, ready, signals, now } = useBoardSense(board, summaries);
  const [picks, setPicks] = useState<BoardSuggestion[]>([]);
  const [receipt, setReceipt] = useState<ReceiptState | null>(null);
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pointed, setPointed] = useState(false);
  const highlight = useRef(onHighlight);
  highlight.current = onHighlight;
  const section = useRef<HTMLElement>(null);
  const carryFocus = useRef(false);
  const accountPending = useWaitingForAccount();

  const all = useMemo(() => (ready ? suggest(board, settled, signals, now) : []), [board, settled, signals, now, ready]);
  const found = useMemo(() => pickForVisit(all, signals), [all, signals]);
  // Nothing changes under the person's hands or pointer.
  const hold = busy || menuOpen || pointed;

  const take = useCallback(
    (s: BoardSuggestion, self = false) => {
      const before = boardHistory(board.id)[0]?.id;
      carryFocus.current = keyboardIn(section.current);
      highlight.current([]);
      onApply(s, self);
      const entry = boardHistory(board.id)[0];
      if (!entry || entry.id === before) return;
      if (!self) acceptSuggestion(board.id, s.rule, s.id);
      setPicks((list) => list.filter((x) => x.id !== s.id));
      setOpen(false);
      const text = self ? `Tidied for you. ${entry.label}.` : `${entry.label}.`;
      setReceipt({ text, entryId: entry.id, suggestion: s });
      announce(text);
    },
    [board.id, onApply]
  );

  useEffect(() => {
    if (hold) return;
    if (board.tidy === 'auto') {
      // From everything there is, not only what would be shown: tidying is not held back by the one-a-visit rule.
      const safe = all.find(isRearrangement);
      // This may be an older copy: what was changed on another device comes in first.
      if (safe && accountPending) return;
      if (safe && claimTidy(board.id)) {
        take(safe, true);
        return;
      }
    }
    setPicks(found);
    const waiting = found.filter((s) => s.when !== 'now').map((s) => s.id);
    if (waiting.length) recordShown(board.id, waiting);
  }, [all, found, hold, accountPending, board.tidy, board.id, take]);

  useEffect(() => {
    if (!receipt || receipt.busy || pointed) return;
    const timer = setTimeout(() => setReceipt(null), RECEIPT_MS);
    return () => clearTimeout(timer);
  }, [receipt, pointed]);

  useEffect(() => () => highlight.current([]), []);

  // A row that goes away never says the pointer or the focus left it.
  const shown = receipt ? `r:${receipt.text}` : picks.map((s) => s.id).join(' ');
  useLayoutEffect(() => {
    setPointed(false);
    if (carryFocus.current) section.current?.querySelector('button')?.focus();
    carryFocus.current = false;
  }, [shown]);

  const notNow = (s: BoardSuggestion) => {
    carryFocus.current = keyboardIn(section.current);
    highlight.current([]);
    setPicks((list) => list.filter((x) => x.id !== s.id));
    dismissSuggestion(board.id, s.id);
  };
  const undo = (r: ReceiptState) => {
    carryFocus.current = keyboardIn(section.current);
    const out = undoChange(board.id, r.entryId);
    // Undone is a No as much as Not now is.
    if (out.ok && r.suggestion) dismissSuggestion(board.id, r.suggestion.id);
    const text = out.ok ? 'Undone.' : out.reason === 'locked' ? 'This board is locked, so it was not undone.' : 'That can no longer be undone.';
    announce(text);
    setReceipt(out.ok ? null : { text, icon: TriangleAlert });
  };
  const keepIt = async () => {
    const say = (receipt: ReceiptState) => {
      announce(receipt.text);
      setReceipt(receipt);
    };
    if (!claimBoards([board.id])) return say({ text: 'This board could not be saved. This browser may be out of space.', icon: TriangleAlert });
    // The research behind a trip board is part of that board.
    claimTripsOf(board);
    say({ text: 'Saving this board to your account.', icon: CloudUpload, busy: true });
    if (await saveToAccount(board.id)) return say({ text: 'This board is in your account now.' });
    say({ text: 'This board is saved in this browser for now. It goes to your account when that is possible.', icon: CloudUpload });
  };
  const point = (s: BoardSuggestion) => (on: boolean) => {
    setPointed(on);
    highlight.current(on ? touchedTiles(s) : []);
  };

  const [first, ...more] = picks;
  // With nothing to suggest, the one thing left to say is that this board is not in the person's account yet.
  const keep = !receipt && !first && ready && board.tidy !== 'off' && isUnclaimed(board) && !isDismissed(signals, KEEP, now);
  const showing = !!receipt || !!first || keep;
  const actions = (s: BoardSuggestion) => (
    <>
      <Button variant="outline" size="sm" onClick={() => take(s)}>
        Apply
      </Button>
      <Button variant="ghost" size="sm" className={MUTED} onClick={() => notNow(s)}>
        Not now
      </Button>
    </>
  );

  const body = receipt ? (
    <Row
      icon={receipt.icon ?? Check}
      playKey={`receipt:${receipt.entryId ?? receipt.text}`}
      title={receipt.text}
      point={setPointed}
      actions={
        receipt.entryId ? (
          <Button variant="ghost" size="sm" onClick={() => undo(receipt)}>
            Undo
          </Button>
        ) : null
      }
    />
  ) : first ? (
    <>
      <Row
        icon={ICON[first.rule] ?? CirclePlus}
        playKey={`strip:${board.id}:${first.id}`}
        title={`${first.title}.`}
        reason={first.reason}
        point={point(first)}
        actions={
          <>
            {actions(first)}
            <span className="flex-1 sm:hidden" />
            {more.length ? (
              <Button variant="ghost" size="sm" className={MUTED} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                {more.length} more
                <ChevronDown aria-hidden="true" className={cn('size-3.5', TRANSITION, open && 'rotate-180')} />
              </Button>
            ) : null}
            <Menu open={menuOpen} onOpenChange={setMenuOpen}>
              <MenuTrigger asChild>
                <IconButton label="About these suggestions" className={MUTED}>
                  <MoreHorizontal />
                </IconButton>
              </MenuTrigger>
              <MenuContent align="end" className="w-72">
                <TidyMenuItems board={board} onChange={(mode) => setReceipt(tidyReceipt(board.id, mode))} />
              </MenuContent>
            </Menu>
          </>
        }
      />
      <Collapse open={open && more.length > 0}>
        <ul className="m-0 list-none p-0">
          {more.map((s) => (
            <li key={s.id}>
              <Row icon={ICON[s.rule] ?? CirclePlus} title={`${s.title}.`} reason={s.reason} point={point(s)} actions={actions(s)} />
            </li>
          ))}
        </ul>
      </Collapse>
    </>
  ) : keep ? (
    <Row
      icon={CloudUpload}
      playKey={`strip:${board.id}:${KEEP}`}
      title="Keep this board in your account."
      reason="It is saved in this browser only."
      point={setPointed}
      actions={
        <>
          <Button variant="outline" size="sm" onClick={() => void keepIt()}>
            Keep it
          </Button>
          <Button variant="ghost" size="sm" className={MUTED} onClick={() => dismissSuggestion(board.id, KEEP)}>
            Not now
          </Button>
        </>
      }
    />
  ) : null;

  // The last row stays readable while the strip folds away.
  const last = useRef<React.ReactNode>(null);
  if (body) last.current = body;

  return (
    <Collapse open={showing}>
      <section ref={section} aria-label="Suggestions" data-slot="suggestion-strip" className="pb-2">
        <div key={receipt ? `r:${receipt.text}` : first?.id ?? (keep ? KEEP : 'none')} className={FADE_IN}>
          {body ?? last.current}
        </div>
      </section>
    </Collapse>
  );
};

const tidyReceipt = (boardId: string, mode: TidyMode): ReceiptState | null => {
  const entry = boardHistory(boardId)[0];
  return entry && mode === 'off' ? { text: `${entry.label}.`, entryId: entry.id } : null;
};

export const SuggestionStrip: React.FC<SuggestionStripProps> = (props) => <Strip key={props.board.id} {...props} />;
