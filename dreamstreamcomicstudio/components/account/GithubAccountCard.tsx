// "Linked accounts" on the DreamStream account page: GitHub, which Chat uses to write and run code in the person's own
// repositories. Linking, the repositories the agent may work in and unlinking are all here, through the one connect flow
// (components/connectors/useGithubConnect.ts). Hidden where the server has no GitHub connector.
import React, { Suspense, useId, useState } from 'react';
import { AlertTriangle, Check, Github } from 'lucide-react';
import { cn } from '../../lib/utils';
import { lazyImportWithRetry } from '../../services/lazyImportWithRetry';
import { reportAppCrash } from '../common/ErrorBoundary';
import { githubLogin, useGithubConnect } from '../connectors/useGithubConnect';
import { Button } from '../ds/Button';
import { Collapse } from '../ds/Collapse';
import { ErrorBoundary } from '../ds/ErrorBoundary';
import { ErrorState } from '../ds/ErrorState';
import { StatusChip } from '../ds/StatusChip';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../ds/AlertDialog';
import { MUTED, SECTION_CARD, SECTION_ICON_TILE, TONE_TEXT, WRAP_TEXT } from '../chat/studioDesign';

/** Only drawn once the card is opened, so the account page does not carry them. A part that did not load asks again when it is made anew. */
const lazyParts = () => ({
  ConnectPanel: lazyImportWithRetry(() => import('../connectors/GithubConnectPanel').then((m) => ({ default: m.GithubConnectPanel }))),
  Repositories: lazyImportWithRetry(() => import('../connectors/GithubRepositories').then((m) => ({ default: m.GithubRepositories })))
});

export const GithubAccountCard: React.FC = () => {
  const github = useGithubConnect();
  const { link } = github;
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [{ ConnectPanel, Repositories }, setParts] = useState(lazyParts);
  const panelId = useId();

  if (link.state === 'unavailable') return null;
  const connection = link.state === 'linked' || link.state === 'expired' ? link.connection : null;
  const linked = link.state === 'linked';

  const detail =
    link.state === 'checking'
      ? 'Checking…'
      : link.state === 'unknown'
        ? 'Couldn’t check right now.'
        : linked
          ? `Connected as ${githubLogin(link.connection)}`
          : link.state === 'expired'
            ? 'GitHub no longer accepts the saved sign-in. Connect again.'
            : 'Build in your own repositories from Chat: write code, run it, open pull requests.';

  return (
    <div className={SECTION_CARD} data-testid="github-account">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-[var(--ds-hairline)] px-4 py-3">
        <span className="text-[length:var(--ds-text-lg)] font-semibold leading-6 text-[var(--ds-ink)]">Linked accounts</span>
        <span className={cn('text-[length:var(--ds-text-sm)]', MUTED)}>Your accounts elsewhere that Chat may use for you</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <span className={cn(SECTION_ICON_TILE, 'size-10')} aria-hidden="true">
          <Github size={18} />
        </span>
        <span className="min-w-0 flex-1 basis-40">
          <span className="block font-semibold text-[var(--ds-ink)]">GitHub</span>
          <span className={cn('block text-[length:var(--ds-text-sm)]', WRAP_TEXT, MUTED)}>{detail}</span>
        </span>
        {linked && (
          <StatusChip state="healthy" icon={<Check />}>
            Connected
          </StatusChip>
        )}
        {link.state === 'expired' && (
          <StatusChip state="attention" icon={<AlertTriangle />}>
            Sign in again
          </StatusChip>
        )}
        {link.state === 'unknown' ? (
          <Button size="sm" variant="outline" onClick={() => void github.refresh()}>
            Try again
          </Button>
        ) : (
          <Button size="sm" variant="outline" disabled={link.state === 'checking'} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((v) => !v)}>
            {linked ? 'Manage' : 'Connect'}
          </Button>
        )}
      </div>
      <Collapse open={open && link.state !== 'unknown'} id={panelId}>
        <div className="space-y-4 border-t border-[var(--ds-hairline)] px-4 py-3">
          <ErrorBoundary
            onError={reportAppCrash}
            fallback={({ reset }) => (
              <ErrorState
                variant="inline"
                title="This part did not load"
                description="Check your connection, then try again."
                onRetry={() => {
                  setParts(lazyParts);
                  reset();
                }}
              />
            )}
          >
            <Suspense fallback={<p role="status" className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>Loading…</p>}>
              {linked ? <Repositories connectionId={link.connection.id} /> : <ConnectPanel github={github} onConnected={() => setOpen(true)} />}
            </Suspense>
          </ErrorBoundary>
          {connection && (
            <div className="space-y-2">
              <Button size="sm" variant="outline" loading={github.busy === 'leaving'} disabled={github.busy === 'window' || github.busy === 'token'} onClick={() => setAsking(true)}>
                Disconnect GitHub
              </Button>
              {linked && github.error && (
                <p role="alert" className={cn('m-0 text-[length:var(--ds-text-sm)]', WRAP_TEXT, TONE_TEXT.danger)}>
                  {github.error}
                </p>
              )}
            </div>
          )}
        </div>
      </Collapse>
      {connection && (
        <AlertDialog open={asking} onOpenChange={setAsking}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Disconnect GitHub?</AlertDialogTitle>
              <AlertDialogDescription>
                DreamStream forgets this sign-in and the repositories you allowed. Nothing on GitHub changes: your repositories, branches and pull requests stay as they are.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Keep it</AlertDialogCancel>
              <AlertDialogAction onClick={() => void github.disconnect(connection.id).then((gone) => gone && setOpen(false))}>Disconnect</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
};
