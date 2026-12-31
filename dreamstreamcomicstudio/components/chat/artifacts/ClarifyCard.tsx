import React, { useEffect, useRef, useState } from 'react';
import type { ClarifyArtifact, ClarifyQuestion } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Textarea } from '../../ds/Input';
import { Icon } from '../../icons';
import { ACCENT_SOFT_BG, FADE_IN, FOCUS_RING, PRESS, RADIUS_CONTROL, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_TITLE } from '../studioDesign';
import { SettledArtifactLine, requestSettleFocus } from './CalendarEventDraft';
import type { ArtifactTurn } from './ChatArtifacts';
import { WordButton } from './learn/parts';
import { Surface, SurfaceBody, useWidgetView } from './kit';

// A question that is answered with a press.
//
//  - One question with one answer: the press is the answer, and it goes into the chat at once.
//  - Several: one is open at a time, what was said stands in one line and can be changed, and one press sends them all.
//  - "Something else" is always there, so nobody is held to the choices.
//
// SENT ONCE (CHAT-0, bug B5). Inside a chat the card records "answers sent" on its turn (`turn.settle`) before posting
// them, and once the conversation has moved on it settles to one line with no controls (lead decision D3). A reload
// never brings the form back. While the chat is answering, the composer drops a send: the answers wait for a press.

interface Answer { choices: string[]; text: string }
const NONE: Answer = { choices: [], text: '' };

export const answerText = (a: Answer): string => [...a.choices, ...(a.text.trim() ? [a.text.trim()] : [])].join(', ');
/** The message the answers become. Empty when nothing was answered. */
export const answersMessage = (questions: readonly ClarifyQuestion[], answers: Readonly<Record<string, Answer>>): { text: string; answered: number } => {
  const lines = questions.flatMap((q) => {
    const said = answerText(answers[q.id] ?? NONE);
    return said ? [`• ${q.prompt.replace(/[?:]\s*$/, '')}: ${said}`] : [];
  });
  return { text: lines.length ? `Here are my answers:\n${lines.join('\n')}` : '', answered: lines.length };
};

/** True when the card shows its settled line: its answers were sent, or the conversation moved on. */
export const clarifySettled = (_data: ClarifyArtifact, turn?: ArtifactTurn): boolean => !!turn && (turn.state?.status === 'sent' || turn.passed);

const ClarifySettled: React.FC<{ turn: ArtifactTurn }> = ({ turn }) => {
  if (turn.state?.status === 'sent') {
    const n = turn.state.result?.answered ?? 0;
    return <SettledArtifactLine focusKey={turn.writeKey} type="clarify" tone="success" text={n > 0 ? `You answered ${n} question${n === 1 ? '' : 's'}` : 'You answered'} />;
  }
  return <SettledArtifactLine focusKey={turn.writeKey} type="clarify" tone="neutral" text="Not answered, you moved on" />;
};

export const ClarifyCard: React.FC<{ data: ClarifyArtifact; turn?: ArtifactTurn }> = ({ data, turn }) => {
  if (turn && clarifySettled(data, turn)) return <ClarifySettled turn={turn} />;
  return <ClarifyForm data={data} turn={turn} />;
};

const Choice: React.FC<{ on: boolean; hint?: string; onClick: () => void; children: React.ReactNode; wide?: boolean; quiet?: boolean }> = ({ on, hint, onClick, children, wide, quiet }) => (
  <button
    type="button"
    aria-pressed={on}
    onClick={onClick}
    className={cn('inline-flex min-h-9 max-w-full items-center gap-2 border px-3 py-1.5 text-left coarse:min-h-11', wide && 'w-full', RADIUS_CONTROL, TRANSITION, PRESS, FOCUS_RING, on ? cn('border-[var(--ds-ink)]', ACCENT_SOFT_BG) : cn('can-hover:hover:bg-[var(--ds-hover)]', quiet ? 'border-transparent' : 'border-[var(--ds-hairline)] can-hover:hover:border-[var(--ds-control-border)]'))}
  >
    {quiet && !on ? <Icon name="pencil" size={16} motion="hover" className="shrink-0 text-[var(--ds-muted)]" /> : null}
    <span className="min-w-0 flex-1">
      <span className={cn('block', WIDGET_BODY)}>{quiet && !on ? <span className="text-[var(--ds-muted)]">{children}</span> : children}</span>
      {hint ? <span className={cn('block', WIDGET_CAPTION)}>{hint}</span> : null}
    </span>
    {on ? <Icon name="check" size={16} className="ds-pop shrink-0" /> : null}
  </button>
);

