// New comic's Simple start (KID-4, docs/features/simple-creation.md § Make my comic): one question, one box, the
// drawings tray, three picture starters and one ink button. "Make my comic" is the first tap: New comic makes the
// comic, uploads the ready drawings and opens the studio, where the first message goes out on its own (the composer's
// seed `send`), so the next thing the person sees is the Book card with its one Make it!. Nothing here spends: the
// Book card shows the whole book and its cost before anything is drawn.
//
// Say it (the mic), type it (a 16 px box, so a phone never zooms), or show a drawing (Add my drawings, Take a photo, a
// drop or a paste); the mic is the large one, and typing help fixes small typos after a pause, with Undo (KID-5). A
// picture starter fills the box and keeps the focus there. Ctrl/Cmd+Enter makes the comic. The
// other ways in (Draft it for me, Work step by step, a handmade book, Start blank, the classic editor, a standalone
// image) sit under "More ways to start".
//
// Phone: one column, the button docked above the home indicator, the starters out of the way while the keyboard is up.
// A phone held sideways and a tablet: the box beside the starters. A desktop: one 720 px column.

import React, { useId, useRef } from 'react';
import { ArrowRight, Camera, ChevronDown, FileText, Image as ImageIcon, PenLine, Sparkles, SquarePen } from 'lucide-react';
import { cn } from '../../../lib/utils';
import { FIELD_GROUP, FOCUS_RING, HEADING, INK, MUTED, RADIUS_CONTROL, TEXT_3XL, TRANSITION, WRAP_TEXT, Z } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { DictationButton } from '../../chat/DictationButton';
import { insertSpoken } from '../conversation/insertSpoken';
import { useFormFactor } from '../mobile/useFormFactor';
import { useKeyboardInset } from '../mobile/useKeyboardInset';
import { surfaceOf } from '../voice/studioHint';
import { stopSpeaking } from '../../../services/speech';
import type { PreparedImage } from '../refs/downscale';
import { DrawingTray, imageFilesOf, useDrawingTray, type DrawingTrayDeps } from './DrawingTray';
import { STORY_SEEDS, StorySeeds } from './StorySeeds';
import { useTypingHelp } from '../typing/useTypingHelp';
import { useTypingHelpOn } from '../typing/useTypingHelpOn';
import { TypingHelpRow } from '../typing/TypingHelpRow';

/** The box holds a story, a script or a long idea; the composer turns a very long one into a script file. */
const STORY_LIMIT = 200000;

export const SIMPLE_START_HELP = 'You’ll see your whole book first. Nothing is drawn until you say yes.';

/** What the first message says: the person's words, else what their drawings ask for. */
export const makeText = (idea: string, drawings: number): string => {
  const words = idea.trim();
  if (words) return words;
  if (!drawings) return '';
  return drawings === 1 ? 'Make a comic from my drawing.' : 'Make a comic from my drawings.';
};

/** A starter replaces the box when it holds nothing or only another starter; it follows the person's own words. */
export const withSeed = (idea: string, seed: string): string => {
  const words = idea.trim();
  if (!words || STORY_SEEDS.some((s) => s.text === words)) return seed;
  return `${idea.replace(/\s+$/, '')}\n\n${seed}`;
};

export interface SimpleStartWays {
  onDraft(): void;
  onStart(): void;
  onStartBlank(): void;
  onClassic(): void;
  onHandmade?(): void;
  onImages?(): void;
}

export interface SimpleStartProps {
  idea: string;
  onIdea(value: string): void;
  pending: boolean;
  error: string | null;
  /**
   * Make my comic: the first message's words and the ready drawings, and how many words typing help fixed in the box
   * (KID-5: a count only, the first message's hint.fixed).
   */
  onMake(make: { text: string; drawings: readonly PreparedImage[]; fixed?: number }): void;
  ways: SimpleStartWays;
  /** Tests only: the tray's preparation. */
  trayDeps?: DrawingTrayDeps;
}

/** Keeps html.kb-open in step with the keyboard while the Simple start shows (its own tiny component: no re-render here). */
const KeyboardInsetMount: React.FC = () => {
  useKeyboardInset();
  return null;
};

