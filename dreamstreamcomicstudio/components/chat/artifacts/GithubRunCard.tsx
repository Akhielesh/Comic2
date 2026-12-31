import React, { useState, useSyncExternalStore } from 'react';
import { AlertTriangle, Ban, Check, CheckCircle2, Circle, Clock, Copy, ExternalLink, GitBranch, Loader2, Minus, RefreshCw, TimerOff, X, XCircle } from 'lucide-react';
import type { GithubRunArtifact } from '../../../apiTypes';
import { isRunFinished, type GithubRunEnvironment, type GithubRunStatus, type GithubRunStep } from '../../../shared/github';
import { checkGithubRun, latestGithubRun, subscribeGithubRuns } from '../../../services/githubApi';
import { userFacingErrorMessage } from '../../../services/apiErrors';
import { cn } from '../../../lib/utils';
import { announce } from '../../ds/announce';
import { Button } from '../../ds/Button';
import { StatusChip } from '../../ds/StatusChip';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, STATUS_INK, TONE_TEXT, WRAP_TEXT, type StatusState } from '../studioDesign';
import { Surface, useCompact } from './kit';
import { GithubPageLink } from './GithubWorkspaceCard';
import { RUN_STATUS_WORDS } from './githubCards';

// One run of the code on the person's own GitHub Actions. A run that is still going is looked at again only when the
// person presses "Check again": nothing here asks the server by itself (CLAUDE.md "Keep it sleepable").

type Icon = React.ComponentType<{ className?: string }>;

const LINE = 'text-[13px] leading-5';
const SMALL = 'text-[12px] leading-[1.125rem]';

const Spinner: Icon = ({ className }) => <Loader2 className={cn('motion-safe:animate-spin', className)} />;

const STATUS: Record<GithubRunStatus, { state: StatusState; Icon: Icon }> = {
  queued: { state: 'waiting', Icon: Clock },
  running: { state: 'active', Icon: Spinner },
  passed: { state: 'healthy', Icon: CheckCircle2 },
  failed: { state: 'error', Icon: XCircle },
  cancelled: { state: 'waiting', Icon: Ban },
  timed_out: { state: 'attention', Icon: TimerOff },
  not_started: { state: 'attention', Icon: AlertTriangle }
};

const STEP: Record<GithubRunStep['status'], { word: string; state: StatusState; Icon: Icon }> = {
  waiting: { word: 'Waiting', state: 'waiting', Icon: Circle },
  running: { word: 'Running', state: 'active', Icon: Spinner },
  passed: { word: 'Passed', state: 'healthy', Icon: Check },
  failed: { word: 'Failed', state: 'error', Icon: X },
  skipped: { word: 'Skipped', state: 'waiting', Icon: Minus }
};

const NAMES: Record<string, string> = { node: 'Node', python: 'Python', go: 'Go', java: 'Java', postgres: 'PostgreSQL', redis: 'Redis', mysql: 'MySQL' };

/** "Node 22, PostgreSQL". Empty when the run needs nothing beyond the plain machine. */
export const environmentWords = (environment?: GithubRunEnvironment): string =>
  [
    ...Object.entries(environment?.languages ?? {}).map(([name, version]) => [NAMES[name] ?? name, version].filter(Boolean).join(' ')),
    ...(environment?.services ?? []).map((name) => NAMES[name] ?? name)
  ].join(', ');

