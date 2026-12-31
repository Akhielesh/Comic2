import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CircleDot, ExternalLink, FolderGit2, FolderPlus, GitMerge, Github, Globe, Lock, ShieldCheck, Workflow } from 'lucide-react';
import type { GithubActionArtifact } from '../../../apiTypes';
import { WORK_BRANCH_PREFIX, isGithubLink, newRepoName, parseRepoName, type GithubActionRequest, type GithubActionResult, type GithubReviewedFile } from '../../../shared/github';
import { approvalOutcome, approveGithubAction, type GithubApproval } from '../../../services/githubApi';
import { userFacingErrorMessage } from '../../../services/apiErrors';
import { beginArtifactWrite, endArtifactWrite, isArtifactWriteInFlight } from '../../../services/chatStreams';
import type { ChatArtifactState } from '../../../services/chatStorage';
import type { ConnectionSummary } from '../../../services/connectorsApi';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Segmented } from '../../ds/Segmented';
import { GithubConnectPanel, GithubPoints } from '../../connectors/GithubConnectPanel';
import { useGithubConnect } from '../../connectors/useGithubConnect';
import { FOCUS_RING, INK, MUTED, RADIUS_CONTROL, RADIUS_PILL, STATUS_INK, STATUS_SURFACE, TONE_TEXT, WRAP_TEXT } from '../studioDesign';
import { Surface, SurfaceSubtitle, SurfaceTitle, useCompact } from './kit';
import { SettledArtifactLine, requestSettleFocus } from './CalendarEventDraft';
import type { ArtifactTurn } from './ChatArtifacts';
import { GITHUB_ACTION, actionTitle, hasHiddenCharacters, requestLink, requestRepo, spelledOut, textPieces } from './githubCards';

// The card a GitHub tool emits when something waits for the person: connecting the account, creating a repository,
// allowing one, merging, opening an issue, or changing a file GitHub runs by itself. It says exactly what the button
// will do, and nothing happens until it is pressed.
//
// ONCE, like the calendar card (CalendarEventDraft.tsx): the outcome is kept on the chat turn (`turn.settle`), `pending`
// before the write and `done` after it, so a reload or another device never offers it again. When no answer came back
// the card says it may already have happened. When GitHub is not linked the card links it first and then shows the same
// request, with its own button: signing in is never the yes to the request itself.

type Kind = GithubActionRequest['kind'];

const LINE = 'text-[13px] leading-5';
const SMALL = 'text-[12px] leading-[1.125rem]';
const TEXT_LINK = `inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline coarse:min-h-11 ${INK} ${FOCUS_RING}`;

const ICONS: Record<Kind, React.ComponentType<{ className?: string }>> = {
  connect: Github,
  create_repo: FolderPlus,
  allow_repo: FolderGit2,
  merge_pull: GitMerge,
  create_issue: CircleDot,
  commit_automation: Workflow
};

const BUTTON: Record<Exclude<Kind, 'connect'>, string> = {
  create_repo: 'Create repository',
  allow_repo: 'Allow',
  merge_pull: 'Merge',
  create_issue: 'Open issue',
  commit_automation: 'Approve and commit'
};

/** What the chat hears once it is done, so the agent goes on. A merge and an issue are an end in themselves. */
const goAhead = (request: GithubApproval, result: GithubActionResult | undefined): string | null => {
  const repo = result?.repo || requestRepo(request);
  if (request.kind === 'create_repo') return `I created ${repo} on GitHub. Go ahead.`;
  if (request.kind === 'allow_repo') return `You can work in ${repo} now. Go ahead.`;
  if (request.kind === 'commit_automation') return `I approved the workflow change on ${request.branch} in ${repo}. Go ahead.`;
  return null;
};
const sendToChat = (text: string): void => {
  window.dispatchEvent(new CustomEvent('dreamstream:send', { detail: { text } }));
};

// --- Settled: one line, no controls --------------------------------------------------------------------------------

/** True when the card is over: done, perhaps done, or left behind. Never while it is signing in or writing. */
export const githubActionSettled = (data: GithubActionArtifact, turn?: ArtifactTurn): boolean => {
  if (!turn || turn.writing || !data?.request) return false;
  return turn.state?.status === 'done' || turn.state?.status === 'pending' || turn.passed;
};

