import React, { useState } from 'react';
import { ArrowRight, Cloud, FileMinus2, FilePenLine, FilePlus2, GitBranch, GitCommitHorizontal, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, Github, Globe, Lock, PencilLine } from 'lucide-react';
import type { GithubWorkspaceArtifact } from '../../../apiTypes';
import { githubLinks, isGithubLink, type GithubFileChange } from '../../../shared/github';
import { cn } from '../../../lib/utils';
import { Button, buttonClasses, labelChildren } from '../../ds/Button';
import { StatusChip } from '../../ds/StatusChip';
import { FOCUS_RING, INK, MUTED, TONE_TEXT, WRAP_TEXT, type StatusState } from '../studioDesign';
import { Surface, useCompact } from './kit';

// Where the agent is working: the repository, its branch, what changed on it and the pull request, with the three ways to
// open it. An answer with several commits shows one of these (githubCards.ts shownGithubCards).

const LINE = 'text-[13px] leading-5';
const SMALL = 'text-[12px] leading-[1.125rem]';
/** Files listed before "Show all". */
const SHOWN_FILES = 8;

/** A link to one of GitHub's own pages, or nothing: whatever the data says, no other address is opened from a card. */
export const GithubPageLink: React.FC<{ href?: string; className?: string; children: React.ReactNode }> = ({ href, className, children }) =>
  isGithubLink(href) ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  ) : null;

const inkLink = `underline-offset-2 hover:underline ${FOCUS_RING}`;

const FILE: Record<GithubFileChange['status'], { word: string; Icon: React.ComponentType<{ className?: string }> }> = {
  added: { word: 'New', Icon: FilePlus2 },
  modified: { word: 'Changed', Icon: FilePenLine },
  deleted: { word: 'Deleted', Icon: FileMinus2 }
};

type Pull = NonNullable<GithubWorkspaceArtifact['pull']>;
const pullLook = (pull: Pull): { word: string; state: StatusState; Icon: React.ComponentType<{ className?: string }> } =>
  pull.state === 'merged'
    ? { word: 'Merged', state: 'healthy', Icon: GitMerge }
    : pull.state === 'closed'
      ? { word: 'Closed', state: 'waiting', Icon: GitPullRequestClosed }
      : pull.draft
        ? { word: 'Draft', state: 'waiting', Icon: GitPullRequestDraft }
        : { word: 'Open', state: 'active', Icon: GitPullRequest };

const plural = (n: number, one: string): string => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;

/** "+12 −3", said in words to a screen reader. A count nobody sent is not made up. */
const LineCounts: React.FC<{ additions?: number; deletions?: number }> = ({ additions, deletions }) => {
  if (additions === undefined && deletions === undefined) return null;
  const said = [additions === undefined ? '' : `${plural(additions, 'line')} added`, deletions === undefined ? '' : `${plural(deletions, 'line')} removed`].filter(Boolean).join(', ');
  return (
    <span className={cn('shrink-0 tabular-nums', SMALL)}>
      <span className="sr-only">{said}</span>
      <span aria-hidden="true" className="inline-flex gap-1.5">
        {additions !== undefined && <span className={TONE_TEXT.success}>+{additions.toLocaleString()}</span>}
        {deletions !== undefined && <span className={TONE_TEXT.danger}>−{deletions.toLocaleString()}</span>}
      </span>
    </span>
  );
};

const total = (changes: readonly GithubFileChange[], key: 'additions' | 'deletions'): number | undefined => {
  const known = changes.map((c) => c[key]).filter((n): n is number => typeof n === 'number');
  return known.length === changes.length && known.length > 0 ? known.reduce((a, b) => a + b, 0) : undefined;
};