/** One question and what can be said to it. */
const Ask: React.FC<{ q: ClarifyQuestion; answer: Answer; label: string; onChange: (a: Answer) => void; onDone: (a: Answer) => void }> = ({ q, answer, label, onChange, onDone }) => {
  const options = q.options ?? [];
  const free = q.type === 'text' || !options.length;
  const [writing, setWriting] = useState(!!answer.text);
  const field = useRef<HTMLTextAreaElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) field.current?.focus();
  }, [writing]);
  const hints = options.some((o) => o.hint);

  const pick = (choice: string) => {
    if (q.type === 'multi') return onChange({ ...answer, choices: answer.choices.includes(choice) ? answer.choices.filter((c) => c !== choice) : [...answer.choices, choice] });
    if (answer.choices[0] === choice) return onChange(NONE);
    setWriting(false);
    onDone({ choices: [choice], text: '' });
  };
  return (
    <div role="group" aria-label={label}>
      {options.length ? (
        <div className={cn('gap-2', hints ? 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))]' : 'flex flex-wrap')}>
          {options.map((o) => <Choice key={o.label} on={answer.choices.includes(o.label)} hint={o.hint} wide={hints} onClick={() => pick(o.label)}>{o.label}</Choice>)}
          {free ? null : (
            <Choice
              on={writing}
              wide={hints}
              quiet
              onClick={() => {
                opened.current = true;
                if (writing) onChange({ ...answer, text: '' });
                setWriting(!writing);
              }}
            >
              Something else
            </Choice>
          )}
        </div>
      ) : null}
      {free || writing ? (
        <Textarea
          ref={field}
          rows={1}
          value={answer.text}
          aria-label={free ? label : `Something else, for: ${label}`}
          placeholder={q.placeholder || (free ? 'Your answer' : 'In your own words')}
          onChange={(e) => onChange({ choices: q.type === 'single' ? [] : answer.choices, text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (answerText(answer)) onDone(answer);
          }}
          className={cn('field-sizing-content max-h-40 min-h-10 overflow-y-auto coarse:min-h-11', options.length > 0 && cn('mt-2', FADE_IN))}
        />
      ) : null}
    </div>
  );
};