const DONE: { [K in Kind]: (request: Extract<GithubActionRequest, { kind: K }>, repo: string) => { text: string; detail?: string } } = {
  connect: () => ({ text: 'GitHub connected' }),
  create_repo: (_, repo) => ({ text: `Created ${repo}` }),
  allow_repo: (_, repo) => ({ text: `You allowed work in ${repo}` }),
  merge_pull: (r) => ({ text: `Merged #${r.number} into ${r.baseBranch}`, detail: r.title }),
  create_issue: (r, repo) => ({ text: `Opened an issue in ${repo}`, detail: r.title }),
  commit_automation: (r, repo) => ({ text: `Committed the workflow change to ${r.branch}`, detail: repo })
};
const PENDING: { [K in Kind]: (request: Extract<GithubActionRequest, { kind: K }>, repo: string) => string } = {
  connect: () => 'GitHub may already be connected — ask again to go on',
  create_repo: (_, repo) => `${repo} may already have been created — check GitHub before asking again`,
  allow_repo: (_, repo) => `${repo} may already be allowed — ask again if the agent cannot work in it`,
  merge_pull: (r) => `#${r.number} may already have been merged — check GitHub before asking again`,
  create_issue: (_, repo) => `The issue may already have been opened in ${repo} — check GitHub before asking again`,
  commit_automation: (r) => `The workflow change may already have been committed to ${r.branch} — check GitHub before asking again`
};
const PASSED: { [K in Kind]: (request: Extract<GithubActionRequest, { kind: K }>, repo: string) => string } = {
  connect: () => 'GitHub not connected — you moved on',
  create_repo: (_, repo) => `${repo} not created — you moved on`,
  allow_repo: (_, repo) => `${repo} not allowed — you moved on`,
  merge_pull: (r) => `#${r.number} not merged — you moved on`,
  create_issue: () => 'Issue not opened — you moved on',
  commit_automation: () => 'Workflow change not committed — you moved on'
};

