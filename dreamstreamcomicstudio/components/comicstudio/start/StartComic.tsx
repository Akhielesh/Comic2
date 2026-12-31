// New comic (docs/features/simple-creation.md § Make my comic): the one way to start a comic, the same on every host and
// for everyone. One large story box (an idea, a whole script, a few drawings), four chips that fill in from the words
// (Format, Length, Feel, Look; StartChips.tsx), and one ink button. "Make my comic" is the only tap: the comic is made,
// the ready drawings go along, the studio opens and the first message goes out on its own, once. Nothing here spends.
// The Book card in the studio shows the whole book and its cost before anything is drawn.
//
// The idea is one text everywhere (the saved draft, the Library's and Chat's hand-offs, the first message): the person's
// words, then the lines the chips stand for. The box shows the words, the chips show the lines (shared/comic/startLines.ts).
//
// Say it (the mic), type it (a 16 px box, so a phone never zooms), paste it, drop a text file, or show a drawing (Add my
// drawings, Take a photo, a drop or a paste); typing help fixes small typos after a pause, with Undo. A story seed fills
// the box and keeps the focus there. Ctrl/Cmd+Enter makes the comic. A start that fails keeps every word and offers Try
// again. Blank pages, a handmade book, the classic editor and a single image sit under "Other ways".
//
// Phone: one column, the button docked above the home indicator, the seeds out of the way while the keyboard is up. A
// phone held sideways: the box beside the seeds.

import React, { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Camera, ChevronDown, FileText, Image as ImageIcon, SquarePen } from 'lucide-react';
import { joinIdea, splitIdea, type StartLines, type StartUsual } from '../../../shared/comic/startLines';
import { DOC_LIMITS } from '../../../shared/comic/limits';
import { cn } from '../../../lib/utils';
import { stopSpeaking } from '../../../services/speech';
import { DictationButton } from '../../chat/DictationButton';
import { HEADING, INK, MUTED, RADIUS_PANEL, SHADOW_SOFT, STATUS_INK, STATUS_SURFACE, TEXT_3XL, WRAP_TEXT, Z } from '../../chat/studioDesign';
import { Button } from '../../ds/Button';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../ds/Menu';
import { insertSpoken } from '../conversation/insertSpoken';
import { PROJECT_NAME_MAX } from '../home/homeModel';
import { useFormFactor } from '../mobile/useFormFactor';
import { useKeyboardInset } from '../mobile/useKeyboardInset';
import type { PreparedImage } from '../refs/downscale';
import { TypingHelpRow } from '../typing/TypingHelpRow';
import { useTypingHelp } from '../typing/useTypingHelp';
import { useTypingHelpOn } from '../typing/useTypingHelpOn';
import { surfaceOf } from '../voice/studioHint';
import { DrawingTray, imageFilesOf, useDrawingTray, type DrawingTrayDeps } from './DrawingTray';
import { StartChips, linesToSend } from './StartChips';
import { START_SEEDS, StorySeeds } from './StorySeeds';

/** The box holds a story, a script or a long idea; the first message carries a very long one as a script file. */
const STORY_LIMIT = 200000;

export const START_HELP = 'You’ll see your whole book and what it costs first. Nothing is drawn until you say yes.';
const DRAWINGS_BUSY = 'Your drawings are getting ready…';

/** What the first message says: the person's words, else what their drawings ask for. */
export const makeText = (words: string, drawings: number): string => {
  const said = words.trim();
  if (said) return said;
  if (!drawings) return '';
  return drawings === 1 ? 'Make a comic from my drawing.' : 'Make a comic from my drawings.';
};

/** A seed replaces the box when it holds nothing or only another seed; it follows the person's own words. */
export const withSeed = (words: string, seed: string): string => {
  const said = words.trim();
  if (!said || START_SEEDS.some((s) => s.text === said)) return seed;
  return `${words.replace(/\s+$/, '')}\n\n${seed}`;
};

/** The story box: one field with its tools inside, showing focus the way the studio's own message box does. */
const BOX =
  'flex min-w-0 flex-col border border-[var(--ds-control-border)] bg-[var(--ds-surface)] transition-[border-color,box-shadow] duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)] motion-reduce:transition-none focus-within:border-[var(--ds-focus)] focus-within:shadow-[shadow:var(--ds-shadow-panel)]';

/** A script file the box can take as words. */
const TEXT_FILE = /\.(txt|md|markdown|fountain)$/i;
const textFileOf = (data: DataTransfer | null): File | undefined => Array.from(data?.files ?? []).find((f) => f.type.startsWith('text/plain') || TEXT_FILE.test(f.name));

