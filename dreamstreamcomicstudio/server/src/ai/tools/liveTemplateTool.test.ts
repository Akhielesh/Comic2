import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../studio/liveTemplate.js', async (original) => {
  const real = await original<typeof import('../studio/liveTemplate.js')>();
  return { ...real, renderLiveTemplate: vi.fn(real.renderLiveTemplate) };
});

import { renderLiveTemplate } from '../studio/liveTemplate.js';
import { LIVE_TEMPLATE_TOOLS } from './liveTemplateTool.js';
import type { ToolExecResult } from './types.js';

const run = (args: Record<string, unknown>) => LIVE_TEMPLATE_TOOLS[0].execute(args) as Promise<ToolExecResult>;

afterEach(() => vi.mocked(renderLiveTemplate).mockClear());

describe('render_live_template', () => {
  it('fills a template from the data', async () => {
    const out = await run({ template: '<p>{{ place }}</p>', data: { place: 'Sample Town' } });
    expect(out.content).toBe('<p>Sample Town</p>');
    expect(out.failure).toBeUndefined();
  });

  it('a template with a script is a failed call with what to do next, not an answer', async () => {
    const out = await run({ template: '<script>1</script>', data: {} });
    expect(out.failure).toBe('input');
    expect(out.content).toMatch(/Write it again without that part/);
  });

  it('never passes on the words of an error', async () => {
    vi.mocked(renderLiveTemplate).mockImplementationOnce(() => {
      throw new Error('internal detail 42');
    });
    const out = await run({ template: '<p>{{ a }}</p>', data: { a: 1 } });
    expect(out.failure).toBe('input');
    expect(out.content).not.toMatch(/internal detail/);
    expect(out.content).toMatch(/could not be filled in/);
  });
});