const Settled: React.FC<{ data: GithubActionArtifact; turn: ArtifactTurn }> = ({ data, turn }) => {
  const { request } = data;
  const state = turn.state;
  const saved = isGithubLink(state?.result?.htmlLink) ? state?.result?.htmlLink : undefined;
  // The page that was made knows the full name, also when the account was only linked in this card.
  const repo = (saved && parseRepoName(saved.replace(/^https:\/\/github\.com\//, '').split('/').slice(0, 2).join('/'))?.full) || requestRepo(request, data.account);
  const href = saved ?? requestLink(request);
  const link = href ? { href, label: 'GitHub' } : undefined;
  const common = { focusKey: turn.writeKey, type: GITHUB_ACTION, link };
  if (state?.status === 'done') return <SettledArtifactLine {...common} tone="success" {...(DONE[request.kind] as (r: GithubActionRequest, repo: string) => { text: string; detail?: string })(request, repo)} />;
  if (state?.status === 'pending') return <SettledArtifactLine {...common} tone="warning" text={(PENDING[request.kind] as (r: GithubActionRequest, repo: string) => string)(request, repo)} />;
  return <SettledArtifactLine {...common} tone="neutral" text={(PASSED[request.kind] as (r: GithubActionRequest, repo: string) => string)(request, repo)} />;
};

// --- What each request says ----------------------------------------------------------------------------------------

/** Text as GitHub will get it: a character that does not show stands there by name, so it cannot be read past. */
const Exact: React.FC<{ text: string }> = ({ text }) => (
  <>
    {textPieces(text).map((piece, i) =>
      typeof piece === 'string' ? (
        piece
      ) : (
        <span key={i} data-hidden-character="" className={cn('mx-0.5 border px-1 font-mono text-[11px]', RADIUS_PILL, STATUS_SURFACE.attention, STATUS_INK.attention)}>
          {piece.hidden}
        </span>
      )
    )}
  </>
);

const HiddenNote: React.FC<{ of: readonly unknown[]; className?: string }> = ({ of, className }) =>
  of.some(hasHiddenCharacters) ? (
    <p className={cn(SMALL, WRAP_TEXT, TONE_TEXT.warning, className)}>
      This text has characters that do not show, or that change the order it reads in. Their names, such as U+202E, stand in their place.
    </p>
  ) : null;

const Facts: React.FC<{ rows: { label: string; value: React.ReactNode }[] }> = ({ rows }) => (
  <dl className={cn('grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1', LINE)}>
    {rows.map(({ label, value }) => (
      <React.Fragment key={label}>
        <dt className={MUTED}>{label}</dt>
        <dd className={cn('m-0', WRAP_TEXT, INK)}>{value}</dd>
      </React.Fragment>
    ))}
  </dl>
);

const Callout: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className={cn('flex min-w-0 items-start gap-2 border px-2.5 py-2', LINE, RADIUS_CONTROL, STATUS_SURFACE.attention)}>
    <AlertTriangle aria-hidden="true" className={cn('mt-[3px] size-3.5 shrink-0', STATUS_INK.attention)} />
    <div className={cn('flex-1 space-y-1', WRAP_TEXT, INK)}>{children}</div>
  </div>
);

const RepoName: React.FC<{ repo: string }> = ({ repo }) => <p className={cn('text-[14px] font-semibold leading-5', WRAP_TEXT, INK)}>{repo}</p>;

/** What the yes to one repository covers, the same for a new one and for one that was there. */
const WorkTerms: React.FC<{ commits: string; isPrivate?: boolean; compact: boolean }> = ({ commits, isPrivate, compact }) => (
  <>
    <p className={cn(LINE, MUTED)}>The agent may then, without asking each time:</p>
    <GithubPoints
      items={[
        commits,
        'Open pull requests, as drafts where GitHub allows them.',
        // Machines for a public repository's runs are free.
        `Run its code in GitHub Actions${isPrivate === false ? '' : ', on its owner’s Actions minutes'}.`,
        'Start the repository’s own workflows with a commit or a pull request. They run that code and can use the repository’s secrets. Other services connected to it may start too.'
      ]}
    />
    {!compact && <p className={cn(SMALL, WRAP_TEXT, MUTED)}>Merging, opening an issue and changing a workflow file still ask you. You can take this back in Settings → Connectors.</p>}
  </>
);

const RUNS_BY_ITSELF = 'GitHub runs workflow files by itself, with the repository’s secrets.';

const ReviewedFile: React.FC<{ file: GithubReviewedFile; compact: boolean }> = ({ file, compact }) => {
  const content = file.content;
  const lineCount = typeof content === 'string' ? content.replace(/\n$/, '').split('\n').length : 0;
  return (
    <li className={cn('min-w-0 overflow-hidden border border-[var(--ds-hairline)]', RADIUS_CONTROL)}>
      <div className={cn('flex min-w-0 flex-wrap items-baseline gap-x-2 bg-[var(--ds-well)] px-2.5 py-1.5', content !== null && 'border-b border-[var(--ds-hairline-soft)]')}>
        <span className={cn('flex-1 basis-40 font-mono text-[12px] leading-[1.125rem]', WRAP_TEXT, INK)}>
          <Exact text={file.path} />
        </span>
        <span className={cn('shrink-0', SMALL, MUTED)}>{content === null ? 'Will be deleted' : `${lineCount} line${lineCount === 1 ? '' : 's'}`}</span>
      </div>
      <HiddenNote of={[file.path, content]} className="px-2.5 py-1.5" />
      {typeof content === 'string' && (
        // Long lines wrap: nothing of the file may lie outside the box the person reads.
        <pre
          tabIndex={0}
          role="region"
          aria-label={`Text of ${spelledOut(file.path)}`}
          className={cn('m-0 overflow-y-auto overscroll-contain whitespace-pre-wrap px-2.5 py-2 font-mono text-[12px] leading-[1.125rem] [scrollbar-width:thin]', compact ? 'max-h-40' : 'max-h-80', WRAP_TEXT, INK, FOCUS_RING)}
        >
          <Exact text={content} />
        </pre>
      )}
    </li>
  );
};

const PullLink: React.FC<{ repo: string; number: number }> = ({ repo, number }) => {
  const href = `https://github.com/${repo}/pull/${number}/files`;
  return isGithubLink(href) ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn(LINE, TEXT_LINK)}>
      Read the changes on GitHub <ExternalLink aria-hidden="true" className="size-3.5" />
    </a>
  ) : null;
};