export interface StartWays {
  onBlank(): void;
  onHandmade(): void;
  onClassic(): void;
  onImages?(): void;
}

export interface StartMake {
  /** The first message: the words, and the lines the chips stand for. */
  text: string;
  drawings: readonly PreparedImage[];
  /** How many words typing help fixed in the box (a count only, the first message's hint.fixed). */
  fixed?: number;
}

export interface StartComicProps {
  /** The whole idea: the words and the chips' lines (comicIdeaDraft.ts keeps it). */
  idea: string;
  onIdea(idea: string): void;
  name: string;
  onName(name: string): void;
  onMake(make: StartMake): void;
  ways: StartWays;
  pending: boolean;
  /** A start that did not go through: what happened, and how to go again (absent: Make my comic, from the box as it is now). */
  error?: { text: string; onRetry?(): void } | null;
  young?: boolean;
  maxPages?: number;
  usual?: StartUsual;
  /** A quiet line under the chips (what the person saved for their next comics). */
  note?: React.ReactNode;
  /** Tests and the gallery only: the tray's preparation. */
  trayDeps?: DrawingTrayDeps;
}

/** Keeps html.kb-open in step with the keyboard while New comic shows (its own tiny component: no re-render here). */
const KeyboardInsetMount: React.FC = () => {
  useKeyboardInset();
  return null;
};

/**
 * The idea as the box and the chips hold it. What the person typed stays exactly as typed (a "Format:" they write is not
 * swallowed under their fingers); an idea from anywhere else (the saved draft, a Library pick) is split into words and
 * lines when it arrives.
 */
function useIdeaParts(idea: string, onIdea: (idea: string) => void) {
  const [held, setHeld] = useState((): { words: string; lines: StartLines; idea: string; lengthKnown?: string } => ({ ...splitIdea(idea), idea }));
  let now = held;
  if (idea !== held.idea) {
    now = { ...splitIdea(idea), idea };
    setHeld(now);
  }
  const set = (words: string, lines: StartLines, lengthKnown = now.lengthKnown) => {
    const next = joinIdea(words, lines);
    setHeld({ words, lines, idea: next, lengthKnown });
    if (next !== idea) onIdea(next);
  };
  return {
    words: now.words,
    lines: now.lines,
    /** The count the words asked for when the length was last picked here (startLines.ts lengthAsks). */
    lengthKnown: now.lengthKnown,
    setWords: (words: string) => set(words, now.lines),
    setLines: (lines: StartLines, lengthKnown?: string) => set(now.words, lines, lengthKnown)
  };
}

