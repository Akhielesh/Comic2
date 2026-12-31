// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { SwarmTraceArtifact } from '../../../../apiTypes.js';
import { stepsFromTrace } from './liveSteps.js';

/** The page's words for a step, loaded at run time (a client file stays out of the server's tsc program). */
const { toolWords } = (await import(/* @vite-ignore */ new URL('../../../../components/chat/turnStage.ts', import.meta.url).href)) as {
  toolWords: (tool: string) => { doing: string; name: string };
};

type Agent = SwarmTraceArtifact['agents'][number];
const agent = (id: string, status: Agent['status'], over: Partial<Agent> = {}): Agent => ({ id, name: id, task: `About ${id}`, status, ...over });

describe('an agent run as steps', () => {
  it('says each start and each end once, by a name of its own', () => {
    const step = vi.fn();
    const hear = stepsFromTrace({ step, artifact: vi.fn() }, (id) => `agent_${id}`)!;
    hear({ goal: 'g', agents: [agent('news', 'pending'), agent('news', 'pending'), agent('finance', 'pending')] });
    expect(step).not.toHaveBeenCalled();
    hear({ goal: 'g', agents: [agent('news', 'running'), agent('news', 'running'), agent('finance', 'running')] });
    hear({ goal: 'g', agents: [agent('news', 'done', { summary: 'A private finding', toolEvents: [{ tool: 'get_news', ok: true }] }), agent('news', 'running'), agent('finance', 'error')] });
    hear({ goal: 'g', agents: [agent('news', 'done', { confidence: 1 }), agent('news', 'done'), agent('finance', 'error')] });
    expect(step.mock.calls.map(([e]) => [e.phase, e.tool, e.ok, e.summary])).toEqual([
      ['start', 'agent_news', undefined, undefined],
      ['start', 'agent_news_2', undefined, undefined],
      ['start', 'agent_finance', undefined, undefined],
      ['end', 'agent_news', true, '1 lookup'],
      ['end', 'agent_finance', false, 'Did not finish'],
      ['end', 'agent_news_2', true, 'Done']
    ]);
    expect(JSON.stringify(step.mock.calls)).not.toContain('private finding');
  });

  it('nobody listening: no work', () => {
    expect(stepsFromTrace(undefined, (id) => id)).toBeUndefined();
  });

  it('reads as words on the page', () => {
    expect(toolWords('agent_news_2')).toMatchObject({ doing: 'Asking the news agent', name: 'News agent' });
    expect(toolWords('search_part_3').doing).toBe('Searching the web');
    expect(toolWords('read_sources').doing).toBe('Reading the sources');
  });
});
