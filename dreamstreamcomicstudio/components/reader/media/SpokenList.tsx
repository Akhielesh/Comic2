// What is said, line by line, beside a film or under a recording. The line of the moment is lit and stays in sight; a press
// on a line goes there; words can be marked, highlighted and asked about.
import React, { memo, useEffect, useImperativeHandle, useRef } from 'react';
import { cn } from '../../../lib/utils';
import { FOCUS_RING, MUTED, RADIUS_CONTROL, WIDGET_CAPTION, WIDGET_LABEL } from '../../chat/studioDesign';
import { letterAt } from '../flow/domText';
import { clock, type Cue } from './captions';
import type { SpokenWords } from './spokenWords';

export interface SpokenMark {
  id: string;
  as: 'highlight' | 'shown' | 'hit' | 'current-hit';
  hue: number;
  from: number;
  to: number;
}
export interface SpokenHandle {
  /** The letters marked by hand, and where they stand. */
  selected(): { from: number; to: number; range: Range } | null;
}

/** The person looks around by hand: the list leaves them alone for this long. */
const LOOKING_MS = 5_000;
/** More lines than this are more than anybody goes through by scrolling. */
const MOST = 6_000;

const HUES = ['', 'var(--ds-hue-1)', 'var(--ds-hue-2)', 'var(--ds-hue-3)', 'var(--ds-hue-4)', 'var(--ds-hue-5)', 'var(--ds-hue-6)', 'var(--ds-hue-7)'];
const LOOK: Record<SpokenMark['as'], string> = {
  highlight: 'cursor-pointer bg-[color-mix(in_srgb,var(--mark)_30%,transparent)]',
  shown: 'bg-[color-mix(in_srgb,currentColor_11%,transparent)] underline decoration-2 underline-offset-4',
  hit: 'bg-[color-mix(in_srgb,var(--ds-hue-4)_26%,transparent)]',
  'current-hit': 'rounded-[2px] bg-[color-mix(in_srgb,var(--ds-hue-4)_52%,transparent)] outline outline-2 outline-current'
};

const Said: React.FC<{ text: string; at: number; marks: readonly SpokenMark[] }> = ({ text, at, marks }) => {
  const here = marks.filter((m) => m.from < at + text.length && m.to > at);
  if (!here.length) return <>{text}</>;
  const cuts = [...new Set([0, text.length, ...here.flatMap((m) => [Math.max(0, m.from - at), Math.min(text.length, m.to - at)])])].sort((a, b) => a - b);
  return (
    <>
      {cuts.slice(0, -1).map((from, i) => {
        const to = cuts[i + 1];
        let piece: React.ReactNode = text.slice(from, to);
        for (const m of here) {
          if (m.from - at > from || m.to - at < to) continue;
          piece = <mark data-mark={m.id} data-as={m.as} style={{ ['--mark' as string]: HUES[m.hue] }} className={cn('text-inherit [box-decoration-break:clone]', LOOK[m.as])}>{piece}</mark>;
        }
        return <React.Fragment key={from}>{piece}</React.Fragment>;
      })}
    </>
  );
};

const Line = memo(({ cue, index, at, on, marks }: { cue: Cue; index: number; at: number; on: boolean; marks: readonly SpokenMark[] }) => (
  <li data-cue={index} data-on={on || undefined} aria-current={on || undefined} className={cn('flex items-baseline gap-1 pe-3 ps-1.5 [content-visibility:auto] [contain-intrinsic-size:auto_2.25rem]', RADIUS_CONTROL, on && 'bg-[var(--ds-well-strong)]')}>
    <button type="button" data-go={cue.from} aria-label={`Go to ${clock(cue.from)}`} className={cn('w-14 shrink-0 select-none py-1.5 text-end hover:text-[var(--ds-ink)] hover:underline coarse:min-h-11', RADIUS_CONTROL, WIDGET_CAPTION, FOCUS_RING)}>{clock(cue.from)}</button>
    <p data-said="" dir="auto" className={cn('m-0 min-w-0 flex-1 cursor-text whitespace-pre-line py-1.5 ps-2 text-[length:var(--ds-text-md)] leading-6 [overflow-wrap:anywhere]', on ? 'text-[var(--ds-ink)]' : 'text-[color-mix(in_srgb,var(--ds-ink)_78%,transparent)]')}><Said text={cue.text} at={at} marks={marks} /></p>
  </li>
));
Line.displayName = 'Line';

