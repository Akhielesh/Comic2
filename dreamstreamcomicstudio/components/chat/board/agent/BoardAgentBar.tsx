// The board bar: one line that takes plain words and changes the board. It sits at the top on a desktop and by
// the thumb on a phone. What comes back opens beside it without moving the board: a receipt with Undo, a
// question with its answers, an answer next to the tile it is about, or what still works when the AI does not.
import React, { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowUp, Check, CircleAlert, CircleHelp, Loader2, Undo2, X } from 'lucide-react';
import type { Board } from '../../../../shared/board/types';
import { undoChange } from '../../../../services/board/commit';
import { entriesIn, ownWords } from '../../../../services/board/entries';
import { BOARD_OWNER_CHANGED } from '../../../../services/board/owner';
import { runCommand, runOption, type CommandOption, type CommandResult } from '../../../../services/board/runCommand';
import { voiceInputSupported } from '../../../../hooks/useDictation';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds/Button';
import { IconButton } from '../../../ds/IconButton';
import { isImeComposing } from '../../../ds/enterKey';
import { Popover, PopoverAnchor, PopoverContent } from '../../../ds/Popover';
import { DictationButton } from '../../DictationButton';
import { FIELD_EMBEDDED, FIELD_GROUP, HEADER_GLASS, INK, MUTED, OVERLAY, RISE_IN, SHADOW_SOFT, STATUS_INK, WRAP_TEXT, Z } from '../../studioDesign';
import { isEmbeddableVideo } from '../../videoEmbed';
import type { BoardAgentBarProps } from '../slots';
import { boardIdeas } from './ideas';
import { commandPreview } from './preview';

/** Give a scrolling board this much room at its end on a phone, so the bar never covers the last tile. */
export const BOARD_BAR_ROOM = 'pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:pb-0';

const RECEIPT_MS = 8_000;
const THINKING_AFTER_MS = 300;

type Panel =
  | { kind: 'thinking' }
  | { kind: 'receipt'; text: string; entryId?: string; boardId?: string; dropped: { label: string; reason: string }[] }
  | Extract<CommandResult, { kind: 'answer' | 'clarify' }>
  | { kind: 'unavailable'; message: string; asked: string };

/** The last few things typed here, for the up arrow. This tab only, and only for the account that typed them. */
const typed: string[] = [];
if (typeof window !== 'undefined') window.addEventListener(BOARD_OWNER_CHANGED, () => typed.splice(0));

const isEditable = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
const tileElement = (id: string | undefined): HTMLElement | null => (id ? document.querySelector<HTMLElement>(`[data-tile-id="${CSS.escape(id)}"]`) : null);
const isWide = () => typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 640px)').matches;
const sentence = (s: string) => (/[.!?…]$/.test(s) ? s : `${s}.`);

const placeholderFor = (board: Board | null): string => {
  if (!board) return 'What is the board for?';
  if (board.locked) return 'Locked. You can still ask';
  return board.tiles.length ? 'Change or ask anything' : 'Add the first tile';
};

