import React, { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds/Button';
import { IconButton } from '../../../ds/IconButton';
import { toast, type ToastHandle } from '../../../ds/Toast';
import { Icon } from '../../../icons';
import { FADE_IN, RADIUS_CONTROL, STATUS_INK, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WRAP_TEXT } from '../../studioDesign';
import { useWidgetView } from '../kit';
import { CodeText } from './CodeEditor';
import type { CodeLang } from './codeTokens';
import { lineDiff, loadExercise, saveExercise, type CheckResult, type ErrorWords, type ExerciseMemory } from './exercise';
import { RichLine, WordButton } from './parts';

// What the code and the SQL exercise share: the code being written (kept between visits), the row under the editor,
// the checks, the hints one at a time, and a solution beside one's own code once there was a try.

export interface Exercise {
  code: string;
  edit: (next: string) => void;
  /** Keeps what is written, for the next visit. */
  keep: () => void;
  tries: number;
  solvedOn: number | undefined;
  /** Counts a try. */
  tried: (code: string, solved: boolean) => void;
  reset: () => void;
  undo: () => void;
  canReset: boolean;
  canUndo: boolean;
}

export const useExercise = (id: string, starter: string): Exercise => {
  const [memory, setMemory] = useWidgetView<ExerciseMemory>('exercise', useMemo(() => loadExercise(id), [id]));
  const [code, setCode] = useWidgetView<string>('code', memory.code ?? starter);
  // Reset is one press away from the person's own code, so it is never silent: the starter comes back with an Undo, in
  // a toast and in the Reset button itself, which keeps a keyboard's focus. Either Undo lasts only until the next edit,
  // so it can never throw away what was typed after the reset.
  const [undoCode, setUndoCode] = useState<string | null>(null);
  const resetToast = useRef<ToastHandle | null>(null);
  const endUndo = () => {
    setUndoCode(null);
    resetToast.current?.dismiss();
    resetToast.current = null;
  };
  useEffect(() => () => resetToast.current?.dismiss(), []);
  const save = (next: ExerciseMemory) => {
    setMemory(next);
    saveExercise(id, next);
  };
  const restore = (before: string) => {
    setCode((cur) => (cur === starter ? before : cur));
    endUndo();
  };
  return {
    code,
    edit: (next) => {
      setCode(next);
      if (undoCode !== null) endUndo();
    },
    keep: () => {
      if (code !== (memory.code ?? starter)) save({ ...memory, code: code === starter ? undefined : code, at: Date.now() });
    },
    tries: memory.tries,
    solvedOn: memory.solvedOn,
    tried: (at, solved) => {
      const tries = memory.tries + (memory.solvedOn ? 0 : 1);
      save({ code: at === starter ? undefined : at, tries, solvedOn: memory.solvedOn ?? (solved ? tries : undefined), at: Date.now() });
    },
    reset: () => {
      if (code === starter) return;
      const before = code;
      setCode(starter);
      setUndoCode(before);
      resetToast.current = toast({ title: 'Code reset to the starter', tone: 'active', action: { label: 'Undo', onClick: () => restore(before) } });
    },
    undo: () => undoCode !== null && restore(undoCode),
    canReset: code !== starter,
    canUndo: undoCode !== null
  };
};

/** Run, the key for it, and what one does with the code itself. */
export const EditorBar: React.FC<{ exercise: Exercise; onRun?: () => void; running: boolean; note?: string | null; children?: React.ReactNode }> = ({ exercise, onRun, running, note, children }) => {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(exercise.code);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // No clipboard here.
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {onRun ? (
        <Button size="sm" onClick={onRun} disabled={running || !exercise.code.trim()}>
          <Icon name={running ? 'loading' : 'play'} size={16} motion={running ? 'working' : 'hover'} /> Run
        </Button>
      ) : null}
      {note ? <span className={cn('min-w-0', WIDGET_CAPTION)}>{note}</span> : onRun ? <span className={cn('coarse:hidden', WIDGET_CAPTION)} data-run-shortcut="">⌘/Ctrl + Enter</span> : null}
      {children}
      <span className="ms-auto flex items-center gap-1">
        <IconButton label={copied ? 'Copied' : 'Copy code'} size="sm" onClick={() => void copy()} className="text-[var(--ds-muted)]">
          <Icon name={copied ? 'check' : 'copy'} size={18} className={copied ? STATUS_INK.healthy : undefined} />
        </IconButton>
        <IconButton label={exercise.canUndo ? 'Undo reset' : 'Reset to starter code'} size="sm" onClick={exercise.canUndo ? exercise.undo : exercise.reset} disabled={!exercise.canUndo && !exercise.canReset} className="text-[var(--ds-muted)]">
          <Icon name={exercise.canUndo ? 'undo' : 'refresh'} size={18} />
        </IconButton>
      </span>
    </div>
  );
};