const NONE: readonly SpokenMark[] = [];

export const SpokenList: React.FC<{
  words: SpokenWords;
  now: number;
  marks: readonly SpokenMark[];
  still: boolean;
  handleRef: React.Ref<SpokenHandle>;
  onGo: (seconds: number) => void;
  onMark: (id: string) => void;
  className?: string;
}> = ({ words, now, marks, still, handleRef, onGo, onMark, className }) => {
  const list = useRef<HTMLOListElement>(null);
  const looking = useRef(0);
  const cues = words.cues.length > MOST ? words.cues.slice(0, MOST) : words.cues;

  useEffect(() => {
    const el = list.current;
    const line = el?.querySelector<HTMLElement>(`[data-cue="${now}"]`);
    if (!el || !line || Date.now() - looking.current < LOOKING_MS) return;
    if (!window.getSelection()?.isCollapsed && el.contains(window.getSelection()?.anchorNode ?? null)) return;
    const [box, at] = [el.getBoundingClientRect(), line.getBoundingClientRect()];
    if (at.top > box.top + 48 && at.bottom < box.bottom - box.height * 0.3) return;
    el.scrollTo?.({ top: el.scrollTop + at.top - box.top - box.height * 0.3, behavior: still ? 'auto' : 'smooth' });
  }, [now, still]);
  // Something found or asked about is brought into sight, whatever the moment.
  const sought = marks.find((m) => m.as === 'current-hit' || m.as === 'shown')?.id;
  const soughtAt = marks.find((m) => m.id === sought)?.from;
  useEffect(() => {
    if (soughtAt === undefined) return;
    looking.current = Date.now();
    list.current?.querySelector(`[data-cue="${words.lineOf(soughtAt)}"]`)?.scrollIntoView?.({ block: 'center' });
  }, [soughtAt, words]);

  useImperativeHandle(handleRef, () => ({
    selected() {
      const marked = window.getSelection();
      const el = list.current;
      if (!marked || marked.isCollapsed || !marked.rangeCount || !el) return null;
      const range = marked.getRangeAt(0);
      if (!range.intersectsNode(el)) return null;
      const lines = [...el.querySelectorAll<HTMLElement>('[data-said]')].filter((p) => range.intersectsNode(p));
      if (!lines.length) return null;
      const indexOf = (p: HTMLElement): number => Number(p.closest<HTMLElement>('[data-cue]')!.dataset.cue);
      const [first, last] = [lines[0], lines[lines.length - 1]];
      const from = words.starts[indexOf(first)] + (first.contains(range.startContainer) ? letterAt(first, range.startContainer, range.startOffset) : 0);
      const to = words.starts[indexOf(last)] + (last.contains(range.endContainer) ? letterAt(last, range.endContainer, range.endOffset) : words.cues[indexOf(last)].text.length);
      return to > from ? { from, to, range } : null;
    }
  }), [words]);

  return (
    <ol
      ref={list}
      tabIndex={0}
      aria-label="What is said"
      onWheel={() => (looking.current = Date.now())}
      onTouchMove={() => (looking.current = Date.now())}
      onKeyDown={(e) => {
        if (/^(Arrow|Page|Home|End)/.test(e.key)) looking.current = Date.now();
      }}
      onClick={(e) => {
        const el = e.target as HTMLElement;
        const go = el.closest<HTMLElement>('[data-go]')?.dataset.go;
        if (go) {
          looking.current = 0;
          return onGo(Number(go));
        }
        if (window.getSelection()?.toString()) return;
        const mark = el.closest<HTMLElement>('mark[data-as="highlight"]')?.dataset.mark;
        if (mark) onMark(mark);
      }}
      className={cn('m-0 list-none overflow-y-auto overscroll-contain p-2 outline-none [-webkit-overflow-scrolling:touch]', FOCUS_RING, className)}
    >
      {cues.map((cue, i) => {
        const at = words.starts[i];
        const own = marks.length ? marks.filter((m) => m.from < at + cue.text.length && m.to > at) : NONE;
        return <Line key={i} cue={cue} index={i} at={at} on={i === now} marks={own.length ? own : NONE} />;
      })}
      {words.cues.length > MOST ? <li className={cn('px-3 py-3', WIDGET_LABEL, MUTED)}>These captions are longer than can be listed here. Find looks through all of them.</li> : null}
    </ol>
  );
};
