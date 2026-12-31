// @vitest-environment node
// Story shapes in the writer and the plan step (docs/features/comic-studio-v4.md § Story shapes). Fakes only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORY_SHAPE_IDS } from '../../../shared/comic/storyShape.js';
import type { ComicDoc, Format } from '../../../shared/comic/doc.js';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities.js';
import { planPages, sanitizePatchOps } from './jobs.js';
import { buildDirectorTools } from './tools.js';
import { newSession, plannedDoc, scriptedLlm, testContext } from './orchestrator.fakes.js';
import type { LlmRequest } from './types.js';
import { writerSystemPrompt } from './writer.js';

const story = (brief: Partial<ComicDoc['brief']> = {}, format: Partial<Format> = {}): ComicDoc => {
  const doc = plannedDoc();
  doc.pages = [];
  doc.planStatus = 'none';
  doc.brief = { ...doc.brief, ...brief };
  doc.format = { ...doc.format, pageCount: 6, ...format };
  return doc;
};
const rawPage = (n: number, panels = 3) => ({
  n, summary: `Beat ${n}.`, layout: '', turnHook: '',
  panels: Array.from({ length: panels }, (_, i) => ({ n: i + 1, size: 'medium', shot: i ? 'medium' : 'wide', angle: '', action: `Maya passes stall ${n}.${i + 1}.`, castIds: ['Maya'], placeId: '', mood: '', lines: [] }))
});
const wrote = (...counts: number[]) =>
  scriptedLlm({ writer: counts.map((count) => () => { const json = { pages: Array.from({ length: count }, (_, i) => rawPage(i + 1)), newCast: [] }; return { json, text: JSON.stringify(json) }; }) });
const asked = (llm: ReturnType<typeof scriptedLlm>, call = 0) => (llm.calls[call] as LlmRequest).messages.map((m) => String(m.content)).join('\n\n');
const admin = { caps: { ...DEFAULT_CAPS, admin: true } };

/** The rules that make a page drawable: their sections, as written. */
const hardRules = (prompt: string): string => {
  const from = (head: string, to: string) => prompt.slice(prompt.indexOf(`\n${head}\n`), prompt.indexOf(`\n${to}\n`));
  return from('DIALOGUE & LETTERING', 'NEW CHARACTERS') + prompt.slice(prompt.indexOf('\nCONTENT RATING ('));
};

describe('the writer is told how this kind of story is paced', () => {
  it('Classic and no shape are asked for word for word as before', () => {
    expect(writerSystemPrompt(story({}, { storyShape: 'classic' }))).toBe(writerSystemPrompt(story()));
  });

  it('the hard rules read the same for every shape: lettering, language, rating, identity slots, one drawable moment', () => {
    const base = writerSystemPrompt(story());
    for (const storyShape of STORY_SHAPE_IDS) {
      const prompt = writerSystemPrompt(story({}, { storyShape }));
      expect(hardRules(prompt), storyShape).toBe(hardRules(base));
      expect(prompt, storyShape).toMatch(/- At most \d recurring named characters on any one page/);
      expect(prompt, storyShape).toContain('- One frozen moment per panel.');
      // The prompt stays about the size it was.
      expect(prompt.length / base.length, storyShape).toBeLessThan(1.08);
    }
  });

  it('a gag, a horror story, a how-to, a silent comic and a webtoon are each paced their own way', () => {
    const prompt = (storyShape: Format['storyShape'], format: Partial<Format> = {}) => writerSystemPrompt(story({}, { storyShape, ...format }));
    expect(prompt('gag')).toContain('The last panel lands the punchline');
    expect(prompt('gag')).not.toContain('Every page ends on a turn-hook');
    expect(prompt('horror')).toContain('A reveal is always the first panel after a page turn');
    expect(prompt('horror')).toContain('Every page ends on a turn-hook');
    expect(prompt('howto')).toContain('One step per panel');
    expect(prompt('howto')).toContain('never make one up');
    expect(prompt('silent')).toContain('no dialogue, no thoughts and no narration');
    expect(prompt('webtoon', { kind: 'webtoon' })).toContain('The scroll is the timing');
    expect(prompt('action')).toContain('Never more than 6.');
  });
});