const WAY = cn(
  'flex min-h-11 w-full items-center gap-3 px-3 py-2 text-start text-[length:var(--ds-text-base)] hover:bg-[var(--ds-hover)] disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  INK,
  RADIUS_CONTROL,
  TRANSITION,
  FOCUS_RING
);

export const SimpleStart: React.FC<SimpleStartProps> = ({ idea, onIdea, pending, error, onMake, ways, trayDeps }) => {
  const id = useId();
  const ff = useFormFactor();
  const surface = surfaceOf(ff);
  const sideBySide = surface === 'tablet' || (surface === 'phone' && ff.orientation === 'landscape');
  const phone = surface === 'phone' && !sideBySide;
  const box = useRef<HTMLTextAreaElement>(null);
  // Typing help (KID-5, voice-dictation.md § Typing help): small typos fixed on the device after a pause, with Undo.
  const typingOn = useTypingHelpOn();
  const typing = useTypingHelp({ ref: box, enabled: typingOn && !pending, value: idea });
  const tray = useDrawingTray(trayDeps);
  const text = makeText(idea, tray.ready.length);
  const canMake = !pending && !tray.busy && Boolean(text);
  const hasWords = Boolean(idea.trim());

  const make = () => {
    if (!canMake) return;
    // Read, not taken: were the start to fail, the same words (and their fixes) go again with the next Make.
    const fixed = typing.peekFixed();
    onMake({ text, drawings: tray.ready, ...(fixed ? { fixed } : {}) });
  };
  const onDictationFinal = (spoken: string, info?: { end?: string }) => {
    const said = (spoken || '').trim();
    if (!said) return;
    // At the cursor (or over the selection), as the studio's box does; the caret lands just after the words.
    const ta = box.current;
    const draft = ta ? ta.value : idea;
    const sel = ta && typeof ta.selectionStart === 'number' ? { start: ta.selectionStart, end: ta.selectionEnd ?? ta.selectionStart } : null;
    const { text: next, caret } = insertSpoken(draft, said, sel);
    onIdea(next.slice(0, STORY_LIMIT));
    requestAnimationFrame(() => {
      const el = box.current;
      if (!el) return;
      // Only a Done tap moves the focus into the box (a pause or the limit never pulls it).
      if (info?.end === 'user') el.focus({ preventScroll: true });
      try {
        el.setSelectionRange(Math.min(caret, STORY_LIMIT), Math.min(caret, STORY_LIMIT));
      } catch {
        /* no selection to set */
      }
    });
  };
  const pickSeed = (seed: string) => {
    onIdea(withSeed(idea, seed).slice(0, STORY_LIMIT));
    box.current?.focus();
  };

  const help = tray.busy ? 'Your drawings are getting ready…' : SIMPLE_START_HELP;

  const writing = (
    <div className="flex min-w-0 flex-col gap-3">
      <div className={cn(FIELD_GROUP, 'flex-col items-stretch gap-0 p-0')} data-simple-start-box="">
        <label className="sr-only" htmlFor={`${id}-story`}>
          Your story
        </label>
        <textarea
          ref={box}
          id={`${id}-story`}
          value={idea}
          maxLength={STORY_LIMIT}
          disabled={pending}
          rows={phone ? 4 : 5}
          placeholder="A dragon who is scared of the dark…"
          aria-describedby={`${id}-help`}
          onChange={(e) => onIdea(e.target.value)}
          onPaste={(e) => {
            const images = imageFilesOf(e.clipboardData);
            if (!images.length) return; // words paste as words
            e.preventDefault();
            tray.add(images);
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (!e.repeat) make();
          }}
          className={cn(
            'block max-h-[45vh] min-h-[7.5rem] w-full resize-y overflow-y-auto bg-transparent px-4 pt-3.5 text-[16px] leading-relaxed outline-none placeholder:text-[var(--ds-muted)] disabled:opacity-60',
            INK,
            RADIUS_CONTROL
          )}
        />
        <TypingHelpRow help={typing} className="px-3" />
        <div className="flex items-center gap-2 px-2 pb-2 pt-1">
          <DictationButton
            // The Simple start is the young and simple voices' door: talking first, on a 56 px mic (KID-5).
            size="large"
            disabled={pending}
            align="start"
            showHeard
            onStart={stopSpeaking}
            onFinal={onDictationFinal}
            onTypeInstead={() => box.current?.focus()}
          />
          <span className={cn('text-[length:var(--ds-text-sm)]', MUTED)}>Say it, or type it</span>
        </div>
      </div>
      <DrawingTray tray={tray} disabled={pending} />
    </div>
  );

  const seeds = (
    <div className={cn('min-w-0', phone && '[html.kb-open_&]:hidden')} data-simple-start-seeds="">
      <p className={cn('mb-2 text-[length:var(--ds-text-sm)] font-medium', INK)}>Or start from a picture</p>
      <StorySeeds onPick={pickSeed} disabled={pending} />
    </div>
  );

  return (
    <section
      aria-labelledby={`${id}-heading`}
      data-simple-start={phone ? 'phone' : sideBySide ? 'side' : 'column'}
      className={cn('mx-auto flex w-full min-w-0 flex-col gap-5 px-4 pb-6 pt-6 medium:px-8 medium:pt-10', sideBySide ? 'max-w-[1080px]' : 'max-w-[720px]')}
    >
      {phone && <KeyboardInsetMount />}
      <header className="min-w-0">
        <h1 id={`${id}-heading`} className={cn(HEADING, TEXT_3XL, WRAP_TEXT, 'm-0')}>
          What’s your story?
        </h1>
        <p className={cn('mt-2 text-[length:var(--ds-text-lg)]', MUTED)}>Say it, type it, or show a drawing.</p>
      </header>
      <form
        className="flex min-w-0 flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          make();
        }}
      >
        {sideBySide ? (
          <div className="grid min-w-0 grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] items-start gap-6">
            {writing}
            {seeds}
          </div>
        ) : (
          <>
            {writing}
            {seeds}
          </>
        )}
        {error && (
          <p role="alert" className={cn('m-0 text-[length:var(--ds-text-base)]', INK)}>
            {error}
          </p>
        )}
        {/* On a phone the button stays in reach, docked at the foot of the page (the workspace pads the home indicator). */}
        <div
          className={cn(
            'flex min-w-0 flex-col items-start gap-1.5',
            phone && cn('sticky bottom-0 -mx-4 border-t border-[var(--ds-hairline-soft)] bg-[var(--ds-canvas)] px-4 pb-3 pt-3', Z.chrome)
          )}
          data-simple-start-dock={phone ? 'docked' : undefined}
        >
          <Button type="submit" size="lg" loading={pending} disabled={!pending && !canMake} aria-describedby={`${id}-help`} className={cn(phone && 'w-full')}>
            {pending ? 'Getting your book ready…' : 'Make my comic'}
            {!pending && <ArrowRight aria-hidden />}
          </Button>
          <p id={`${id}-help`} className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
            {help}
          </p>
        </div>
      </form>
      <details className="group min-w-0" data-simple-start-more="">
        <summary
          className={cn(
            'flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 px-1 text-[length:var(--ds-text-base)] [&::-webkit-details-marker]:hidden',
            INK,
            RADIUS_CONTROL,
            FOCUS_RING
          )}
        >
          More ways to start
          <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="mt-1 grid min-w-0 gap-0.5 medium:grid-cols-2">
          <button type="button" className={WAY} disabled={pending || !hasWords} onClick={ways.onDraft}>
            <Sparkles aria-hidden />
            Draft it for me
          </button>
          <button type="button" className={WAY} disabled={pending || !hasWords} onClick={ways.onStart}>
            <PenLine aria-hidden />
            Work step by step
          </button>
          {ways.onHandmade && (
            <button type="button" className={WAY} disabled={pending} onClick={ways.onHandmade}>
              <Camera aria-hidden />
              From a handmade book
            </button>
          )}
          <button type="button" className={WAY} disabled={pending} onClick={ways.onStartBlank}>
            <FileText aria-hidden />
            Start blank
          </button>
          <button type="button" className={WAY} disabled={pending} onClick={ways.onClassic}>
            <SquarePen aria-hidden />
            Use the classic editor
          </button>
          {ways.onImages && (
            <button type="button" className={WAY} disabled={pending} onClick={ways.onImages}>
              <ImageIcon aria-hidden />
              Create a standalone image
            </button>
          )}
        </div>
      </details>
    </section>
  );
};

export default SimpleStart;
