// QA scene `typing-help` (KID-5; the scene contract is in qa/app/index.tsx): typing help right after a pause
// (docs/features/voice-dictation.md § Typing help). A box whose three slips were just fixed on the device, with the
// quiet "Fixed 3 words · Undo" row under it, both 44 px under a coarse pointer and in the Tab order.
//
//   ?surface=app&scene=typing-help                  row: the box after the pause, the row under it
//                                &state=list        the list of changes open, each with Change back
//                                &state=off         "Fix my typing" turned off: every word as typed, no row
//                                &as=sheet          the list as the phone's bottom sheet, at any width
//                                &as=popover        the list as the tablet and desktop popover
//                                &dir=rtl           the page mirrors (the row, the list and its arrows)
//
// With no `as`, the screen decides, as in the studio (a sheet on a phone, a popover elsewhere). Deterministic: the real
// rules run once on an invented sentence with a tiny synthetic word list; no timer, nothing reaches the network (the
// shipped word list is never loaded here) and nothing spends. Undo and every Change back are recorded in
// window.__qaOps.

import React, { useMemo } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE } from '../../../components/chat/studioDesign';
import { TYPING_HELP_STATES, TypingHelpDemo, type TypingHelpState } from '../../../components/comicstudio/typing/TypingHelpGallery';
import { recordQaOp } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

export const TYPING_HELP_PRESENTATIONS = ['sheet', 'popover'] as const;
export type TypingHelpPresentation = (typeof TYPING_HELP_PRESENTATIONS)[number];

const param = <T extends string>(name: string, allowed: readonly T[]): T | undefined => {
  if (typeof window === 'undefined') return undefined;
  const v = new URLSearchParams(window.location.search).get(name);
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : undefined;
};

const LINES: Record<TypingHelpState, string> = {
  row: 'Three slips fixed after a pause. Undo puts back the exact words.',
  list: 'The list of changes, each with Change back.',
  off: '“Fix my typing” is off: nothing changes.'
};

function TypingHelpScene() {
  const state = useMemo(() => param('state', TYPING_HELP_STATES) ?? 'row', []);
  const as = useMemo(() => param('as', TYPING_HELP_PRESENTATIONS), []);
  const dir = useMemo(() => param('dir', ['ltr', 'rtl'] as const) ?? 'ltr', []);
  return (
    <main dir={dir} aria-labelledby="typing-help-title" className={cn('flex min-h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <header className="mx-auto flex w-full min-w-0 max-w-xl shrink-0 flex-col gap-2 px-4 pb-2 pt-4 sm:px-6">
        <p className={cn('m-0', OVERLINE)}>Say it or type it</p>
        <h1 id="typing-help-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
          Typing help
        </h1>
        <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>{LINES[state]}</p>
      </header>
      {/* Undo and Change back are recorded (click capture: the demo's own box still changes as in the studio). */}
      <div
        className="mx-auto w-full min-w-0 max-w-xl px-4 pb-[min(70vh,480px)] pt-2 sm:px-6"
        onClickCapture={(e) => {
          const name = (e.target as HTMLElement).closest('button')?.getAttribute('aria-label') ?? '';
          if (/^Undo/.test(name)) recordQaOp('client', { action: 'typing_undo' });
          else if (/^Change back/.test(name)) recordQaOp('client', { action: 'typing_change_back' });
        }}
      >
        <TypingHelpDemo state={state} presentation={as} label="What happens in your story?" />
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'typing-help', title: 'Say it or type it: typing help after a pause (Fixed 3 words · Undo, the list, off)', Scene: TypingHelpScene };
export default scene;
