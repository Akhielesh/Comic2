// Point and say: what should change at a pin (VIS-3; docs/features/direct.md § Point and say). Lazy, with the pins.
//
// The composer opens next to its pin (phones: a card at the foot of the screen, above the keyboard). It holds the mic
// (the one dictation control: private on-device Whisper by default; a take never sends: what it heard reads back in
// one line), one line of words, and three or four suggestions at $0 from what is under the pin (kids: four big ones,
// the mic first). While the person types, Send shows the route the words take (routeChange):
//   - Free: a free op does it (an effect, a lettering sentence, a camera or light word on a panel not drawn yet).
//     "Apply · free" makes it one undoable step and the pin goes.
//   - A redraw: the price of the job the Redraw tray would send for this pin (its panel's fix with every pinned spot
//     in it, the panel's own redraw when it changed too, or one page edit across panels). Tapping it is the person's
//     direct ask: it starts at once and states its cost (the server's balance check and a fresher price still stop it
//     at Approve). "Add to Redraw" keeps the pin waiting in the tray instead, for free.
//     Camera and light words are the whole panel's (route `staged`): both buttons first save them to the panel's plan
//     (free, one Undo, as the Panel sheet would), and the price is the panel's own redraw that draws them; the pin goes
//     with them, or rides that redraw when other words still need its spot.
//   - Ask the Director: words the router isn't sure of go to the chat as an ordinary turn, with the page and panel as
//     its focus. Nothing is spent from here without a priced tap.
// Draw it (COMIC_DRAW_GUIDES): the sketch pad, whose doodle goes with the pin as a SKETCH GUIDE.
// A pin left on an earlier drawing of the page (a fresh drawing or another version since) sends nothing until the
// person keeps it where it is (free) or moves it. Words typed and not sent are kept on the pin when the card goes
// (another page, the editor closing), unless the pin itself has gone.
//
// Prices in ink only, beside ink buttons (no colour on or beside a price or a spend control); governed people read a
// share of their usage, never dollars (useCostFormat). No timers and no requests of its own beyond the person's taps.

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MessageSquare, PenLine, Trash2, X } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { applyOps, type DocOp } from '../../../../shared/comic/ops';
import type { ComicDoc, Page, PagePin } from '../../../../shared/comic/doc';
import type { PriceBook } from '../../../../shared/comic/modelLock';
import { DRAWINGS_OFF, keepPinHereOps, PIN_EARLIER, pinLabel, pinNumber, PIN_LIMITS, pinOnDrawing, pinsOf, removePinOps, updatePinOps } from '../../../../shared/comic/direct/pins';
import { routeChange, type ChangePlan } from '../../../../shared/comic/direct/route';
import { pinSuggestions } from '../../../../shared/comic/direct/suggest';
import { itemAction, redrawTray, type TrayItem } from '../../../../shared/comic/direct/tray';
import { DictationButton } from '../../../chat/DictationButton';
import { FIELD, MUTED, OVERLAY, OVERLINE, RADIUS_PANEL, Z } from '../../../chat/studioDesign';
import { announce } from '../../../ds/announce';
import { useCostFormat } from '../../board/costFormat';
import { GhostButton, useClickGuard } from '../../board/ui';
import { actOutcomeOf } from '../../actOutcome';
import { useKeyboardInset } from '../../mobile/useKeyboardInset';
import { useBackLayer } from '../../mobile/backStack';
import { feel } from '../../mobile/feedback';
import type { StudioController } from '../../types';
import { stopWords } from './RedrawTray';

export interface PinComposerProps {
  studio: StudioController;
  doc: ComicDoc;
  page: Page;
  pin: PagePin;
  byok: boolean;
  prices?: PriceBook;
  kid?: boolean;
  /** COMIC_DRAW_GUIDES lets this person send a doodle (Draw it). */
  drawGuides?: boolean;
  /** A phone: the card sits at the foot of the screen, above the keyboard. */
  phone?: boolean;
  /** In the flow of the page (the Gallery and the QA scene show several at once), not beside its pin. */
  inline?: boolean;
  onClose(): void;
  /** Open the sketch pad for this pin. */
  onDrawIt?(): void;
  /** The host saves the words typed so far before it moves to another pin or closes the card from outside. */
  registerSave?(save: (() => Promise<void>) | null): void;
  /** The comic as it is now (the host's latest): words left unsent are kept when the card goes, unless the pin went. */
  liveDoc?(): ComicDoc | null;
}