/** "1 min 12 s", from the run's own times. */
export const runLength = (startedAt?: string, finishedAt?: string): string => {
  const seconds = Math.round((Date.parse(finishedAt ?? '') - Date.parse(startedAt ?? '')) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min${seconds % 60 ? ` ${seconds % 60} s` : ''}`;
};

const Output: React.FC<{ text: string; truncated: boolean }> = ({ text, truncated }) => {
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('yes');
      announce('Output copied.');
    } catch {
      setCopied('failed');
    }
  };
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2">
        <span className={cn(SMALL, 'font-medium', INK)}>
          Output{truncated ? <span className={cn('font-normal', MUTED)}> (the end of it; all of it is on GitHub)</span> : null}
        </span>
        <Button size="sm" variant="ghost" onClick={() => void copy()} className="-mr-2">
          {copied === 'yes' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {copied === 'yes' ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <pre
        tabIndex={0}
        role="region"
        aria-label="Output of the run"
        className={cn('m-0 max-h-64 overflow-auto overscroll-contain whitespace-pre border border-[var(--ds-hairline)] bg-[var(--ds-well)] px-2.5 py-2 font-mono text-[12px] leading-[1.125rem] [scrollbar-width:thin]', INK, RADIUS_CONTROL, FOCUS_RING)}
      >
        {text}
      </pre>
      {copied === 'failed' && (
        <p role="status" className={cn('mt-1', SMALL, MUTED)}>
          Your browser did not allow copying. Select the text instead.
        </p>
      )}
    </div>
  );
};

export const GithubRunCard: React.FC<{ data: GithubRunArtifact }> = ({ data }) => {
  const compact = useCompact();
  const run = useSyncExternalStore(
    subscribeGithubRuns,
    () => latestGithubRun(data),
    () => data
  );
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState<{ text: string; failed: boolean } | null>(null);

  const { Icon: StatusIcon, state } = STATUS[run.status] ?? STATUS.queued;
  const words = RUN_STATUS_WORDS[run.status] ?? 'Unknown';
  const finished = isRunFinished(run.status);
  const commands = Array.isArray(run.commands) ? run.commands : [];
  const steps = Array.isArray(run.steps) ? run.steps : [];
  const environment = environmentWords(run.environment);
  const took = runLength(run.startedAt, run.finishedAt);

  const check = async () => {
    if (!data.connectionId) return setNote({ text: 'This is a preview. In a chat, this looks at the run on GitHub.', failed: false });
    if (checking) return;
    setChecking(true);
    setNote(null);
    try {
      await checkGithubRun(run);
      const now = latestGithubRun(data);
      // The note speaks for itself; a finished run only changes its chip, so it is said.
      if (isRunFinished(now.status)) announce(`Run: ${RUN_STATUS_WORDS[now.status]}.`);
      else setNote({ text: 'Still going. Check again in a minute.', failed: false });
    } catch (err) {
      setNote({ text: userFacingErrorMessage(err, 'The run could not be read. Try again in a moment.'), failed: true });
    } finally {
      setChecking(false);
    }
  };

  const checkRow = !finished && (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" onClick={() => void check()} loading={checking}>
        {!checking && <RefreshCw aria-hidden="true" />}
        Check again
      </Button>
      {note && !note.failed && (
        <span role="status" className={cn('flex-1 basis-32', SMALL, WRAP_TEXT, MUTED)}>
          {note.text}
        </span>
      )}
    </div>
  );
  const failure = note?.failed && (
    <p role="alert" className={cn(LINE, WRAP_TEXT, TONE_TEXT.danger)}>
      {note.text}
    </p>
  );
  const page = (
    <GithubPageLink href={run.htmlUrl} className={cn('inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline coarse:min-h-11', SMALL, INK, FOCUS_RING)}>
      Open the run on GitHub <ExternalLink aria-hidden="true" className="size-3" />
    </GithubPageLink>
  );
  const why = run.message && <p className={cn(LINE, WRAP_TEXT, INK)}>{run.message}</p>;

  return (
    <Surface
      header={
        <div className="min-w-0">
          <h3 className={cn('text-sm font-semibold leading-5 tracking-tight', WRAP_TEXT, INK)}>{run.repo}</h3>
          <p className={cn('mt-0.5 flex min-w-0 items-start gap-1.5', SMALL, MUTED)}>
            <GitBranch aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span className={WRAP_TEXT}>
              <span className="sr-only">Branch </span>
              <span className={INK}>{run.branch}</span>
              {run.commitSha ? (
                <>
                  {' at '}
                  <span className="font-mono">{run.commitSha.slice(0, 7)}</span>
                </>
              ) : null}
            </span>
          </p>
        </div>
      }
      right={
        <StatusChip state={state} icon={<StatusIcon />}>
          {words}
        </StatusChip>
      }
    >
      {compact ? (
        <div className="min-w-0 space-y-2 px-3 pb-3">
          {commands.length > 0 && (
            <p className={cn('line-clamp-2 font-mono', SMALL, WRAP_TEXT, INK)}>
              {commands.join(' && ')}
            </p>
          )}
          {why}
          {failure}
          {checkRow}
          {page}
        </div>
      ) : (
        <div className="min-w-0 space-y-3 px-3 pb-3">
          {why}
          {commands.length > 0 && (
            <ol aria-label="Commands" className={cn('m-0 min-w-0 list-none space-y-0.5 bg-[var(--ds-well)] px-2.5 py-2 font-mono text-[12px] leading-[1.125rem]', INK, RADIUS_CONTROL)}>
              {commands.map((command, i) => (
                <li key={i} className="flex min-w-0 gap-2">
                  <span aria-hidden="true" className="shrink-0 select-none text-[var(--ds-muted)]">
                    $
                  </span>
                  <span className={cn('flex-1 whitespace-pre-wrap', WRAP_TEXT)}>{command}</span>
                </li>
              ))}
            </ol>
          )}
          {(environment || took) && (
            <p className={cn(SMALL, WRAP_TEXT, MUTED)}>
              {[environment && `On a fresh machine with ${environment}`, took && `took ${took}`].filter(Boolean).join(', ')}
            </p>
          )}
          {steps.length > 0 && (
            <ul aria-label="Steps" className="min-w-0 space-y-1">
              {steps.map((step, i) => {
                const look = STEP[step.status] ?? STEP.waiting;
                return (
                  <li key={i} className={cn('flex min-w-0 items-start gap-2', LINE)}>
                    <look.Icon aria-hidden="true" className={cn('mt-[3px] size-3.5 shrink-0', STATUS_INK[look.state])} />
                    <span className={cn('flex-1', WRAP_TEXT, INK)}>{step.name}</span>
                    <span className={cn('shrink-0', SMALL, MUTED)}>{look.word}</span>
                  </li>
                );
              })}
            </ul>
          )}
          {run.logTail && <Output text={run.logTail} truncated={!!run.logTruncated} />}
          {failure}
          {checkRow}
          {page}
        </div>
      )}
    </Surface>
  );
};