export const BoardAgentBar: React.FC<BoardAgentBarProps> = ({ board, summaries, lastTouchedTileId, leading, onAsk, onResult }) => {
  const [draft, setDraft] = useState('');
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const [ideasOff, setIdeasOff] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const running = useRef<AbortController | null>(null);
  const dictationBase = useRef('');
  const recall = useRef(-1);
  /** The tile's own field took the cursor to finish what could not be read. */
  const handedOver = useRef(false);
  const touched = useRef(lastTouchedTileId);
  const boardId = board?.id;
  const shownFor = useRef(boardId);
  const statusId = useId();

  useEffect(() => {
    touched.current = lastTouchedTileId;
  }, [lastTouchedTileId]);

  // A result belongs to the board it was about. A new board keeps the line that says it was just made.
  useEffect(() => {
    if (shownFor.current === boardId) return;
    shownFor.current = boardId;
    running.current?.abort();
    touched.current = undefined;
    setPanel((p) => (p?.kind === 'receipt' && p.boardId === boardId ? p : null));
  }, [boardId]);

  useEffect(() => () => running.current?.abort(), []);

  // "/" goes to the bar, unless the person is typing or something is open on top.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || isEditable(e.target)) return;
      // A dialog hides the page behind it, this bar included. The bar's own answer card does not.
      if (field.current?.closest('[aria-hidden="true"], [inert]')) return;
      if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="menu"]')) return;
      e.preventDefault();
      field.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const show = useCallback(
    (done: CommandResult, asked: string) => {
      handedOver.current = 'open' in done && !!done.open;
      switch (done.kind) {
        case 'applied':
          if (done.touchedTileIds.length === 1) touched.current = done.touchedTileIds[0];
          setPanel({ kind: 'receipt', text: done.receipt, entryId: done.entryId, boardId, dropped: done.dropped ?? [] });
          // Undo has no words of its own; anything half typed stays.
          if (asked) setDraft('');
          break;
        case 'created':
          setPanel({ kind: 'receipt', text: done.receipt, boardId: done.boardId, dropped: [] });
          setDraft('');
          break;
        case 'answer':
          setPanel(done);
          setDraft('');
          tileElement(done.tileIds?.[0])?.scrollIntoView?.({ block: 'nearest' });
          break;
        case 'clarify':
          setPanel(done);
          if (done.fill) setDraft(done.fill);
          break;
        default:
          // The words stay, so nothing has to be typed twice.
          setPanel({ kind: 'unavailable', message: done.message, asked });
          setDraft(asked);
      }
      onResult(done);
    },
    [boardId, onResult]
  );

  const start = useCallback(
    async (asked: string, work: (signal: AbortSignal) => Promise<CommandResult>) => {
      running.current?.abort();
      const run = new AbortController();
      running.current = run;
      setBusy(true);
      setIdeasOff(true);
      setPanel(null);
      const slow = setTimeout(() => setPanel({ kind: 'thinking' }), THINKING_AFTER_MS);
      try {
        const res = await work(run.signal);
        if (running.current === run && !run.signal.aborted) show(res, asked);
      } catch {
        if (running.current === run && !run.signal.aborted) setPanel({ kind: 'unavailable', message: 'That did not work, and nothing changed. Try again.', asked });
      } finally {
        clearTimeout(slow);
        if (running.current === run) {
          running.current = null;
          setBusy(false);
          setPanel((p) => (p?.kind === 'thinking' ? null : p));
        }
      }
    },
    [show]
  );

  const cancel = () => {
    running.current?.abort();
    setPanel(null);
    field.current?.focus();
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    if (typed[typed.length - 1] !== text) typed.splice(0, typed.length, ...typed.slice(-19), text);
    recall.current = -1;
    // A question put to the AI, or a link to read, is for the chat. A video link becomes a tile.
    const ask = text.match(/^(?:ask|summari[sz]e)\s+(.+)/i);
    const link = /^https?:\/\/\S+$/i.test(text) && !isEmbeddableVideo(text);
    if (onAsk && (ask || link)) {
      onAsk(ask ? ask[1] : text);
      setDraft('');
      setPanel(null);
      return;
    }
    void start(text, (signal) => runCommand(text, { board, summaries, lastTouchedTileId: touched.current, signal }));
  };

  const pick = (option: CommandOption) => {
    const asked = draft;
    void start(asked, (signal) => runOption(option, { board, summaries, lastTouchedTileId: touched.current, signal })).then(() => { if (!handedOver.current) field.current?.focus(); });
  };

  const undo = (entryId: string, id: string | undefined) => {
    const res = id ? undoChange(id, entryId) : null;
    if (!res?.ok) {
      setPanel({ kind: 'unavailable', message: res?.reason === 'storage' ? 'Not undone: this browser’s storage is full.' : 'That change can no longer be undone.', asked: '' });
      return;
    }
    show({ kind: 'applied', receipt: res.receipt, changedTileIds: res.changedTileIds, touchedTileIds: res.touchedTileIds }, '');
    field.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isImeComposing(e)) return;
    if (e.key === 'Escape') {
      if (busy) cancel();
      else if (panel) setPanel(null);
      else if (draft) setDraft('');
      else field.current?.blur();
      return;
    }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    if (!typed.length || (draft && recall.current < 0)) return;
    e.preventDefault();
    recall.current = Math.max(-1, Math.min(typed.length - 1, recall.current + (e.key === 'ArrowUp' ? 1 : -1)));
    setDraft(recall.current < 0 ? '' : typed[typed.length - 1 - recall.current]);
  };

  const calm = useDeferredValue(draft);
  const plan = useMemo(
    () => (busy || panel ? null : commandPreview(calm, board, { summaries, lastTouchedTileId: touched.current })),
    [calm, board, summaries, busy, panel]
  );
  const wantIdeas = !draft && !busy && !panel && (focused || (!ideasOff && !board?.tiles.length));
  const ideas = useMemo(() => (wantIdeas ? boardIdeas(board, 4, summaries) : []), [wantIdeas, board, summaries]);
  const append = (spoken: string) => setDraft(dictationBase.current ? `${dictationBase.current} ${spoken}`.trim() : spoken);
  const close = () => setPanel(null);

  // An answer about one tile opens beside that tile, when there is room to.
  const about = panel?.kind === 'answer' && panel.tileIds?.length === 1 && isWide() ? tileElement(panel.tileIds[0]) : null;

  const ideaRow = ideas.length ? (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Ideas">
      {ideas.map((i) => (
        <Button
          key={i.label}
          size="sm"
          variant="outline"
          // Keeps the cursor in the box, so the row does not close under the press.
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            setDraft(i.command);
            field.current?.focus();
          }}
        >
          {i.label}
        </Button>
      ))}
    </div>
  ) : null;
  // Ideas that stay up have a row of their own; the ones that come with the cursor float, so the board stays put.
  const ideasStay = !board?.tiles.length;
  const body = panel ? (
    <PanelBody panel={panel} onCancel={cancel} onPick={pick} onUndo={undo} onClose={close} onAsk={onAsk} />
  ) : ideasStay ? null : (
    ideaRow
  );

  return (
    <>
      {leading ? <div className="flex px-3 pt-2 sm:hidden">{leading}</div> : null}
      {/* On a phone held sideways it moves away with the board, or it and the dates would leave half the screen. */}
      <div data-board-bar className={cn('group/header fixed inset-x-0 bottom-0 sm:sticky sm:bottom-auto sm:top-0 sm:compact-h:relative', Z.header)} data-scrolled="true">
        <div aria-hidden className={cn(HEADER_GLASS, 'border-b-0 border-t sm:border-b sm:border-t-0')} />
        <div className="relative mx-auto w-full max-w-[110rem] px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:px-6 sm:pb-2">
          {ideasStay && ideaRow ? <div className="pb-2 sm:hidden">{ideaRow}</div> : null}
          {plan ? <p className={cn('m-0 truncate px-1 pb-1.5 text-[13px] leading-5 sm:hidden', MUTED)}>{plan}</p> : null}
          <form onSubmit={submit} className="flex items-center gap-2">
            {leading ? <div className="hidden shrink-0 sm:flex">{leading}</div> : null}
            <div className="relative min-w-0 flex-1">
              <div className={cn(FIELD_GROUP, 'bg-[var(--ds-raised)] py-1 pl-3 pr-1', SHADOW_SOFT)}>
                <input
                  ref={field}
                  value={draft}
                  onChange={(e) => {
                    recall.current = -1;
                    setDraft(e.target.value);
                    if (panel && panel.kind !== 'clarify') setPanel(null);
                  }}
                  onKeyDown={onKeyDown}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  readOnly={busy}
                  aria-label={board ? 'Change this board, or ask about it' : 'Say what a new board is for'}
                  aria-busy={busy}
                  aria-describedby={plan ? statusId : undefined}
                  aria-keyshortcuts="/"
                  placeholder={placeholderFor(board)}
                  autoComplete="off"
                  enterKeyHint="send"
                  maxLength={600}
                  className={cn(FIELD_EMBEDDED, INK, 'h-8 px-0 text-base text-ellipsis placeholder:text-[var(--ds-muted)] coarse:h-11 sm:text-[length:var(--ds-text-base)]')}
                />
                {plan ? (
                  <span id={statusId} className={cn('hidden min-w-0 max-w-[45%] shrink-0 truncate text-[13px] md:block', MUTED)}>
                    {plan}
                  </span>
                ) : !draft && !focused ? (
                  <kbd aria-hidden className={cn('hidden h-5 min-w-5 place-items-center rounded-md border border-[var(--ds-hairline)] px-1 font-sans text-[11px] can-hover:md:grid', MUTED)}>
                    /
                  </kbd>
                ) : null}
                {voiceInputSupported() ? (
                  <DictationButton
                    disabled={busy}
                    onStart={() => {
                      dictationBase.current = draft;
                    }}
                    onPartial={append}
                    onFinal={(spoken) => {
                      append(spoken);
                      field.current?.focus();
                    }}
                    onTypeInstead={() => field.current?.focus()}
                  />
                ) : null}
                <IconButton label="Do it" type="submit" variant="default" disabled={busy || !draft.trim()}>
                  <ArrowUp />
                </IconButton>
              </div>
              {body && !about ? (
                <div className="pointer-events-none absolute inset-x-0 bottom-full mb-3 sm:bottom-auto sm:top-full sm:mb-0 sm:mt-3 sm:flex sm:justify-center">
                  <div
                    className={cn(
                      OVERLAY,
                      RISE_IN,
                      'pointer-events-auto max-h-[50dvh] w-fit min-w-0 max-w-full overflow-y-auto px-3 py-2 sm:max-w-2xl',
                      panel?.kind === 'clarify' && 'w-full sm:w-fit'
                    )}
                  >
                    {body}
                  </div>
                </div>
              ) : null}
            </div>
          </form>
          {ideasStay && ideaRow ? <div className={cn('hidden pt-2 sm:block', leading && 'sm:pl-11')}>{ideaRow}</div> : null}
        </div>
      </div>
      {about ? (
        <Popover open onOpenChange={(open) => !open && close()}>
          <PopoverAnchor virtualRef={{ current: about }} />
          <PopoverContent side="bottom" align="start" onOpenAutoFocus={(e) => e.preventDefault()} className="w-80 p-3">
            {body}
          </PopoverContent>
        </Popover>
      ) : null}
    </>
  );
};