/** What saving the card's words does to the comic: the words on the pin, or (a staged route) the plan change first
 *  with the pin going, or staying with its words when other clauses still need its spot. */
const sendOps = (page: Page, pin: PagePin, text: string, route: Pick<ChangePlan, 'ops' | 'staged' | 'keepPin'>): DocOp[] => {
  if (!route.staged) {
    const said = updatePinOps(page, pin.id, { text });
    return said.ok ? said.ops : [];
  }
  const pinOps = route.keepPin ? updatePinOps(page, pin.id, { text }) : removePinOps(page, [pin.id]);
  return [...route.ops, ...(pinOps.ok ? pinOps.ops : [])];
};

/** A phone view this short (px visible, the keyboard up in landscape) lays the suggestions in one sideways row. */
const SHORT_VIEW_PX = 480;

/** The job the Redraw tray sends for this pin, with the pin's words as typed now (a staged route: the panel's own
 *  redraw of its new plan, with the pin's spot when it stays). */
const trayItemFor = (doc: ComicDoc, page: Page, pin: PagePin, text: string, route: ChangePlan, byok: boolean, prices?: PriceBook): TrayItem | null => {
  const live = applyOps(doc, sendOps(page, pin, text, route));
  const items = redrawTray(live, { byok, ...(prices ? { prices } : {}), pageIds: [page.id] }).items;
  if (!route.staged || route.keepPin) return items.find((i) => i.pinIds?.includes(pin.id)) ?? null;
  return items.find((i) => !!pin.panelId && i.panelIds.includes(pin.panelId)) ?? items.find((i) => i.kind === 'page' && !i.pinsOnly) ?? null;
};

/** Where the card sits beside its pin (wider screens): fixed to the viewport, kept on screen. */
const usePinAnchor = (pinId: string, enabled: boolean, card: React.RefObject<HTMLElement | null>) => {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const place = () => {
      // Pin ids are safe ids (letters, digits, _ and -): no escaping needed in the selector.
      const badge = document.querySelector<HTMLElement>(`[data-pin="${pinId}"]`);
      const box = card.current;
      if (!badge || !box) return;
      const b = badge.getBoundingClientRect();
      const w = box.offsetWidth || 320;
      const h = box.offsetHeight || 200;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // Beside the pin, on the side with room; below it when neither side has room; always inside the screen.
      let left = b.right + 12;
      let below = false;
      if (left + w > vw - 8) left = b.left - 12 - w;
      if (left < 8) {
        left = Math.min(Math.max(8, b.left + b.width / 2 - w / 2), vw - w - 8);
        below = true;
      }
      const top = Math.min(Math.max(8, below ? b.bottom + 12 : b.top - 16), Math.max(8, vh - h - 8));
      setAt((prev) => (prev && prev.left === left && prev.top === top ? prev : { left, top }));
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null;
    if (card.current) ro?.observe(card.current);
    const stage = document.querySelector('[data-testid="pin-layer"]');
    if (stage) ro?.observe(stage);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      ro?.disconnect();
    };
  }, [pinId, enabled, card]);
  return at;
};

