import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { QuizArtifact, QuizQuestion as Question } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { downloadTextFile } from '../../../services/chatUtils';
import { loadQuizAttempt, quizIdFor, saveQuizAttempt, type QuizAttempt, type QuizTry } from '../../../services/studyProgress';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { FADE_IN, STATUS_DOT, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD } from '../studioDesign';
import { Glance, Surface, SurfaceBody, useCardFrame, useCompact, useWidgetView } from './kit';
import { AskButton, CardHead, KeyHints, Trail, WordButton, type TrailStop } from './learn/parts';
import { MissedRow, QuizQuestion } from './learn/QuizQuestion';
import { byTopic, isAnswered, isCorrect, isOnePress, isTyped, lookAgain, mixed, quizFile, resultSentence, topicsOf, triesWords, type Marked } from './learn/quizLogic';

// A quiz that marks itself.
//  - compact: the question that is next, answered in place; at the end what the result says and the way to practise it.
//  - detailed: one question at a time (marked as you go, with why) or all of them on one page (marked together), a
//    trail to any question, how each topic went, and another go at only the ones that were missed.
// Answers, marks and the tries before stay in this browser (services/studyProgress.ts).

export { isCorrect } from './learn/quizLogic';

interface State extends QuizAttempt {
  marked: string[];
  tries: QuizTry[];
}
const EMPTY: State = { answers: {}, text: {}, checked: false, updatedAt: 0, marked: [], tries: [] };

const restore = (id: string, questions: readonly Question[]): State => {
  const kept = loadQuizAttempt(id);
  if (!kept) return EMPTY;
  const known = new Set(questions.map((q) => q.id));
  // Answers saved before questions were marked one by one: a checked quiz was marked as a whole.
  const marked = (kept.marked ?? (kept.checked ? questions.map((q) => q.id) : [])).filter((x) => known.has(x));
  const round = kept.round?.filter((x) => known.has(x));
  return { ...kept, round: round?.length ? round : undefined, marked, tries: kept.tries ?? [] };
};

/** How each topic went, on one scale. */
const Topics: React.FC<{ marked: Marked[] }> = ({ marked }) => {
  const topics = byTopic(marked);
  if (!topics.length) return null;
  return (
    <ul aria-label="How each topic went" className="m-0 grid list-none gap-2 p-0">
      {topics.slice(0, 8).map((t) => (
        <li key={t.topic} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-3">
          <span className={cn('truncate first-letter:uppercase', WIDGET_BODY)}>{t.topic}</span>
          <span aria-hidden="true" className="flex gap-1">
            {Array.from({ length: t.of }, (_, i) => <span key={i} className={cn('h-2 min-w-0 flex-1 rounded-full', i < t.right ? STATUS_DOT.healthy : 'bg-[var(--ds-well-strong)]')} />)}
          </span>
          <span className={WIDGET_LABEL}>{t.right} of {t.of}</span>
        </li>
      ))}
    </ul>
  );
};

/** The tries so far, each as high as the share it got right. */
const Tries: React.FC<{ tries: readonly QuizTry[] }> = ({ tries }) => {
  if (tries.length < 2) return null;
  const shown = tries.slice(-8);
  return (
    <div className="flex items-end gap-3">
      <div role="img" aria-label={`Your tries: ${triesWords(shown)}`} className="flex h-9 items-end gap-1">
        {shown.map((t, i) => (
          <span key={t.at} className="flex h-full w-2.5 items-end overflow-hidden rounded-[var(--ds-radius-sm)] bg-[var(--ds-well-strong)]">
            <span style={{ height: `${(t.right / t.of) * 100}%` }} className={cn('w-full', i === shown.length - 1 ? 'bg-[var(--ds-ink)]' : 'bg-[var(--ds-muted)]')} />
          </span>
        ))}
      </div>
      <p className={cn('m-0', WIDGET_LABEL)}>Your tries: {triesWords(shown.slice(-4))}</p>
    </div>
  );
};

