// @vitest-environment node
// What a turn does with something to build: a page, a game or an app is written into the answer, finished when it was
// cut, mended when it cannot run, and never lost inside a tool. The provider is a scripted fake; no network.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GenerateTextRequest, GenerateTextResult } from './providers/types.js';

type Step = { result?: Partial<GenerateTextResult>; throws?: Error };
const fake = vi.hoisted(() => ({ requests: [] as GenerateTextRequest[], script: [] as Step[] }));
vi.mock('./gateway.js', () => {
  const run = async (req: GenerateTextRequest): Promise<GenerateTextResult> => {
    fake.requests.push({ ...req, messages: [...(req.messages ?? [])] });
    const step = fake.script.shift() ?? { result: { text: 'done' } };
    if (step.throws) throw step.throws;
    return { text: '', model: req.model, usage: {}, ...step.result } as GenerateTextResult;
  };
  const provider = { generateText: run, generateTextStream: async (req: GenerateTextRequest) => run(req), generateImage: vi.fn(), listModels: vi.fn() };
  return { getProvider: () => provider, resolveProviderContext: (key?: string) => ({ apiKey: key || 'platform', byok: false }) };
});
vi.mock('../services/userMemory.js', () => ({ buildUserMemoryBlock: async () => null }));
vi.mock('../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null }));

const { runChat } = await import('./chat.js');
const { lastPageIn, isWholePage } = await import('../../../shared/websitePage.js');
const { lastSlidesIn, readSlides } = await import('../../../shared/slideDeck.js');

const python = {
  name: 'run_python',
  description: 'python',
  parameters: { type: 'object', properties: { code: { type: 'string' } } },
  execute: vi.fn(async () => ({ content: 'ok' }))
};
const base = { provider: 'openrouter' as const, apiKey: undefined, model: 'vendor/smart', tools: [python] as never[] };
const ask = (content: string) => [{ role: 'user' as const, content }];
const say = (text: string, more: Partial<GenerateTextResult> = {}): Step => ({ result: { text, ...more } });
const callPython = (args: string): Step => ({ result: { text: '', toolCalls: [{ id: 'c1', name: 'run_python', arguments: args }] } });
const page = (script = 'document.title="x"', body = '<main><h1>Sand</h1></main>') =>
  `<!doctype html>\n<html lang="en"><head><title>Sandrunner</title></head>\n<body>${body}\n<script>\n${script}\n</script>\n</body></html>`;
const block = (html: string) => `Here it is.\n\n\`\`\`html\n${html}\n\`\`\`\n\nArrows to steer.`;
const lastSaid = (i: number) => String(fake.requests[i].messages?.at(-1)?.content ?? '');
const systemOf = (i = 0) => String(fake.requests[i].messages?.[0]?.content ?? '');

beforeEach(() => {
  fake.requests = [];
  fake.script = [];
  python.execute.mockClear();
});

describe('something to build', () => {
  it('a page sent inside a tool call is turned back to the answer at the first step', async () => {
    fake.script = [callPython(`{"code": "html = '''<!DOCTYPE html><html><canvas id=c></canvas>`), say(block(page()))];
    const out = await runChat({ ...base, messages: ask('something with sand') });
    expect(python.execute).not.toHaveBeenCalled();
    expect(lastSaid(1)).toContain('```html block');
    expect(isWholePage(lastPageIn(out.text)!.code)).toBe(true);
  });

  it('any other unreadable call is still asked for again', async () => {
    fake.script = [callPython('{"code": "print(1'), say('One.')];
    await runChat({ ...base, messages: ask('what is one') });
    expect(lastSaid(1)).toContain('truncated or malformed');
  });

  it('every chat knows where a page belongs, whatever the message was taken for', async () => {
    fake.script = [say('Hello.')];
    await runChat({ ...base, messages: ask('hello there, what can you do for me today?') });
    expect(systemOf()).toContain('ONE ```html block in your answer');
  });

  it('a helper with its own instructions does not', async () => {
    fake.script = [say('Notes.')];
    await runChat({ ...base, systemOverride: 'You are a researcher.', messages: ask('notes') });
    expect(systemOf()).not.toContain('```html');
  });

  it('a page written as a tool call in text is asked for as a page, not as words', async () => {
    fake.script = [say(`<tool_call><function=run_python><parameter=code>${page()}</parameter></function></tool_call>`), say(block(page()))];
    const out = await runChat({ ...base, messages: ask('something with sand') });
    expect(lastSaid(1)).toContain('```html block');
    expect(isWholePage(lastPageIn(out.text)!.code)).toBe(true);
  });

  it('a page cut at the length limit is finished, also when nobody knew a page was coming', async () => {
    const whole = page('let a = 1;');
    const cut = whole.indexOf('let a');
    fake.script = [say(`Here.\n\n\`\`\`html\n${whole.slice(0, cut)}`, { finishReason: 'length' }), say(`${whole.slice(cut)}\n\`\`\``)];
    const out = await runChat({ ...base, messages: ask('surprise me') });
    expect(lastPageIn(out.text)!.code).toBe(whole);
    expect(out.finishReason).toBe('stop');
  });
});

describe('a page that cannot run', () => {
  const broken = page('const score = 0;\nfunction draw( {\n  return score;\n}');
  const fix = '```html-edit\n<<<<<<< SEARCH\nfunction draw( {\n=======\nfunction draw() {\n>>>>>>> REPLACE\n```';
  const game = { ...base, website: { mode: 'new' as const, app: true as const }, messages: ask('make a sand game') };
  const reported = (costUsd: number): Partial<GenerateTextResult> => ({ usage: { costUsd } });

  it('is mended once before the person sees it, and the mending itself is never on screen', async () => {
    fake.script = [say(block(broken)), say(fix)];
    const shown: string[] = [];
    const out = await runChat({ ...game, onDelta: (d) => void shown.push(d.content ?? '') });
    expect(lastSaid(1)).toContain('does not run at all');
    expect(lastSaid(1)).toContain('function draw( {');
    expect(fake.requests[1].maxTokens).toBeLessThan(fake.requests[0].maxTokens!);
    expect(lastPageIn(out.text)!.code).toContain('function draw() {');
    expect(out.text).toContain('Arrows to steer.');
    expect(out.text).not.toContain('html-edit');
    expect(shown.join('')).not.toContain('SEARCH');
  });

  it('stays as it was written when the mending does not work, and nothing is asked a third time', async () => {
    fake.script = [say(block(broken)), say('Sorry, I cannot.')];
    const out = await runChat(game);
    expect(lastPageIn(out.text)!.code).toBe(broken);
    expect(fake.requests).toHaveLength(2);
    expect(out.finishReason).toBe('stop');
  });

  it('is mended for someone on a usage budget while the turn is within its hold, and not past it', async () => {
    fake.script = [say(block(broken), reported(0.2)), say(fix)];
    expect(lastPageIn((await runChat({ ...game, budget: { holdUsd: 0.24 } })).text)!.code).toContain('function draw() {');
    fake.requests = [];
    fake.script = [say(block(broken), reported(0.3))];
    expect(lastPageIn((await runChat({ ...game, budget: { holdUsd: 0.24 } })).text)!.code).toBe(broken);
    expect(fake.requests).toHaveLength(1);
  });

  it('a page cut at the length limit is finished for them too', async () => {
    const whole = page('let a = 1;');
    const cut = whole.indexOf('let a');
    fake.script = [say(`Here.\n\n\`\`\`html\n${whole.slice(0, cut)}`, { finishReason: 'length', ...reported(0.2) }), say(`${whole.slice(cut)}\n\`\`\``)];
    expect(lastPageIn((await runChat({ ...game, budget: { holdUsd: 0.24 } })).text)!.code).toBe(whole);
  });

  it.each([
    ['nobody asked for a page', base, block(broken)],
    ['it is a template', game, block(page('const labels = {{ labels | tojson }};'))],
    ['its script is a file beside it', game, block('<!doctype html>\n<html><body><script src="script.js"></script></body></html>')],
    ['they asked for the library by name', { ...game, messages: ask('make a page that shows how to load Chart.js from a CDN') }, block('<!doctype html>\n<html><body><script src="https://cdn.jsdelivr.net/npm/chart.js"></script></body></html>')],
    ['a sound page', game, block(page())]
  ])('is left alone when %s', async (_why, params, answer) => {
    fake.script = [say(answer)];
    const out = await runChat({ messages: ask('surprise me'), ...params });
    expect(fake.requests).toHaveLength(1);
    expect(out.text).toBe(answer);
  });
});

describe('a change to the page of the chat', () => {
  const sand = page('let speed = 1;', '<main><h1>Sand</h1></main>');
  const chat = { ...base, website: { mode: 'edit' as const, page: sand }, messages: ask('faster, and call it Dune') };
  const edit = (from: string, to: string) => `\`\`\`html-edit\n<<<<<<< SEARCH\n${from}\n=======\n${to}\n>>>>>>> REPLACE\n\`\`\``;

  it('goes in whole, also when it comes in two blocks', async () => {
    fake.script = [say(`Done.\n\n${edit('let speed = 1;', 'let speed = 2;')}\n\nAnd the name:\n\n${edit('<main><h1>Sand</h1></main>', '<main><h1>Dune</h1></main>')}`)];
    const out = await runChat(chat);
    expect(lastPageIn(out.text)!.code).toContain('let speed = 2;');
    expect(lastPageIn(out.text)!.code).toContain('<h1>Dune</h1>');
    expect(out.text).not.toContain('html-edit');
  });

  it('is asked for again when the answer stopped exactly between two of its places', async () => {
    fake.script = [say(`Done.\n\n\`\`\`html-edit\n<<<<<<< SEARCH\nlet speed = 1;\n=======\nlet speed = 2;\n>>>>>>> REPLACE\n`, { finishReason: 'length' }), say(block(page('let speed = 3;')))];
    expect(lastPageIn((await runChat(chat)).text)!.code).toContain('let speed = 3;');
  });

  it('is asked for again as a whole page when half of it is missing', async () => {
    fake.script = [say(`Done.\n\n\`\`\`html-edit\n<<<<<<< SEARCH\nlet speed = 1;\n=======\nlet pace = 2;\n>>>>>>> REPLACE\n<<<<<<< SEARCH\n<main><h1>`, { finishReason: 'length' }), say(block(page('let speed = 3;')))];
    const out = await runChat(chat);
    expect(lastSaid(1)).toContain('Send the complete page');
    expect(lastPageIn(out.text)!.code).toContain('let speed = 3;');
  });

  describe('that fits nowhere, and comes back as a page too long for one call', () => {
    const long = page('let speed = 3;\nlet name = "Dune";');
    const half = long.indexOf('let name');
    const misses = say(`Done.\n\n${edit('let pace = 1;', 'let pace = 2;')}`);
    const cut = say(`Here.\n\n\`\`\`html\n${long.slice(0, half)}`, { finishReason: 'length' });

    it('is finished like any other page', async () => {
      fake.script = [misses, cut, say(`${long.slice(half)}\n\`\`\``)];
      const out = await runChat(chat);
      expect(lastPageIn(out.text)!.code).toBe(long);
      expect(out).toMatchObject({ finishReason: 'stop' });
      expect(out.notices).toBeUndefined();
    });

    it('leaves the page as it was when it cannot be finished, and says so', async () => {
      fake.script = [misses, cut, { throws: new Error('gone') }, { throws: new Error('gone') }];
      const out = await runChat(chat);
      expect(lastPageIn(out.text)).toBeNull();
      expect(out.text).toBe('Done.');
      expect(out.finishReason).toBe('stop');
      expect(out.notices?.map((n) => n.message)).toEqual([expect.stringContaining('did not go into the page')]);
    });
  });
});

describe('slides that were cut', () => {
  const deck = { ...base, slides: { mode: 'new' as const }, messages: ask('make slides about bees') };
  const slides = (body: string, end = '\n```') => `\`\`\`slides\n${body}${end}`;

  it('are finished: the cut slide is written again whole, and the look stays', async () => {
    fake.script = [
      say(`Here.\n\n${slides('theme: Garden\n\n# Bees\n\n---\n\n## Work\n- They fly\n\n---\n\n## Hon', '')}`, { finishReason: 'length' }),
      say(`${slides('## Honey\n- One spoon a life')}\n\nAsk for a shorter one.`)
    ];
    const out = await runChat(deck);
    expect(lastSaid(1)).toContain('inside the slides');
    const made = lastSlidesIn(out.text)!;
    expect(made.closed).toBe(true);
    expect(readSlides(made.code).slides.map((s) => s.title)).toEqual(['Bees', 'Work', 'Honey']);
    expect(made.code).toContain('theme: Garden');
    expect(out.text).toContain('Ask for a shorter one.');
    expect(out.finishReason).toBe('stop');
  });

  it('are finished too when nobody knew slides were coming', async () => {
    fake.script = [say(slides('# Bees\n\n---\n\n## Wor', ''), { finishReason: 'length' }), say(slides('## Work\n- They fly'))];
    const out = await runChat({ ...base, messages: ask('something with bees for Friday') });
    expect(readSlides(lastSlidesIn(out.text)!.code).slides.map((s) => s.title)).toEqual(['Bees', 'Work']);
    expect(out.finishReason).toBe('stop');
  });

  it('go on after a block of code on one of them', async () => {
    const lesson = '# Python\n\n---\n\n## Say hello\n```python\nprint("hello")\n```\n\n---\n\n## Next\n- Loops';
    fake.script = [say(`Here.\n\n${slides(lesson)}\n\nAsk for more.`)];
    const out = await runChat(deck);
    expect(readSlides(lastSlidesIn(out.text)!.code).slides.map((s) => s.title)).toEqual(['Python', 'Say hello', 'Next']);
    expect(lastSlidesIn(out.text)!.code).toContain('print("hello")');
    expect(out.text).toContain('Ask for more.');
    expect(fake.requests).toHaveLength(1);
  });

  it('say they are not finished when the rest does not come', async () => {
    fake.script = [say(slides('# Bees\n\n---\n\n## Wor', ''), { finishReason: 'length' }), say('Sorry.')];
    const out = await runChat(deck);
    expect(fake.requests).toHaveLength(2);
    expect(out.finishReason).toBe('length');
  });

  it('are put together when the rest comes with the next message', async () => {
    fake.script = [say(slides('## Honey\n- One spoon a life'))];
    const out = await runChat({ ...deck, slides: { mode: 'edit', cut: 'theme: Garden\n\n# Bees\n\n---\n\n## Hon' }, messages: ask('continue') });
    expect(readSlides(lastSlidesIn(out.text)!.code).slides.map((s) => s.title)).toEqual(['Bees', 'Honey']);
  });
});

describe('the last step', () => {
  it('tells the model that nothing more can run, and tells the person the answer may not be finished', async () => {
    fake.script = [...Array.from({ length: 14 }, () => callPython('{"code":"print(1)"}')), say('Two of the three parts are done.')];
    const out = await runChat({ ...base, messages: ask('compute three hard things') });
    expect(python.execute).toHaveBeenCalledTimes(14);
    expect(lastSaid(14)).toContain('Do not announce work as if it goes on');
    expect(out.notices).toEqual([expect.objectContaining({ tool: 'step_limit', level: 'warn' })]);
  });

  it('says nothing of the kind before that', async () => {
    fake.script = [callPython('{"code":"print(1)"}'), say('One.')];
    const out = await runChat({ ...base, messages: ask('compute one thing') });
    expect(fake.requests[1].messages?.at(-1)?.role).toBe('tool');
    expect(out.notices).toBeUndefined();
  });
});

describe('an answer that is only a tool call written as text', () => {
  const leaked = '<tool_calls:opensource><tool_call:opensource>run_python<arg_key:opensource>code</arg_key:opensource></tool_call:opensource></tool_calls:opensource>';

  it('is asked for in words, and never shown', async () => {
    fake.script = [callPython('{"code":"print(1)"}'), say(leaked), say('The hull is 1.6 m long.')];
    const out = await runChat({ ...base, messages: ask('how long is the hull') });
    expect(out.text).toBe('The hull is 1.6 m long.');
  });

  it('with pictures made and still no words, the pictures come back and say so', async () => {
    python.execute.mockResolvedValueOnce({ content: 'drawn', images: [{ url: 'data:image/png;base64,AA==', title: 'plan.png' }] } as never);
    fake.script = [callPython('{"code":"draw()"}'), say(leaked), say(leaked)];
    const out = await runChat({ ...base, messages: ask('draw the plan') });
    expect(out).toMatchObject({ text: '', partial: true });
    expect(out.images).toHaveLength(1);
  });

  it('is cut out from around real words', async () => {
    fake.script = [say(`The hull is long.\n\n${leaked}`)];
    expect((await runChat({ ...base, messages: ask('how long is the hull') })).text).toBe('The hull is long.');
  });
});

it('a link to a file of the Python sandbox keeps its words and loses its address', async () => {
  fake.script = [say('1. [Layout](/output/plan.png), top view\n\n![plan](/output/plan.png)\n\nSee [the source](https://example.com/output/a).')];
  const { text } = await runChat({ ...base, messages: ask('draw the plan') });
  expect(text).toContain('1. Layout, top view');
  expect(text).not.toContain('/output/plan.png');
  expect(text).toContain('https://example.com/output/a');
});
