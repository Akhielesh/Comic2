import React, { useMemo, useRef, useState } from 'react';
import type { SqlExerciseArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { runSqlExercise, type SqlRunResult } from '../../../services/learnApi';
import { Icon } from '../../icons';
import { FADE_IN, FOCUS_RING, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD } from '../studioDesign';
import { Glance, Surface, SurfaceBody, useCompact, useWidgetView } from './kit';
import { CodeEditor } from './learn/CodeEditor';
import { compareRows, exerciseId, readError, solvedWords, tablesOf, type RowsVerdict } from './learn/exercise';
import { EditorBar, ErrorNote, HintsAndSolution, useExercise } from './learn/ExerciseParts';
import { AskButton, CardHead, RichLine, WordButton } from './learn/parts';

// SQL someone writes and runs while learning, against a small database made for this one try (server/src/services/
// sqlRunner.ts). The rows that come back are compared with the rows of the exercise's own solution: which are too many
// is marked in the table, how many are missing is said. The tables can be looked into, and a column pressed into the query.

interface Outcome {
  result: SqlRunResult;
  verdict: RowsVerdict | null;
}
const EMPTY = 'SELECT ';
/** The most rows a table here draws. */
const MOST = 50;

const RowsTable: React.FC<{ result: SqlRunResult; extra?: ReadonlySet<number>; label: string }> = ({ result, extra, label }) => {
  const [lit, setLit] = useState<number | null>(null);
  if (!result.columns.length) return <p className={cn('m-0', WIDGET_LABEL)}>It ran and gave no rows back.</p>;
  const numeric = result.columns.map((_, c) => result.rows.length > 0 && result.rows.every((r) => r[c] === null || typeof r[c] === 'number'));
  return (
    <div>
      <div className="max-h-72 overflow-auto" tabIndex={0} role="group" aria-label={label}>
        <table className="min-w-[min(100%,26rem)] border-collapse" onPointerLeave={() => setLit(null)}>
          <thead>
            <tr>
              {result.columns.map((c, i) => <th key={i} scope="col" className={cn('sticky top-0 truncate border-b border-[var(--ds-hairline)] bg-[var(--ds-surface)] py-1.5 pe-5 font-normal', numeric[i] ? 'text-end' : 'text-start', WIDGET_LABEL, lit === i && '!text-[var(--ds-ink)]')}>{c}</th>)}
              {extra?.size ? <th className="sticky top-0 border-b border-[var(--ds-hairline)] bg-[var(--ds-surface)]"><span className="sr-only">Asked for</span></th> : null}
            </tr>
          </thead>
          <tbody>
            {result.rows.slice(0, MOST).map((row, r) => (
              <tr key={r} className="can-hover:hover:bg-[var(--ds-hover)]">
                {row.map((v, c) => <td key={c} onPointerEnter={() => setLit(c)} className={cn('max-w-[18rem] break-words border-b border-[var(--ds-hairline-soft)] py-1.5 pe-5 align-top tabular-nums', numeric[c] ? 'text-end' : 'text-start', WIDGET_BODY)}>{v === null ? <span className="text-[var(--ds-muted)]">empty</span> : String(v)}</td>)}
                {extra?.size ? <td className={cn('truncate border-b border-[var(--ds-hairline-soft)] py-1.5 align-top', WIDGET_CAPTION)}>{extra.has(r) ? <span className="inline-flex items-center gap-1"><Icon name="wrong" size={16} className={STATUS_INK.error} />not asked for</span> : null}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={cn('m-0 mt-1.5', WIDGET_CAPTION)}>{result.rowCount === 1 ? '1 row' : `${result.rowCount} rows`}{result.truncated || result.rows.length > MOST ? `, the first ${Math.min(MOST, result.rows.length)} shown` : ''}</p>
    </div>
  );
};

export const SqlPlayground: React.FC<{ data: SqlExerciseArtifact }> = ({ data }) => {
  const compact = useCompact();
  const starter = data.starterSql || EMPTY;
  const exercise = useExercise(useMemo(() => exerciseId(['sql', data.title, data.task, data.schema]), [data.title, data.task, data.schema]), starter);
  const [last, setLast] = useWidgetView<Outcome | null>('run', null);
  const [running, setRunning] = useState(false);
  const [peek, setPeek] = useState<{ table: string; result: SqlRunResult | null } | null>(null);
  const answer = useRef<SqlRunResult | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<[number, number] | null>(null);
  const tables = useMemo(() => tablesOf(data.schema ?? ''), [data.schema]);

  const ask = async (query: string): Promise<SqlRunResult> => {
    try {
      return await runSqlExercise(data.schema || '', query);
    } catch (e) {
      return { columns: [], rows: [], rowCount: 0, truncated: false, error: (e as Error)?.message || 'Could not run the query.' };
    }
  };
  const run = async () => {
    if (!exercise.code.trim() || running) return;
    setRunning(true);
    const [result, want] = await Promise.all([ask(exercise.code), data.solution && !answer.current ? ask(data.solution) : answer.current]);
    if (want && !want.error) answer.current = want;
    // Rows that were cut short cannot be compared.
    const verdict = !result.error && answer.current && !answer.current.truncated && !result.truncated ? compareRows(result, answer.current, data.ordered) : null;
    setLast({ result, verdict });
    setRunning(false);
    exercise.tried(exercise.code, !!verdict?.ok);
  };
  const look = async (table: string) => {
    if (peek?.table === table) {
      setPeek(null);
      return;
    }
    setPeek({ table, result: null });
    const result = await ask(`SELECT * FROM "${table}" LIMIT 20`);
    setPeek((p) => (p?.table === table ? { table, result } : p));
  };
  const leave = () => {
    if (box.current) caret.current = [box.current.selectionStart, box.current.selectionEnd];
    exercise.keep();
  };
  /** Puts a name where the caret is, or was, or at the end. */
  const put = (name: string) => {
    const el = box.current;
    const [a, b] = el && document.activeElement === el ? [el.selectionStart, el.selectionEnd] : (caret.current ?? [exercise.code.length, exercise.code.length]);
    const before = exercise.code.slice(0, a);
    const word = `${before && !/[\s(.]$/.test(before) ? ' ' : ''}${name}`;
    exercise.edit(before + word + exercise.code.slice(b));
    requestAnimationFrame(() => {
      el?.focus({ preventScroll: true });
      el?.setSelectionRange(a + word.length, a + word.length);
    });
  };

  const error = useMemo(() => (last?.result.error ? readError(last.result.error) : null), [last]);
  const ok = !!last?.verdict?.ok;
  const solvedSay = exercise.solvedOn ? solvedWords(exercise.solvedOn) : '';
  const say = !last ? solvedSay : last.verdict ? (ok ? `${last.verdict.say} ${solvedSay}`.trim() : last.verdict.say) : '';
  const said = say ? (
    <p role="status" className={cn('m-0 flex items-start gap-2', FADE_IN, WIDGET_LEAD)}>
      <Icon name={ok || !last ? 'success' : 'wrong'} size={20} className={cn('mt-0.5 ds-pop', ok || !last ? STATUS_INK.healthy : STATUS_INK.error)} />
      <span className={ok ? 'font-semibold' : undefined}>{say}</span>
    </p>
  ) : null;
  const task = data.task ? <p className={cn('m-0', WIDGET_LEAD)}><RichLine>{data.task}</RichLine></p> : null;
  const editor = <CodeEditor boxRef={box} value={exercise.code} onChange={exercise.edit} onRun={() => void run()} onLeave={leave} lang="sql" label="Your query" placeholder="Write SQL here…" badLine={error?.line} rows={compact ? 2 : 4} />;
  const bar = <EditorBar exercise={exercise} onRun={() => void run()} running={running} />;
  const tableList = tables.length ? (
    <ul className="m-0 grid list-none gap-1 p-0" aria-label="Tables">
      {tables.map((t) => (
        <li key={t.name}>
          <div className={cn('flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5', WIDGET_BODY)}>
            <span className="font-mono font-semibold">{t.name}</span>
            {t.columns.map((c) => (
              <button key={c.name} type="button" title={c.type ? `${c.name}, ${c.type}. Press to put it in the query` : 'Press to put it in the query'} onClick={() => put(c.name)} className={cn('font-mono text-[var(--ds-muted)] underline decoration-transparent underline-offset-2 can-hover:hover:text-[var(--ds-ink)] can-hover:hover:decoration-current coarse:min-h-9', TRANSITION, FOCUS_RING)}>{c.name}</button>
            ))}
            {compact ? null : <WordButton className="mx-0" icon={peek?.table === t.name ? 'chevron-up' : 'chevron-down'} aria-expanded={peek?.table === t.name} onClick={() => void look(t.name)}>{peek?.table === t.name ? 'Hide the rows' : 'Look inside'}</WordButton>}
          </div>
          {peek?.table === t.name && !compact ? (
            <div className={cn('pb-2 pt-1', FADE_IN)}>{!peek.result ? <span className={WIDGET_LABEL}>Reading the rows</span> : peek.result.error ? <span className={WIDGET_LABEL}>The rows could not be read just now.</span> : <RowsTable result={peek.result} label={`Rows of ${t.name}`} />}</div>
          ) : null}
        </li>
      ))}
    </ul>
  ) : data.schema ? <pre className={cn('m-0 max-h-40 overflow-auto whitespace-pre-wrap font-mono', WIDGET_LABEL)}>{data.schema}</pre> : null;

  if (compact)
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <Glance>
            <div className="grid gap-2.5">
              {task}
              {tableList}
              {editor}
              {bar}
              {error ? <ErrorNote error={error} /> : said}
              {last && !error && !ok && last.result.rows.length <= 6 ? <RowsTable result={last.result} extra={last.verdict?.extra} label="What came back" /> : null}
            </div>
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  return (
    <Surface>
      <CardHead title={data.title || 'SQL practice'} sub={data.instructions ? <RichLine>{data.instructions}</RichLine> : 'SQLite'} />
      <SurfaceBody>
        <Glance>
          <div className="grid gap-3">
            {task}
            {tableList}
            {editor}
            {bar}
            {error ? <ErrorNote error={error} /> : said}
            {last && !error ? <RowsTable result={last.result} extra={last.verdict?.extra} label="What came back" /> : null}
            <HintsAndSolution hints={data.hints} solution={data.solution} mine={exercise.code} lang="sql" tries={exercise.tries}>
              {last && !ok && (error || last.verdict) ? <AskButton text={`I am working on this SQL exercise: ${data.task ?? data.title ?? ''}\n\nTables:\n\`\`\`sql\n${(data.schema ?? '').slice(0, 1500)}\n\`\`\`\nMy query:\n\`\`\`sql\n${exercise.code}\n\`\`\`\n${error ? `It stops with: ${error.text}` : last.verdict!.say}\n\nExplain what goes wrong without writing the solution.`}>Explain what goes wrong</AskButton> : null}
              {ok ? <AskButton icon="arrow-right" text={`I solved “${data.title ?? data.task ?? 'the SQL exercise'}”. Give me the next one, one step harder.`}>One step harder</AskButton> : null}
            </HintsAndSolution>
          </div>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
