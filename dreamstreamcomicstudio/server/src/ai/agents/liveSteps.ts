// A long agent run, said as it goes: each agent or search is a step under the tool that started it. Steps, not the trace
// card: a page adds an early trace card to the one it has, so a run of ten updates would show ten.
import type { SwarmTraceArtifact } from '../../../../apiTypes.js';
import type { ToolLive } from '../tools/types.js';

type Status = SwarmTraceArtifact['agents'][number]['status'];

/** Hears the trace each time it changes and tells what is new in it. Nobody listening: nothing to do. */
export const stepsFromTrace = (live: ToolLive | undefined, stepName: (id: string) => string): ((trace: SwarmTraceArtifact) => void) | undefined => {
  if (!live) return undefined;
  const told: Status[] = [];
  return (trace) => {
    trace.agents.forEach((a, i) => {
      if (told[i] === a.status) return;
      const started = told[i] === 'running';
      told[i] = a.status;
      // The same agent can be sent out twice: a step needs a name of its own.
      const before = trace.agents.slice(0, i).filter((b) => stepName(b.id) === stepName(a.id)).length;
      const lookups = a.toolEvents?.length ?? 0;
      const tool = before ? `${stepName(a.id)}_${before + 1}` : stepName(a.id);
      if (a.status === 'running') live.step({ phase: 'start', tool, query: a.task.slice(0, 160) });
      // How it went, never what it found: that is in the answer.
      else if (started) live.step({ phase: 'end', tool, ok: a.status === 'done', summary: a.status !== 'done' ? 'Did not finish' : lookups ? `${lookups} ${lookups === 1 ? 'lookup' : 'lookups'}` : 'Done' });
    });
  };
};
