// A tool that runs models of its own (the agents, the helpers, deep research) and broke on the way. The step counts as
// failed, the person reads a plain line with a next step, the model reads the reason in one safe line, and what the run
// had spent still bills to the turn.

import type { ToolExecResult } from '../tools/types.js';
import { toolErrorLine } from '../turnFindings.js';
import { spentUsageOf } from '../usage.js';

/** `who` starts both sentences: "The agents". No `retryable`: the model may not start the same paid run again by itself. */
export const failedRun = (who: string, err: unknown): ToolExecResult => ({
  content: `${who} did not finish: ${toolErrorLine(err)}`,
  failed: true,
  summary: 'Did not finish',
  notice: { level: 'error', message: `${who} did not finish, so this answer does without that work. Ask again to try once more.` },
  usage: spentUsageOf(err)
});
