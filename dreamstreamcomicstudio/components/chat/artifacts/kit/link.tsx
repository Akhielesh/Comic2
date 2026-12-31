import React, { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { cn } from '../../../../lib/utils';
import { FADE_IN, WIDGET_LEAD } from '../../studioDesign';
import { useOutside } from './flow';

// Two small things that make a card answer the pointer, from one store.
//
//  - Linked highlight: a mark in a chart and its row in the list are the same thing, so pointing at one points at both.
//  - The peek: a card says one sentence; pointing at a fact (or tapping it, or tabbing to it) puts that fact's own
//    words in the sentence's place, from data the card already holds. Nothing opens, nothing moves.

export type LinkId = string | number;

class LinkStore {
  private at: LinkId | null = null;
  private held = false;
  private details = new Map<LinkId, string>();
  private lines = 0;
  private listeners = new Set<() => void>();
  subscribe = (notify: () => void): (() => void) => {
    this.listeners.add(notify);
    return () => {
      this.listeners.delete(notify);
    };
  };
  private tell = () => this.listeners.forEach((notify) => notify());
  active = (): LinkId | null => this.at;
  isHeld = (): boolean => this.held;
  /** Point at `id`. A held one (a tap) stays when the pointer moves on. */
  point = (id: LinkId | null): void => {
    if (this.held || this.at === id) return;
    this.at = id;
    this.tell();
  };
  /** A tap or a press of Enter: hold it, or let go of it. */
  press = (id: LinkId): void => {
    this.held = !(this.held && this.at === id);
    this.at = this.held ? id : null;
    this.tell();
  };
  clear = (): void => {
    if (this.at === null && !this.held) return;
    this.at = null;
    this.held = false;
    this.tell();
  };
  describe = (id: LinkId, words: string | undefined): (() => void) => {
    if (words) this.details.set(id, words);
    else this.details.delete(id);
    if (this.at === id) this.tell();
    return () => {
      this.details.delete(id);
    };
  };
  words = (): string | undefined => (this.at === null ? undefined : this.details.get(this.at));
  /** A sentence line is there to show the words in. */
  addLine = (): (() => void) => {
    this.lines += 1;
    this.tell();
    return () => {
      this.lines -= 1;
      this.tell();
    };
  };
  hasLine = (): boolean => this.lines > 0;
}

const LinkContext = createContext<LinkStore | null>(null);

/** One group of things that are linked: a chart and its rows, a sentence and its facts. An inner group joins the outer one. */
export const LinkGroup: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => {
  const outer = useContext(LinkContext);
  const own = useRef<LinkStore | null>(null);
  own.current ??= new LinkStore();
  const root = useRef<HTMLDivElement>(null);
  const store = outer ?? own.current;
  const held = useSyncExternalStore(store.subscribe, store.isHeld, store.isHeld);
  useOutside(root, !outer && held, store.clear);
  if (outer) return className ? <div className={className}>{children}</div> : <>{children}</>;
  return (
    <LinkContext.Provider value={store}>
      <div ref={root} className={cn('min-w-0', className)}>{children}</div>
    </LinkContext.Provider>
  );
};

const nothing = () => () => undefined;

export interface Linked {
  /** This one is pointed at. */
  on: boolean;
  /** Another one is: step back a little. */
  dim: boolean;
  /** Spread on the row or the mark. Pointing links; it never presses. */
  bind: Pick<React.HTMLAttributes<Element>, 'onPointerEnter' | 'onPointerLeave' | 'onFocus' | 'onBlur'>;
}

/** One end of a link. Outside a LinkGroup it does nothing. */
export const useLinked = (id: LinkId): Linked => {
  const store = useContext(LinkContext);
  const state = useSyncExternalStore(
    store?.subscribe ?? nothing,
    () => {
      const at = store?.active() ?? null;
      return at === null ? 'idle' : at === id ? 'on' : 'dim';
    },
    () => 'idle'
  );
  const bind = useMemo<Linked['bind']>(
    () =>
      store
        ? {
            // A finger has no hover: it taps, and the browser's stand-in for hover would only get in the way.
            onPointerEnter: (e) => e.pointerType !== 'touch' && store.point(id),
            onPointerLeave: (e) => e.pointerType !== 'touch' && store.point(null),
            onFocus: () => store.point(id),
            onBlur: () => store.point(null)
          }
        : {},
    [store, id]
  );
  return { on: state === 'on', dim: state === 'dim', bind };
};

/** Point from code: a scrubbed chart says which of its points is being read. */
export const useLinkPointer = (): ((id: LinkId | null) => void) | null => useContext(LinkContext)?.point ?? null;

export interface Peek extends Linked {
  /** There are words to show and a line to show them in: draw the fact as a button. */
  can: boolean;
  /** For the button: held by a tap or by Enter. */
  button: React.ButtonHTMLAttributes<HTMLButtonElement>;
}

/** Words for things that are not elements of their own (the points of a strip): they show in the PeekLine when pointed at. */
export const useDescribed = (entries: readonly { id: LinkId; words?: string }[]): void => {
  const store = useContext(LinkContext);
  useLayoutEffect(() => {
    if (!store) return;
    const undo = entries.map((e) => store.describe(e.id, e.words));
    return () => undo.forEach((stop) => stop());
  }, [store, entries]);
};

/** A fact with something more to say. Its words show in the group's PeekLine. */
export const usePeek = (id: LinkId, detail: string | undefined): Peek => {
  const store = useContext(LinkContext);
  const linked = useLinked(id);
  const line = useSyncExternalStore(store?.subscribe ?? nothing, () => store?.hasLine() ?? false, () => false);
  const held = useSyncExternalStore(store?.subscribe ?? nothing, () => Boolean(store?.isHeld() && store.active() === id), () => false);
  useLayoutEffect(() => store?.describe(id, detail), [store, id, detail]);
  return {
    ...linked,
    can: Boolean(detail) && line,
    button: { type: 'button', ...linked.bind, onClick: () => store?.press(id), 'aria-pressed': held }
  };
};

/**
 * The sentence. At rest it says the most useful thing; while a fact is pointed at it says that fact's words instead.
 * The room is the sentence's own: a detail that needs more lines than that ends in an ellipsis, so nothing moves under
 * the pointer. Keep a detail to one short line.
 */
export const PeekLine: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => {
  const store = useContext(LinkContext);
  const words = useSyncExternalStore(store?.subscribe ?? nothing, () => store?.words(), () => undefined);
  useLayoutEffect(() => store?.addLine(), [store]);
  const root = useRef<HTMLParagraphElement>(null);
  const [lines, setLines] = useState(1);
  useLayoutEffect(() => {
    const el = root.current;
    if (el && words !== undefined) setLines(Math.max(1, Math.round(el.clientHeight / (parseFloat(getComputedStyle(el).lineHeight) || Infinity))));
  }, [words]);
  return (
    <p ref={root} data-peek-line="" className={cn('relative', WIDGET_LEAD, className)}>
      {/* The words of a fact are read with the fact itself, so only the sentence is here for a screen reader. */}
      <span className={words !== undefined ? 'opacity-0' : undefined}>{children}</span>
      {words !== undefined ? (
        <span key={words} aria-hidden="true" style={{ WebkitLineClamp: lines }} className={cn('absolute inset-x-0 top-0 line-clamp-1', FADE_IN)}>{words}</span>
      ) : null}
    </p>
  );
};
