// The longest a chat turn waits for one tool. Every tool has its own request timeout, but several
// requests in a row (or a service that answers slowly forever) could still hold the whole round, so
// the turn stops waiting, cancels the tool and tells the model there is no result.

import type { ChatTool, ToolExecResult, ToolTurn } from './types.js';

export const TOOL_DEADLINE_MS = 12_000;
const BUILD_DEADLINE_MS = 20_000;
const REMOTE_DEADLINE_MS = 30_000;
/** A whole script job. The runner limits its wait, start, downloads and run one by one (pyodideRunner.ts). */
const SCRIPT_DEADLINE_MS = 90_000;
/** Several GitHub calls in a row: a commit is a tree, a commit and a branch, and each may be retried once. */
const REPO_DEADLINE_MS = 45_000;
/** repo_run waits for the machine itself (tools/github.ts REPO_RUN_WAIT_MS); the rest is starting it and reading its output. */
const REPO_RUN_DEADLINE_MS = 200_000;

/**
 * Tools that set their own, longer limit: they run models or render, and cutting an agent run loses
 * the record of what it spent.
 */
const OWN_LIMIT = new Set(['run_agent_swarm', 'delegate_tasks', 'deep_research', 'render_video', 'generate_image']);
/** Built from several lookups, or with a backup source to ask when the first one hangs. */
const SEVERAL_LOOKUPS =
  /^(?:build_|create_|plan_|generate_)|^(?:read_url|analyze_data|convert_image|get_cot_positioning|connected_data_search|pin_live_board|find_places|web_search|get_stock|compare_stocks|get_directions|search_flights)$/;
/** Someone else's server, reached through several calls. */
const REMOTE = /^(?:mcp_|nango_)/;

/** The deadline for a tool, or undefined when it keeps its own. */
export const toolDeadlineMs = (name: string): number | undefined => {
  if (OWN_LIMIT.has(name)) return undefined;
  if (name === 'run_python') return SCRIPT_DEADLINE_MS;
  if (name === 'repo_run') return REPO_RUN_DEADLINE_MS;
  if (name.startsWith('repo_')) return REPO_DEADLINE_MS;
  if (REMOTE.test(name)) return REMOTE_DEADLINE_MS;
  return SEVERAL_LOOKUPS.test(name) ? BUILD_DEADLINE_MS : TOOL_DEADLINE_MS;
};

export class ToolDeadlineError extends Error {
  constructor(readonly tool: string, readonly ms: number) {
    super(`${tool} did not answer in time`);
    this.name = 'ToolDeadlineError';
  }
}

/** What the model reads for a tool that was cut off: no result, and no licence to make one up. */
export const deadlineResult = (err: ToolDeadlineError): string =>
  `No result: ${err.tool} did not answer within ${Math.round(err.ms / 1000)} seconds. Say in one line that it did not answer, answer from what you have, and do not guess its data.`;

/** Run a tool under its deadline. The tool's own signal follows both the turn's stop and the deadline. */
export const runToolWithDeadline = async (
  tool: ChatTool,
  args: Record<string, unknown>,
  stop?: AbortSignal,
  deadlineMs = toolDeadlineMs(tool.name),
  announce?: ToolTurn['announce']
): Promise<ToolExecResult> => {
  const turn: ToolTurn = { announce, stop };
  if (!deadlineMs) return tool.execute(args, stop, turn);
  const cut = new AbortController();
  const signal = stop ? AbortSignal.any([stop, cut.signal]) : cut.signal;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const work = tool.execute(args, signal, turn);
  // A tool that fails after it was cut off has nobody waiting for it.
  work.catch(() => undefined);
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          // Reject first: the abort makes the tool fail too, and its message says less.
          reject(new ToolDeadlineError(tool.name, deadlineMs));
          cut.abort();
        }, deadlineMs);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
};
