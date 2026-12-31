// Client API for the linked GitHub account. Thin wrappers over the authenticated connectors endpoints (scoped
// server-side to the signed-in owner of the connection), like calendarApi.ts:
//   * READ  → POST /api/connectors/connections/:id/fetch  { resource, params }
//   * WRITE → POST /api/connectors/connections/:id/mutate { action, params }
// `approveGithubAction` is only ever called from the button on a GitHub card (components/chat/artifacts/
// GithubActionCard.tsx): it is the person's yes, and no code may give it for them.

import { post } from './apiClient';
import { isRunFinished, type GithubActionRequest, type GithubActionResult, type GithubRunArtifact, type GithubWorkspaceGrant } from '../shared/github';

interface Envelope<T> {
  ok: boolean;
  data: T;
}

/** What a card can ask the server to do. Connecting is not one of them: that is a sign-in. */
export type GithubApproval = Exclude<GithubActionRequest, { kind: 'connect' }>;

const connection = (id: string, verb: 'fetch' | 'mutate'): string => `/api/connectors/connections/${encodeURIComponent(id)}/${verb}`;

/** Do what the card asks, exactly as it was shown. */
export const approveGithubAction = (connectionId: string, request: GithubApproval): Promise<GithubActionResult> =>
  post<{ action: 'approve'; params: { request: GithubApproval } }, Envelope<GithubActionResult>>(connection(connectionId, 'mutate'), {
    action: 'approve',
    params: { request }
  }).then((r) => r.data);

/** Take a repository back: the agent can no longer write to it. Answers with the ones still allowed. */
export const revokeGithubWorkspace = (connectionId: string, repoId: number): Promise<GithubWorkspaceGrant[]> =>
  post<{ action: 'revoke_workspace'; params: { repoId: number } }, Envelope<{ workspaces: GithubWorkspaceGrant[] }>>(connection(connectionId, 'mutate'), {
    action: 'revoke_workspace',
    params: { repoId }
  }).then((r) => r.data?.workspaces ?? []);

/** The repositories the person allowed, newest first. */
export const fetchGithubWorkspaces = (connectionId: string): Promise<GithubWorkspaceGrant[]> =>
  post<{ resource: 'workspaces'; params: Record<string, never> }, Envelope<{ workspaces: GithubWorkspaceGrant[] }>>(connection(connectionId, 'fetch'), {
    resource: 'workspaces',
    params: {}
  }).then((r) => r.data?.workspaces ?? []);

/** Where one run stands now. Only ever asked for by a press: a run is never watched on a timer. */
export const fetchGithubRun = (connectionId: string, run: { repo: string; runId: string }): Promise<GithubRunArtifact> =>
  post<{ resource: 'run'; params: { repo: string; runId: string } }, Envelope<GithubRunArtifact>>(connection(connectionId, 'fetch'), {
    resource: 'run',
    params: { repo: run.repo, runId: run.runId }
  }).then((r) => r.data);

/**
 * What an approval that threw means for its card. `lost`: no answer came back, or the server gave up half way, so it
 * may have been done all the same and must not be offered again. `refused`: the server said no, and nothing changed.
 */
export const approvalOutcome = (err: unknown): 'lost' | 'refused' => {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 408 ? 'refused' : 'lost';
};

// --- Runs read again ----------------------------------------------------------------------------------------------
//
// "Check again" brings a run up to date in page memory, so every copy of its card on the page (the one in the answer and
// the expanded one) shows the same state. The chat keeps the run as the answer had it; a reload asks again.

const KEPT = 40;
const latest = new Map<string, GithubRunArtifact>();
const listeners = new Set<() => void>();
const runKey = (run: GithubRunArtifact): string => `${run.connectionId ?? ''}|${run.repo}|${run.runId}`;

export const subscribeGithubRuns = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** The newest state of this run on this page: what was read since, unless the answer's own copy already knows how it ended. */
export const latestGithubRun = (run: GithubRunArtifact): GithubRunArtifact => (isRunFinished(run.status) ? run : latest.get(runKey(run)) ?? run);

export const checkGithubRun = async (run: GithubRunArtifact): Promise<void> => {
  if (!run.connectionId) return;
  const now = await fetchGithubRun(run.connectionId, run);
  const key = runKey(run);
  latest.delete(key);
  // The card keeps its own names and its connection whatever the answer leaves out.
  latest.set(key, { ...run, ...now, connectionId: run.connectionId, repo: run.repo, runId: run.runId, density: run.density });
  if (latest.size > KEPT) latest.delete(latest.keys().next().value as string);
  listeners.forEach((fn) => fn());
};