const RequestBody: React.FC<{
  request: GithubActionRequest;
  account?: string;
  compact: boolean;
  isPrivate: boolean;
  onPrivate: (next: boolean) => void;
  locked: boolean;
}> = ({ request, account, compact, isPrivate, onPrivate, locked }) => {
  switch (request.kind) {
    case 'connect':
      return <p className={cn(LINE, WRAP_TEXT, INK)}>Link your GitHub account, and the agent can write code in your repositories, open pull requests and run it in GitHub Actions.</p>;
    case 'create_repo': {
      const owner = request.owner && request.owner.toLowerCase() !== account?.toLowerCase() ? request.owner : undefined;
      return (
        <>
          <Facts
            rows={[
              { label: 'Name', value: <span className="font-semibold">{newRepoName(request.name) || request.name}</span> },
              { label: 'Owner', value: request.owner || account || 'Your GitHub account' },
              ...(request.description ? [{ label: 'About', value: <Exact text={request.description} /> }] : [])
            ]}
          />
          <HiddenNote of={[request.description]} />
          <div className="min-w-0 space-y-1.5">
            <Segmented
              label="Who can see it"
              size="sm"
              value={isPrivate ? 'private' : 'public'}
              onChange={(v) => onPrivate(v === 'private')}
              disabled={locked}
              options={[
                { value: 'private', label: 'Private', icon: <Lock /> },
                { value: 'public', label: 'Public', icon: <Globe /> }
              ]}
            />
            <p className={cn(LINE, WRAP_TEXT, INK)}>
              {!isPrivate
                ? 'Public: anyone on the internet can see the code.'
                : owner
                  ? `Private: only people ${owner} gives access to can see it. In an organisation, that is every member by default.`
                  : 'Private: only you and the people you invite can see it.'}
            </p>
          </div>
          <WorkTerms commits={`Commit to its default branch and to ${WORK_BRANCH_PREFIX} branches.`} isPrivate={isPrivate} compact={compact} />
        </>
      );
    }
    case 'allow_repo':
      return (
        <>
          <div>
            <RepoName repo={request.repo} />
            {request.private !== undefined && <p className={cn(SMALL, MUTED)}>{request.private ? 'Private repository' : 'Public repository'}</p>}
          </div>
          {request.empty && <p className={cn(LINE, WRAP_TEXT, INK)}>It is empty, so Allow also adds a first README.</p>}
          {/* An empty one gets its README on the default branch, and may be one that was made from here. */}
          <WorkTerms commits={`Commit to ${WORK_BRANCH_PREFIX} branches${request.empty ? '' : ', never to its default branch'}.`} isPrivate={request.private} compact={compact} />
        </>
      );
    case 'merge_pull': {
      const automation = (Array.isArray(request.automationPaths) ? request.automationPaths : []).filter((path) => typeof path === 'string');
      return (
        <>
          <div className="min-w-0">
            <p className={cn('text-[14px] font-semibold leading-5', WRAP_TEXT, INK)}>
              #{request.number} <Exact text={request.title} />
            </p>
            <p className={cn(SMALL, WRAP_TEXT, MUTED)}>{request.repo}</p>
          </div>
          <HiddenNote of={[request.title, request.baseBranch, ...automation]} />
          {(automation.length > 0 || request.filesTruncated) && (
            <Callout>
              <p>
                {RUNS_BY_ITSELF} {automation.length > 0 ? 'This pull request changes:' : 'This pull request changes more files than could be checked here, so there may be some among them.'}
              </p>
              {automation.length > 0 && (
                <ul aria-label="Workflow files it changes" className="space-y-0.5 font-mono text-[12px] leading-[1.125rem]">
                  {automation.map((path) => (
                    <li key={path}>
                      <Exact text={path} />
                    </li>
                  ))}
                </ul>
              )}
              <p>{automation.length > 0 && request.filesTruncated ? 'There may be more: it changes more files than could be checked here. ' : ''}Read them on GitHub before you merge.</p>
            </Callout>
          )}
          <GithubPoints
            items={[
              ...(request.draft ? ['Marks it ready for review first: it is still a draft.'] : []),
              <>
                Merges it into{' '}
                <span className="font-semibold">
                  <Exact text={request.baseBranch} />
                </span>
                .
              </>
            ]}
          />
          {request.headSha && !compact && (
            <p className={cn(SMALL, WRAP_TEXT, MUTED)}>
              At commit <span className="font-mono">{request.headSha.slice(0, 7)}</span>.
            </p>
          )}
          <PullLink repo={request.repo} number={request.number} />
        </>
      );
    }
    case 'create_issue':
      return (
        <>
          <div className="min-w-0">
            <p className={cn('text-[14px] font-semibold leading-5', WRAP_TEXT, INK)}>
              <Exact text={request.title} />
            </p>
            <p className={cn(SMALL, WRAP_TEXT, MUTED)}>New issue in {request.repo}. Everyone who can see the repository can read it.</p>
          </div>
          <HiddenNote of={[request.title, request.body]} />
          {request.body && (
            <div
              tabIndex={0}
              role="region"
              aria-label="Text of the issue"
              className={cn('overflow-y-auto overscroll-contain whitespace-pre-wrap border border-[var(--ds-hairline)] bg-[var(--ds-well)] px-2.5 py-2 [scrollbar-width:thin]', compact ? 'max-h-32' : 'max-h-72', LINE, WRAP_TEXT, INK, RADIUS_CONTROL, FOCUS_RING)}
            >
              <Exact text={request.body} />
            </div>
          )}
        </>
      );
    case 'commit_automation':
      return (
        <>
          <Callout>{RUNS_BY_ITSELF} Read every file here before you approve.</Callout>
          <Facts
            rows={[
              { label: 'Repository', value: request.repo },
              { label: 'Branch', value: <Exact text={request.baseBranch ? `${request.branch} (new, starts from ${request.baseBranch})` : request.branch} /> },
              { label: 'Message', value: <span className="whitespace-pre-wrap"><Exact text={request.message} /></span> }
            ]}
          />
          <HiddenNote of={[request.branch, request.baseBranch, request.message]} />
          <ul className="min-w-0 space-y-2">
            {(Array.isArray(request.files) ? request.files : []).map((file) => (
              <ReviewedFile key={file.path} file={file} compact={compact} />
            ))}
          </ul>
        </>
      );
    default:
      return <p className={cn(LINE, WRAP_TEXT, MUTED)}>This page is older than this request. Reload it to see what it asks.</p>;
  }
};