const ClarifyForm: React.FC<{ data: ClarifyArtifact; turn?: ArtifactTurn }> = ({ data, turn }) => {
  const questions = data.questions ?? [];
  // Kept with the card until they are sent, so half an answer is not lost by looking elsewhere.
  const [answers, setAnswers] = useWidgetView<Record<string, Answer>>('answers', {});
  const [open, setOpen] = useState(() => Math.max(0, questions.findIndex((q) => !answerText(answers[q.id] ?? NONE))));
  const [sent, setSent] = useState(false);
  const send = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const moved = useRef(false);
  const waiting = !!turn?.busy;
  const only = questions.length === 1 ? questions[0] : null;

  // The next question, or Send after the last one, takes the focus the answered one had.
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    (open < questions.length ? list.current?.querySelector<HTMLElement>('[data-open] button, [data-open] textarea') : send.current)?.focus({ preventScroll: true });
  }, [open, questions.length]);
  if (!questions.length) return null;

  const said = (q: ClarifyQuestion) => answerText(answers[q.id] ?? NONE);
  const message = answersMessage(questions, answers);
  const needed = questions.filter((q) => q.required && !said(q));

  const post = (all: Record<string, Answer>) => {
    const out = answersMessage(questions, all);
    if (sent || waiting || !out.answered || questions.some((q) => q.required && !answerText(all[q.id] ?? NONE))) return;
    // Recorded on the turn first (saved even if the view goes away): the form never comes back. Its settled line takes
    // the focus the press had (settle §5.8).
    if (turn) requestSettleFocus(turn.writeKey);
    turn?.settle({ status: 'sent', at: Date.now(), result: { answered: out.answered } });
    window.dispatchEvent(new CustomEvent('dreamstream:send', { detail: { text: out.text } }));
    setSent(true);
  };
  const go = (from: number, all: Record<string, Answer>) => {
    const after = [...questions.keys()].slice(from + 1);
    const next = after.find((i) => !answerText(all[questions[i].id] ?? NONE)) ?? [...questions.keys()].find((i) => i !== from && !answerText(all[questions[i].id] ?? NONE));
    moved.current = true;
    setOpen(next ?? questions.length);
  };
  const done = (i: number, a: Answer) => {
    const all = { ...answers, [questions[i].id]: a };
    setAnswers(all);
    if (only) post(all);
    else go(i, all);
  };
  const change = (i: number, a: Answer) => setAnswers({ ...answers, [questions[i].id]: a });

  // What still has to happen before it can go out, in words. Nothing when a press is all it takes.
  const status = sent
    ? 'Sent to the chat'
    : waiting && message.answered
      ? 'You can send this when the answer above finishes.'
      : message.answered && needed.length
        ? `Still needed: ${needed.map((q) => q.prompt.replace(/\?\s*$/, '').toLowerCase()).join(', ')}.`
        : '';
  const button = (
    <Button ref={send} size="sm" disabled={sent || waiting || !message.answered || needed.length > 0} onClick={() => post(answers)}>
      {data.submitLabel || (only ? 'Send answer' : 'Send answers')}
    </Button>
  );

  if (only)
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <p className={cn(WIDGET_LEAD, 'font-semibold')}>{only.prompt}</p>
          {data.intro ? <p className={cn('m-0', WIDGET_LABEL)}>{data.intro}</p> : null}
          <div className="mt-2.5"><Ask q={only} label={only.prompt} answer={answers[only.id] ?? NONE} onChange={(a) => change(0, a)} onDone={(a) => done(0, a)} /></div>
          {/* A single choice goes out by itself: the button is for words, for several choices, and for a chat that is still busy. */}
          {only.type !== 'single' || message.answered || waiting || sent ? (
            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">{button}<p role="status" className={cn('m-0 min-w-0', WIDGET_LABEL)}>{status}</p></div>
          ) : null}
        </SurfaceBody>
      </Surface>
    );

  return (
    <Surface tone="plain">
      <SurfaceBody>
        {data.title || data.intro ? (
          <div className="mb-1.5">
            {data.title ? <h3 className={cn('m-0', WIDGET_TITLE)}>{data.title}</h3> : null}
            {data.intro ? <p className={cn('m-0', WIDGET_LABEL)}>{data.intro}</p> : null}
          </div>
        ) : null}
        <ol ref={list} className="m-0 list-none p-0">
          {questions.map((q, i) => {
            const words = said(q);
            if (i === open)
              return (
                <li key={q.id || i} data-open="" className={cn('py-2', FADE_IN)}>
                  <p className={cn('m-0 mb-2 font-semibold', WIDGET_BODY)}>{q.prompt}{q.type === 'multi' ? <span className={cn('font-normal', WIDGET_LABEL)}> Pick any that fit.</span> : null}</p>
                  <Ask q={q} label={q.prompt} answer={answers[q.id] ?? NONE} onChange={(a) => change(i, a)} onDone={(a) => done(i, a)} />
                  {q.type === 'single' && !answers[q.id]?.text && q.required ? null : (
                    <WordButton className="mt-1" onClick={() => go(i, answers)}>{words ? 'Next' : q.required ? 'Leave it for now' : 'Skip'}</WordButton>
                  )}
                </li>
              );
            return (
              <li key={q.id || i}>
                <button type="button" aria-label={words ? `${q.prompt} ${words}. Change it` : q.prompt} onClick={() => { moved.current = true; setOpen(i); }} className={cn('-mx-2 flex w-[calc(100%+1rem)] flex-wrap items-baseline gap-x-2 px-2 py-1.5 text-left can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, TRANSITION, FOCUS_RING)}>
                  <span className={words ? WIDGET_LABEL : WIDGET_BODY}>{words ? q.prompt : <span className="text-[var(--ds-muted)]">{q.prompt}</span>}</span>
                  {words ? <span className={cn('min-w-0 font-semibold', WIDGET_BODY)}>{words}</span> : null}
                </button>
              </li>
            );
          })}
        </ol>
        {message.answered || sent ? (
          <div className={cn('mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1', FADE_IN)}>
            {button}
            <p role="status" className={cn('m-0 min-w-0 flex-1 basis-40', WIDGET_LABEL)}>{status || `${message.answered} of ${questions.length} answered`}</p>
          </div>
        ) : null}
      </SurfaceBody>
    </Surface>
  );
};
