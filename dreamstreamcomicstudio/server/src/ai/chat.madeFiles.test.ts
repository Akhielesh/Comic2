// @vitest-environment node
// Files a script makes, through a whole turn: a later script that corrects a file takes the earlier one off the answer,
// and the interpreter is given back however the turn ends. The provider is a scripted fake; no network, no Python.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilesArtifact } from '../../../apiTypes.js';
import type { ToolExecResult } from './tools/types.js';

const fake = vi.hoisted(() => ({ script: [] as (object | Error)[] }));
vi.mock('./gateway.js', () => {
  const run = async (req: { model: string }) => {
    const reply = fake.script.shift() ?? { text: 'done' };
    if (reply instanceof Error) throw reply;
    return { text: '', model: req.model, usage: {}, ...reply };
  };
  return { getProvider: () => ({ generateText: run, generateTextStream: run, generateImage: vi.fn(), listModels: vi.fn() }), resolveProviderContext: (key?: string) => ({ apiKey: key || 'platform', byok: false }) };
});
vi.mock('../services/userMemory.js', () => ({ buildUserMemoryBlock: async () => null }));
vi.mock('../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null }));

const { runChat } = await import('./chat.js');

const card = (text: string): FilesArtifact => ({ files: [{ name: 'costs.csv', mimeType: 'text/csv', bytes: text.length, dataUri: `data:text/csv;base64,${Buffer.from(text).toString('base64')}` }] });
const first = { artifacts: [{ type: 'files', data: card('a\n1\n') }], images: [{ url: 'data:image/png;base64,AAAA', title: 'draft.png' }], notice: { level: 'warn' as const, message: 'A script stopped before it finished.' } };
const second = { artifacts: [{ type: 'files', data: card('a\n2\n') }], replaces: [first.artifacts[0].data, first.images[0], first.notice] };

const python = (results: ToolExecResult[]) => ({
  name: 'run_python',
  description: 'run_python',
  parameters: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
  execute: vi.fn(async () => results.shift()!),
  release: vi.fn()
});
const ask = (id: string) => ({ toolCalls: [{ id, name: 'run_python', arguments: JSON.stringify({ code: `print(${JSON.stringify(id)})` }) }] });
const run = (tool: ReturnType<typeof python>) =>
  runChat({ provider: 'openrouter', apiKey: 'k', model: 'vendor/smart', messages: [{ role: 'user', content: 'Make a costs file' }], tools: [tool] as never[], onDelta: () => undefined });

beforeEach(() => {
  fake.script = [];
});

describe('files made in a turn', () => {
  it('a corrected file is on the answer once: the first try, its picture and its notice are gone', async () => {
    fake.script = [ask('one'), ask('two'), { text: 'Here it is.' }];
    const tool = python([{ content: 'Saved.', ...first }, { content: 'Saved.', ...second }]);
    const out = await run(tool);
    expect(tool.execute).toHaveBeenCalledTimes(2);
    expect(out.artifacts?.map((a) => a.data)).toEqual([second.artifacts[0].data]);
    expect(out.images ?? []).toEqual([]);
    expect(JSON.stringify(out)).not.toContain('stopped before it finished');
  });

  it('gives the interpreter back after an answer, and after a turn that failed', async () => {
    const tool = python([]);
    fake.script = [{ text: 'Nothing to run.' }];
    await run(tool);
    expect(tool.release).toHaveBeenCalledTimes(1);
    fake.script = Array.from({ length: 8 }, () => Object.assign(new Error('refused'), { status: 400, publicCode: 'BAD_REQUEST' }));
    await run(tool).catch(() => undefined);
    expect(tool.release).toHaveBeenCalledTimes(2);
  });
});
