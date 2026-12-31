// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { ChatTool } from './types.js';
import { ToolDeadlineError, deadlineResult, runToolWithDeadline, toolDeadlineMs } from './toolDeadline.js';

const tool = (execute: ChatTool['execute'], name = 'get_weather'): ChatTool => ({ name, description: '', parameters: { type: 'object', properties: {} }, execute });

describe('how long a tool may take', () => {
  it('a lookup 12 s, a build 20 s, a tool server 30 s, a model run keeps its own limit', () => {
    expect(toolDeadlineMs('get_weather')).toBe(12_000);
    expect(toolDeadlineMs('build_table')).toBe(20_000);
    expect(toolDeadlineMs('read_url')).toBe(20_000);
    expect(toolDeadlineMs('mcp_probe_search')).toBe(30_000);
    expect(toolDeadlineMs('deep_research')).toBeUndefined();
    expect(toolDeadlineMs('generate_image')).toBeUndefined();
  });

  it('a lookup with a backup source has time to reach it; a script has time to start and fetch its packages', () => {
    for (const name of ['find_places', 'web_search', 'get_stock', 'compare_stocks', 'get_directions', 'search_flights']) {
      expect(toolDeadlineMs(name), name).toBe(20_000);
    }
    expect(toolDeadlineMs('run_python')).toBe(90_000);
  });

  it('a run on GitHub has time to finish and be read, the other repository tools time for several calls', () => {
    expect(toolDeadlineMs('repo_run')).toBe(200_000);
    for (const name of ['repo_browse', 'repo_read', 'repo_create', 'repo_write', 'repo_ship']) expect(toolDeadlineMs(name), name).toBe(45_000);
    // The public search is an ordinary lookup.
    expect(toolDeadlineMs('github_repo')).toBe(12_000);
  });

  it('a tool that never answers is cut off and cancelled', async () => {
    let signal: AbortSignal | undefined;
    const stuck = tool((_args, s) => {
      signal = s;
      return new Promise(() => undefined);
    });
    const err = await runToolWithDeadline(stuck, {}, undefined, 20).catch((e) => e);
    expect(err).toBeInstanceOf(ToolDeadlineError);
    expect(signal?.aborted).toBe(true);
    expect(deadlineResult(new ToolDeadlineError('get_weather', 12_000))).toContain('did not answer within 12 seconds');
  });

  it('a quick answer is returned, and the turn’s stop still reaches the tool', async () => {
    const stop = new AbortController();
    const execute = vi.fn(async (_args: Record<string, unknown>, s?: AbortSignal) => ({ content: String(s?.aborted) }));
    expect(await runToolWithDeadline(tool(execute), {}, stop.signal, 1_000)).toEqual({ content: 'false' });
    stop.abort();
    expect(execute.mock.calls[0][1]?.aborted).toBe(true);
  });

  it('the turn tells a tool that is cut off apart from one the person stopped', async () => {
    const stop = new AbortController();
    const announce = vi.fn();
    const execute = vi.fn((..._: unknown[]) => new Promise<never>(() => undefined));
    await runToolWithDeadline(tool(execute as never), {}, stop.signal, 20, announce).catch(() => undefined);
    const [, signal, turn] = execute.mock.calls[0] as [unknown, AbortSignal, { announce: unknown; stop: AbortSignal }];
    expect([signal.aborted, turn.stop.aborted]).toEqual([true, false]);
    expect(turn.announce).toBe(announce);
  });
});
