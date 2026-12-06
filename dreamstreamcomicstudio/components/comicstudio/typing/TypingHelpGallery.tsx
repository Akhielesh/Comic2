// Gallery demos (Settings → Gallery → Comic Studio) and the `typing-help` QA scene's box for typing help (KID-5,
// docs/features/voice-dictation.md § Typing help): a box right after a pause fixed three words, with the real
// "Fixed 3 words · Undo" row under it; the list of changes as a phone's sheet and as the popover; the same row in a
// right-to-left page; "Fix my typing" turned off; and a Try it box that runs the real typing help on the real word list.
//
// The fixed demos are deterministic: a tiny synthetic word list, the real suggestFixes/applyFixes run once on an
// invented sentence, no timer and no network. Undo and Change back act on the demo's own box. Only the Try it box
// loads the real list, from our own origin, the first time it gets focus (exactly as the studio does).

import React, { useId, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { FIELD_GROUP, FIELD_EMBEDDED } from '../../chat/studioDesign';
import { parseLexicon, type Lexicon } from './lexicon';
import { applyFixes, suggestFixes } from './typingHelp';
import { TypingHelpRow } from './TypingHelpRow';
import { useTypingHelp, type TypingBatch, type TypingChange, type TypingHelp } from './useTypingHelp';

/** A tiny synthetic word list (the shipped list is SCOWL's; the demos never load it). */
export const DEMO_WORDS = 'a and big castle dragon flew friend i it my over park the to was went who is scared of dark';
export const DEMO_LEXICON: Lexicon = parseLexicon(`#SCOWL demo list\n@10\n${DEMO_WORDS.split(' ').map((w) => `0${w}`).join('\n')}\n`);
/** The invented sentence, as typed: three slips. */
export const DEMO_TYPED = 'a dragun who is scaerd of teh dark ';

export const TYPING_HELP_STATES = ['row', 'list', 'off'] as const;
export type TypingHelpState = (typeof TYPING_HELP_STATES)[number];

interface DemoBox {
  value: string;
  changes: TypingChange[];
}

/** What the box reads right after the pause: the fixes the real rules make on the typed sentence, where each stands. */
export const fixedAfterPause = (typed: string, lexicon: Lexicon = DEMO_LEXICON): DemoBox => {
  const fixes = suggestFixes(typed, typed.length, { lexicon, protect: new Set(), lang: 'en' });
  let shift = 0;
  const changes = fixes.map((f, i) => {
    const at = f.start + shift;
    shift += f.to.length - (f.end - f.start);
    return { id: i + 1, from: f.from, to: f.to, at };
  });
  return { value: applyFixes(typed, fixes), changes };
};

/** One demo's own box and row (Undo and Change back reach nothing but this box). */
export const TypingHelpDemo: React.FC<{
  state?: TypingHelpState;
  presentation?: 'sheet' | 'popover';
  typed?: string;
  label?: string;
  className?: string;
}> = ({ state = 'row', presentation, typed = DEMO_TYPED, label = 'Your idea', className }) => {
  const id = useId();
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const [box, setBox] = useState<DemoBox>(() => (state === 'off' ? { value: typed, changes: [] } : fixedAfterPause(typed)));
  const help = useMemo<Pick<TypingHelp, 'batch' | 'undo' | 'revert'>>(() => {
    const batch: TypingBatch | null = box.changes.length
      ? { id: 1, changes: box.changes, before: { text: typed, start: typed.length, end: typed.length }, after: box.value, single: true }
      : null;
    return {
      batch,
      undo: () => {
        setBox({ value: typed, changes: [] });
        boxRef.current?.focus({ preventScroll: true });
      },
      revert: (changeId: number) => {
        const c = box.changes.find((x) => x.id === changeId);
        if (!c || box.value.slice(c.at, c.at + c.to.length) !== c.to) return;
        const delta = c.from.length - c.to.length;
        const value = box.value.slice(0, c.at) + c.from + box.value.slice(c.at + c.to.length);
        const changes = box.changes.filter((x) => x.id !== changeId).map((o) => (o.at > c.at ? { ...o, at: o.at + delta } : o));
        setBox({ value, changes });
        // The last one changed back: the focus goes to the box, as in the studio.
        if (!changes.length) boxRef.current?.focus({ preventScroll: true });
      }
    };
  }, [box, typed]);
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)} data-typing-help-demo={state}>
      <label htmlFor={`${id}-box`} className="text-[12px] font-medium text-[var(--ds-ink)]">
        {label}
      </label>
      <div className={cn(FIELD_GROUP, 'flex-col items-stretch gap-0 p-0')}>
        <textarea ref={boxRef} id={`${id}-box`} readOnly value={box.value} rows={2} spellCheck={false} className={cn(FIELD_EMBEDDED, 'resize-none px-3 py-2 text-sm text-[var(--ds-ink)]')} />
        <TypingHelpRow help={help} presentation={presentation} defaultOpen={state === 'list'} className="px-3 pb-1.5" />
      </div>
      {state === 'off' ? (
        <p className="m-0 text-[11.5px] text-[var(--ds-muted)]">“Fix my typing” is off in Preferences: every word stays as typed, and nothing is said.</p>
      ) : null}
    </div>
  );
};

/** The Try it box: the real typing help, on the real word list, loaded on first focus from our own origin. */
const TryIt: React.FC = () => {
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState('');
  const help = useTypingHelp({ ref, enabled: true, value });
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-typing-help-try="">
      <label htmlFor={`${id}-try`} className="text-[12px] font-medium text-[var(--ds-ink)]">
        Try it: type a slip like “teh” and pause
      </label>
      <div className={cn(FIELD_GROUP, 'flex-col items-stretch gap-0 p-0')}>
        <textarea
          ref={ref}
          id={`${id}-try`}
          value={value}
          rows={2}
          onChange={(e) => setValue(e.target.value)}
          placeholder="my dragun went to teh park"
          className={cn(FIELD_EMBEDDED, 'resize-none px-3 py-2 text-sm text-[var(--ds-ink)]')}
        />
        <TypingHelpRow help={help} className="px-3 pb-1.5" />
      </div>
    </div>
  );
};

const Caption: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <figcaption className="text-[11px] font-medium text-[var(--ds-muted)]">{children}</figcaption>
);

export function TypingHelpGallery() {
  return (
    <div className="grid gap-4 sm:grid-cols-2" data-slot="typing-help-gallery">
      <figure className="m-0 space-y-1.5">
        <Caption>After a pause · three slips fixed, Undo puts back the exact words</Caption>
        <TypingHelpDemo />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>The list · each change with Change back (a phone’s sheet)</Caption>
        <TypingHelpDemo presentation="sheet" />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>The list · the popover on a tablet or a desktop</Caption>
        <TypingHelpDemo presentation="popover" />
      </figure>
      <figure className="m-0 space-y-1.5" dir="rtl">
        <Caption>Right to left · the row and the list mirror</Caption>
        <TypingHelpDemo presentation="popover" />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>“Fix my typing” off · nothing changes</Caption>
        <TypingHelpDemo state="off" />
      </figure>
      <figure className="m-0 space-y-1.5">
        <Caption>The real thing · on this device, after 900 ms, never the word you are typing</Caption>
        <TryIt />
      </figure>
    </div>
  );
}

export default TypingHelpGallery;
