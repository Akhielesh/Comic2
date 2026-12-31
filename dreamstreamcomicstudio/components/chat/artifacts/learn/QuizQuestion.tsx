import React, { useRef, useState } from 'react';
import type { QuizChoice, QuizQuestion as Question } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { IconButton } from '../../../ds/IconButton';
import { Input } from '../../../ds/Input';
import { Icon } from '../../../icons';
import { FOCUS_RING, RADIUS_CONTROL, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_LABEL, WIDGET_LEAD } from '../../studioDesign';
import { QuietLink } from '../MarketParts';
import { RichLine, Verdict, WordButton } from './parts';
import { answerWords, isOnePress, isTyped, mixed, pairOf, rightWords } from './quizLogic';

// One question: its words, the way to answer it, and after it is marked why the answer is right.

const letter = (i: number) => String.fromCharCode(65 + (i % 26));
const HOW: Partial<Record<Question['type'], string>> = { multi: 'More than one is right.', order: 'Put these in order.', match: 'Pick the partner of each one.' };

type ChoiceState = 'idle' | 'picked' | 'right' | 'wrong' | 'missed' | 'rest';
const GROUND: Record<ChoiceState, string> = {
  idle: 'border-[var(--ds-hairline)] can-hover:hover:border-[color:color-mix(in_srgb,var(--ds-ink)_30%,transparent)] can-hover:hover:bg-[var(--ds-hover)]',
  picked: 'border-[var(--ds-ink)]',
  right: 'border-transparent bg-[color:color-mix(in_srgb,var(--ds-success)_12%,transparent)]',
  missed: 'border-transparent bg-[color:color-mix(in_srgb,var(--ds-success)_12%,transparent)]',
  wrong: 'border-transparent bg-[var(--ds-status-error-tint)]',
  rest: 'border-transparent bg-transparent text-[var(--ds-muted)]'
};

const Choice: React.FC<{ choice: QuizChoice; mark: string; many: boolean; state: ChoiceState; marked: boolean; onPick: () => void }> = ({ choice, mark, many, state, marked, onPick }) => {
  const icon = state === 'right' || state === 'missed' ? 'check' : state === 'wrong' ? 'close' : null;
  const said = state === 'right' ? 'your answer, right' : state === 'missed' ? 'the right answer' : state === 'wrong' ? 'your answer, not right' : '';
  return (
    <button
      type="button"
      role={many ? 'checkbox' : undefined}
      aria-checked={many ? state !== 'idle' && state !== 'rest' && state !== 'missed' : undefined}
      aria-pressed={many ? undefined : state === 'picked' || state === 'right' || state === 'wrong'}
      aria-disabled={marked || undefined}
      onClick={marked ? undefined : onPick}
      className={cn('flex min-h-10 w-full min-w-0 items-start gap-2.5 border px-3 py-2 text-left coarse:min-h-11', RADIUS_CONTROL, TRANSITION, FOCUS_RING, marked && 'cursor-default', !marked && 'motion-safe:active:scale-[0.99]', GROUND[state])}
    >
      <span
        aria-hidden="true"
        className={cn(
          'mt-px flex size-[1.125rem] shrink-0 items-center justify-center text-xs font-semibold leading-none',
          many && !marked && 'rounded-[var(--ds-radius-sm)] border',
          many && !marked && (state === 'picked' ? 'border-[var(--ds-ink)] bg-[var(--ds-ink)] text-[var(--ds-canvas)]' : 'border-[var(--ds-control-border)]'),
          state === 'right' || state === 'missed' ? STATUS_INK.healthy : state === 'wrong' ? STATUS_INK.error : !(many && state === 'picked') && 'text-[var(--ds-muted)]'
        )}
      >
        {icon ? <Icon name={icon} size={18} className={state === 'rest' ? undefined : 'ds-pop'} /> : many ? state === 'picked' ? <Icon name="check" size={14} strokeWidth={2.5} /> : null : mark}
      </span>
      <span className={cn('min-w-0 flex-1', WIDGET_BODY)}>
        <span className={state === 'rest' ? 'text-[var(--ds-muted)]' : undefined}><RichLine>{choice.text}</RichLine></span>
        {said ? <span className="sr-only">, {said}</span> : null}
      </span>
    </button>
  );
};

