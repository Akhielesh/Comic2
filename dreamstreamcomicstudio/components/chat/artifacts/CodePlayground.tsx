import React, { useMemo, useState } from 'react';
import type { CodeExerciseArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { runJavaScript, type JsRunResult } from '../../../services/jsRunner';
import { isPythonRuntimeLoaded, runPython } from '../../../services/pyRunner';
import { Icon } from '../../icons';
import { FADE_IN, STATUS_INK, WIDGET_BODY, WIDGET_LABEL, WIDGET_LEAD } from '../studioDesign';
import { Glance, Surface, SurfaceBody, useCompact, useWidgetView } from './kit';
import { CodeEditor } from './learn/CodeEditor';
import { codeLang } from './learn/codeTokens';
import { exerciseId, judge, readChecks, readError, solvedWords, withChecks, type CheckResult } from './learn/exercise';
import { Checks, EditorBar, ErrorNote, HintsAndSolution, useExercise } from './learn/ExerciseParts';
import { AskButton, CardHead, RichLine } from './learn/parts';

// Code someone writes and runs while learning. JavaScript runs in a worker of the browser, Python in the runtime the
// app brings along; other languages are shown and not run. The checks read the code's own names after each run and say
// in words what holds. Nothing is sent to a server.

interface Outcome {
  run: JsRunResult;
  results: CheckResult[] | null;
}

export const CodePlayground: React.FC<{ data: CodeExerciseArtifact }> = ({ data }) => {
  const compact = useCompact();
  const lang = codeLang(data.language);
  const runs = lang === 'javascript' || lang === 'python';
  const starter = data.starterCode || (lang === 'python' ? '# write Python here\nprint("hello")' : lang === 'javascript' ? '// write JavaScript here\nconsole.log("hello");' : '');
  const tests = useMemo(() => (data.tests ?? []).filter((t) => t?.say && (t.expr || t.prints)), [data.tests]);
  const exercise = useExercise(useMemo(() => exerciseId(['code', data.title, data.task, starter]), [data.title, data.task, starter]), starter);
  const [last, setLast] = useWidgetView<Outcome | null>('run', null);
  const [running, setRunning] = useState(false);

  const run = async () => {
    if (!exercise.code.trim() || running || !runs) return;
    setRunning(true);
    const mark = `@@checks-${Math.random().toString(36).slice(2)}@@`;
    const source = withChecks(exercise.code, lang as 'javascript' | 'python', tests, mark);
    let raw: JsRunResult;
    try {
      raw = await (lang === 'python' ? runPython(source) : runJavaScript(source));
    } catch (e) {
      raw = { logs: [], error: (e as Error)?.message || 'Could not run the code.' };
    }
    const { run: seen, readings } = readChecks(raw, mark);
    const results = tests.length ? judge(tests, readings, seen.logs.map((l) => l.text).join('\n')) : null;
    setLast({ run: seen, results });
    setRunning(false);
    exercise.tried(exercise.code, !!results?.length && results.every((r) => r.ok));
  };

  const results = last?.results ?? null;
  const good = results?.filter((r) => r.ok).length ?? 0;
  const solved = !!results?.length && good === results.length;
  const error = useMemo(() => (last?.run.error ? readError(last.run.error) : null), [last]);
  const name = lang === 'python' ? 'Python' : lang === 'javascript' ? 'JavaScript' : (data.language ?? 'Code');
  const verdict = !last ? (exercise.solvedOn ? solvedWords(exercise.solvedOn) : '') : solved ? (exercise.solvedOn ? solvedWords(exercise.solvedOn) : 'Everything holds.') : error ? '' : results ? (good ? `${good} of ${results.length} checks hold.` : results.length === 1 ? 'Not yet.' : `None of the ${results.length} checks holds yet.`) : '';
  const said = verdict ? (
    <p role="status" className={cn('m-0 flex items-start gap-2', FADE_IN, WIDGET_LEAD)}>
      <Icon name={solved || !last ? 'success' : 'wrong'} size={20} className={cn('mt-0.5 ds-pop', solved || !last ? STATUS_INK.healthy : STATUS_INK.error)} />
      <span className={solved ? 'font-semibold' : undefined}>{verdict}</span>
    </p>
  ) : null;
  const editor = (
    <CodeEditor value={exercise.code} onChange={exercise.edit} onRun={() => void run()} onLeave={exercise.keep} lang={lang} label={`Your ${name} code`} placeholder="Write code here…" readOnly={!runs} badLine={error?.line} rows={compact ? 3 : 5} short={compact} />
  );
  const bar = (
    <EditorBar
      exercise={exercise}
      onRun={runs ? () => void run() : undefined}
      running={running}
      note={!runs ? `${name} cannot run here. The code is shown to read and copy.` : running && lang === 'python' && !isPythonRuntimeLoaded() ? 'The first run fetches Python, about 6 MB' : null}
    />
  );
  const logs = last?.run.logs ?? [];
  const printed = last && (logs.length || (!error && !tests.length)) ? (
    <div>
      <p className={cn('m-0 mb-1', WIDGET_LABEL)}>{logs.length ? 'It printed' : 'It ran and printed nothing.'}</p>
      {logs.length ? (
        <div role="log" aria-label="What it printed" dir="ltr" tabIndex={0} className="max-h-72 overflow-y-auto border-s-2 border-[var(--ds-hairline)] ps-3 font-mono text-[length:var(--ds-text-base)] leading-6">
          {logs.map((l, i) => <div key={i} className={cn('whitespace-pre-wrap break-words', l.level === 'error' ? STATUS_INK.error : l.level === 'warn' ? STATUS_INK.attention : undefined)}>{l.text || ' '}</div>)}
        </div>
      ) : null}
    </div>
  ) : null;

  if (compact) {
    const first = results?.find((r) => !r.ok);
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <Glance>
            <div className="grid gap-2.5">
              {data.task ? <p className={cn('m-0', WIDGET_LEAD)}><RichLine>{data.task}</RichLine></p> : null}
              {editor}
              {bar}
              {error ? <ErrorNote error={error} /> : said}
              {first && !error ? <Checks tests={[first]} results={[first]} /> : null}
              {!tests.length && !error ? printed : null}
            </div>
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  return (
    <Surface>
      <CardHead title={data.title || 'Code practice'} sub={[name, tests.length ? `${tests.length} check${tests.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ')} />
      <SurfaceBody>
        <Glance>
          <div className="grid gap-3">
            {data.instructions ? <p className={cn('m-0', WIDGET_LABEL)}><RichLine>{data.instructions}</RichLine></p> : null}
            {data.task ? <p className={cn('m-0', WIDGET_LEAD)}><RichLine>{data.task}</RichLine></p> : null}
            {editor}
            {bar}
            {error ? <ErrorNote error={error} /> : said}
            <div className={cn('grid gap-x-8 gap-y-3', tests.length > 0 && printed && '[@container_glance_(min-width:40rem)]:grid-cols-2')}>
              {tests.length ? (
                <div>
                  <p className={cn('m-0 mb-1.5', WIDGET_LABEL)}>{last ? 'Checks' : 'After a run this should be true'}</p>
                  <Checks tests={tests} results={error ? null : results} />
                </div>
              ) : null}
              {printed}
            </div>
            <HintsAndSolution hints={data.hints} solution={data.solution} mine={exercise.code} lang={lang} tries={exercise.tries}>
              {last && !solved && (error || results) ? <AskButton text={`I am working on this exercise: ${data.task ?? data.title ?? ''}\n\nMy code:\n\`\`\`${lang}\n${exercise.code}\n\`\`\`\n${error ? `It stops with: ${error.text}` : `This does not hold yet: ${results!.filter((r) => !r.ok).map((r) => r.say).join('; ')}`}\n\nExplain what goes wrong without writing the solution.`}>Explain what goes wrong</AskButton> : null}
              {solved ? <AskButton icon="arrow-right" text={`I solved “${data.title ?? data.task ?? 'the exercise'}”. Give me the next exercise, one step harder.`}>One step harder</AskButton> : null}
            </HintsAndSolution>
          </div>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