describe('a plan with story shapes on', () => {
  beforeEach(() => vi.stubEnv('COMIC_STORY_SHAPES', 'all'));
  afterEach(() => vi.unstubAllEnvs());

  it('follows the genre, and the plan remembers the shape it was written to', async () => {
    const llm = wrote(6);
    const session = newSession(story({ genre: 'horror' }));
    await planPages(testContext(session, { llm }), {});
    expect(asked(llm)).toContain('Pace this comic as: Horror.');
    expect(session.doc.format).toMatchObject({ storyShape: 'horror' });
    expect(session.doc.format).not.toHaveProperty('storyShapeBy');
    // Nothing changed since: planning again is free.
    await planPages(testContext(session, { llm }), {});
    expect(llm.calls).toHaveLength(1);
  });

  it('a picked shape wins over the genre', async () => {
    const llm = wrote(6);
    await planPages(testContext(newSession(story({ genre: 'horror' }, { storyShape: 'slice', storyShapeBy: 'person' })), { llm }), {});
    expect(asked(llm)).toContain('Pace this comic as: Slice of life.');
  });

  it('a length nobody stated may land near its target; the comic and its price follow the real count', async () => {
    const llm = wrote(7);
    const session = newSession(story());
    const ctx = testContext(session, { llm });
    const totals: number[] = [];
    session.subscribe((e) => { if (e.type === 'plan_progress') totals.push(e.total); });
    const out = await planPages(ctx, {});
    // The board counts to the length the plan really has.
    expect([totals[0], totals.at(-1)]).toEqual([6, 7]);
    expect(asked(llm)).toContain('about 6 pages (5 to 7)');
    expect(llm.calls).toHaveLength(1);
    expect(session.doc.pages).toHaveLength(7);
    expect(session.doc.format.pageCount).toBe(7);
    // The one offer (the Book card) counts the pages the plan really has.
    expect(session.doc.gate).toBeNull();
    expect(session.doc.workPlan).toMatchObject({ kind: 'book', status: 'proposed' });
    expect(session.doc.workPlan!.steps.find((s) => s.kind === 'pages')).toMatchObject({ count: 7 });
    expect(out.message).toContain('The story came to 7 pages instead of 6.');
  });

  it.each<[string, Partial<ComicDoc['brief']>, Partial<Format>, string?]>([
    ['the brief', { notes: ['keep it to 6 pages'] }, {}],
    ['the Format panel', {}, { pageCountBy: 'person' }],
    ['these instructions', {}, {}, 'Make it 6 pages.']
  ])('a length stated in %s is kept exactly', async (_where, brief, format, instructions) => {
    const llm = wrote(7, 7, 6);
    const session = newSession(story(brief, format));
    await planPages(testContext(session, { llm }), instructions ? { instructions } : {});
    expect(asked(llm)).toContain('exactly 6 pages, n = 1 to 6');
    expect(session.doc.pages).toHaveLength(6);
  });

  it('a length outside the leeway is repaired like any wrong count', async () => {
    const llm = wrote(3, 3, 5);
    const session = newSession(story());
    await planPages(testContext(session, { llm }), {});
    expect(asked(llm, 1)).toContain('Return exactly 5 pages (you returned 3)');
    expect(session.doc.pages).toHaveLength(5);
  });

  it('a page count picked in the Format panel is remembered as the person’s own', () => {
    const doc = story();
    const [op] = sanitizePatchOps(doc, [{ op: 'format', patch: { pageCount: 8 } }] as never, { caps: admin.caps } as never) as { patch: Partial<Format> }[];
    expect(op.patch).toEqual({ pageCount: 8, pageCountBy: 'person' });
  });
});

describe('with story shapes off', () => {
  beforeEach(() => vi.stubEnv('COMIC_STORY_SHAPES', 'off'));
  afterEach(() => vi.unstubAllEnvs());

  it('nothing about the ask or the comic changes, and a shape left from before is not used', async () => {
    const plain = wrote(6);
    const session = newSession(story({ genre: 'horror' }));
    await planPages(testContext(session, { llm: plain }), {});
    expect(asked(plain)).not.toContain('Pace this comic as');
    expect(asked(plain)).toContain('exactly 6 pages, n = 1 to 6');
    expect(session.doc.format).not.toHaveProperty('storyShape');
    const left = wrote(6);
    const was = newSession(story({}, { storyShape: 'gag' }));
    await planPages(testContext(was, { llm: left }), {});
    expect(asked(left)).not.toContain('Pace this comic as');
    expect(was.doc.format).not.toHaveProperty('storyShape');
  });
});

describe('set_format', () => {
  afterEach(() => vi.unstubAllEnvs());
  const setFormat = (session: ReturnType<typeof newSession>) => buildDirectorTools(testContext(session, { llm: wrote(6) })).find((t) => t.spec.function.name === 'set_format')!;

  it('takes a pace the person asked for, only where story shapes are on', async () => {
    vi.stubEnv('COMIC_STORY_SHAPES', 'all');
    const session = newSession(story());
    const tool = setFormat(session);
    expect(JSON.stringify(tool.spec)).toContain('"storyShape"');
    expect(await tool.execute({ storyShape: 'gag' })).toContain('The next plan is paced as: Gag strip.');
    expect(session.doc.format).toMatchObject({ storyShape: 'gag', storyShapeBy: 'person' });
    vi.stubEnv('COMIC_STORY_SHAPES', 'off');
    const off = newSession(story());
    expect(JSON.stringify(setFormat(off).spec)).not.toContain('storyShape');
    expect(await setFormat(off).execute({ storyShape: 'gag' })).toMatch(/^Error: /);
    expect(off.doc.format).not.toHaveProperty('storyShape');
  });

  it('a children’s comic is never paced for dread', async () => {
    vi.stubEnv('COMIC_STORY_SHAPES', 'all');
    const llm = wrote(6);
    await planPages(testContext(newSession(story({ genre: 'spooky', audience: 'kids 6-9' })), { llm }), {});
    expect(asked(llm)).not.toContain('Pace this comic as: Horror.');
  });
});