export const StartComic: React.FC<StartComicProps> = ({ idea, onIdea, name, onName, onMake, ways, pending, error, young, maxPages = DOC_LIMITS.pages, usual, note, trayDeps }) => {
  const id = useId();
  const ff = useFormFactor();
  const surface = surfaceOf(ff);
  const sideways = surface === 'phone' && ff.orientation === 'landscape';
  const phone = surface === 'phone' && !sideways;
  const box = useRef<HTMLTextAreaElement>(null);
  const { words, lines, lengthKnown, setWords, setLines } = useIdeaParts(idea, onIdea);
  const typingOn = useTypingHelpOn();
  const typing = useTypingHelp({ ref: box, enabled: typingOn && !pending, value: words });
  const tray = useDrawingTray(trayDeps);
  const [over, setOver] = useState(false);
  const said = makeText(words, tray.ready.length);
  const canMake = !pending && !tray.busy && Boolean(said);

  // With a mouse the box is ready to type in; a touch screen keeps its keyboard down until it is asked for.
  const ready = useRef(!ff.coarse);
  useEffect(() => {
    if (ready.current && (!document.activeElement || document.activeElement === document.body)) box.current?.focus({ preventScroll: true });
  }, []);

  const make = () => {
    if (!canMake) return;
    // Read, not taken: were the start to fail, the same words (and their fixes) go again with the next Make.
    const fixed = typing.peekFixed();
    const sent = linesToSend(words, lines, { usual, young, maxPages, drawings: tray.ready.length, lengthKnown });
    onMake({ text: joinIdea(said, sent), drawings: tray.ready, ...(fixed ? { fixed } : {}) });
  };
  const write = (text: string) => setWords(text.slice(0, STORY_LIMIT));
  const onDictationFinal = (spoken: string, info?: { end?: string }) => {
    const heard = (spoken || '').trim();
    if (!heard) return;
    // At the cursor (or over the selection), as the studio's box does; the caret lands just after the words.
    const ta = box.current;
    const sel = ta && typeof ta.selectionStart === 'number' ? { start: ta.selectionStart, end: ta.selectionEnd ?? ta.selectionStart } : null;
    const { text, caret } = insertSpoken(ta ? ta.value : words, heard, sel);
    write(text);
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
    write(withSeed(words, seed));
    box.current?.focus();
  };
  const onDrop = (e: React.DragEvent) => {
    setOver(false);
    // The tray inside took it already.
    if (pending || e.defaultPrevented) return;
    const images = imageFilesOf(e.dataTransfer);
    const script = images.length ? undefined : textFileOf(e.dataTransfer);
    if (!images.length && !script) return;
    e.preventDefault();
    if (images.length) tray.add(images);
    else
      void script!.text().then(
        (text) => {
          const before = box.current?.value ?? words;
          write(before.trim() ? `${before.trimEnd()}\n\n${text}` : text);
        },
        () => undefined
      );
  };

  const writing = (
    <div
      className={cn(BOX, RADIUS_PANEL, SHADOW_SOFT, over && 'border-[var(--ds-focus)] bg-[var(--ds-hover)]')}
      data-start-box=""
      data-drop={over ? 'over' : undefined}
      onDragOver={(e) => {
        if (pending || !Array.from(e.dataTransfer?.types ?? []).includes('Files')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={onDrop}
    >
      <label className="sr-only" htmlFor={`${id}-name`}>
        Comic name
      </label>
      <input
        id={`${id}-name`}
        value={name}
        maxLength={PROJECT_NAME_MAX}
        disabled={pending}
        placeholder="Title, if you have one"
        autoComplete="off"
        onChange={(e) => onName(e.target.value)}
        onKeyDown={(e) => {
          // Enter goes on to the story, as in a notes app; it never makes the comic.
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (e.metaKey || e.ctrlKey) make();
          else box.current?.focus();
        }}
        className={cn(
          'min-h-12 w-full min-w-0 border-0 border-b border-[var(--ds-hairline-soft)] bg-transparent px-4 text-[16px] font-medium outline-none placeholder:font-normal placeholder:text-[var(--ds-muted)] disabled:opacity-60',
          INK
        )}
      />
      <label className="sr-only" htmlFor={`${id}-story`}>
        Your story
      </label>
      <textarea
        ref={box}
        id={`${id}-story`}
        value={words}
        maxLength={STORY_LIMIT}
        disabled={pending}
        rows={phone ? 5 : sideways ? 4 : 7}
        placeholder="A lighthouse keeper gets a letter from a ship that vanished years ago…"
        aria-describedby={`${id}-help`}
        onChange={(e) => setWords(e.target.value)}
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
          'block max-h-[50vh] w-full resize-none overflow-y-auto [field-sizing:content] border-0 bg-transparent px-4 pt-4 text-[16px] leading-relaxed outline-none placeholder:text-[var(--ds-muted)] disabled:opacity-60',
          phone || sideways ? 'min-h-[7.5rem]' : 'min-h-[11rem]',
          INK
        )}
      />
      <TypingHelpRow help={typing} className="px-4" />
      <DrawingTray
        tray={tray}
        disabled={pending}
        compact={phone}
        className="px-3 pb-3 pt-2"
        trailing={
          <DictationButton
            // Talking first for a young creator: the large mic.
            size={young ? 'large' : 'default'}
            disabled={pending}
            align="end"
            showHeard
            onStart={stopSpeaking}
            onFinal={onDictationFinal}
            onTypeInstead={() => box.current?.focus()}
          />
        }
      />
    </div>
  );

  const seeds = (
    <div className={cn('min-w-0 [container-type:inline-size]', phone && '[html.kb-open_&]:hidden')} data-start-seeds="">
      <p className={cn('mb-2 text-[length:var(--ds-text-sm)] font-medium', INK)}>Or start from one of these</p>
      <StorySeeds seeds={START_SEEDS} onPick={pickSeed} disabled={pending} label="Story ideas" />
    </div>
  );

  const chips = (
    <div className="flex min-w-0 flex-col gap-2">
      <StartChips
        words={words}
        lines={lines}
        onLines={setLines}
        lengthKnown={lengthKnown}
        usual={usual}
        drawings={{ count: tray.ready.length, previewUrl: tray.drawings.find((d) => d.state === 'ready')?.previewUrl }}
        young={young}
        maxPages={maxPages}
        disabled={pending}
      />
      {note}
    </div>
  );

  return (
    <section
      aria-labelledby={`${id}-heading`}
      data-start-comic={phone ? 'phone' : sideways ? 'side' : 'column'}
      className={cn('mx-auto flex w-full min-w-0 flex-col gap-5 px-4 pb-6 pt-6 medium:px-8 medium:pt-10', sideways ? 'max-w-[1080px]' : 'max-w-[920px]')}
    >
      {phone && <KeyboardInsetMount />}
      <header className="min-w-0">
        <h1 id={`${id}-heading`} className={cn(HEADING, TEXT_3XL, WRAP_TEXT, 'm-0')}>
          What’s your story?
        </h1>
        <p className={cn('m-0 mt-2 text-[length:var(--ds-text-lg)]', MUTED)}>Write an idea, paste a whole script, or show a drawing.</p>
      </header>
      <form
        className="flex min-w-0 flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          make();
        }}
      >
        {sideways ? (
          <div className="grid min-w-0 grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] items-start gap-6">
            <div className="flex min-w-0 flex-col gap-4">
              {writing}
              {chips}
            </div>
            {seeds}
          </div>
        ) : (
          <>
            {writing}
            {chips}
            {phone && seeds}
          </>
        )}
        {/* On a phone the button stays in reach, docked at the foot of the page (the workspace pads the home indicator). */}
        <div
          className={cn(
            'flex min-w-0 flex-col gap-2',
            phone && cn('sticky bottom-0 -mx-4 border-t border-[var(--ds-hairline-soft)] bg-[var(--ds-canvas)] px-4 pb-3 pt-3', Z.chrome)
          )}
          data-start-dock={phone ? 'docked' : undefined}
        >
          {error && !pending && (
            <div
              role="alert"
              className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 border px-4 py-3 text-[length:var(--ds-text-base)] leading-6', STATUS_SURFACE.error, RADIUS_PANEL)}
            >
              <AlertTriangle aria-hidden className={cn('size-4 shrink-0', STATUS_INK.error)} />
              <p className={cn('m-0 flex-1 basis-60', INK, WRAP_TEXT)}>
                {error.text} {Boolean(said) && 'Your words are still here.'}
              </p>
              <Button type="button" variant="outline" size="sm" disabled={!error.onRetry && !canMake} onClick={error.onRetry ?? make}>
                Try again
              </Button>
            </div>
          )}
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Button type="submit" size="lg" loading={pending} disabled={!pending && !canMake} aria-describedby={`${id}-help`} className={cn(phone && 'flex-1')}>
              {pending ? 'Getting your book ready…' : 'Make my comic'}
              {!pending && <ArrowRight aria-hidden />}
            </Button>
            <OtherWays ways={ways} disabled={pending} />
          </div>
          <p id={`${id}-help`} className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
            {tray.busy ? DRAWINGS_BUSY : START_HELP}
          </p>
        </div>
      </form>
      {!sideways && !phone && seeds}
    </section>
  );
};

