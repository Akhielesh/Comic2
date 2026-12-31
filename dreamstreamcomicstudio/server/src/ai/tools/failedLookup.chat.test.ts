// @vitest-environment node
// A whole answer whose lookup failed: its step is a broken one, and an amount the model then states has no source.
// The model is a scripted fake; every source answers 503.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GenerateTextRequest, GenerateTextResult } from '../providers/types.js';

const fake = vi.hoisted(() => ({ script: [] as Partial<GenerateTextResult>[] }));
vi.mock('../gateway.js', () => {
  const run = async (req: GenerateTextRequest) => ({ text: '', model: req.model, usage: {}, ...(fake.script.shift() ?? {}) }) as GenerateTextResult;
  const provider = { generateText: run, generateTextStream: run, generateImage: vi.fn(), listModels: vi.fn() };
  return { getProvider: () => provider, resolveProviderContext: (key?: string) => ({ apiKey: key || 'platform', byok: false }) };
});
vi.mock('../../services/userMemory.js', () => ({ buildUserMemoryBlock: async () => null }));
vi.mock('../../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null }));

const { runChat } = await import('../chat.js');
const { resolveTools } = await import('./registry.js');

beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 }))));
afterEach(() => vi.unstubAllGlobals());

it.each([
  ['exchange_rate', { from: 'EUR', to: 'USD', amount: 100 }, '100 euros are about $117.40.', ['Live exchange rates are unavailable right now.', expect.stringMatching(/^The answer states a monetary figure that no tool or source confirmed/)]],
  ['get_weather', { location: 'Lisbon' }, 'It is mild there.', ['The weather could not be looked up right now.']]
])('%s', async (name, args, text, notes) => {
  fake.script = [{ toolCalls: [{ id: 'c1', name, arguments: JSON.stringify(args) }] }, { text }];
  const out = await runChat({ provider: 'openrouter', apiKey: undefined, model: 'vendor/smart', tools: resolveTools([name]), messages: [{ role: 'user', content: 'tell me' }] });
  expect(out.text).toBe(text);
  expect(out.toolEvents?.map((e) => e.ok)).toEqual([false]);
  expect(out.notices?.map((n) => n.message)).toEqual(notes);
});
