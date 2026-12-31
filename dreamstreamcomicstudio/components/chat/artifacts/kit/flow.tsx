import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

// How a card sits in an answer. The frame (WidgetFrame) and the set (WidgetGallery) say where a card is; the card reads
// it here, so the same component is plain words in an answer, a card in the expanded view and bare in a board tile.

export interface CardFrame {
  /** Something looks after the space around the card. False for a card used on its own, outside the chat. */
  framed: boolean;
  /** The card stands in an answer, where words line up with the text above it. Elsewhere a card keeps its own edge. */
  inAnswer: boolean;
  /** Something around the card already draws an edge (a short preview, the expanded view): the card draws none. */
  edged: boolean;
  /** Shows the whole card in place. Missing when the size is not the reader's to change (the gallery, a board). */
  showAll?: () => void;
  /** Opens the card over the page. Missing where the frame has no such view (the gallery, a board). */
  expand?: () => void;
  /** Set in the expanded view: closes it. */
  close?: () => void;
}

const ALONE: CardFrame = { framed: false, inAnswer: false, edged: false };
const CardFrameContext = createContext<CardFrame>(ALONE);
export const CardFrameProvider = CardFrameContext.Provider;

/** Where this card is, and the way to its full version (a glance's own "Show the list"). */
export const useCardFrame = (): CardFrame => useContext(CardFrameContext);

/** A place in a set of cards. The frame says once how big its card came up; the set lays the cards out from that. */
export const CardSlotContext = createContext<((compact: boolean) => void) | null>(null);

/** The most a full card may take (px) where it stands, or null. Set by a row to swipe, which is as tall as its tallest card. */
export const CardLimitContext = createContext<number | null>(null);

// ── One scale for a set ──────────────────────────────────────────────────────────────────────────────────────────────
// Two forecasts side by side are only comparable when 20° is at the same height in both. A card asks for a scale by
// name; inside a set every card that asked for the same name gets the range that holds all of them.

type Range = readonly [number, number];

class ScaleStore {
  private ranges = new Map<string, Map<object, Range>>();
  private listeners = new Set<() => void>();
  subscribe = (notify: () => void): (() => void) => {
    this.listeners.add(notify);
    return () => {
      this.listeners.delete(notify);
    };
  };
  put = (name: string, owner: object, range: Range): (() => void) => {
    const group = this.ranges.get(name) ?? new Map<object, Range>();
    this.ranges.set(name, group);
    group.set(owner, range);
    this.listeners.forEach((notify) => notify());
    return () => {
      group.delete(owner);
      this.listeners.forEach((notify) => notify());
    };
  };
  of = (name: string): Range | null => {
    const all = [...(this.ranges.get(name)?.values() ?? [])];
    return all.length ? [Math.min(...all.map((r) => r[0])), Math.max(...all.map((r) => r[1]))] : null;
  };
}

const ScaleContext = createContext<ScaleStore | null>(null);

export const ScaleGroup: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const store = useRef<ScaleStore | null>(null);
  store.current ??= new ScaleStore();
  return <ScaleContext.Provider value={store.current}>{children}</ScaleContext.Provider>;
};

/** The range to draw `range` on: the card's own, or the one it shares with the cards beside it that use the same name. */
export const useSharedScale = (name: string | undefined, range: Range): Range => {
  const store = useContext(ScaleContext);
  const owner = useRef({}).current;
  const [lo, hi] = range;
  const [joint, setJoint] = useState<Range | null>(null);
  useLayoutEffect(() => {
    if (!store || !name) return;
    const read = () =>
      setJoint((was) => {
        const next = store.of(name);
        return was && next && was[0] === next[0] && was[1] === next[1] ? was : next;
      });
    const stop = store.subscribe(read);
    const leave = store.put(name, owner, [lo, hi]);
    return () => {
      stop();
      leave();
    };
  }, [store, name, owner, lo, hi]);
  return useMemo<Range>(() => (store && name && joint ? [Math.min(lo, joint[0]), Math.max(hi, joint[1])] : [lo, hi]), [store, name, joint, lo, hi]);
};

/** Calls `clear` on the next press outside `ref` or on Escape, while `on`. */
export const useOutside = (ref: React.RefObject<HTMLElement | null>, on: boolean, clear: () => void): void => {
  const latest = useRef(clear);
  latest.current = clear;
  useEffect(() => {
    if (!on) return;
    const press = (e: PointerEvent) => {
      if (!(e.target instanceof Node && ref.current?.contains(e.target))) latest.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') latest.current();
    };
    document.addEventListener('pointerdown', press);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', press);
      document.removeEventListener('keydown', key);
    };
  }, [on, ref]);
};