/** What should hold, in words. A mark each once it was tried, and what it was instead when it does not hold. */
export const Checks: React.FC<{ tests: ReadonlyArray<{ say: string }>; results: readonly CheckResult[] | null }> = ({ tests, results }) => (
  <ul className="m-0 grid list-none gap-1.5 p-0">
    {tests.map((t, i) => {
      const r = results?.[i];
      return (
        <li key={i} className={cn('flex items-start gap-2', WIDGET_BODY)}>
          {r ? <Icon name={r.ok ? 'success' : 'wrong'} size={18} className={cn('mt-px ds-pop', r.ok ? STATUS_INK.healthy : STATUS_INK.error)} style={{ animationDelay: `${i * 60}ms` }} /> : <span aria-hidden="true" className="m-[2px] mt-[3px] size-3.5 shrink-0 rounded-full border border-[var(--ds-hairline)]" />}
          <span className="min-w-0">
            <span className="sr-only">{r ? (r.ok ? 'Holds: ' : 'Does not hold: ') : 'Not checked yet: '}</span>
            <RichLine>{t.say}</RichLine>
            {r && !r.ok && r.why ? <span className={cn('block', WIDGET_LABEL)}>{r.why}</span> : null}
          </span>
        </li>
      );
    })}
  </ul>
);

export const ErrorNote: React.FC<{ error: ErrorWords }> = ({ error }) => (
  <div role="status" className={cn('flex items-start gap-2', FADE_IN)}>
    <Icon name="error" size={20} className={STATUS_INK.error} />
    <div className="min-w-0">
      {error.means ? <p className={cn('m-0', WIDGET_BODY)}>{error.line ? <span className="font-semibold">Line {error.line}. </span> : null}{error.means}</p> : null}
      <p className={cn('m-0', WRAP_TEXT, error.means ? WIDGET_CAPTION : WIDGET_BODY, 'font-mono')}>{!error.means && error.line ? `Line ${error.line}: ` : ''}{error.text}</p>
    </div>
  </div>
);

/** One hint at a time, the gentlest first; the solution only after a try, line by line beside one's own. */
export const HintsAndSolution: React.FC<{ hints?: readonly string[]; solution?: string; mine: string; lang: CodeLang; tries: number; children?: React.ReactNode }> = ({ hints = [], solution, mine, lang, tries, children }) => {
  const [shown, setShown] = useWidgetView<number>('hints', 0);
  const [open, setOpen] = useWidgetView<boolean>('solution', false);
  const diff = useMemo(() => (open && solution ? lineDiff(mine, solution) : []), [open, solution, mine]);
  const n = Math.min(shown, hints.length);
  return (
    <>
      {n ? (
        <ol className="m-0 grid list-none gap-1 p-0">
          {hints.slice(0, n).map((h, i) => (
            <li key={i} className={cn('flex items-start gap-2', FADE_IN, WIDGET_BODY)}>
              <Icon name="idea" size={18} className="mt-px text-[var(--ds-muted)]" />
              <span className="min-w-0"><RichLine>{h}</RichLine></span>
            </li>
          ))}
        </ol>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        {n < hints.length ? <WordButton icon="idea" onClick={() => setShown(n + 1)}>{n ? `Another hint, ${n + 1} of ${hints.length}` : 'Give me a hint'}</WordButton> : null}
        {solution && tries > 0 ? <WordButton icon="code" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide the solution' : 'Compare with a solution'}</WordButton> : null}
        {children}
      </div>
      {open && solution && tries > 0 ? (
        <div className={FADE_IN}>
          <p className={cn('m-0 mb-1.5', WIDGET_LABEL)}>{diff.some((d) => d.from !== 'both') ? 'One way to do it. Marked lines differ: minus is yours, plus is the solution.' : 'Yours is the same, line for line.'}</p>
          <div dir="ltr" className={cn('overflow-x-auto bg-[var(--ds-well)] py-2', RADIUS_CONTROL)}>
            <div className="w-max min-w-full font-mono text-[length:var(--ds-text-base)] leading-6">
              {diff.map((d, i) => (
                <div key={i} className={cn('flex whitespace-pre px-3', d.from === 'solution' && 'bg-[var(--ds-hover)]', d.from === 'yours' && 'text-[var(--ds-muted)]')}>
                  <span className={cn('w-5 shrink-0 select-none font-semibold', d.from === 'solution' ? STATUS_INK.healthy : STATUS_INK.error)}>
                    <span aria-hidden="true">{d.from === 'solution' ? '+' : d.from === 'yours' ? '−' : ''}</span>
                    <span className="sr-only">{d.from === 'solution' ? 'solution: ' : d.from === 'yours' ? 'yours: ' : ''}</span>
                  </span>
                  <span>{d.text ? d.from === 'yours' ? d.text : <CodeText code={d.text} lang={lang} /> : ' '}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
};