/** Things to put in order: drag one by its handle, use the arrows, or the arrow keys on the handle. */
const OrderList: React.FC<{ q: Question; order: string[]; marked: boolean; onChange: (order: string[]) => void }> = ({ q, order, marked, onChange }) => {
  const list = useRef<HTMLOListElement>(null);
  const [held, setHeld] = useState<string | null>(null);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= order.length || from === to) return;
    const next = [...order];
    next.splice(to, 0, ...next.splice(from, 1));
    onChange(next);
  };
  const over = (y: number): number => {
    const rows = [...(list.current?.children ?? [])].map((el) => el.getBoundingClientRect());
    const at = rows.findIndex((r) => y < r.bottom);
    return at < 0 ? rows.length - 1 : at;
  };
  return (
    <ol ref={list} className="m-0 grid list-none gap-1.5 p-0">
      {order.map((id, i) => {
        const text = q.choices?.find((c) => c.id === id)?.text ?? id;
        const ok = marked && q.correct[i] === id;
        return (
          <li key={id} className={cn('flex min-h-10 items-center gap-2 border px-2 py-1', RADIUS_CONTROL, TRANSITION, marked ? (ok ? GROUND.right : GROUND.wrong) : held === id ? GROUND.picked : 'border-[var(--ds-hairline)]')}>
            {marked ? (
              <Icon name={ok ? 'check' : 'close'} size={18} className={ok ? STATUS_INK.healthy : STATUS_INK.error} />
            ) : (
              <button
                type="button"
                aria-label={`Move ${text}, now ${i + 1} of ${order.length}`}
                className={cn('flex size-7 shrink-0 cursor-grab touch-none items-center justify-center text-[var(--ds-muted)] active:cursor-grabbing coarse:size-11', RADIUS_CONTROL, FOCUS_RING)}
                onKeyDown={(e) => {
                  const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
                  if (!step) return;
                  e.preventDefault();
                  move(i, i + step);
                }}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture?.(e.pointerId);
                  setHeld(id);
                }}
                onPointerMove={(e) => held === id && move(i, over(e.clientY))}
                onPointerUp={() => setHeld(null)}
                onPointerCancel={() => setHeld(null)}
              >
                <Icon name="drag" size={16} />
              </button>
            )}
            <span className={cn('min-w-0 flex-1', WIDGET_BODY)}><RichLine>{text}</RichLine></span>
            {marked ? null : (
              <span className="flex shrink-0">
                <IconButton label={`Move ${text} up`} size="sm" disabled={i === 0} onClick={() => move(i, i - 1)}><Icon name="arrow-up" size={16} /></IconButton>
                <IconButton label={`Move ${text} down`} size="sm" disabled={i === order.length - 1} onClick={() => move(i, i + 1)}><Icon name="arrow-down" size={16} /></IconButton>
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
};

/** Pairs: each row waits for a partner, and a press on a partner fills the row that is marked and goes on to the next. */
const MatchList: React.FC<{ q: Question; pairs: string[]; marked: boolean; onChange: (pairs: string[]) => void }> = ({ q, pairs, marked, onChange }) => {
  const left = q.choices ?? [];
  const map = new Map(pairs.map(pairOf));
  const [at, setAt] = useState<string | null>(null);
  const open = left.find((c) => !map.has(c.id))?.id ?? null;
  const active = at && !map.has(at) ? at : open;
  const used = new Set(map.values());
  const set = (next: Map<string, string>) => onChange(left.filter((c) => next.has(c.id)).map((c) => `${c.id}:${next.get(c.id)}`));
  const free = mixed(q.matches ?? [], q.id).filter((m) => !used.has(m.id));
  return (
    <div className="grid gap-2.5">
      <ul className="m-0 grid list-none gap-1.5 p-0">
        {left.map((c) => {
          const partner = map.get(c.id);
          const text = q.matches?.find((m) => m.id === partner)?.text;
          const ok = marked && q.correct.includes(`${c.id}:${partner}`);
          return (
            <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-stretch gap-1.5">
              <span className={cn('flex items-center py-1.5', WIDGET_BODY)}><span><RichLine>{c.text}</RichLine></span></span>
              <button
                type="button"
                aria-disabled={marked || undefined}
                aria-label={text ? `${c.text}: ${text}${marked ? (ok ? ', right' : ', not right') : '. Press to take it off'}` : `${c.text}: no partner yet`}
                aria-pressed={!marked && active === c.id}
                onClick={() => {
                  if (marked) return;
                  if (partner) {
                    const next = new Map(map);
                    next.delete(c.id);
                    set(next);
                  }
                  setAt(c.id);
                }}
                className={cn('flex min-h-10 min-w-0 items-center gap-2 border px-3 py-1.5 text-left coarse:min-h-11', WIDGET_BODY, RADIUS_CONTROL, TRANSITION, FOCUS_RING, marked ? (ok ? GROUND.right : GROUND.wrong) : text ? 'border-[var(--ds-hairline)]' : active === c.id ? 'border-[var(--ds-ink)]' : 'border-dashed border-[var(--ds-control-border)]')}
              >
                {marked ? <Icon name={ok ? 'check' : 'close'} size={18} className={ok ? STATUS_INK.healthy : STATUS_INK.error} /> : null}
                <span className={cn('min-w-0 flex-1', !text && 'text-[var(--ds-muted)]')}>{text ? <RichLine>{text}</RichLine> : active === c.id ? 'Pick one below' : 'Empty'}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {!marked && free.length ? (
        <div role="group" aria-label="Partners left" className="flex flex-wrap gap-1.5">
          {free.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                if (!active) return;
                set(new Map(map).set(active, m.id));
                setAt(null);
              }}
              className={cn('min-h-9 max-w-full border px-3 py-1.5 text-left coarse:min-h-11', GROUND.idle, WIDGET_BODY, RADIUS_CONTROL, TRANSITION, FOCUS_RING)}
            >
              <RichLine>{m.text}</RichLine>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
};

/** A right answer that has several lines: an order, or pairs. */
const RightList: React.FC<{ q: Question }> = ({ q }) =>
  q.type === 'order' ? (
    <ol className={cn('m-0 mt-0.5 list-decimal ps-5', WIDGET_BODY)}>{q.correct.map((id) => <li key={id}><RichLine>{q.choices?.find((c) => c.id === id)?.text ?? id}</RichLine></li>)}</ol>
  ) : (
    <ul className={cn('m-0 mt-0.5 list-none p-0', WIDGET_BODY)}>
      {q.correct.map(pairOf).map(([a, b]) => <li key={a}><RichLine>{q.choices?.find((c) => c.id === a)?.text ?? a}</RichLine>: <RichLine>{q.matches?.find((m) => m.id === b)?.text ?? b}</RichLine></li>)}
    </ul>
  );
const isList = (q: Question): boolean => q.type === 'order' || q.type === 'match';
const LIST_SAY = { order: 'The right order is:', match: 'The right pairs are:' } as const;
const rightSay = (q: Question): string => (isList(q) ? LIST_SAY[q.type as 'order' | 'match'] : `The answer is ${rightWords(q)}.`);

export interface QuizQuestionProps {
  q: Question;
  /** Shown before the question when several stand under each other. */
  number?: number;
  answer: string[];
  /** Undefined until it is marked. */
  ok?: boolean;
  onAnswer: (answer: string[]) => void;
  /** Marks a typed answer from the keyboard. */
  onSubmit?: () => void;
  /** The card shows the way to the hint itself, and says when it is open. */
  hint?: boolean;
  /** Marked just now, so the verdict is read out and moves in. */
  fresh?: boolean;
}

export const QuizQuestion: React.FC<QuizQuestionProps> = ({ q, number, answer, ok, onAnswer, onSubmit, hint: given, fresh = false }) => {
  const [own, setHint] = useState(false);
  const hint = given ?? own;
  const marked = ok !== undefined;
  const id = React.useId();
  const short = (q.choices ?? []).every((c) => c.text.length <= 34);
  const pick = (choice: string) => {
    if (q.type !== 'multi') return onAnswer([choice]);
    onAnswer(answer.includes(choice) ? answer.filter((a) => a !== choice) : [...answer, choice]);
  };
  const stateOf = (choice: string): ChoiceState => {
    const [picked, right] = [answer.includes(choice), q.correct.includes(choice)];
    if (!marked) return picked ? 'picked' : 'idle';
    return picked ? (right ? 'right' : 'wrong') : right ? 'missed' : 'rest';
  };
  return (
    <div
      role="group"
      aria-labelledby={id}
      className="grid gap-3"
      onKeyDown={(e) => {
        // A digit or the letter of a choice picks it, from anywhere in the question but a field.
        if (marked || !q.choices?.length || !(isOnePress(q) || q.type === 'multi') || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).tagName === 'INPUT') return;
        const at = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : /^[a-z]$/i.test(e.key) ? e.key.toLowerCase().charCodeAt(0) - 97 : -1;
        const choice = q.choices[at];
        if (!choice) return;
        e.preventDefault();
        pick(choice.id);
      }}
    >
      <div className="flex gap-2">
        {number !== undefined ? <span className={cn(WIDGET_LEAD, 'min-w-5 font-semibold tabular-nums')}><span className="text-[var(--ds-muted)]">{number}</span></span> : null}
        <div className="min-w-0 flex-1">
          <p id={id} className={cn('font-semibold', WIDGET_LEAD)}><RichLine>{q.prompt}</RichLine></p>
          {HOW[q.type] && !marked ? <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}>{HOW[q.type]}</p> : null}
        </div>
      </div>
      {isTyped(q) ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit?.();
          }}
          className="flex max-w-sm items-center gap-2"
        >
          <Input
            aria-label={`Your answer to: ${q.prompt}`}
            value={answer[0] ?? ''}
            readOnly={marked}
            inputMode={q.type === 'number' ? 'decimal' : undefined}
            placeholder={q.type === 'number' ? 'A number' : 'Type your answer'}
            autoComplete="off"
            onChange={(e) => onAnswer([e.target.value])}
          />
          {q.unit ? <span className={cn('shrink-0', WIDGET_LABEL)}>{q.unit}</span> : null}
        </form>
      ) : q.type === 'order' ? (
        <OrderList q={q} order={answer} marked={marked} onChange={onAnswer} />
      ) : q.type === 'match' ? (
        <MatchList q={q} pairs={answer} marked={marked} onChange={onAnswer} />
      ) : (
        <div className={cn('grid gap-1.5', short && '[@container_glance_(min-width:26rem)]:grid-cols-2')}>
          {(q.choices ?? []).map((c, i) => (
            <Choice key={c.id} choice={c} mark={letter(i)} many={q.type === 'multi'} state={stateOf(c.id)} marked={marked} onPick={() => pick(c.id)} />
          ))}
        </div>
      )}
      {marked ? (
        <Verdict ok={ok} live={fresh} say={ok ? 'Right.' : `${answer[0]?.trim() ? 'Not quite. ' : ''}${rightSay(q)}`}>
          {!ok && isList(q) ? <RightList q={q} /> : null}
          {q.explanation ? <p className={cn('m-0 mt-0.5', WIDGET_BODY)}><RichLine>{q.explanation}</RichLine></p> : null}
          {q.source ? <p className={cn('m-0 mt-1', WIDGET_LABEL)}>Check it: <QuietLink href={q.source.url}>{q.source.title}</QuietLink></p> : null}
        </Verdict>
      ) : q.hint ? (
        hint ? (
          <p className={cn('ds-fade-in m-0 flex items-start gap-2', WIDGET_BODY)}><Icon name="idea" size={18} className="mt-px text-[var(--ds-muted)]" /><span className="min-w-0"><span className="sr-only">Hint: </span><RichLine>{q.hint}</RichLine></span></p>
        ) : given === false ? null : (
          <WordButton icon="idea" onClick={() => setHint(true)} className="justify-self-start">Give me a hint</WordButton>
        )
      ) : null}
    </div>
  );
};

/** A marked question in one row of a result: what was asked, what was said, what is right. */
export const MissedRow: React.FC<{ q: Question; at: number; answer: string[]; ok: boolean }> = ({ q, at, answer, ok }) => (
  <li className="flex items-start gap-2.5 py-2.5">
    <Icon name={ok ? 'check' : 'close'} size={18} title={ok ? 'Right' : 'Not right'} className={cn('mt-px', ok ? STATUS_INK.healthy : STATUS_INK.error)} />
    <div className="min-w-0 flex-1">
      <p className={cn('m-0 font-semibold', WIDGET_BODY)}><span className="text-[var(--ds-muted)]">{at + 1}. </span><RichLine>{q.prompt}</RichLine></p>
      {isList(q) ? <RightList q={q} /> : (
        <p className={cn('m-0 mt-0.5', WIDGET_BODY)}>
          {ok ? rightWords(q) : <><span className="text-[var(--ds-muted)]">{answer[0]?.trim() ? `You said ${answerWords(q, answer)}. ` : 'You left it open. '}</span>{rightSay(q)}</>}
        </p>
      )}
      {q.explanation ? <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}><RichLine>{q.explanation}</RichLine></p> : null}
      {q.source ? <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}>Check it: <QuietLink href={q.source.url}>{q.source.title}</QuietLink></p> : null}
    </div>
  </li>
);