/** The quiet other starts. Each makes its comic at once; the words in the box stay for next time. */
const OtherWays: React.FC<{ ways: StartWays; disabled: boolean }> = ({ ways, disabled }) => {
  const rows: { label: string; line: string; icon: React.ReactNode; go(): void }[] = [
    { label: 'Blank pages', line: 'An empty comic to fill yourself', icon: <FileText aria-hidden />, go: ways.onBlank },
    { label: 'From my drawings', line: 'Photos of a book made by hand', icon: <Camera aria-hidden />, go: ways.onHandmade },
    { label: 'Classic editor', line: 'Script, style and pages, step by step', icon: <SquarePen aria-hidden />, go: ways.onClassic },
    ...(ways.onImages ? [{ label: 'A single image', line: 'One picture, no story', icon: <ImageIcon aria-hidden />, go: ways.onImages }] : [])
  ];
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button type="button" variant="ghost" size="lg" disabled={disabled} className="has-[>svg]:px-3">
          Other ways
          <ChevronDown aria-hidden />
        </Button>
      </MenuTrigger>
      <MenuContent align="start" className="w-72">
        {rows.map((row) => (
          <MenuItem key={row.label} onSelect={row.go} textValue={row.label}>
            {row.icon}
            <span className="flex min-w-0 flex-col">
              <span>{row.label}</span>
              <span className={cn('text-[length:var(--ds-text-sm)] leading-5', MUTED)}>{row.line}</span>
            </span>
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
};

export default StartComic;