// --- The live card -------------------------------------------------------------------------------------------------

const Live: React.FC<{ data: GithubActionArtifact; turn?: ArtifactTurn }> = ({ data, turn }) => {
  const { request } = data;
  const compact = useCompact();
  const Icon = ICONS[request.kind] ?? Github;
  const [isPrivate, setPrivate] = useState(request.kind === 'create_repo' ? request.private !== false : false);
  // The card came without an account, or its account stopped working when it was used.
  const [needsLink, setNeedsLink] = useState(!data.connectionId);
  const [signedOut, setSignedOut] = useState(false);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const linking = request.kind === 'connect' || needsLink;
  const github = useGithubConnect({ enabled: !!turn && linking });

  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const latestTurn = useRef(turn);
  latestTurn.current = turn;

  // Signing in takes a while: the card must not fold into its settled line under the open window.
  const signingIn = github.busy !== null;
  const writeKey = turn?.writeKey;
  useEffect(() => {
    if (!signingIn || !writeKey) return;
    beginArtifactWrite(writeKey);
    return () => endArtifactWrite(writeKey);
  }, [signingIn, writeKey]);

  const linked = github.link.state === 'linked' ? github.link.connection : null;
  const connectionId = linking ? linked?.id : data.connectionId;
  // The login, not the display name: it is part of a repository's address, and tells an own one from an organisation's.
  const account = (linking && linked ? linked.accountIdentifier : data.account) || undefined;
  /** Another copy of this card, or a view that has gone, is writing. */
  const elsewhere = !!turn?.writing && !acting && !signingIn;

  const finishConnect = (connection: ConnectionSummary) => {
    if (request.kind !== 'connect') return;
    const at = latestTurn.current;
    if (!at) return;
    const here = mounted.current;
    if (here) requestSettleFocus(at.writeKey);
    const login = connection.accountIdentifier;
    const page = `https://github.com/${login}`;
    at.settle({ status: 'done', at: Date.now(), ...(isGithubLink(page) && /^[\w-]+$/.test(login) ? { result: { htmlLink: page } } : {}) });
    // The person has already gone on to something else: linking the account must not speak for them there.
    if (here && !at.passed) sendToChat('GitHub is connected. Go ahead.');
  };

  const approve = async () => {
    if (request.kind === 'connect') return;
    if (!turn) return setNote('This is a preview. In a chat, this button does it on GitHub.');
    if (!connectionId || acting || turn.writing || isArtifactWriteInFlight(turn.writeKey)) return;
    if (navigator.onLine === false) return setError('You are offline. Nothing was sent.');
    const asked: GithubApproval = request.kind === 'create_repo' ? { ...request, private: isPrivate } : request;
    setActing(true);
    setError(null);
    beginArtifactWrite(turn.writeKey);
    // Recorded BEFORE the write, with the page to look at if its answer never comes back here.
    const expected = asked.kind === 'create_repo' ? parseRepoName(`${asked.owner || account || ''}/${newRepoName(asked.name)}`)?.full : undefined;
    const settle = (status: ChatArtifactState['status'], htmlLink?: string) => turn.settle({ status, at: Date.now(), ...(htmlLink ? { result: { htmlLink } } : {}) });
    settle('pending', expected && `https://github.com/${expected}`);
    let said: string | null = null;
    try {
      const result = await approveGithubAction(connectionId, asked);
      if (mounted.current) requestSettleFocus(turn.writeKey);
      settle('done', isGithubLink(result?.htmlUrl) ? result.htmlUrl : undefined);
      if (mounted.current && !latestTurn.current?.passed) said = goAhead(asked, result);
    } catch (err) {
      if (approvalOutcome(err) === 'lost') {
        // It may have been done: the pending mark stays, and the card says so.
        if (mounted.current) requestSettleFocus(turn.writeKey);
      } else {
        turn.settle(null);
        const status = (err as { status?: number }).status;
        if ((status === 401 || status === 404) && (await github.isGone(connectionId))) {
          setNeedsLink(true);
          setSignedOut(true);
        } else setError(userFacingErrorMessage(err, 'GitHub did not accept that. Nothing was changed.'));
      }
    } finally {
      endArtifactWrite(turn.writeKey);
      setActing(false);
    }
    if (said) sendToChat(said);
  };

  const busy = acting || elsewhere;
  const showPanel = linking && !linked;

  return (
    <Surface
      header={
        <>
          <SurfaceTitle>{actionTitle(request.kind)}</SurfaceTitle>
          <SurfaceSubtitle>{account ? `GitHub, as ${account}` : 'GitHub'}</SurfaceSubtitle>
        </>
      }
      right={<Icon aria-hidden="true" className="mt-0.5 size-4 text-[var(--ds-muted)]" />}
    >
      <div className={cn('min-w-0 px-3 pb-3', compact ? 'space-y-2' : 'space-y-3')}>
        <RequestBody request={request} account={account} compact={compact} isPrivate={isPrivate} onPrivate={setPrivate} locked={busy} />

        <div className="min-w-0 space-y-2 border-t border-[var(--ds-hairline-soft)] pt-3">
          {signedOut && showPanel && <Callout>GitHub no longer accepts the saved sign-in. Connect again, then press the button.</Callout>}
          {showPanel && !signedOut && request.kind !== 'connect' && (
            <p className={cn(LINE, WRAP_TEXT, MUTED)}>Connect your GitHub account first. This request stays here and still waits for you.</p>
          )}
          {request.kind === 'connect' && linked ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('flex flex-1 basis-40 items-start gap-2', LINE, WRAP_TEXT, INK)}>
                <ShieldCheck aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', TONE_TEXT.success)} />
                GitHub is connected.
              </span>
              <Button disabled={elsewhere} onClick={() => finishConnect(linked)}>
                Continue
              </Button>
            </div>
          ) : showPanel ? (
            <GithubConnectPanel github={github} preview={!turn} brief={request.kind !== 'connect'} onConnected={finishConnect} />
          ) : (
            <div className="flex justify-end">
              <Button onClick={() => void approve()} loading={busy}>
                {BUTTON[request.kind as Exclude<Kind, 'connect'>] ?? 'Approve'}
              </Button>
            </div>
          )}
          {note && (
            <p role="status" className={cn(LINE, WRAP_TEXT, MUTED)}>
              {note}
            </p>
          )}
          {error && (
            <p role="alert" className={cn(LINE, WRAP_TEXT, TONE_TEXT.danger)}>
              {error}
            </p>
          )}
        </div>
      </div>
    </Surface>
  );
};

export const GithubActionCard: React.FC<{ data: GithubActionArtifact; turn?: ArtifactTurn }> = ({ data, turn }) => {
  if (!data?.request) return null;
  if (turn && githubActionSettled(data, turn)) return <Settled data={data} turn={turn} />;
  return <Live data={data} turn={turn} />;
};
