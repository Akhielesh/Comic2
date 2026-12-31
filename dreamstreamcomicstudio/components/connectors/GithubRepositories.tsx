// The repositories the person allowed the agent to change and run, each with a way to take it back. Shown under the GitHub
// connection on the Connectors page and on the account page.

import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { isGithubLink, type GithubWorkspaceGrant } from '../../shared/github';
import { fetchGithubWorkspaces, revokeGithubWorkspace } from '../../services/githubApi';
import { userFacingErrorMessage } from '../../services/apiErrors';
import { cn } from '../../lib/utils';
import { Button } from '../ds/Button';
import { announce } from '../ds/announce';
import { FOCUS_RING, INK, MUTED, TONE_TEXT, WRAP_TEXT } from '../chat/studioDesign';

const LINE = 'text-[13px] leading-5';

const since = (iso: string): string => {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? '' : ` on ${at.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}`;
};

export const GithubRepositories: React.FC<{ connectionId: string }> = ({ connectionId }) => {
  const [grants, setGrants] = useState<GithubWorkspaceGrant[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [removing, setRemoving] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setGrants(await fetchGithubWorkspaces(connectionId));
    } catch {
      setFailed(true);
    }
  }, [connectionId]);
  useEffect(() => {
    void load();
  }, [load]);

  const remove = async (grant: GithubWorkspaceGrant) => {
    if (removing !== null) return;
    setRemoving(grant.repoId);
    setError(null);
    try {
      setGrants(await revokeGithubWorkspace(connectionId, grant.repoId));
      announce(`${grant.repo} removed.`);
    } catch (err) {
      setError(userFacingErrorMessage(err, 'That did not go through. Try again in a moment.'));
    } finally {
      setRemoving(null);
    }
  };

  if (failed) {
    return (
      <div className={cn('flex flex-wrap items-center gap-2', LINE)}>
        <span role="alert" className={cn('flex-1 basis-40', WRAP_TEXT, TONE_TEXT.danger)}>
          Couldn’t load the repositories you allowed.
        </span>
        <Button size="sm" variant="outline" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!grants) {
    return (
      <p role="status" className={cn(LINE, MUTED)}>
        Loading the repositories you allowed…
      </p>
    );
  }
  if (grants.length === 0) {
    return (
      <p className={cn(LINE, WRAP_TEXT, MUTED)}>
        No repositories allowed yet: the agent can only read. Ask for a change to one in a chat, and its card asks you first.
      </p>
    );
  }
  return (
    <div className="min-w-0">
      <p className={cn(LINE, 'font-medium', INK)}>Repositories the agent may change and run</p>
      <p className={cn(LINE, WRAP_TEXT, MUTED)}>Remove one, and the agent can only read it, like every other repository this account can see.</p>
      <ul className="mt-1 divide-y divide-[var(--ds-hairline-soft)]">
        {grants.map((grant) => {
          const href = `https://github.com/${grant.repo}`;
          return (
            <li key={grant.repoId} className="flex min-w-0 items-center gap-3 py-2">
              <span className="min-w-0 flex-1">
                <span className={cn('block', LINE, WRAP_TEXT, INK)}>
                  {isGithubLink(href) ? (
                    <a href={href} target="_blank" rel="noopener noreferrer" className={`underline-offset-2 hover:underline ${FOCUS_RING}`}>
                      {grant.repo} <ExternalLink aria-hidden="true" className="inline size-3 align-[-1px] text-[var(--ds-muted)]" />
                    </a>
                  ) : (
                    grant.repo
                  )}
                </span>
                <span className={cn('block text-[12px] leading-4', MUTED)}>
                  {grant.createdHere ? 'Created from here' : 'Allowed'}
                  {since(grant.grantedAt)}
                </span>
              </span>
              <Button size="sm" variant="outline" aria-label={`Remove ${grant.repo}`} loading={removing === grant.repoId} disabled={removing !== null && removing !== grant.repoId} onClick={() => void remove(grant)}>
                Remove
              </Button>
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className={cn('mt-1', LINE, WRAP_TEXT, TONE_TEXT.danger)}>
          {error}
        </p>
      )}
    </div>
  );
};
