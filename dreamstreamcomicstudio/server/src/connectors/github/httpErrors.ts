// How an engine refusal is told to the browser: a fitting status, plain words and a code, instead of a 500.

import { GithubError, GithubNeedsApprovalError, type GithubProblem } from './contract.js';

const STATUS: Record<GithubProblem, number> = {
  not_found: 404,
  forbidden: 403,
  rate_limited: 429,
  conflict: 409,
  invalid: 422,
  actions_disabled: 409,
  empty_repo: 409,
  archived: 409,
  unavailable: 502
};

export interface GithubHttpAnswer {
  status: number;
  retryAfterSeconds?: number;
  error: { message: string; code: string };
}

/** Null for anything that is not one of the engine's own refusals. */
export const githubHttpAnswer = (err: unknown): GithubHttpAnswer | null => {
  if (err instanceof GithubNeedsApprovalError) return { status: 409, error: { message: err.message, code: 'needs_approval' } };
  if (!(err instanceof GithubError)) return null;
  return {
    status: STATUS[err.problem],
    ...(err.problem === 'rate_limited' ? { retryAfterSeconds: err.retryAfterSeconds ?? 60 } : {}),
    error: { message: err.message, code: err.problem }
  };
};