/** Something they wrote down for themselves is not offered to the chat in one press. */
const isOwn = (text: string) => ownWords(text) || !!entriesIn(text, null);

const PanelBody: React.FC<{
  panel: Panel;
  onCancel: () => void;
  onPick: (o: CommandOption) => void;
  onUndo: (entryId: string, boardId: string | undefined) => void;
  onClose: () => void;
  onAsk?: (text: string) => void;
}> = ({ panel, onCancel, onPick, onUndo, onClose, onAsk }) => {
  const dismiss = (
    <IconButton label="Close" onClick={onClose}>
      <X />
    </IconButton>
  );
  const text = cn('text-[length:var(--ds-text-base)] leading-6', INK, WRAP_TEXT);
  switch (panel.kind) {
    case 'thinking':
      return (
        <div role="status" className="flex items-center gap-2">
          <Loader2 aria-hidden className={cn('size-4 shrink-0 motion-safe:animate-spin', MUTED)} />
          <span className={text}>Planning your change</span>
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      );
    case 'receipt':
      return <Receipt panel={panel} onUndo={onUndo} onClose={onClose} className={text} />;
    case 'answer':
      return (
        <div role="status" className="flex items-center gap-2">
          <p className={cn(text, 'm-0 flex-1 whitespace-pre-line')}>{panel.text}</p>
          {dismiss}
        </div>
      );
    case 'clarify':
      return (
        <div className="grid gap-2">
          <div className="flex items-center gap-2">
            <CircleHelp aria-hidden className={cn('size-4 shrink-0', MUTED)} />
            <p role="status" className={cn(text, 'm-0 flex-1')}>
              {panel.question}
            </p>
            {dismiss}
          </div>
          {panel.options.length ? (
            <div role="group" aria-label={panel.question} className="flex flex-wrap gap-1.5">
              {panel.options.map((o) => (
                <Button key={o.label} size="sm" variant="outline" onClick={() => onPick(o)}>
                  {o.label}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      );
    case 'unavailable':
      return (
        <div className="flex items-start gap-2">
          <CircleAlert aria-hidden className={cn('mt-2 size-4 shrink-0', MUTED)} />
          <div className="grid min-w-0 flex-1 justify-items-start gap-2">
            <p role="status" className={cn(text, 'm-0 py-1')}>
              {panel.message}
            </p>
            {onAsk && panel.asked && !isOwn(panel.asked) ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  onClose();
                  onAsk(panel.asked);
                }}
              >
                Ask in chat
              </Button>
            ) : null}
          </div>
          {dismiss}
        </div>
      );
  }
};

/** What changed, with Undo. It leaves by itself, but not while it is pointed at or holds the focus. */
const Receipt: React.FC<{
  panel: Extract<Panel, { kind: 'receipt' }>;
  onUndo: (entryId: string, boardId: string | undefined) => void;
  onClose: () => void;
  className: string;
}> = ({ panel, onUndo, onClose, className }) => {
  const [held, setHeld] = useState(false);
  const closing = useRef(onClose);
  closing.current = onClose;
  useEffect(() => {
    if (held) return;
    const t = setTimeout(() => closing.current(), RECEIPT_MS);
    return () => clearTimeout(t);
  }, [held, panel]);
  return (
    <div
      className="flex items-center gap-2"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <Check aria-hidden className={cn('size-4 shrink-0', STATUS_INK.healthy)} />
      <div role="status" className="min-w-0 flex-1">
        <p className={cn(className, 'm-0')}>{sentence(panel.text)}</p>
        {panel.dropped.length ? (
          <p className={cn('m-0 text-[13px] leading-5', MUTED, WRAP_TEXT)}>Left out: {panel.dropped.slice(0, 4).map((d) => `${d.label} (${d.reason})`).join(', ')}.</p>
        ) : null}
      </div>
      {panel.entryId ? (
        <Button size="sm" variant="ghost" onClick={() => onUndo(panel.entryId!, panel.boardId)}>
          <Undo2 /> Undo
        </Button>
      ) : null}
      <IconButton label="Close" onClick={onClose}>
        <X />
      </IconButton>
    </div>
  );
};

export default BoardAgentBar;