const FileRow: React.FC<{ change: GithubFileChange }> = ({ change }) => {
  const { word, Icon } = FILE[change.status] ?? FILE.modified;
  return (
    <li className="flex min-w-0 items-start gap-2 py-1">
      <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-[var(--ds-muted)]" />
      {/* On a narrow card the word and the counts go under the path, so a path is not squeezed into a column. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
        <span className={cn('flex-1 basis-56 font-mono', SMALL, WRAP_TEXT, INK, change.status === 'deleted' && 'line-through decoration-[var(--ds-muted)]')}>{change.path}</span>
        <span className="flex shrink-0 items-baseline gap-2">
          <span className={cn(SMALL, MUTED)}>{word}</span>
          <LineCounts additions={change.additions} deletions={change.deletions} />
        </span>
      </span>
    </li>
  );
};

export const GithubWorkspaceCard: React.FC<{ data: GithubWorkspaceArtifact }> = ({ data }) => {
  const compact = useCompact();
  const [all, setAll] = useState(false);
  const { repo, branch, baseBranch, commit, pull } = data;
  const changes = Array.isArray(data.changes) ? data.changes : [];
  const links = githubLinks(repo, branch);
  const look = pull ? pullLook(pull) : null;
  const shown = all ? changes : changes.slice(0, SHOWN_FILES);

  const summary = changes.length > 0 && (
    <span className="inline-flex min-w-0 items-baseline gap-2">
      <span className={cn(LINE, INK)}>{plural(changes.length, 'file')} changed</span>
      <LineCounts additions={total(changes, 'additions')} deletions={total(changes, 'deletions')} />
    </span>
  );
  const pullRow = pull && look && (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <GithubPageLink href={`https://github.com/${repo}/pull/${pull.number}`} className={cn('flex-1 basis-40', LINE, WRAP_TEXT, INK, inkLink)}>
        <span className="sr-only">Pull request </span>#{pull.number} {pull.title}
      </GithubPageLink>
      <StatusChip state={look.state} icon={<look.Icon />} className="shrink-0">
        {look.word}
        <span className="sr-only"> pull request</span>
      </StatusChip>
    </div>
  );

  return (
    <Surface
      header={
        <div className="min-w-0">
          <h3 className={cn('text-sm font-semibold leading-5 tracking-tight', WRAP_TEXT, INK)}>{repo}</h3>
          <p className={cn('mt-0.5 flex min-w-0 items-start gap-1.5', SMALL, MUTED)}>
            <GitBranch aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span className={WRAP_TEXT}>
              <span className="sr-only">Branch </span>
              <span className={INK}>{branch}</span>
              {baseBranch && baseBranch !== branch ? ` from ${baseBranch}` : ''}
            </span>
          </p>
        </div>
      }
      right={
        data.private === undefined ? undefined : (
          <span className={cn('inline-flex items-center gap-1', SMALL, MUTED)}>
            {data.private ? <Lock aria-hidden="true" className="size-3" /> : <Globe aria-hidden="true" className="size-3" />}
            {data.private ? 'Private' : 'Public'}
          </span>
        )
      }
    >
      {compact ? (
        <div className="min-w-0 space-y-1.5 px-3 pb-3">
          {pullRow}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            {summary}
            <GithubPageLink href={links.repo} className={cn('inline-flex items-center gap-1 font-medium coarse:min-h-11', SMALL, INK, inkLink)}>
              Open on GitHub <ArrowRight aria-hidden="true" className="size-3" />
            </GithubPageLink>
          </div>
        </div>
      ) : (
        <div className="min-w-0 space-y-3 px-3 pb-3">
          {pullRow}
          {commit && (
            <p className={cn('flex min-w-0 items-start gap-2', LINE)}>
              <GitCommitHorizontal aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--ds-muted)]" />
              <span className={cn('flex-1', WRAP_TEXT, INK)}>
                <span className="sr-only">Last commit: </span>
                {commit.message.split('\n')[0]}
              </span>
              <GithubPageLink href={`https://github.com/${repo}/commit/${commit.sha}`} className={cn('shrink-0 font-mono', SMALL, MUTED, inkLink)}>
                <span className="sr-only">Commit </span>
                {commit.sha.slice(0, 7)}
              </GithubPageLink>
            </p>
          )}
          {changes.length > 0 && (
            <div className="min-w-0 border-t border-[var(--ds-hairline-soft)] pt-2">
              {summary}
              <ul className="mt-1 min-w-0">
                {shown.map((change) => (
                  <FileRow key={change.path} change={change} />
                ))}
              </ul>
              {changes.length > SHOWN_FILES && (
                <Button size="sm" variant="ghost" aria-expanded={all} onClick={() => setAll((v) => !v)} className="-ml-2">
                  {all ? 'Show fewer files' : `Show all ${changes.length} files`}
                </Button>
              )}
            </div>
          )}
          <div className="flex min-w-0 flex-wrap gap-2 border-t border-[var(--ds-hairline-soft)] pt-3">
            <GithubPageLink href={links.repo} className={buttonClasses({ variant: 'outline', size: 'sm' })}>
              {labelChildren(
                <>
                  <Github aria-hidden="true" />
                  Open on GitHub
                </>
              )}
            </GithubPageLink>
            <GithubPageLink href={links.editor} className={buttonClasses({ variant: 'outline', size: 'sm' })}>
              {labelChildren(
                <>
                  <PencilLine aria-hidden="true" />
                  Edit in browser
                </>
              )}
            </GithubPageLink>
            <GithubPageLink href={links.codespace} className={buttonClasses({ variant: 'outline', size: 'sm' })}>
              {labelChildren(
                <>
                  <Cloud aria-hidden="true" />
                  Run in Codespaces
                </>
              )}
            </GithubPageLink>
          </div>
        </div>
      )}
    </Surface>
  );
};