export const PinComposer: React.FC<PinComposerProps> = ({ studio, doc, page, pin, byok, prices, kid = false, drawGuides = false, phone = false, inline = false, onClose: hostClose, onDrawIt, registerSave, liveDoc }) => {
  const cost = useCostFormat(studio.caps);
  const { busyKey, fire } = useClickGuard(2500);
  const [text, setText] = useState(pin.text);
  const [heard, setHeard] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const kb = useKeyboardInset(phone && !inline);
  const at = usePinAnchor(pin.id, !phone && !inline, cardRef);
  const n = pinNumber(page, pin.id) || 1;
  const titleId = `pin-composer-${pin.id}`;

  // A new pin starts empty; another pin's words come with it.
  useEffect(() => {
    setText(pin.text);
    setHeard(null);
    setNote(null);
  }, [pin.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!kid && !inline) inputRef.current?.focus({ preventScroll: true });
  }, [pin.id, kid, inline]);

  const words = text.trim();
  const route = useMemo(() => routeChange(doc, { pageId: page.id, ...(pin.panelId ? { panelId: pin.panelId } : {}) }, words, { kid }), [doc, page.id, pin.panelId, words, kid]);
  const item = useMemo(() => (route.kind === 'redraw' ? trayItemFor(doc, page, pin, words, route, byok, prices) : null), [route, doc, page, pin, words, byok, prices]);
  const chips = useMemo(() => pinSuggestions(page, pin, { kid }), [page, pin, kid]);
  /** Placed on an earlier drawing of the page: nothing is sent until it is kept here or moved. */
  const earlier = !pinOnDrawing(page, pin);
  /** A whole-page redraw is waiting on this page: the pin waits for it (a fix now would be drawn over). */
  const pageFirst = useMemo(
    () => route.kind === 'redraw' && !item && redrawTray(doc, { byok, ...(prices ? { prices } : {}), pageIds: [page.id] }).items.some((i) => i.kind === 'page' && !i.pinsOnly),
    [route.kind, item, doc, byok, prices, page.id]
  );

  // The card closed itself (a button, Esc): its words are dealt with. Otherwise, when it goes (another page, the editor
  // closing), unsent words are kept on the pin.
  const closed = useRef(false);
  const savedText = useRef(pin.text);
  const onClose = () => {
    closed.current = true;
    hostClose();
  };

  /** The words saved on the pin (it waits in the tray with them). */
  const saveWords = async (): Promise<boolean> => {
    const said = updatePinOps(page, pin.id, { text: words, ...(heard && heard.trim() === words ? { heard: true as const } : {}) }, `Pin ${n} words`);
    if (!said.ok) return said.reason === 'Nothing changed.';
    savedText.current = words;
    await studio.patch(said.ops, { undo: true, label: said.label });
    return true;
  };

  // Words changed (cleared too) are kept on the pin as they now read.
  const close = async (save = true) => {
    if (save && words !== pin.text) await saveWords();
    onClose();
  };
  // The phone's Back (and the iOS app's Studio Back) closes the card first, keeping its words, as Esc does.
  const closeLatest = useRef(close);
  closeLatest.current = close;
  useBackLayer(!inline, () => void closeLatest.current(), 'pin-card');
  // The host (the page editor) saves these words first when another pin is picked or dropped, or the mode changes.
  const saveIfChanged = async () => {
    if (words !== pin.text) await saveWords();
  };
  const saveLatest = useRef(saveIfChanged);
  saveLatest.current = saveIfChanged;
  useEffect(() => {
    if (!registerSave) return;
    registerSave(() => saveLatest.current());
    return () => registerSave(null);
  }, [registerSave]);
  // The card goes without closing itself: unsent words are kept, read against the comic as it is now (a pin that went
  // meanwhile, its fix landed or an Undo took it, is never brought back).
  const unsent = useRef({ pageId: page.id, pinId: pin.id, words, n });
  unsent.current = { pageId: page.id, pinId: pin.id, words, n };
  useEffect(
    () => () => {
      const u = unsent.current;
      if (closed.current || !liveDoc || u.words === savedText.current) return;
      const livePage = liveDoc()?.pages.find((p) => p.id === u.pageId);
      const now = livePage ? pinsOf(livePage).find((p) => p.id === u.pinId) : undefined;
      if (!livePage || !now || now.text === u.words) return;
      const said = updatePinOps(livePage, u.pinId, { text: u.words }, `Pin ${u.n} words`);
      if (said.ok) void studio.patch(said.ops, { undo: true, label: said.label });
    },
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Another pin's card in the same place: the words saved for this one are that pin's.
  useEffect(() => {
    savedText.current = pin.text;
  }, [pin.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyFree = () =>
    fire('free', async () => {
      const gone = removePinOps(page, [pin.id]);
      await studio.patch([...route.ops, ...(gone.ok ? gone.ops : [])], { undo: true, label: route.opsLabel || 'Change at the pin' });
      feel('commit');
      announce(`${route.opsLabel || 'Done'}. Free.`);
      onClose();
    });

  /** A staged route: the plan change saved (free, one Undo), the pin gone or kept with its words. */
  const saveStaged = async (): Promise<boolean> => {
    const ops = sendOps(page, pin, words, route);
    if (!ops.length) return false;
    savedText.current = words;
    await studio.patch(ops, { undo: true, label: route.opsLabel || `Pin ${n}` });
    return true;
  };

  const addToRedraw = () =>
    fire('add', async () => {
      if (route.staged) {
        if (!(await saveStaged())) return;
        const where = item ? (item.kind === 'page' ? `Page ${item.pageN}` : `Panel ${item.panelNs[0]}`) : 'It';
        announce(`${route.opsLabel || 'Saved to the plan'}. ${where} waits in the Redraw tray.`);
        onClose();
        return;
      }
      if (await saveWords()) {
        announce(`Pin ${n} waits in the Redraw tray.`);
        onClose();
      }
    });

  const redrawNow = () => {
    if (!item) return;
    fire('redraw', async () => {
      setNote(null);
      if (!(await (route.staged ? saveStaged() : saveWords()))) return;
      // The action as the tray sends it, read again after the words were saved (the same quote the button showed).
      const fresh = (route.staged ? item : trayItemFor(studio.doc ?? doc, page, pin, words, route, byok, prices)) ?? item;
      let outcome: ReturnType<typeof actOutcomeOf> = null;
      try {
        outcome = actOutcomeOf(await studio.act({ ...fresh.action, quotedUsd: item.usd } as typeof fresh.action));
      } catch {
        outcome = { ok: false, aborted: false, retryable: true, gated: false };
      }
      // "Ask a grown-up" is for young creators only (as the Redraw tray says it), never for an adult on a kids book.
      const stopped = stopWords(outcome, studio.caps?.youngCreator === true);
      if (stopped) setNote(stopped);
      else onClose();
    });
  };

  const askDirector = () =>
    fire('ask', async () => {
      const panel = pin.panelId ? page.panels.find((p) => p.id === pin.panelId) : undefined;
      const gone = removePinOps(page, [pin.id]);
      if (gone.ok) await studio.patch(gone.ops, { undo: true, label: `Remove pin ${n}` });
      onClose();
      await studio.send(words, { focus: { pageId: page.id, surface: 'page_editor', ...(panel ? { panelN: panel.n, panelIds: [panel.id] } : {}) }, ...(heard ? { input: 'voice' as const } : {}) });
    });

  const remove = () =>
    fire('remove', async () => {
      const gone = removePinOps(page, [pin.id]);
      if (gone.ok) await studio.patch(gone.ops, { undo: true, label: gone.label });
      announce(`Pin ${n} removed.`);
      onClose();
    });

  const pickChip = (t: string) => {
    setText(t);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(t.length, t.length);
    });
  };

  const keepHere = () =>
    fire('keep', async () => {
      const kept = keepPinHereOps(page, pin.id);
      if (!kept.ok) return;
      await studio.patch(kept.ops, { undo: true, label: kept.label });
      announce(`Pin ${n} kept here, on this drawing.`);
    });

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      void close();
    }
  };

  const priceKind = item ? (item.kind === 'page' ? 'page' : 'panel') : route.priceKind;
  const sendWords = route.kind === 'free' ? 'Apply' : route.kind === 'director' ? 'Ask the Director' : route.kind === 'redraw' && item ? itemAction(item, kid) : route.label;
  const mic = (
    <DictationButton
      align={phone ? 'start' : 'end'}
      showHeard
      onPartial={(t) => setText(t.slice(0, PIN_LIMITS.text))}
      onFinal={(t) => {
        const said = t.replace(/\s+/g, ' ').trim().slice(0, PIN_LIMITS.text);
        if (!said) return;
        setText(said);
        setHeard(said);
        announce(`Heard: ${said}`);
      }}
      onTypeInstead={() => inputRef.current?.focus()}
      {...(kid ? { size: 'large' as const } : {})}
    />
  );

  // A phone: the card never grows past what is visible above the keyboard (a landscape phone with the keyboard up keeps
  // about 150 px): it scrolls inside, title and words first. Short like that, the suggestions take one sideways row.
  const docked = phone && !inline;
  const short = docked && kb.appH > 0 && kb.appH < SHORT_VIEW_PX;
  const style: React.CSSProperties = inline
    ? {}
    : phone
      ? { bottom: kb.kb, maxHeight: kb.appH > 0 ? `calc(${kb.appH}px - var(--sa-bottom-eff,0px) - 16px)` : 'calc(100dvh - var(--sa-bottom-eff,0px) - 16px)' }
      : at
        ? { left: at.left, top: at.top }
        : { visibility: 'hidden', left: 0, top: 0 };
  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      data-testid="pin-composer"
      data-route={route.kind}
      data-no-pin
      onKeyDown={onKeyDown}
      className={cn(
        'flex min-w-0 flex-col gap-2 p-3 shadow-[shadow:var(--ds-shadow-overlay)]',
        OVERLAY,
        RADIUS_PANEL,
        inline ? 'relative w-full max-w-[22rem]' : cn('fixed', Z.popover, phone ? 'inset-x-2 mb-[calc(var(--sa-bottom-eff,0px)+8px)] overflow-y-auto overscroll-contain' : 'w-[min(22rem,calc(100vw-16px))]')
      )}
      style={style}
      data-short={short || undefined}
    >
      <div className="flex min-w-0 items-center gap-2">
        <p id={titleId} className={cn('m-0 min-w-0 flex-1 truncate', OVERLINE)}>
          {pinLabel(page, { ...pin, text: '' }).replace(/: nothing said yet$/, '')}
        </p>
        <button type="button" aria-label="Remove this pin" onClick={remove} className="tap-target grid h-7 w-7 shrink-0 place-items-center rounded-full text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] coarse:h-11 coarse:w-11">
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
        <button type="button" aria-label="Close" onClick={() => void close()} className="tap-target grid h-7 w-7 shrink-0 place-items-center rounded-full text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] coarse:h-11 coarse:w-11">
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div className="flex min-w-0 items-center gap-2">
        {kid && mic}
        <label htmlFor={`${titleId}-words`} className="sr-only">
          What should change here?
        </label>
        <input
          ref={inputRef}
          id={`${titleId}-words`}
          data-testid="pin-words"
          value={text}
          maxLength={PIN_LIMITS.text}
          enterKeyHint="send"
          autoComplete="off"
          onChange={(e) => {
            setText(e.target.value);
            setHeard(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (earlier) void close();
              else if (route.kind === 'free') applyFree();
              else if (route.kind === 'redraw') addToRedraw();
              else if (route.kind === 'director') askDirector();
            }
          }}
          placeholder={kid ? 'Say or type what to change' : 'What should change here?'}
          className={cn(FIELD, 'h-9 min-w-0 flex-1 text-[13px] coarse:h-11 coarse:text-[16px]')}
        />
        {!kid && mic}
      </div>
      {heard && (
        <p role="status" data-testid="pin-heard" className={cn('m-0 text-[12px] leading-snug [overflow-wrap:anywhere]', MUTED)}>
          Heard: “{heard}”
        </p>
      )}
      <div
        role="group"
        aria-label="Suggestions"
        data-testid="pin-chips"
        className={cn('flex min-w-0 gap-1.5', short ? 'flex-nowrap overflow-x-auto overscroll-x-contain' : 'flex-wrap')}
      >
        {chips.map((c) => (
          <GhostButton key={c.id} size={kid ? 'sm' : 'xs'} className={cn(kid ? 'min-h-14 px-4 text-[15px]' : 'coarse:min-h-11', short && 'shrink-0')} onClick={() => pickChip(c.text)} data-testid="pin-chip">
            {c.label}
          </GhostButton>
        ))}
        {drawGuides && onDrawIt && (
          <GhostButton size={kid ? 'sm' : 'xs'} className={cn(kid ? 'min-h-14 px-4 text-[15px]' : 'coarse:min-h-11', short && 'shrink-0')} onClick={onDrawIt} data-testid="pin-draw-it">
            <PenLine className="h-3.5 w-3.5" aria-hidden /> {pin.guide ? 'Draw it again' : 'Draw it'}
          </GhostButton>
        )}
      </div>
      {pin.guide && (
        <p className={cn('m-0 text-[11px] leading-snug', MUTED)} data-testid="pin-drawing-line">
          {drawGuides ? 'Your drawing goes with this pin.' : `Your drawing waits: ${DRAWINGS_OFF}. Your words go with this pin.`}
        </p>
      )}
      {earlier && (
        <p className="m-0 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]" data-testid="pin-earlier">
          {PIN_EARLIER}. Keep it here if it still points at the right spot, or move it first.
        </p>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-1.5" data-testid="pin-send">
        {earlier && (
          <GhostButton size="sm" className="coarse:min-h-11" busy={busyKey === 'keep'} onClick={keepHere} data-testid="pin-keep">
            Keep it here <span className={cn('font-normal', MUTED)}>· free</span>
          </GhostButton>
        )}
        {!earlier && route.kind === 'empty' && <p className={cn('m-0 text-[12px]', MUTED)}>{kid ? 'Say what to change, or tap one above.' : 'Say what to change, or pick a suggestion.'}</p>}
        {!earlier && route.kind === 'free' && (
          <GhostButton size="sm" className="coarse:min-h-11" busy={busyKey === 'free'} onClick={applyFree} data-testid="pin-apply">
            {sendWords} <span className={cn('font-normal', MUTED)}>· free</span>
          </GhostButton>
        )}
        {!earlier && route.kind === 'redraw' && item && (
          <>
            <GhostButton size="sm" className="min-w-0 coarse:min-h-11" busy={busyKey === 'redraw'} keepFocusWhileBusy onClick={redrawNow} data-testid="pin-redraw">
              <span className="min-w-0 [overflow-wrap:anywhere]">{sendWords}</span> <span className={cn('shrink-0 font-normal tabular-nums', MUTED)}>· {cost.quote(item.usd)}</span>
            </GhostButton>
            <GhostButton size="sm" className="coarse:min-h-11" busy={busyKey === 'add'} onClick={addToRedraw} data-testid="pin-add">
              Add to Redraw <span className={cn('font-normal', MUTED)}>· {priceKind === 'page' ? `page ${page.n}` : `panel ${item.panelNs[0] ?? ''}`.trim()}</span>
            </GhostButton>
          </>
        )}
        {!earlier && route.kind === 'redraw' && !item && (
          // The page can't take a fix right now (drawing, held by the safety check, or redrawn whole first): the words
          // wait on the pin.
          <>
            {pageFirst && (
              <p className={cn('m-0 basis-full text-[12px] leading-snug', MUTED)} data-testid="pin-page-first">
                Page {page.n} is redrawn whole first, so this pin waits for the new drawing.
              </p>
            )}
            <GhostButton size="sm" className="coarse:min-h-11" busy={busyKey === 'add'} onClick={addToRedraw} data-testid="pin-add">
              Save for later <span className={cn('font-normal', MUTED)}>· free</span>
            </GhostButton>
          </>
        )}
        {!earlier && route.kind === 'director' && (
          <GhostButton size="sm" className="coarse:min-h-11" busy={busyKey === 'ask'} onClick={askDirector} data-testid="pin-ask">
            <MessageSquare className="h-3.5 w-3.5" aria-hidden /> Ask the Director
          </GhostButton>
        )}
      </div>
      {note && (
        <p role="status" className="m-0 text-[12px] leading-snug text-[var(--ds-ink)] [overflow-wrap:anywhere]">
          {note}
        </p>
      )}
    </div>
  );
};

export default PinComposer;