export const Quiz: React.FC<{ data: QuizArtifact }> = ({ data }) => {
  const questions = useMemo(() => {
    // A question that came without an id, or with one used before, gets one, so that no two share an answer.
    const seen = new Set<string>();
    return (Array.isArray(data?.questions) ? data.questions : [])
      .filter((q) => q?.prompt && Array.isArray(q.correct))
      .map((q, i) => {
        const id = q.id && !seen.has(q.id) ? q.id : `${q.id || 'q'}-${i}`;
        seen.add(id);
        return id === q.id ? q : { ...q, id };
      });
  }, [data?.questions]);
  return questions.length ? <QuizBody data={data} questions={questions} /> : null;
};

const QuizBody: React.FC<{ data: QuizArtifact; questions: Question[] }> = ({ data, questions }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const quizId = useMemo(() => quizIdFor(questions, data?.title), [questions, data?.title]);
  const [state, setState] = useWidgetView<State>('quiz', useMemo(() => restore(quizId, questions), [quizId, questions]));
  const [mode, setMode] = useWidgetView<'one' | 'all'>('mode', 'one');
  const [at, setAt] = useWidgetView<string | null>('at', null);
  const [everything, setEverything] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [hinted, setHinted] = useState<string | null>(null);
  const next = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state !== EMPTY) saveQuizAttempt(quizId, state);
  }, [quizId, state]);
  useEffect(() => {
    // After a mark the button that goes on has the focus, but only when the focus was in the card.
    if (fresh && root.current?.contains(document.activeElement)) next.current?.focus({ preventScroll: true });
  }, [fresh]);

  const start = (q: Question): string[] => (q.type === 'order' ? mixed(q.choices ?? [], q.id, q.correct).map((c) => c.id) : []);
  const answerOf = (q: Question): string[] => (isTyped(q) ? [state.text[q.id] ?? ''] : state.answers[q.id] ?? start(q));
  const inRound = state.round ? questions.filter((q) => state.round!.includes(q.id)) : questions;
  const isMarked = (q: Question) => state.marked.includes(q.id);
  const all: Marked[] = questions.map((q, i) => ({ q, at: i, answer: answerOf(q), ok: isMarked(q) && isCorrect(q, answerOf(q)) }));
  const round = all.filter((m) => inRound.includes(m.q));
  const done = round.every((m) => isMarked(m.q));
  const missed = round.filter((m) => !m.ok);
  const current = round.find((m) => m.q.id === at) ?? round.find((m) => !isMarked(m.q)) ?? round[round.length - 1];
  const showing = done && at === null;
  const place = round.indexOf(current);

  const write = (change: Partial<State>) => setState((s) => ({ ...s, ...change, updatedAt: Date.now() }));
  /** Marks questions, and keeps the try when it was the last of them. */
  const mark = (ids: string[], answers = state.answers) =>
    setState((s) => {
      const marked = [...new Set([...s.marked, ...ids])];
      const full = inRound.every((q) => marked.includes(q.id));
      const answer = (q: Question) => (isTyped(q) ? [s.text[q.id] ?? ''] : answers[q.id] ?? start(q));
      const right = inRound.filter((q) => isCorrect(q, answer(q))).length;
      return { ...s, answers, marked, checked: full, updatedAt: Date.now(), tries: full ? [...s.tries, { at: Date.now(), right, of: inRound.length }].slice(-12) : s.tries };
    });
  const answerWith = (q: Question, answer: string[], markNow: boolean) => {
    if (isTyped(q)) return write({ text: { ...state.text, [q.id]: answer[0] ?? '' } });
    const answers = { ...state.answers, [q.id]: answer };
    if (!markNow || !isOnePress(q)) return write({ answers });
    setFresh(q.id);
    setAt(q.id);
    mark([q.id], answers);
  };
  const check = (q: Question) => {
    if (!isAnswered(q, answerOf(q))) return;
    setFresh(q.id);
    setAt(q.id);
    mark([q.id]);
  };
  const begin = (ids?: string[]) => {
    const again = new Set(ids ?? questions.map((q) => q.id));
    const keep = <T,>(from: Record<string, T>) => Object.fromEntries(Object.entries(from).filter(([k]) => !again.has(k)));
    setAt(null);
    setEverything(false);
    setFresh(null);
    setState((s) => ({ ...s, answers: keep(s.answers), text: keep(s.text), marked: s.marked.filter((x) => !again.has(x)), checked: false, round: ids, updatedAt: Date.now() }));
  };
  const goOn = () => {
    const following = round.slice(place + 1).find((m) => !isMarked(m.q)) ?? round.find((m) => !isMarked(m.q));
    setAt(following && !done ? following.q.id : null);
    // The next question takes the focus, so the keys go on working and a reader hears it.
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[data-quiz-body] button, [data-quiz-body] input')?.focus({ preventScroll: true }));
  };

  const stops: TrailStop[] = round.map((m, i) => ({
    id: m.q.id,
    state: isMarked(m.q) ? (m.ok ? 'right' : 'wrong') : !showing && m === current && mode === 'one' ? 'here' : 'open',
    label: `Question ${i + 1}${isMarked(m.q) ? (m.ok ? ', right' : ', not right') : ''}`
  }));
  const trailLabel = `${round.filter((m) => isMarked(m.q)).length} of ${round.length} answered, ${round.filter((m) => m.ok).length} right`;
  const about = lookAgain(missed);
  const more = (() => {
    const topics = topicsOf(missed);
    if (topics.length) return `Quiz me again with new questions on ${topics.join(' and ')}. I got these wrong in “${data.title}”.`;
    return missed.length ? `Quiz me again with new questions like these, which I got wrong: ${missed.slice(0, 5).map((m) => m.q.prompt).join(' ')}` : `Quiz me again on ${data.topic || data.title}, a little harder.`;
  })();
  const practise = missed.length ? (
    <Button size="sm" onClick={() => begin(missed.map((m) => m.q.id))}>{missed.length === 1 ? 'Try the missed one again' : `Practise the ${missed.length} you missed`}</Button>
  ) : null;

  const result = (
    <div className={cn('grid gap-3', FADE_IN)}>
      <p role="status" className={WIDGET_LEAD}>{resultSentence(round, Boolean(state.round))}</p>
      <Trail stops={stops} label={trailLabel} onPick={compact ? undefined : (i) => { setMode('one'); setAt(round[i].q.id); }} />
    </div>
  );
  const question = (m: Marked, numbered: boolean) => (
    <QuizQuestion
      key={m.q.id}
      q={m.q}
      number={numbered ? m.at + 1 : undefined}
      answer={m.answer}
      ok={isMarked(m.q) ? m.ok : undefined}
      fresh={fresh === m.q.id}
      hint={numbered ? undefined : hinted === m.q.id}
      onAnswer={(answer) => answerWith(m.q, answer, mode === 'one' || compact)}
      onSubmit={() => (mode === 'one' || compact) && check(m.q)}
    />
  );
  const hintButton = current.q.hint && !isMarked(current.q) && hinted !== current.q.id ? <WordButton icon="idea" onClick={() => setHinted(current.q.id)}>Hint</WordButton> : null;
  const oneAction = isMarked(current.q) ? (
    <Button ref={next} size="sm" onClick={goOn}>{done ? 'See how it went' : 'Next question'}</Button>
  ) : isOnePress(current.q) ? null : (
    <Button size="sm" disabled={!isAnswered(current.q, current.answer)} onClick={() => check(current.q)}>Check</Button>
  );

  if (compact)
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <Glance>
            <div ref={root} className="grid gap-3">
              {showing ? (
                <>
                  {result}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    {practise ?? <WordButton icon="refresh" onClick={() => begin()}>Start again</WordButton>}
                    {showAll ? <WordButton onClick={showAll}>See every answer</WordButton> : null}
                    {state.tries.length > 1 ? <span className={cn('ml-auto', WIDGET_CAPTION)}>Tries: {triesWords(state.tries.slice(-3))}</span> : null}
                  </div>
                </>
              ) : (
                <>
                  <div data-quiz-body="">{question(current, false)}</div>
                  <div className="flex min-h-8 items-center gap-3">
                    <Trail stops={stops} label={trailLabel} className="max-w-56 flex-1" />
                    <span className={cn('min-w-0 flex-1 truncate', WIDGET_CAPTION)}>{place + 1} of {round.length}<span className="hidden [@container_glance_(min-width:26rem)]:inline"> · {data.title}</span></span>
                    {hintButton}
                    {oneAction}
                  </div>
                </>
              )}
            </div>
          </Glance>
        </SurfaceBody>
      </Surface>
    );

  const open = round.filter((m) => !isAnswered(m.q, m.answer)).length;
  const listed = everything ? all.filter((m) => isMarked(m.q)) : missed;
  return (
    <Surface>
      <CardHead
        title={data.title}
        sub={data.description || data.topic}
        right={!showing && round.length > 1 ? <Segmented size="sm" label="How to go through it" value={mode} onChange={(v) => setMode(v)} options={[{ value: 'one', label: 'One at a time' }, { value: 'all', label: 'All' }]} /> : undefined}
      />
      <SurfaceBody>
        <Glance>
          <div ref={root} className="grid gap-4">
            {showing ? (
              <>
                {result}
                <Topics marked={round} />
                <Tries tries={state.tries} />
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  {practise}
                  <AskButton text={more}>{about && missed.length ? 'New questions on these' : 'Harder questions'}</AskButton>
                  <WordButton icon="refresh" onClick={() => begin()}>Start again</WordButton>
                  <WordButton icon="download" onClick={() => downloadTextFile(`${(data.title || 'quiz').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'quiz'}.md`, quizFile(data, questions), 'text/markdown')}>Save to print</WordButton>
                </div>
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <h4 className={cn('m-0 font-semibold', WIDGET_BODY)}>{everything ? 'Every answer' : missed.length ? 'Look at these again' : ''}</h4>
                    <WordButton aria-expanded={everything} onClick={() => setEverything((v) => !v)}>{!everything ? 'Every answer' : missed.length ? 'Only the missed ones' : 'Hide the answers'}</WordButton>
                  </div>
                  <ul className="m-0 list-none divide-y divide-[var(--ds-hairline-soft)] p-0">{listed.map((m) => <MissedRow key={m.q.id} {...m} />)}</ul>
                </div>
              </>
            ) : mode === 'one' ? (
              <>
                <Trail stops={stops} label="Questions" onPick={(i) => setAt(round[i].q.id)} className="-my-1.5" />
                <div data-quiz-body="" key={current.q.id} className={FADE_IN}>{question(current, false)}</div>
                <div className="flex min-h-8 items-center justify-between gap-3">
                  <span className={WIDGET_LABEL}>Question {place + 1} of {round.length}{state.round ? ', from the ones you missed' : ''}</span>
                  <span className="flex items-center gap-3">
                    {isOnePress(current.q) && !isMarked(current.q) ? <KeyHints keys={[[(current.q.choices ?? []).length > 1 ? `A to ${String.fromCharCode(64 + Math.min(26, current.q.choices!.length))}` : 'A', 'to answer']]} /> : null}
                    {hintButton}
                    {isMarked(current.q) || done ? null : place < round.length - 1 ? <WordButton onClick={() => setAt(round[place + 1].q.id)}>Leave it for later</WordButton> : null}
                    {oneAction}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="grid gap-6 pt-2">{round.map((m) => question(m, true))}</div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--ds-hairline-soft)] pt-3">
                  <span className={WIDGET_LABEL}>{open ? `${open} still open` : 'Every question has an answer'}</span>
                  <Button
                    size="sm"
                    disabled={open === round.length}
                    onClick={() => {
                      setAt(null);
                      mark(round.map((m) => m.q.id));
                      requestAnimationFrame(() => root.current?.scrollIntoView?.({ block: 'nearest' }));
                    }}
                  >
                    Check the answers
                  </Button>
                </div>
              </>
            )}
          </div>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
