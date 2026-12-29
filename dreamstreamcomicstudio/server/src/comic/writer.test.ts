// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { resolveContinuity } from '../../../shared/comic/continuity.js';
import { longStorySource } from './storySource.js';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page } from '../../../shared/comic/doc.js';
import { STYLE_PRESETS } from '../../../shared/comic/stylePresets.js';
import {
  PAGE_PLAN_SCHEMA,
  PLAN_TITLE_TASK,
  TITLED_PLAN_SCHEMA,
  WRITER_SOURCE_LIMIT,
  analyzeSource,
  completeStructured,
  enforcePageCount,
  estimatePageCount,
  fitOutline,
  mergeRevisedPages,
  normalizePlan,
  parseJsonText,
  planSchemaFor,
  proposeStyleDirections,
  writePagePlan,
  writerSystemPrompt,
  writerUserMessage
} from './writer.js';
import { StudioError, type LlmClient, type LlmRequest, type LlmResult } from './types.js';

// ── Fakes & fixtures ─────────────────────────────────────────────────────────

type Reply = Partial<LlmResult> | Error;

const fakeLlm = (replies: Reply[]) => {
  const calls: LlmRequest[] = [];
  const llm: LlmClient = {
    complete: async (req) => {
      calls.push({ ...req, messages: [...req.messages] });
      const next = replies.shift();
      if (!next) throw new Error('unexpected extra LLM call');
      if (next instanceof Error) throw next;
      return { text: '', model: 'anthropic/claude-sonnet-5.5', byok: false, provider: 'openrouter', ...next };
    }
  };
  return { llm, calls };
};

const json = (value: unknown, costUsd?: number): Reply => ({ json: value, text: JSON.stringify(value), ...(costUsd !== undefined ? { costUsd } : {}) });

const baseDoc = (patch: (doc: ComicDoc) => void = () => undefined): ComicDoc => {
  const doc = createEmptyDoc('doc_w', 'Saffron Run', 1);
  doc.brief = { title: 'Saffron Run', logline: 'A courier races a stolen ledger across Mumbai.', genre: 'adventure', notes: ['ends on a cliffhanger'] };
  doc.format.pageCount = 2;
  doc.cast = [
    { id: 'ch_maya', name: 'Maya Rao', tier: 'lead', look: { summary: 'Wiry courier, red kurta' }, refs: [], sheet: emptyRender() },
    { id: 'ch_arjun', name: 'Arjun', tier: 'support', look: { summary: 'Spice merchant' }, refs: [], sheet: emptyRender() }
  ];
  doc.places = [{ id: 'pl_market', name: 'Spice Market', look: 'Covered alley', refs: [], sheet: emptyRender() }];
  patch(doc);
  return doc;
};

const rawPanel = (over: Record<string, unknown> = {}) => ({
  n: 1,
  size: 'medium',
  shot: 'medium',
  angle: '',
  action: 'Maya runs.',
  castIds: ['ch_maya'],
  placeId: '',
  mood: '',
  lines: [],
  ...over
});

const rawPage = (n: number, panels: Record<string, unknown>[], over: Record<string, unknown> = {}) => ({
  n,
  summary: `Summary ${n}`,
  layout: '',
  turnHook: `Hook ${n}`,
  panels,
  ...over
});

const plan = (pages: unknown[], newCast: unknown[] = []) => ({ pages, newCast });

/** sha256 of writerSystemPrompt(baseDoc()): the prompt of a book without a page family (LAY-1 leaves it byte for byte). */
const LEGACY_PROMPT_SHA256 = '96bdb1e2de023dafffcd9e4b8f3cc88876a29acb964c737720f882edd2af14a2';

// ── Schema & prompt ──────────────────────────────────────────────────────────

describe('PAGE_PLAN_SCHEMA', () => {
  it('is strict-mode compatible: every object lists all keys as required and forbids extras', () => {
    const walk = (node: unknown, path: string) => {
      if (!node || typeof node !== 'object') return;
      const n = node as Record<string, unknown>;
      if (n.type === 'object') {
        expect(n.additionalProperties, path).toBe(false);
        expect([...(n.required as string[])].sort(), path).toEqual(Object.keys(n.properties as object).sort());
        for (const [k, v] of Object.entries(n.properties as object)) walk(v, `${path}.${k}`);
      }
      if (n.type === 'array') walk(n.items, `${path}[]`);
    };
    walk(PAGE_PLAN_SCHEMA, 'plan');
  });
});

describe('writer prompts', () => {
  it('system prompt carries the craft rules with concrete numbers and the model character slots', () => {
    const prompt = writerSystemPrompt(baseDoc());
    for (const needle of [
      'turn-hook',
      'establishing',
      'never more than 2 panels in a row with the same shot type',
      'At most 1 splash',
      'At most 25 words per balloon, at most 3 balloons per panel, at most 210 words',
      '180° rule',
      'At most 4 recurring named characters',
      'Every speaker must be in that panel\'s castIds',
      'Never invent major plot beats',
      'Row 1: one wide panel. Row 2: two equal panels.',
      'Silent panels are good'
    ]) {
      expect(prompt).toContain(needle);
    }
    expect(prompt).toContain('Panels per page: usually 3 big panels (2–4)');
    expect(writerSystemPrompt(baseDoc((d) => (d.settings.quality = 'pro')))).toContain('At most 5 recurring named characters');
    expect(writerSystemPrompt(baseDoc((d) => (d.format.panelsPerPage = 4)))).toContain('exactly 4 on every page');
    const manga = writerSystemPrompt(baseDoc((d) => ((d.format.kind = 'manga'), (d.format.readingDirection = 'rtl'))));
    expect(manga).toContain('RIGHT-TO-LEFT');
    expect(writerSystemPrompt(baseDoc((d) => (d.format.lettering = 'in_art')))).toContain('At most 18 words per balloon');
  });

  it('user message: compact brief/format/cast/places, source with head+tail truncation, instructions, task', () => {
    const long = `BEGINNING ${'word '.repeat(20_000)} THE ENDING`;
    const doc = baseDoc((d) => (d.source.script = long));
    const msg = writerUserMessage(doc, { instructions: 'Make page 2 a splash.' });
    expect(msg).toContain('"title":"Saffron Run"');
    expect(msg).toContain('"notes":["ends on a cliffhanger"]');
    expect(msg).toContain('"id":"ch_maya","name":"Maya Rao","tier":"lead"');
    expect(msg).toContain('"id":"pl_market"');
    expect(msg).toContain('[truncated:');
    expect(msg).toContain('BEGINNING');
    expect(msg).toContain('THE ENDING');
    expect(msg.length).toBeLessThan(WRITER_SOURCE_LIMIT + 3_000);
    expect(msg).toContain("AUTHOR'S INSTRUCTIONS (binding)\nMake page 2 a splash.");
    expect(msg).toContain('TASK: Write the complete plan: exactly 2 pages, n = 1 to 2.');
    expect(msg).not.toContain('"logline":""');
  });

  it('sends the whole style (name and spec) to the writer, clipped only at the stored spec limit', () => {
    const spec = `Loose brush ink on warm paper, ${'flat saffron and indigo washes with hard rim light, '.repeat(36)}no gradients.`;
    expect(spec.length).toBeGreaterThan(1_900);
    const doc = baseDoc((d) => {
      d.style.name = 'Monsoon Ink';
      d.style.spec = spec.slice(0, 2_000);
      d.source.script = `BEGINNING ${'word '.repeat(20_000)} THE ENDING`;
    });
    const msg = writerUserMessage(doc, { instructions: 'Make page 2 a splash.' });
    expect(msg).toContain(`STYLE (keep it consistent on every page): Monsoon Ink — ${spec.slice(0, 2_000).trim()}`);
    expect(msg.length).toBeLessThan(WRITER_SOURCE_LIMIT + 3_000);
    // A spec alone (no name) is sent whole too; no style, no line.
    expect(writerUserMessage(baseDoc((d) => (d.style.spec = 'Clean line, flat colour.')), {})).toContain('STYLE (keep it consistent on every page): Clean line, flat colour.');
    expect(writerUserMessage(baseDoc(), {})).not.toContain('STYLE');
  });
});

// ── writePagePlan ────────────────────────────────────────────────────────────

describe('writePagePlan', () => {
  it('normalizes: ids, cast by id or name, unknown names → newCast, speakers forced into cast, lines cleaned', async () => {
    const doc = baseDoc();
    const reply = plan([
      rawPage(1, [
        rawPanel({ castIds: ['MAYA RAO', 'ch_arjun', 'ch_ghost123'], placeId: 'Spice Market', shot: 'closeup', size: 'huge', angle: 'low angle', mood: 'tense' }),
        rawPanel({
          n: 2,
          castIds: ['maya'],
          action: 'The Vendor waves a mango at Maya, grinning toothlessly.',
          lines: [
            { kind: 'speech', speakerId: 'Vendor', text: '"Fresh mangoes!"' },
            { kind: 'speech', speakerId: 'Arjun', text: 'Arjun: Not now.' },
            { kind: 'caption', speakerId: 'ch_maya', text: 'Monday.' },
            { kind: 'speech', speakerId: 'ch_maya', text: '   ' }
          ]
        })
      ]),
      rawPage(2, [rawPanel({ castIds: ['the crowd', 'Maya'], lines: [{ kind: 'speech', speakerId: '', text: 'Run!' }] })])
    ]);
    const { llm, calls } = fakeLlm([json(reply, 0.031)]);
    const out = await writePagePlan({ doc, llm });
    expect(calls).toHaveLength(1);
    expect(calls[0].role).toBe('writer');
    expect(calls[0].jsonSchema).toMatchObject({ name: 'comic_page_plan', strict: true });
    expect(out.costUsd).toBeCloseTo(0.031);
    expect(out.model).toBe('anthropic/claude-sonnet-5.5');
    expect(out.pages).toHaveLength(2);

    const [p1, p2] = out.pages;
    expect(p1.id).toMatch(/^pg_/);
    expect(p1.render).toEqual(emptyRender());
    expect(p1.balloons).toEqual([]);
    expect(p1.layout).toBeTruthy();
    const first = p1.panels[0];
    expect(first.id).toMatch(/^pn_/);
    expect(first.castIds).toEqual(['ch_maya', 'ch_arjun']); // name match + id match, unknown id dropped
    expect(first).toMatchObject({ placeId: 'pl_market', shot: 'close_up', size: 'medium', angle: 'low angle', mood: 'tense' });

    const vendor = out.newCast.find((c) => c.name === 'Vendor')!;
    expect(vendor).toBeTruthy();
    expect(vendor.id).toMatch(/^ch_/);
    expect(vendor.tier).toBe('extra');
    expect(vendor.look.summary).toContain('The Vendor waves a mango');
    const second = p1.panels[1];
    // Speakers are forced into the panel cast; "maya" resolves by unique first name.
    expect(second.castIds).toEqual(expect.arrayContaining(['ch_maya', vendor.id, 'ch_arjun']));
    expect(second.lines.map((l) => [l.kind, l.speakerId, l.text])).toEqual([
      ['speech', vendor.id, 'Fresh mangoes!'],
      ['speech', 'ch_arjun', 'Not now.'],
      ['caption', undefined, 'Monday.']
    ]);
    expect(second.lines.every((l) => /^ln_/.test(l.id))).toBe(true);
    // Group words never become characters; a lone cast member is the speaker of an unattributed line.
    expect(p2.panels[0].castIds).toEqual(['ch_maya']);
    expect(p2.panels[0].lines[0].speakerId).toBe('ch_maya');
    expect(out.newCast.map((c) => c.name)).toEqual(['Vendor']);
  });

  it('never maps a different full name onto an existing character', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 1));
    const reply = plan([rawPage(1, [rawPanel({ castIds: ['Maya Smith', 'Arjun Mehta', 'Maya'] })])]);
    const out = await writePagePlan({ doc, llm: fakeLlm([json(reply)]).llm });
    const smith = out.newCast.find((c) => c.name === 'Maya Smith')!;
    expect(smith).toBeTruthy();
    // "Arjun Mehta" → the one-word cast name "Arjun"; "Maya" → "Maya Rao".
    expect(out.pages[0].panels[0].castIds).toEqual([smith.id, 'ch_arjun', 'ch_maya']);
  });

  it('promotes an unknown character who speaks in 3+ panels to support, and maps model newCast', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 1));
    const speak = (n: number) => rawPanel({ n, castIds: ['ch_maya'], lines: [{ kind: 'speech', speakerId: 'Inspector Kale', text: `Line ${n}` }] });
    const reply = plan(
      [rawPage(1, [speak(1), speak(2), speak(3), rawPanel({ n: 4, castIds: ['Arjun', 'Neha'] })])],
      [
        { name: 'Neha', role: 'sister', tier: 'support', look: { summary: '', age: '12', gender: 'girl', build: '', face: '', hair: 'two braids', eyes: '', skin: '', outfit: 'school uniform', palette: '', props: '', marks: '' }, personality: 'curious', voice: 'fast' },
        { name: 'Arjun', role: '', tier: 'extra', look: { summary: 'dup' }, personality: '', voice: '' },
        { name: 'Unused Person', role: '', tier: 'extra', look: { summary: 'never appears' }, personality: '', voice: '' }
      ]
    );
    const { llm } = fakeLlm([json(reply)]);
    const out = await writePagePlan({ doc, llm });
    const names = out.newCast.map((c) => c.name).sort();
    expect(names).toEqual(['Inspector Kale', 'Neha']);
    expect(out.newCast.find((c) => c.name === 'Inspector Kale')!.tier).toBe('support');
    const neha = out.newCast.find((c) => c.name === 'Neha')!;
    expect(neha).toMatchObject({ tier: 'support', role: 'sister', personality: 'curious', voice: 'fast' });
    expect(neha.look).toMatchObject({ summary: '12 girl, two braids, wearing school uniform', hair: 'two braids', outfit: 'school uniform' });
    expect(neha.look).not.toHaveProperty('eyes');
    expect(out.pages[0].panels[3].castIds).toEqual(['ch_arjun', neha.id]);
  });

  it("aligns panel sizes to the writer's blueprint, or synthesizes one when it doesn't fit", async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 2));
    const reply = plan([
      rawPage(1, [rawPanel({ size: 'medium' }), rawPanel({ n: 2, size: 'wide' }), rawPanel({ n: 3, size: 'medium' })], {
        layout: 'Row 1: one wide panel. Row 2: two equal panels.'
      }),
      rawPage(2, [rawPanel({ size: 'wide' }), rawPanel({ n: 2 })], { layout: 'Row 1: three small panels.' })
    ]);
    const out = await writePagePlan({ doc, llm: fakeLlm([json(reply)]).llm });
    expect(out.pages[0].layout).toBe('Row 1: one wide panel. Row 2: two equal panels.');
    expect(out.pages[0].panels.map((p) => p.size)).toEqual(['wide', 'medium', 'medium']);
    expect(out.pages[1].layout).toBe('Row 1: one wide panel across the full width (panel 1). Row 2: one panel across the full width (panel 2).');
    expect(out.pages[1].panels.map((p) => p.size)).toEqual(['wide', 'medium']);
  });

  it('clamps panels per page (≤ 9) and lines per panel (≤ 4)', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 1));
    const lines = Array.from({ length: 6 }, (_, i) => ({ kind: 'speech', speakerId: 'ch_maya', text: `L${i}` }));
    const panels = Array.from({ length: 11 }, (_, i) => rawPanel({ n: i + 1, lines: i === 0 ? lines : [] }));
    // First reply has fixable problems → one repair; the repaired reply is identical, so it is used as-is.
    const { llm, calls } = fakeLlm([json(plan([rawPage(1, panels)])), json(plan([rawPage(1, panels)]))]);
    const out = await writePagePlan({ doc, llm });
    expect(calls).toHaveLength(2);
    expect(out.pages[0].panels).toHaveLength(9);
    expect(out.pages[0].panels[0].lines.map((l) => l.text)).toEqual(['L0', 'L1', 'L2', 'L3']);
    expect(out.pages[0].panels.map((p) => p.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('enforces the requested page count after the repair round and the targeted repair (splitting dense pages, said in a note)', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 3));
    const six = Array.from({ length: 6 }, (_, i) => rawPanel({ n: i + 1, action: `Beat ${i + 1}.` }));
    const short = json(plan([rawPage(1, six), rawPage(2, [rawPanel(), rawPanel({ n: 2 })])]));
    const { llm, calls } = fakeLlm([short, short, short]);
    const out = await writePagePlan({ doc, llm });
    expect(calls).toHaveLength(3);
    const repair = calls[1].messages;
    expect(repair[repair.length - 2].role).toBe('assistant');
    // The count leads the repair list, so it is never cut off by the other problems.
    expect(String(repair[repair.length - 1].content)).toContain("Your reply can't be used as-is:\n- Return exactly 3 pages (you returned 2).");
    // The targeted call: the brief, the latest reply and only what is still wrong; billed as a repair.
    const targeted = calls[2].messages;
    expect(targeted.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(String(targeted[3].content)).toContain('Almost there, but this is still wrong:\n- Return exactly 3 pages (you returned 2).');
    expect(String(targeted[3].content)).toContain('never repeat a beat to fill a page, never leave one out');
    expect(calls[2].repair).toBe(true);
    expect(out.pages).toHaveLength(3);
    expect(out.pages.map((p) => p.n)).toEqual([1, 2, 3]);
    expect(out.pages[0].panels.map((p) => p.action)).toEqual(['Beat 1.', 'Beat 2.', 'Beat 3.']);
    expect(out.pages[1].panels.map((p) => p.action)).toEqual(['Beat 4.', 'Beat 5.', 'Beat 6.']);
    expect(out.pages[1].summary).toBe('Summary 1 (continued)');
    expect(out.pages.some((p) => p.summary.includes('let this beat breathe'))).toBe(false);
    expect(out.notes).toContain('The writer wrote 2 pages, so the fullest page was split to make exactly 3.');
    expect(new Set(out.pages.map((p) => p.id)).size).toBe(3);
    for (const p of out.pages) expect(p.panels.map((panel) => panel.n)).toEqual(p.panels.map((_, i) => i + 1));
  });

  it('a short reply that the targeted repair fixes: exactly the pages asked for, the writer’s own beats, no note', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 3));
    const page = (n: number) => rawPage(n, [rawPanel({ action: `Beat ${n}.` }), rawPanel({ n: 2, action: `After ${n}.` })]);
    const short = json(plan([page(1), page(2)]), 0.01);
    const { llm, calls } = fakeLlm([short, short, json(plan([page(1), page(2), page(3)]), 0.01)]);
    const out = await writePagePlan({ doc, llm });
    expect(calls).toHaveLength(3);
    expect(out.pages.map((p) => p.summary)).toEqual(['Summary 1', 'Summary 2', 'Summary 3']);
    expect(out.pages.map((p) => p.panels[0].action)).toEqual(['Beat 1.', 'Beat 2.', 'Beat 3.']);
    expect((out.notes ?? []).some((n) => n.startsWith('The writer wrote'))).toBe(false);
    expect(out.costUsd).toBeCloseTo(0.03);
  });

  it('a right count beats a later wrong one, and a right first reply needs no targeted call', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 2));
    // The first reply has the right count and one fixable problem (a panel with no action); the repair loses a page.
    const silent = rawPanel({ action: '', lines: [{ kind: 'speech', speakerId: 'ch_maya', text: 'Wait!' }] });
    const two = json(plan([rawPage(1, [silent, rawPanel({ n: 2 })]), rawPage(2, [rawPanel(), rawPanel({ n: 2 })])]));
    const one = json(plan([rawPage(1, [rawPanel(), rawPanel({ n: 2 }), rawPanel({ n: 3 })])]));
    const { llm, calls } = fakeLlm([two, one]);
    const out = await writePagePlan({ doc, llm });
    expect(calls).toHaveLength(2);
    expect(out.pages).toHaveLength(2);
    expect(out.pages.map((p) => p.summary)).toEqual(['Summary 1', 'Summary 2']);
  });

  it('a long reply that no lossless merge can fix fails clearly and never drops a page', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 2));
    const full = (n: number) => rawPage(n, Array.from({ length: 6 }, (_, i) => rawPanel({ n: i + 1, action: `Page ${n} beat ${i + 1}.` })));
    const long = json(plan([full(1), full(2), full(3)]));
    const { llm, calls } = fakeLlm([long, long, long]);
    await expect(writePagePlan({ doc, llm })).rejects.toMatchObject({
      code: 'PROVIDER_ERROR',
      retryable: true,
      userMessage: "The writer couldn't pace the story into exactly 2 pages this time, so no pages were changed. Try again, or choose a different page count."
    });
    expect(calls).toHaveLength(3);
  });

  it('one page too many that fits on a neighbour is joined, and the note says so in the singular', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 2));
    const page = (n: number) => rawPage(n, [rawPanel({ action: `Beat ${n}.` }), rawPanel({ n: 2, action: `After ${n}.` })]);
    const three = json(plan([page(1), page(2), page(3)]));
    const out = await writePagePlan({ doc, llm: fakeLlm([three, three, three]).llm });
    expect(out.pages).toHaveLength(2);
    expect(out.pages.flatMap((p) => p.panels.map((panel) => panel.action))).toEqual(['Beat 1.', 'After 1.', 'Beat 2.', 'After 2.', 'Beat 3.', 'After 3.']);
    expect(out.notes).toContain('The writer wrote 3 pages, so two neighbouring pages were joined to make exactly 2.');
  });

  it.each([
    ['BILLING_DENIED', "You've used this month's included generation allowance."],
    ['BUDGET_EXCEEDED', 'The remaining project budget cannot cover the next writer call.'],
    ['CONFLICT', 'The project changed while the draft was being prepared. Your edits were kept.']
  ] as const)('a targeted repair refused with %s says so, never "choose a different page count"', async (code, message) => {
    const doc = baseDoc((d) => (d.format.pageCount = 2));
    const full = (n: number) => rawPage(n, Array.from({ length: 6 }, (_, i) => rawPanel({ n: i + 1, action: `Page ${n} beat ${i + 1}.` })));
    const long = json(plan([full(1), full(2), full(3)]));
    const { llm, calls } = fakeLlm([long, long, new StudioError(code, message, { status: code === 'CONFLICT' ? 409 : 402 })]);
    await expect(writePagePlan({ doc, llm })).rejects.toMatchObject({ code, userMessage: message });
    expect(calls).toHaveLength(3);
  });

  it('a refused repair round keeps a reply whose count is right, and reports the refusal when the count is wrong', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 2));
    // Right count, one fixable problem: the refused repair leaves it, as before.
    const silent = rawPanel({ action: '', lines: [{ kind: 'speech', speakerId: 'ch_maya', text: 'Wait!' }] });
    const right = json(plan([rawPage(1, [silent, rawPanel({ n: 2 })]), rawPage(2, [rawPanel(), rawPanel({ n: 2 })])]));
    const refused = () => new StudioError('BUDGET_EXCEEDED', 'The remaining project budget cannot cover the next writer call.', { status: 402 });
    const kept = await writePagePlan({ doc, llm: fakeLlm([right, refused()]).llm });
    expect(kept.pages).toHaveLength(2);
    // Wrong count that no lossless merge fixes: the refusal is the reason, not the pacing.
    const full = (n: number) => rawPage(n, Array.from({ length: 6 }, (_, i) => rawPanel({ n: i + 1, action: `Page ${n} beat ${i + 1}.` })));
    const { llm, calls } = fakeLlm([json(plan([full(1), full(2), full(3)])), refused()]);
    await expect(writePagePlan({ doc, llm })).rejects.toMatchObject({ code: 'BUDGET_EXCEEDED' });
    expect(calls).toHaveLength(2);
    // Any other failure of the repair call still leaves the best reply for the lossless fix (or the honest failure).
    const page = (n: number) => rawPage(n, [rawPanel({ action: `Beat ${n}.` }), rawPanel({ n: 2, action: `After ${n}.` })]);
    const flaky = await writePagePlan({ doc, llm: fakeLlm([json(plan([page(1), page(2), page(3)])), new Error('socket hang up'), new Error('socket hang up')]).llm });
    expect(flaky.pages).toHaveLength(2);
  });

  it('orders panels by their declared n, as it orders pages', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 1));
    const reply = plan([rawPage(1, [rawPanel({ n: 3, action: 'Third.' }), rawPanel({ n: 1, action: 'First.' }), rawPanel({ n: 2, action: 'Second.' })])]);
    const out = await writePagePlan({ doc, llm: fakeLlm([json(reply)]).llm });
    expect(out.pages[0].panels.map((p) => [p.n, p.action])).toEqual([[1, 'First.'], [2, 'Second.'], [3, 'Third.']]);
    // A repeated n says nothing reliable about the order: the listed order stays.
    const repeated = plan([rawPage(1, [rawPanel({ n: 2, action: 'A.' }), rawPanel({ n: 2, action: 'B.' }), rawPanel({ n: 1, action: 'C.' })])]);
    const kept = await writePagePlan({ doc, llm: fakeLlm([json(repeated)]).llm });
    expect(kept.pages[0].panels.map((p) => p.action)).toEqual(['A.', 'B.', 'C.']);
  });

  it('repair path: invalid JSON first, then a valid reply; costs add up', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 1));
    const { llm, calls } = fakeLlm([
      { text: 'Sure! Here is your plan: {pages: oops', costUsd: 0.01 },
      json(plan([rawPage(1, [rawPanel()])]), 0.02)
    ]);
    const out = await writePagePlan({ doc, llm });
    expect(calls).toHaveLength(2);
    expect(calls[1].messages).toHaveLength(4);
    expect(calls[1].messages[2]).toMatchObject({ role: 'assistant', content: 'Sure! Here is your plan: {pages: oops' });
    expect(String(calls[1].messages[3].content)).toContain('not valid JSON');
    // The repair round says so on its request (billing marks it; the observed planning rate leaves it out).
    expect(calls[0].repair).toBeUndefined();
    expect(calls[1].repair).toBe(true);
    expect(out.costUsd).toBeCloseTo(0.03);
    expect(out.pages).toHaveLength(1);
  });

  it('accepts JSON wrapped in fences when the provider returns text only', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 1));
    const { llm, calls } = fakeLlm([{ text: '```json\n' + JSON.stringify(plan([rawPage(1, [rawPanel()])])) + '\n```' }]);
    const out = await writePagePlan({ doc, llm });
    expect(calls).toHaveLength(1);
    expect(out.pages[0].panels[0].action).toBe('Maya runs.');
  });

  it('throws PROVIDER_ERROR when the output is unusable after one repair', async () => {
    const doc = baseDoc();
    const { llm, calls } = fakeLlm([{ text: 'no json here' }, json({ pages: [rawPage(1, [])] })]);
    await expect(writePagePlan({ doc, llm })).rejects.toMatchObject({ code: 'PROVIDER_ERROR' });
    expect(calls).toHaveLength(2);
  });

  it('keeps transport errors (StudioError) and keeps a usable first reply when the repair call fails', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 2));
    const keyError = new StudioError('NO_TEXT_KEY', 'Connect a key.');
    await expect(writePagePlan({ doc, llm: fakeLlm([keyError]).llm })).rejects.toBe(keyError);

    const firstOnly = json(plan([rawPage(1, [rawPanel(), rawPanel({ n: 2 })])]));
    const { llm, calls } = fakeLlm([firstOnly, new Error('socket hang up'), new Error('socket hang up')]);
    const out = await writePagePlan({ doc, llm });
    // The failed repair round still leaves the count its targeted call; that fails too, so the lossless fix runs.
    expect(calls).toHaveLength(3);
    expect(calls[2].repair).toBe(true);
    expect(out.pages).toHaveLength(2); // 1 page split to reach the requested 2
  });

  it('a repair round that times out still gets the targeted count repair, and a failed one is the reason given', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 3));
    const timeout = () => new StudioError('TIMEOUT', 'The writer took too long. Please try again.', { status: 504, retryable: true });
    const page = (n: number) => rawPage(n, [rawPanel({ action: `Beat ${n}.` }), rawPanel({ n: 2, action: `After ${n}.` })]);
    const { llm, calls } = fakeLlm([json(plan([page(1), page(2)])), timeout(), json(plan([page(1), page(2), page(3)]))]);
    const out = await writePagePlan({ doc, llm });
    expect(calls).toHaveLength(3);
    expect(calls.map((c) => c.repair)).toEqual([undefined, true, true]);
    expect(calls[2].messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(out.pages.map((p) => p.panels[0].action)).toEqual(['Beat 1.', 'Beat 2.', 'Beat 3.']);
    expect((out.notes ?? []).some((n) => n.startsWith('The writer wrote'))).toBe(false);
    // Both repairs fail and no lossless fix is left: the timeout is the reason, never "choose a different page count".
    const full = (n: number) => rawPage(n, Array.from({ length: 6 }, (_, i) => rawPanel({ n: i + 1, action: `Page ${n} beat ${i + 1}.` })));
    const twoPages = baseDoc((d) => (d.format.pageCount = 2));
    const stuck = fakeLlm([json(plan([full(1), full(2), full(3)])), timeout(), timeout()]);
    await expect(writePagePlan({ doc: twoPages, llm: stuck.llm })).rejects.toMatchObject({ code: 'TIMEOUT', userMessage: 'The writer took too long. Please try again.' });
    expect(stuck.calls).toHaveLength(3);
  });

  it('wraps unknown errors as PROVIDER_ERROR and honors an aborted signal', async () => {
    const doc = baseDoc();
    await expect(writePagePlan({ doc, llm: fakeLlm([new Error('boom')]).llm })).rejects.toMatchObject({ code: 'PROVIDER_ERROR' });
    const controller = new AbortController();
    controller.abort();
    await expect(writePagePlan({ doc, llm: fakeLlm([]).llm, signal: controller.signal })).rejects.toMatchObject({ code: 'CANCELLED' });
  });

  it('revision: rewrites only the requested pages, with original ids/numbers and reused ids for unchanged lines', async () => {
    const doc = baseDoc((d) => {
      d.format.pageCount = 3;
      d.pages = [1, 2, 3].map(
        (n): Page => ({
          id: `pg_old${n}`,
          n,
          summary: `Old ${n}`,
          layout: 'Row 1: two equal panels.',
          panels: [
            { id: `pn_${n}a`, n: 1, size: 'medium', shot: 'wide', action: 'Old action', castIds: ['ch_maya'], lines: [{ id: `ln_${n}a`, kind: 'speech', speakerId: 'ch_maya', text: 'Keep me.' }] },
            { id: `pn_${n}b`, n: 2, size: 'medium', shot: 'medium', action: 'Old action 2', castIds: ['ch_arjun'], lines: [{ id: `ln_${n}b`, kind: 'speech', speakerId: 'ch_arjun', text: 'Change me.' }] }
          ],
          render: { status: 'ready', history: [], asset: { path: `pages/${n}.png`, source: 'generated', at: 1 } },
          balloons: [
            { lineId: `ln_${n}a`, x: 0.1, y: 0.1, w: 0.2 },
            { lineId: `ln_${n}b`, x: 0.5, y: 0.1, w: 0.2 }
          ]
        })
      );
    });
    const reply = plan([
      rawPage(2, [
        rawPanel({ action: 'Maya, angrier, jabs a finger.', lines: [{ kind: 'speech', speakerId: 'ch_maya', text: 'Keep me.' }] }),
        rawPanel({ n: 2, castIds: ['ch_arjun'], lines: [{ kind: 'shout', speakerId: 'ch_arjun', text: 'Something new!' }] }),
        rawPanel({ n: 3, castIds: [], action: 'Rain on the tin roof.' })
      ])
    ]);
    const { llm, calls } = fakeLlm([json(reply)]);
    const out = await writePagePlan({ doc, llm, pageIds: ['pg_old2'], instructions: 'Maya should be angrier' });
    const user = String(calls[0].messages[1].content);
    expect(user).toContain('FIXED PAGES');
    expect(user).toContain('Page 1 (2 panels; Maya Rao, Arjun): Old 1');
    expect(user).toContain('PAGES TO REWRITE');
    expect(user).toContain('Return exactly 1 page in "pages", each with its original n (2)');
    expect(out.pages).toHaveLength(1);
    const page = out.pages[0];
    expect(page).toMatchObject({ id: 'pg_old2', n: 2 });
    // Existing panels keep their ids; the new third panel gets a fresh one (compare exactly —
    // a random id can itself start with "pn_2…").
    expect(page.panels.slice(0, 2).map((p) => p.id)).toEqual(['pn_2a', 'pn_2b']);
    expect(['pn_2a', 'pn_2b']).not.toContain(page.panels[2].id);
    expect(page.panels[0].lines[0].id).toBe('ln_2a'); // unchanged line keeps its id
    expect(page.panels[1].lines[0].id).not.toBe('ln_2b');

    const merged = mergeRevisedPages(doc.pages, out.pages);
    expect(merged.map((p) => p.id)).toEqual(['pg_old1', 'pg_old2', 'pg_old3']);
    expect(merged[0]).toBe(doc.pages[0]);
    expect(merged[1].render).toBe(doc.pages[1].render); // render kept → shown stale via specHash
    expect(merged[1].balloons.map((b) => b.lineId)).toEqual(['ln_2a']);
    expect(merged[1].panels).toHaveLength(3);
  });

  it('revision: asks for a repair when a requested page is missing, and rejects unknown page ids', async () => {
    const doc = baseDoc((d) => {
      d.pages = [1, 2].map((n): Page => ({ id: `pg_${n}`, n, summary: '', layout: '', panels: [], render: emptyRender(), balloons: [] }));
    });
    // Wrong numbers and a count that doesn't match → repair.
    const { llm, calls } = fakeLlm([json(plan([rawPage(7, [rawPanel()]), rawPage(8, [rawPanel()])])), json(plan([rawPage(2, [rawPanel()])]))]);
    const out = await writePagePlan({ doc, llm, pageIds: ['pg_2'] });
    expect(calls).toHaveLength(2);
    expect(String(calls[1].messages[3].content)).toContain('Return the rewritten page 2');
    expect(out.pages.map((p) => p.id)).toEqual(['pg_2']);
    // One page back for one target with a wrong n: mapped by order, no repair needed.
    const single = fakeLlm([json(plan([rawPage(9, [rawPanel()])]))]);
    expect((await writePagePlan({ doc, llm: single.llm, pageIds: ['pg_1'] })).pages.map((p) => [p.id, p.n])).toEqual([['pg_1', 1]]);
    expect(single.calls).toHaveLength(1);
    await expect(writePagePlan({ doc, llm: fakeLlm([]).llm, pageIds: ['pg_nope'] })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

// fx-draft (code-server-delegated-brief): a whole new plan names the comic when its caller asks (the Director's draft of
// an untitled comic); every other plan, and a rewrite of some pages, asks for no title and pays for none.
describe('writePagePlan — the comic\'s title', () => {
  it('asked, a full plan carries a title in its schema and task, and returns it', async () => {
    const doc = baseDoc((d) => (d.brief.title = 'Untitled comic'));
    const { llm, calls } = fakeLlm([json({ title: '  The Ledger Run  ', ...plan([rawPage(1, [rawPanel()]), rawPage(2, [rawPanel()])]) })]);
    const out = await writePagePlan({ doc, llm, title: true });
    expect(out.title).toBe('The Ledger Run');
    expect(calls[0].jsonSchema?.schema).toBe(TITLED_PLAN_SCHEMA);
    expect((TITLED_PLAN_SCHEMA.required as string[])).toContain('title');
    expect(String(calls[0].messages[1].content)).toContain(PLAN_TITLE_TASK);
  });

  it('not asked ("Plan the pages"), a full plan keeps the plain schema and task and returns no title', async () => {
    const doc = baseDoc((d) => (d.brief.title = 'Untitled comic'));
    const { llm, calls } = fakeLlm([json({ title: 'Unasked', ...plan([rawPage(1, [rawPanel()]), rawPage(2, [rawPanel()])]) })]);
    const out = await writePagePlan({ doc, llm });
    expect(out.title).toBeUndefined();
    expect(calls[0].jsonSchema?.schema).toBe(PAGE_PLAN_SCHEMA);
    expect(String(calls[0].messages[1].content)).not.toContain(PLAN_TITLE_TASK);
  });

  it('a reply without a title gives none, and a page rewrite neither asks nor returns one', async () => {
    const doc = baseDoc();
    const none = fakeLlm([json(plan([rawPage(1, [rawPanel()]), rawPage(2, [rawPanel()])]))]);
    expect((await writePagePlan({ doc, llm: none.llm, title: true })).title).toBeUndefined();
    const planned = baseDoc();
    planned.pages = (await writePagePlan({ doc: planned, llm: fakeLlm([json(plan([rawPage(1, [rawPanel()]), rawPage(2, [rawPanel()])]))]).llm })).pages;
    const revise = fakeLlm([json({ title: 'Ignored', ...plan([rawPage(1, [rawPanel()])]) })]);
    const out = await writePagePlan({ doc: planned, llm: revise.llm, pageIds: [planned.pages[0].id], title: true });
    expect(out.title).toBeUndefined();
    expect(revise.calls[0].jsonSchema?.schema).toBe(PAGE_PLAN_SCHEMA);
  });
});

describe('writePagePlan — long plans', () => {
  /** An LLM that answers from the request (outline vs chunk) instead of a fixed queue. */
  const scriptedLlm = (respond: (req: LlmRequest, user: string) => unknown) => {
    const calls: LlmRequest[] = [];
    const llm: LlmClient = {
      complete: async (req) => {
        calls.push({ ...req, messages: [...req.messages] });
        const value = respond(req, String(req.messages[req.messages.length - 1].content));
        return { json: value, text: JSON.stringify(value), model: 'anthropic/claude-sonnet-5.5', byok: false, provider: 'openrouter', costUsd: 0.01 };
      }
    };
    return { llm, calls };
  };
  const kale = { name: 'Inspector Kale', role: 'detective', tier: 'support', look: { summary: 'Tall detective in a rain-dark trench coat' }, personality: '', voice: '' };

  it('outlines first, writes pages in chunks, shares new cast across chunks', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 12));
    const respond = (req: LlmRequest, user: string) => {
      if (req.jsonSchema?.name === 'comic_page_outline') {
        return {
          title: 'Ledger of Monsoons',
          pages: Array.from({ length: 12 }, (_, i) => ({ n: i + 1, summary: `Beat ${i + 1}`, turnHook: `Hook ${i + 1}`, characters: ['Maya Rao', 'Inspector Kale'], place: 'Spice Market' })),
          newCast: [kale]
        };
      }
      const m = /write pages (\d+)–(\d+)/.exec(user)!;
      const from = Number(m[1]);
      const to = Number(m[2]);
      return {
        pages: Array.from({ length: to - from + 1 }, (_, i) =>
          rawPage(from + i, [
            rawPanel({ action: `Page ${from + i} action.`, castIds: ['ch_maya', 'Inspector Kale'], lines: [{ kind: 'speech', speakerId: 'Inspector Kale', text: `Line ${from + i}` }] }),
            rawPanel({ n: 2, action: `Page ${from + i} reaction.` })
          ])
        ),
        newCast: [kale]
      };
    };
    const { llm, calls } = scriptedLlm(respond);
    const out = await writePagePlan({ doc, llm, title: true });
    expect(calls.map((c) => c.jsonSchema?.name)).toEqual(['comic_page_outline', 'comic_page_plan', 'comic_page_plan', 'comic_page_plan']);
    // Asked, the outline names the comic (fx-draft): the title the draft gives an untitled comic.
    expect(out.title).toBe('Ledger of Monsoons');
    expect(String(calls[0].messages[1].content)).toContain(PLAN_TITLE_TASK);
    expect((calls[0].jsonSchema?.schema as { required?: string[] }).required).toContain('title');
    // Not asked: the outline keeps its plain schema and task, and no title comes back.
    const plain = scriptedLlm(respond);
    expect((await writePagePlan({ doc, llm: plain.llm })).title).toBeUndefined();
    expect((plain.calls[0].jsonSchema?.schema as { properties: Record<string, unknown> }).properties.title).toBeUndefined();
    expect(String(plain.calls[0].messages[1].content)).not.toContain(PLAN_TITLE_TASK);
    const chunkUser = String(calls[1].messages[1].content);
    expect(chunkUser).toContain('STORY OUTLINE (binding');
    expect(chunkUser).toContain('Page 12: Beat 12 Hook: Hook 12');
    expect(chunkUser).toContain('NEW CAST FROM THE OUTLINE');
    expect(out.pages).toHaveLength(12);
    expect(out.pages.map((p) => p.n)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(out.pages.map((p) => p.panels[0].action)).toEqual(Array.from({ length: 12 }, (_, i) => `Page ${i + 1} action.`));
    expect(out.newCast).toHaveLength(1);
    expect(out.newCast[0]).toMatchObject({ name: 'Inspector Kale', tier: 'support', role: 'detective' });
    const kaleId = out.newCast[0].id;
    expect(out.pages.every((p) => p.panels[0].castIds.includes(kaleId))).toBe(true);
    expect(out.costUsd).toBeCloseTo(0.04);
  });

  it('watched, says the outline once and every finished part, and the pages shown add up to the plan', async () => {
    const respond = (req: LlmRequest, user: string) => {
      if (req.jsonSchema?.name === 'comic_page_outline') return { pages: Array.from({ length: 12 }, (_, i) => ({ n: i + 1, summary: `Beat ${i + 1}`, turnHook: '', characters: ['Maya Rao'], place: '' })), newCast: [] };
      const m = /write pages (\d+)–(\d+)/.exec(user)!;
      const from = Number(m[1]);
      return { pages: Array.from({ length: Number(m[2]) - from + 1 }, (_, i) => rawPage(from + i, [rawPanel(), rawPanel({ n: 2 })])), newCast: [] };
    };
    const said: unknown[] = [];
    const watch = {
      onOutline: (o: { pages: unknown[] }) => said.push(['outline', o.pages.length]),
      onPages: (pages: Page[], done: number, total: number) => said.push([pages.map((p) => p.n), done, total])
    };
    const doc = baseDoc((d) => (d.format.pageCount = 12));
    const out = await writePagePlan({ doc, llm: scriptedLlm(respond).llm, watch });
    expect(said[0]).toEqual(['outline', 12]);
    const parts = said.slice(1) as [number[], number, number][];
    expect(parts.map((p) => p[1])).toEqual([5, 10, 12]);
    expect(parts.flatMap((p) => p[0]).sort((a, b) => a - b)).toEqual(out.pages.map((p) => p.n));
    // Watching asks the writer for nothing: the same calls, the same words.
    const watched = scriptedLlm(respond);
    const plain = scriptedLlm(respond);
    await writePagePlan({ doc, llm: watched.llm, watch });
    await writePagePlan({ doc, llm: plain.llm });
    expect(watched.calls).toEqual(plain.calls);
  });

  it('streamed, a page is shown the moment it is written; the plan itself still comes from the whole reply', async () => {
    const reply = plan([1, 2, 3].map((n) => rawPage(n, [rawPanel(), rawPanel({ n: 2 })])));
    const done: number[] = [];
    let before = -1;
    const llm: LlmClient = {
      complete: async (req) => {
        const text = JSON.stringify(reply);
        for (let i = 0; i < text.length; i += 40) req.onJsonText?.(text.slice(i, i + 40));
        before = done.length;
        return { json: reply, text, model: 'anthropic/claude-sonnet-5.5', byok: false, provider: 'openrouter' };
      }
    };
    const out = await writePagePlan({ doc: baseDoc((d) => (d.format.pageCount = 3)), llm, streamPages: true, watch: { onPages: (_p, n) => done.push(n) } });
    expect(before).toBe(3);
    expect(done.slice(0, 3)).toEqual([1, 2, 3]);
    expect(out.pages).toHaveLength(3);
  });

  it('carries a quoted wardrobe and prop change through a 20-page book, including resets, without another model call', async () => {
    const doc = baseDoc(d => { d.format.pageCount = 20; });
    const beats = Array.from({ length: 20 }, (_, i) => {
      const n = i + 1;
      const events: Record<number, [string, string, string, string[]]> = {
        3: ['Maya swaps her red kurta for an indigo coat.', 'Maya Rao', 'outfit', ['indigo coat']],
        4: ['The market clock loses its hands.', 'Market clock', 'prop', ['missing hands']],
        8: ['Maya holds a paper kite.', 'Maya Rao', 'holding', ['paper kite']],
        14: ['The market clock is removed.', 'Market clock', 'prop', []],
        18: ['Maya puts her original clothes back on.', 'Maya Rao', 'outfit', []]
      };
      const event = events[n];
      const summary = event?.[0] || `Maya checks the clues at stop ${n}.`;
      const changes: unknown[] = event ? [{ subject: event[1], field: event[2], values: event[3], evidence: summary }] : [];
      if (n === 10) changes.push({ subject: 'Maya Rao', field:'outfit', values:['invented armor'], evidence:'An absent passage about armor.' });
      return { n, summary, place: n <= 10 ? 'Spice Market' : 'Station', characters:['Maya Rao'], turnHook:'', changes };
    });
    const { llm, calls } = scriptedLlm((req, user) => {
      if (req.jsonSchema?.name === 'comic_page_outline') return { pages: beats, newCast:[] };
      const [, from, to] = /write pages (\d+)–(\d+)/.exec(user)!;
      return plan(beats.slice(Number(from) - 1, Number(to)).map(beat => rawPage(beat.n, [
        rawPanel({ action:beat.summary, castIds:['ch_maya'] }), rawPanel({ n:2, action:`Maya inspects stop ${beat.n}.` })
      ], { summary:beat.summary })));
    });
    const result = await writePagePlan({doc, llm});
    doc.pages = result.pages;
    expect(calls).toHaveLength(5);
    const handoff = String(calls.find(c => String(c.messages[1].content).includes('write pages 11–15'))!.messages[1].content);
    expect(handoff).toContain('Page 3 · Maya Rao · outfit · indigo coat');
    expect(handoff).toContain('Page 4 · Market clock · prop · missing hands');
    expect(handoff).not.toContain('· holding · paper kite');
    expect(handoff).not.toContain('invented armor');
    expect(resolveContinuity(doc, doc.pages[11])).toMatchObject({cast:{ch_maya:{outfit:'indigo coat'}}, props:{'market clock':{state:'missing hands'}}});
    expect(resolveContinuity(doc, doc.pages[17])!.cast.ch_maya?.outfit).toBeUndefined();
    expect(resolveContinuity(doc, doc.pages[19])!.gone['market clock']).toBe(14);
    const corrected = { ...doc.pages[2], continuity: { by: 'user' as const, cast:{ch_maya:{outfit:'teal raincoat'}} } };
    expect(mergeRevisedPages([corrected], [doc.pages[2]])[0].continuity).toEqual(corrected.continuity);
  });

  it('gives the middle writer its manuscript pages and keeps the outline within the original source budget', () => {
    const sections = Array.from({ length: 20 }, (_, i) => `Page ${i + 1}: Crossing ${i + 1}\n` + 'The train crosses the pass. '.repeat(180) + `Meeting place ${i + 1} confirmed.\n`);
    const script = 'Character notes for the whole book.\n' + sections.join('');
    const outline = longStorySource(script, 20, WRITER_SOURCE_LIMIT);
    expect(outline.length).toBeLessThanOrEqual(WRITER_SOURCE_LIMIT);
    for (const [i] of sections.entries()) expect(outline).toContain(`Page ${i + 1}: Crossing`);
    const middle = longStorySource(script, 20, WRITER_SOURCE_LIMIT, [11,12,13,14,15]);
    expect(middle).toContain(sections[12].trim());
    expect(middle).toContain('Character notes for the whole book');
    expect(middle).not.toContain('Meeting place 1 confirmed');
    const prose = longStorySource(script.replace(/^Page (\d+): /gm, ''), 20, WRITER_SOURCE_LIMIT, [11,12,13,14,15]);
    expect(prose).toContain('Meeting place 13 confirmed');
    expect(prose.length).toBeLessThanOrEqual(WRITER_SOURCE_LIMIT);
  });

  it('keeps a shuffled numbered 20-page outline chronological across chunk handoffs', async () => {
    // Synthetic racing beats: neither a production document nor a paid model response.
    const beats = [
      'The crew prepares the car.', 'The driver checks the tyres.', 'The grid forms.', 'The lights go out.',
      'The car reaches the first corner.', 'Rain starts over the circuit.', 'The driver spots standing water.',
      'The front wing strikes a kerb.', 'The driver reports the damage.', 'The crew calls for a pit stop.',
      'The car enters the pit lane.', 'The crew replaces the broken wing.', 'Wet tyres are fitted.',
      'The repaired car leaves the pits.', 'The driver rejoins behind the leader.', 'The rain eases.',
      'The driver closes the gap.', 'The driver overtakes at the last corner.', 'The car crosses the finish line.',
      'The team celebrates after the finish.'
    ];
    const doc = baseDoc((d) => { d.format.pageCount = beats.length; });
    const chronological = beats.map((summary, i) => ({ n: i + 1, summary, turnHook: '', characters: ['Maya Rao'], place: 'Circuit' }));
    // Exactly the right labels and count, but transport order crosses every five-page chunk boundary.
    const shuffled = [6, 1, 11, 16, 2, 7, 12, 17, 3, 8, 13, 18, 4, 9, 14, 19, 5, 10, 15, 20].map((n) => chronological[n - 1]);
    const { llm, calls } = scriptedLlm((req, user) => {
      if (req.jsonSchema?.name === 'comic_page_outline') return { pages: shuffled, newCast: [] };
      for (let i = 0; i < beats.length; i += 1) expect(user).toContain(`Page ${i + 1}: ${beats[i]}`);
      const [, from, to] = /write pages (\d+)–(\d+)/.exec(user)!;
      return { pages: chronological.slice(Number(from) - 1, Number(to)).map((entry) => rawPage(entry.n, [rawPanel({ action: entry.summary }), rawPanel({ n: 2, action: `The crew watches the result of beat ${entry.n}.` })], { summary: entry.summary })), newCast: [] };
    });
    const out = await writePagePlan({ doc, llm });
    expect(out.pages.map((p) => p.summary)).toEqual(beats);
    expect(calls).toHaveLength(5); // One outline plus four existing chunks, no repair or extra model calls.
    expect(calls.slice(1).map((call) => /write pages (\d+–\d+)/.exec(String(call.messages[1].content))?.[1])).toEqual(['1–5', '6–10', '11–15', '16–20']);
  });

  it.each(['duplicate', 'missing'] as const)('keeps encounter order when outline page labels are %s', async (labels) => {
    const doc = baseDoc((d) => { d.format.pageCount = 7; });
    const pages = Array.from({ length: 7 }, (_, i) => ({ n: (i + 1) as number | undefined, summary: `Beat in position ${i + 1}`, turnHook: '', characters: [], place: '' }));
    pages[0].n = labels === 'duplicate' ? 2 : undefined;
    const { llm, calls } = scriptedLlm((req, user) => {
      if (req.jsonSchema?.name === 'comic_page_outline') return { pages, newCast: [] };
      for (let i = 0; i < pages.length; i += 1) expect(user).toContain(`Page ${i + 1}: Beat in position ${i + 1}`);
      const [, from, to] = /write pages (\d+)–(\d+)/.exec(user)!;
      return { pages: Array.from({ length: Number(to) - Number(from) + 1 }, (_, i) => rawPage(Number(from) + i, [rawPanel(), rawPanel({ n: 2, action: 'Maya looks back.' })])), newCast: [] };
    });
    const out = await writePagePlan({ doc, llm });
    expect(out.pages.map((p) => p.n)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(calls).toHaveLength(3);
  });

  it('an outline short of the count gets the repair round and one targeted call; still short, no page is written or padded', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 8));
    const short = Array.from({ length: 6 }, (_, i) => ({ n: i + 1, summary: `Beat ${i + 1}`, turnHook: '', characters: [], place: '' }));
    const { llm, calls } = scriptedLlm((req) => {
      if (req.jsonSchema?.name === 'comic_page_outline') return { pages: short, newCast: [] };
      throw new Error('no page may be written against a padded outline');
    });
    await expect(writePagePlan({ doc, llm })).rejects.toMatchObject({
      code: 'PROVIDER_ERROR',
      userMessage: "The writer couldn't pace the story into exactly 8 pages this time, so no pages were changed. Try again, or choose a different page count."
    });
    expect(calls.map((c) => c.jsonSchema?.name)).toEqual(['comic_page_outline', 'comic_page_outline', 'comic_page_outline']);
    expect(calls.map((c) => c.repair)).toEqual([undefined, true, true]);
    expect(String(calls[2].messages.at(-1)!.content)).toContain('- The outline must have exactly 8 pages (you returned 6).');
  });

  it('an outline the targeted call fixes is written page for page, with no repeated beats', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 8));
    const beats = (count: number) => Array.from({ length: count }, (_, i) => ({ n: i + 1, summary: `Beat ${i + 1}`, turnHook: '', characters: [], place: '' }));
    let outlines = 0;
    const { llm, calls } = scriptedLlm((req, user) => {
      if (req.jsonSchema?.name === 'comic_page_outline') return { pages: beats(++outlines < 3 ? 7 : 8), newCast: [] };
      const [, from, to] = /write pages (\d+)–(\d+)/.exec(user)!;
      return plan(beats(8).slice(Number(from) - 1, Number(to)).map((b) => rawPage(b.n, [rawPanel({ action: b.summary }), rawPanel({ n: 2, action: `After ${b.n}.` })], { summary: b.summary })));
    });
    const out = await writePagePlan({ doc, llm });
    expect(calls.map((c) => c.jsonSchema?.name)).toEqual(['comic_page_outline', 'comic_page_outline', 'comic_page_outline', 'comic_page_plan', 'comic_page_plan']);
    expect(out.pages.map((p) => p.summary)).toEqual(beats(8).map((b) => b.summary));
    const chunkUser = String(calls[3].messages[1].content);
    expect(chunkUser).not.toContain('let this beat breathe');
    expect(chunkUser).toContain('Page 8: Beat 8');
  });

  it('a chunk page with no panels is asked for again, and never lost or covered with a split page', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 12));
    const coat = 'Maya swaps her red kurta for an indigo coat.';
    const beats = Array.from({ length: 12 }, (_, i) => ({
      n: i + 1,
      summary: i === 6 ? coat : `Maya checks the clues at stop ${i + 1}.`,
      turnHook: '',
      characters: ['Maya Rao'],
      place: 'Spice Market',
      changes: i === 6 ? [{ subject: 'Maya Rao', field: 'outfit', values: ['indigo coat'], evidence: coat }] : []
    }));
    const write = (fixed: boolean) =>
      scriptedLlm((req, user) => {
        if (req.jsonSchema?.name === 'comic_page_outline') return { pages: beats, newCast: [] };
        const [, from, to] = /write pages (\d+)–(\d+)/.exec(String(req.messages[1].content))!;
        const repair = /can't be used as-is/.test(user);
        return plan(beats.slice(Number(from) - 1, Number(to)).map((b) =>
          rawPage(b.n, b.n === 4 && !(fixed && repair) ? [] : [rawPanel({ action: b.summary, castIds: ['ch_maya'] }), rawPanel({ n: 2, action: `Maya looks around stop ${b.n}.` })], { summary: b.summary })
        ));
      });
    // Still empty after the chunk's repair round: that chunk fails honestly, nothing is padded.
    const broken = write(false);
    await expect(writePagePlan({ doc, llm: broken.llm })).rejects.toMatchObject({
      code: 'PROVIDER_ERROR',
      userMessage: "The writer couldn't produce pages 1–5 this time. Please try again."
    });
    const firstChunk = broken.calls.filter((c) => /write pages 1–5/.test(String(c.messages[1].content)));
    expect(firstChunk).toHaveLength(2);
    const chunkRepair = String(firstChunk[1].messages.at(-1)!.content);
    expect(chunkRepair).toContain('Page 4 has no panels.');
    // The writer did return five pages: its repair keeps each page on its own beat, never the whole plan's re-pacing.
    expect(chunkRepair).toContain("Your reply can't be used as-is:\n- Write every page from 1 to 5 in full on its own outline beat");
    expect(chunkRepair).not.toContain('re-pace');
    expect(chunkRepair).not.toContain('you returned');
    // Fixed on the repair round: twelve pages, each on its own beat, and the outline's change lands on page 7.
    const out = await writePagePlan({ doc, llm: write(true).llm });
    expect(out.pages.map((p) => p.summary)).toEqual(beats.map((b) => b.summary));
    expect(out.pages.some((p) => p.summary.includes('(continued)'))).toBe(false);
    expect((out.notes ?? []).some((n) => n.startsWith('The writer wrote'))).toBe(false);
    expect(out.pages[6].continuity).toBeDefined();
    expect(out.pages.filter((p) => p.continuity)).toHaveLength(1);
  });

  it('an outline whose repair round fails gets its targeted call; when that fails too, the failure is the reason', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 8));
    const beats = (count: number) => Array.from({ length: count }, (_, i) => ({ n: i + 1, summary: `Beat ${i + 1}`, turnHook: '', characters: [], place: '' }));
    const run = (targeted: 'fixes' | 'fails') => {
      let outlines = 0;
      return scriptedLlm((req, user) => {
        if (req.jsonSchema?.name === 'comic_page_outline') {
          outlines += 1;
          if (outlines === 2 || (outlines === 3 && targeted === 'fails')) throw new StudioError('PROVIDER_ERROR', 'The writer is unavailable right now.', { status: 502, retryable: true });
          return { pages: beats(outlines === 3 ? 8 : 7), newCast: [] };
        }
        const [, from, to] = /write pages (\d+)–(\d+)/.exec(user)!;
        return plan(beats(8).slice(Number(from) - 1, Number(to)).map((b) => rawPage(b.n, [rawPanel({ action: b.summary }), rawPanel({ n: 2, action: `After ${b.n}.` })], { summary: b.summary })));
      });
    };
    const fixed = run('fixes');
    const out = await writePagePlan({ doc, llm: fixed.llm });
    expect(fixed.calls.map((c) => c.jsonSchema?.name)).toEqual(['comic_page_outline', 'comic_page_outline', 'comic_page_outline', 'comic_page_plan', 'comic_page_plan']);
    expect(String(fixed.calls[2].messages.at(-1)!.content)).toContain('- The outline must have exactly 8 pages (you returned 7).');
    expect(out.pages.map((p) => p.summary)).toEqual(beats(8).map((b) => b.summary));
    const failed = run('fails');
    await expect(writePagePlan({ doc, llm: failed.llm })).rejects.toMatchObject({ code: 'PROVIDER_ERROR', userMessage: 'The writer is unavailable right now.' });
    expect(failed.calls.map((c) => c.jsonSchema?.name)).toEqual(['comic_page_outline', 'comic_page_outline', 'comic_page_outline']);
  });

  it('an outline whose targeted repair is refused for credit reports that, not the pacing', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 8));
    const short = Array.from({ length: 7 }, (_, i) => ({ n: i + 1, summary: `Beat ${i + 1}`, turnHook: '', characters: [], place: '' }));
    let outlines = 0;
    const calls: LlmRequest[] = [];
    const llm: LlmClient = {
      complete: async (req) => {
        calls.push(req);
        if (++outlines === 3) throw new StudioError('BILLING_DENIED', "You've used this month's included generation allowance.", { status: 402 });
        const value = { pages: short, newCast: [] };
        return { json: value, text: JSON.stringify(value), model: 'anthropic/claude-sonnet-5.5', byok: false, provider: 'openrouter' };
      }
    };
    await expect(writePagePlan({ doc, llm })).rejects.toMatchObject({ code: 'BILLING_DENIED' });
    expect(calls.map((c) => c.jsonSchema?.name)).toEqual(['comic_page_outline', 'comic_page_outline', 'comic_page_outline']);
  });

  it('rewrites many pages in chunks and keeps their ids', async () => {
    const doc = baseDoc((d) => {
      d.format.pageCount = 9;
      d.pages = Array.from({ length: 9 }, (_, i): Page => ({
        id: `pg_${i + 1}`,
        n: i + 1,
        summary: `Old ${i + 1}`,
        layout: '',
        panels: [{ id: `pn_${i + 1}`, n: 1, size: 'medium', shot: 'medium', action: 'Old', castIds: [], lines: [] }],
        render: emptyRender(),
        balloons: []
      }));
    });
    const { llm, calls } = scriptedLlm((_req, user) => {
      const nums = /Return exactly \d+ pages? in "pages", each with its original n \(([\d, ]+)\)/.exec(user)![1].split(', ').map(Number);
      return { pages: nums.map((n) => rawPage(n, [rawPanel({ action: `New ${n}` }), rawPanel({ n: 2, action: `After ${n}` })])), newCast: [] };
    });
    const ids = doc.pages.slice(1).map((p) => p.id); // pages 2–9
    const out = await writePagePlan({ doc, llm, pageIds: ids, instructions: 'Darker tone' });
    expect(calls).toHaveLength(2); // 5 + 3
    expect(out.pages.map((p) => p.id)).toEqual(ids);
    expect(out.pages.map((p) => p.panels[0].action)).toEqual(ids.map((_, i) => `New ${i + 2}`));
    expect(out.pages[0].panels[0].id).toBe('pn_2');
  });
});

describe('enforcePageCount', () => {
  const page = (n: number, panels: number, lines = 0): Page => ({
    id: `pg_${n}`,
    n,
    summary: `S${n}`,
    layout: '',
    turnHook: `H${n}`,
    panels: Array.from({ length: panels }, (_, i) => ({
      id: `pn_${n}_${i}`,
      n: i + 1,
      size: 'medium' as const,
      shot: 'medium' as const,
      action: `${n}.${i}`,
      castIds: [],
      lines: Array.from({ length: lines }, (_, k) => ({ id: `l${n}${i}${k}`, kind: 'caption' as const, text: 'x' }))
    })),
    render: emptyRender(),
    balloons: []
  });
  const doc = createEmptyDoc('d');

  it('merges the sparsest neighbors when there are too many pages', () => {
    const out = enforcePageCount([page(1, 4), page(2, 1), page(3, 2), page(4, 5)], 3, doc);
    expect(out.map((p) => p.panels.length)).toEqual([4, 3, 5]);
    expect(out[1].summary).toBe('S2 S3');
    expect(out[1].turnHook).toBe('H3');
    expect(out[1].layout).toContain('Row');
    expect(out.map((p) => p.n)).toEqual([1, 2, 3]);
  });

  it('never invents content: stops splitting when no page has 2+ panels', () => {
    expect(enforcePageCount([page(1, 1)], 3, doc)).toHaveLength(1);
  });

  it('never drops a page when nothing can merge (the caller reports the count instead)', () => {
    const out = enforcePageCount([page(1, 6), page(2, 6, 0), page(3, 6, 2), page(4, 6)], 3, doc);
    expect(out.map((p) => p.id)).toEqual(['pg_1', 'pg_2', 'pg_3', 'pg_4']);
    expect(out.flatMap((p) => p.panels.map((panel) => panel.action))).toHaveLength(24);
  });
});

describe('fitOutline', () => {
  const beat = (n: number) => ({ n, summary: `Beat ${n}`, turnHook: '', characters: ['Maya Rao'], place: 'Market' });

  it('keeps an exact outline as the writer paced it (renumbered in order)', () => {
    const out = fitOutline([beat(4), beat(7), beat(9)], 3);
    expect('outline' in out && out.outline.map((o) => [o.n, o.summary])).toEqual([[1, 'Beat 4'], [2, 'Beat 7'], [3, 'Beat 9']]);
  });

  it('never pads with repeated beats nor folds extras into the last page: a wrong count needs a repair', () => {
    for (const outline of [[beat(1), beat(2)], [beat(1), beat(2), beat(3), beat(4)]]) {
      const out = fitOutline(outline, 3);
      expect('needsRepair' in out && out.needsRepair).toMatchObject({ code: 'PROVIDER_ERROR', retryable: true });
      expect('needsRepair' in out && out.needsRepair.userMessage).toContain("couldn't pace the story into exactly 3 pages");
    }
  });
});

describe('normalizePlan', () => {
  it('rejects a reply without pages', () => {
    expect(normalizePlan({ nope: true }, { doc: baseDoc(), targets: null, pageCount: 2 }).value).toBeUndefined();
  });
});

// ── analyzeSource ────────────────────────────────────────────────────────────

describe('analyzeSource', () => {
  const look = (over: Record<string, string> = {}) => ({
    summary: '',
    age: '',
    gender: '',
    build: '',
    face: '',
    hair: '',
    eyes: '',
    skin: '',
    outfit: '',
    palette: '',
    props: '',
    marks: '',
    ...over
  });

  it('extracts brief, deduped cast with only stated look fields, places and a clamped page count', async () => {
    const reply = {
      brief: { title: 'The Lighthouse', logline: 'A keeper must save a ship.', premise: '', genre: 'drama', tone: '', audience: '', setting: 'Cornwall, 1890', themes: ['duty', ''], notes: [] },
      cast: [
        { name: 'Edith', role: 'keeper', tier: 'support', look: look({ age: 'elderly', gender: 'woman', outfit: 'oilskin coat' }), personality: 'stubborn', voice: 'terse' },
        { name: 'edith', role: '', tier: 'extra', look: look(), personality: '', voice: '' },
        { name: 'The Captain', role: '', tier: 'boss', look: look({ summary: 'Bearded captain' }), personality: '', voice: '' }
      ],
      places: [{ name: 'Lighthouse', look: 'White tower on black rocks' }, { name: 'lighthouse', look: '' }],
      suggestedPageCount: 99,
      styleHint: ''
    };
    const { llm, calls } = fakeLlm([json(reply, 0.004)]);
    const doc = baseDoc();
    const out = await analyzeSource({ doc, llm, text: 'Edith climbed the stairs. '.repeat(50) });
    expect(calls[0].role).toBe('writer');
    expect(calls[0].jsonSchema?.strict).toBe(true);
    expect(String(calls[0].messages[1].content)).toContain('ALREADY IN THE CAST: Maya Rao, Arjun');
    expect(out.brief).toEqual({ title: 'The Lighthouse', logline: 'A keeper must save a ship.', genre: 'drama', setting: 'Cornwall, 1890', themes: ['duty'] });
    expect(out.cast).toHaveLength(2);
    expect(out.cast[0]).toMatchObject({ name: 'Edith', tier: 'lead', role: 'keeper', personality: 'stubborn', voice: 'terse' });
    expect(out.cast[0].look).toEqual({ summary: 'elderly woman, wearing oilskin coat', age: 'elderly', gender: 'woman', outfit: 'oilskin coat' });
    expect(out.cast[1]).toMatchObject({ name: 'The Captain', tier: 'support', look: { summary: 'Bearded captain' } });
    expect(out.places).toEqual([{ name: 'Lighthouse', look: 'White tower on black rocks' }]);
    expect(out.suggestedPageCount).toBe(40);
    expect(out.styleHint).toBeUndefined();
    expect(out.costUsd).toBeCloseTo(0.004);
  });

  it("uses a comic script's own page breaks for the page count", async () => {
    const script = 'PAGE 1\nPANEL 1\nMaya runs.\n\nPAGE 2\nPANEL 1\nShe stops.\n\nPage Three\nThe end.';
    const reply = { brief: { title: 'X', logline: '', premise: '', genre: '', tone: '', audience: '', setting: '', themes: [], notes: [] }, cast: [], places: [], suggestedPageCount: 9, styleHint: 'manga' };
    const { llm, calls } = fakeLlm([json(reply)]);
    const out = await analyzeSource({ doc: baseDoc(), llm, text: script });
    expect(out.suggestedPageCount).toBe(3);
    expect(out.styleHint).toBe('manga');
    expect(String(calls[0].messages[1].content)).toContain('a comic script with 3 page breaks');
  });

  it('rejects empty text without calling the model', async () => {
    const { llm, calls } = fakeLlm([]);
    await expect(analyzeSource({ doc: baseDoc(), llm, text: '   ' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(calls).toHaveLength(0);
  });

  it('estimatePageCount scales with prose length and clamps', () => {
    expect(estimatePageCount('word '.repeat(1000))).toBe(5);
    expect(estimatePageCount('tiny')).toBe(1);
    expect(estimatePageCount('word '.repeat(100_000))).toBe(40);
  });
});

// ── proposeStyleDirections ───────────────────────────────────────────────────

describe('proposeStyleDirections', () => {
  const words = (seed: string, n = 40) => Array.from({ length: n }, (_, i) => `${seed}${i}`).join(' ');

  it('asks for distinct, concrete directions and repairs short or duplicate ones', async () => {
    const first = {
      options: [
        { name: 'Monsoon Ink', spec: words('ink') },
        { name: 'Too Short', spec: 'flat colors only' },
        { name: 'Monsoon Ink', spec: words('other') }
      ]
    };
    const second = {
      options: [
        { name: 'Monsoon Ink', spec: words('ink') },
        { name: 'Neon Bazaar', spec: words('neon') },
        { name: 'Paper Cut', spec: words('paper') }
      ]
    };
    const { llm, calls } = fakeLlm([json(first), json(second)]);
    const out = await proposeStyleDirections({ doc: baseDoc(), llm, count: 3 });
    expect(calls).toHaveLength(2);
    expect(String(calls[0].messages[0].content)).toContain('Propose 3 distinct art directions');
    expect(String(calls[0].messages[0].content)).toContain('Do not copy them');
    const repair = String(calls[1].messages[3].content);
    expect(repair).toContain('write at least 35 words');
    expect(repair).toContain('repeats a name');
    expect(out.options.map((o) => o.name)).toEqual(['Monsoon Ink', 'Neon Bazaar', 'Paper Cut']);
  });

  it('rejects near-duplicate specs and fills remaining slots with the best-fitting presets', async () => {
    const dup = { options: [{ name: 'A', spec: words('same') }, { name: 'B', spec: words('same') }] };
    const { llm } = fakeLlm([json(dup), json(dup)]);
    const doc = baseDoc((d) => {
      d.format.colorMode = 'bw';
      d.brief.genre = 'crime mystery';
    });
    const out = await proposeStyleDirections({ doc, llm, count: 3 });
    expect(out.options).toHaveLength(3);
    expect(out.options[0].name).toBe('A');
    const presetNames = STYLE_PRESETS.map((p) => p.name);
    expect(presetNames).toContain(out.options[1].name);
    expect(out.options[1].name).toBe('Noir ink'); // b/w crime story → noir first
  });

  it('rejects a verbatim copy of a preset', async () => {
    const noir = STYLE_PRESETS.find((p) => p.id === 'noir-ink')!;
    const first = { options: [{ name: 'Rain Noir', spec: noir.spec }, { name: 'Own', spec: words('own') }] };
    const second = { options: [{ name: 'Rain Noir', spec: words('rain') }, { name: 'Own', spec: words('own') }] };
    const { llm, calls } = fakeLlm([json(first), json(second)]);
    const out = await proposeStyleDirections({ doc: baseDoc(), llm, count: 2 });
    expect(String(calls[1].messages[3].content)).toContain('copies the "Noir ink" example');
    expect(out.options.map((o) => o.name)).toEqual(['Rain Noir', 'Own']);
  });

  it('throws when nothing usable comes back', async () => {
    const { llm } = fakeLlm([json({ options: [] }), json({ options: [{ name: 'x', spec: 'short' }] })]);
    await expect(proposeStyleDirections({ doc: baseDoc(), llm, count: 2 })).rejects.toBeInstanceOf(StudioError);
  });
});

// ── helpers ──────────────────────────────────────────────────────────────────

describe('parseJsonText / completeStructured', () => {
  it('parses fenced JSON, prose-wrapped JSON and trailing commas', () => {
    expect(parseJsonText('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJsonText('Here you go: {"a":[1,2,],} thanks')).toEqual({ a: [1, 2] });
    expect(parseJsonText('nothing')).toBeUndefined();
  });

  it('passes temperature, maxTokens and the abort signal through', async () => {
    const controller = new AbortController();
    const { llm, calls } = fakeLlm([json({ ok: true })]);
    const out = await completeStructured({
      llm,
      role: 'vision',
      system: 's',
      user: 'u',
      schemaName: 'x',
      schema: { type: 'object' },
      validate: (j) => ({ value: j, problems: [] }),
      failure: 'f',
      temperature: 0.3,
      maxTokens: 100,
      signal: controller.signal
    });
    expect(out.value).toEqual({ ok: true });
    expect(calls[0]).toMatchObject({ role: 'vision', temperature: 0.3, maxTokens: 100, signal: controller.signal });
  });
});

// ── v5 (P1-DIRECTOR): non-human cast, content rating, native language ────────

describe('writer v5', () => {
  it('newCast keeps kind/count (animals as first-class cast) and the schema stays strict', async () => {
    const { llm } = fakeLlm([
      json(
        plan(
          [rawPage(1, [rawPanel({ castIds: ['ch_maya', 'Ducklings'], action: 'Maya feeds three ducklings.' }), rawPanel({ n: 2, castIds: ['Ducklings'], action: 'The ducklings paddle off.' })])],
          [{ name: 'Ducklings', role: 'companions', tier: 'support', kind: 'animal', count: 3, look: { summary: 'Three fluffy yellow ducklings', species: 'duckling', markings: 'orange beaks' }, personality: '', voice: '' }]
        )
      )
    ]);
    const out = await writePagePlan({ doc: baseDoc((d) => (d.format.pageCount = 1)), llm });
    expect(out.newCast).toHaveLength(1);
    expect(out.newCast[0]).toMatchObject({ name: 'Ducklings', kind: 'animal', count: 3, tier: 'support', look: { species: 'duckling', markings: 'orange beaks' } });
    expect(out.pages[0].panels[1].castIds).toEqual([out.newCast[0].id]);
    const props = (PAGE_PLAN_SCHEMA.properties.newCast as { items: { properties: Record<string, unknown> } }).items.properties;
    expect(Object.keys(props)).toEqual(expect.arrayContaining(['kind', 'count']));
  });

  it('system prompt: non-human cast rules and a CONTENT RATING section (kids → PG/G)', () => {
    const adult = writerSystemPrompt(baseDoc());
    expect(adult).toContain('people AND animals, creatures, robots, toys, vehicles and key props');
    expect(adult).toContain('CONTENT RATING (PG-13)');
    expect(adult).toContain('Intense action, horror and suspense are fine');
    expect(adult).toContain('Never: sexual content or nudity');
    expect(adult).toContain('original homages');
    const kids = writerSystemPrompt(baseDoc((d) => (d.brief.audience = 'kids 6–9')));
    expect(kids).toContain('CONTENT RATING (PG)');
    const little = writerSystemPrompt(baseDoc((d) => (d.brief.audience = 'toddlers')));
    expect(little).toContain('CONTENT RATING (G)');
    expect(little).toContain('Audience is little children');
    // A kids book's words budget (KID-3): about 25 words a page for little kids, 45 for kids, none for grown-ups; a
    // kids comic with a cast keeps to it.
    expect(little).toContain('Words budget: about 25 words a page');
    expect(kids).toContain('Words budget: about 45 words a page');
    expect(adult).not.toContain('Words budget');
    expect(kids).toContain('Use only the listed cast');
    expect(writerSystemPrompt(baseDoc((d) => ((d.brief.audience = 'kids 6–9'), (d.cast = []))))).not.toContain('Use only the listed cast');
    expect(adult).not.toContain('Use only the listed cast');
    const adapted = writerSystemPrompt(baseDoc((d) => (d.safety = { source: { hash: 'h', categories: ['graphic_gore'], adaptNotes: ['page 3: graphic injury'], at: 1 } })));
    expect(adapted).toContain('ADAPTATION: the source has scenes beyond PG-13 (page 3: graphic injury)');
  });

  it('native language register and script-aware line lengths (i18n.md §8.8)', () => {
    const telugu = writerSystemPrompt(baseDoc((d) => (d.format.language = 'te')));
    expect(telugu).toContain('At most 18 words per balloon');
    expect(telugu).toContain('natural, everyday spoken Telugu');
    expect(telugu).toContain('not a translation from English');
    const japanese = writerSystemPrompt(baseDoc((d) => (d.format.language = 'ja')));
    expect(japanese).toContain('At most 40 characters per balloon');
    expect(writerSystemPrompt(baseDoc())).toContain('Write every line in English.');
    const kidsHindi = writerSystemPrompt(baseDoc((d) => ((d.format.language = 'hi'), (d.brief.audience = 'बच्चों के लिए'))));
    expect(kidsHindi).toContain('For children: short, simple, warm words');
  });

  it('user message lists non-human cast with kind and count', () => {
    const msg = writerUserMessage(
      baseDoc((d) => d.cast.push({ id: 'ch_ducks', name: 'Ducklings', tier: 'support', kind: 'animal', count: 3, look: { summary: 'Fluffy ducklings', species: 'duckling' }, refs: [], sheet: emptyRender() })),
      {}
    );
    expect(msg).toContain('"id":"ch_ducks","name":"Ducklings","tier":"support","kind":"animal","count":3');
    expect(msg).toContain('species: duckling');
  });

  it('analyzeSource keeps kind/count for recurring animals and props', async () => {
    const look = { summary: 'a red paper kite', age: '', gender: '', build: '', face: '', hair: '', eyes: '', skin: '', outfit: '', palette: '', props: '', marks: '', species: 'kite', markings: 'patched' };
    const reply = {
      brief: { title: 'Kite Day', logline: '', premise: '', genre: '', tone: '', audience: 'children', setting: '', themes: [], notes: [] },
      cast: [{ name: 'Red Kite', role: 'prop', tier: 'extra', kind: 'object', count: 1, look, personality: '', voice: '' }],
      places: [],
      suggestedPageCount: 2,
      styleHint: ''
    };
    const { llm } = fakeLlm([json(reply)]);
    const out = await analyzeSource({ doc: baseDoc(), llm, text: 'The red kite flew. '.repeat(40) });
    expect(out.cast[0]).toMatchObject({ name: 'Red Kite', kind: 'object', look: { species: 'kite', markings: 'patched' } });
    expect(out.cast[0].count).toBeUndefined();
  });
});

// ── Plan fit (A1): fewer, larger panels; words that fit their panels ─────────

describe('writer plan fit', () => {
  const WORDS = 'listen the carrier behind those flower stalls has no plates and nobody has unloaded anything since morning which means someone wants us watching it closely tonight'.split(' ');
  const words = (n: number, seed = 0) => Array.from({ length: n }, (_, i) => WORDS[(seed + i) % WORDS.length]).join(' ');
  const say = (who: string, n: number, seed = 0) => ({ kind: 'speech', speakerId: who, text: words(n, seed) });

  it('the system prompt carries the panel-count and word-budget lines', () => {
    const prompt = writerSystemPrompt(baseDoc());
    expect(prompt).toContain(
      'Panels per page: usually 3 big panels (2–4) — fewer, larger panels give the art and the words room; let the dialogue and the beats decide. Use 5 only for a fast, nearly silent sequence (12 words or fewer on the whole page). Never more than 5.'
    );
    expect(prompt).toContain(
      'Word budget by panel size (every balloon and caption in the panel together): a full-width row holds about 40 words, a half-width panel on a two-row page about 32, a half-width panel on a three-row page about 20, a third-width small panel about 11.'
    );
    expect(prompt).toContain('Small panels are silent or carry one line of 12 words or fewer; conversations go in wide or medium panels.');
    expect(prompt).toContain('pov and insert shots carry at most 1 line of 12 words or fewer.');
    expect(prompt).toContain('At most 1 splash (one dominant panel) per 4 pages, never on two pages in a row');
    expect(prompt).toContain('Open every scene (a new place or a jump in time) with an establishing panel in a full-width row.');
    expect(prompt).toContain('Begin each action with the one thing the panel must show');
    expect(prompt).toContain('except an off-panel voice in a pov, insert or establishing shot');
    expect(prompt).not.toContain('Never more than 7');
    const webtoon = writerSystemPrompt(baseDoc((d) => (d.format.kind = 'webtoon')));
    expect(webtoon).toContain('Panels per page: 2–5 (usually 3).');
    expect(webtoon).toContain('segment of 2–5 full-width panels');
    // Character-counted scripts get the same budgets in their own unit (lineLengthRule's ratio).
    const ja = writerSystemPrompt(baseDoc((d) => (d.format.language = 'ja')));
    expect(ja).toContain('a full-width row holds about 64 characters, a half-width panel on a two-row page about 51, a half-width panel on a three-row page about 32, a third-width small panel about 17.');
    expect(ja).toContain('Small panels are silent or carry one line of 19 characters or fewer');
    expect(ja).toContain('Use 5 only for a fast, nearly silent sequence (19 characters or fewer on the whole page).');
  });

  it('the validator flags 6 panels on auto, 29 words in a 0.084 panel no layout can fit and a 2-line pov panel — in one repair round', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 1));
    const crowded = rawPage(
      1,
      [
        rawPanel({ n: 1, castIds: ['ch_maya', 'ch_arjun'], lines: [say('ch_maya', 20)] }),
        rawPanel({ n: 2, castIds: ['ch_maya', 'ch_arjun'], lines: [say('ch_arjun', 20, 3)] }),
        rawPanel({ n: 3, size: 'wide', shot: 'wide', castIds: ['ch_maya', 'ch_arjun'], lines: [say('ch_maya', 20, 6)] }),
        rawPanel({ n: 4, size: 'small', castIds: ['ch_maya'], lines: [say('ch_maya', 20, 9)] }),
        rawPanel({ n: 5, size: 'small', castIds: ['ch_arjun'], lines: [say('ch_arjun', 20, 12)] }),
        rawPanel({ n: 6, size: 'small', shot: 'pov', castIds: ['ch_maya'], lines: [say('ch_arjun', 15, 5), say('ch_maya', 14, 9)] })
      ],
      { layout: 'Row 1: two equal panels. Row 2: one wide panel. Row 3: three small panels.' }
    );
    const fixed = rawPage(1, [rawPanel({ n: 1, size: 'wide', shot: 'establishing' }), rawPanel({ n: 2 }), rawPanel({ n: 3 })], { layout: 'Row 1: one wide panel. Row 2: two equal panels.' });
    const { llm, calls } = fakeLlm([json(plan([crowded])), json(plan([fixed]))]);
    const out = await writePagePlan({ doc, llm });
    expect(calls).toHaveLength(2);
    const repair = String(calls[1].messages[calls[1].messages.length - 1].content);
    expect(repair).toContain('Page 1 has 6 panels; plan 2–4 big panels (usually 3).');
    expect(repair).toContain('Page 1, panel 6: 29 words in a small panel (8% of the page; it holds about 9 in 2 balloons) — give it a full-width row');
    expect(repair).toContain('Page 1, panel 6 is a point-of-view shot with 2 lines (29 words)');
    expect(out.pages[0].panels).toHaveLength(3);
    expect(out.notes).toBeUndefined();
  });

  it('the validator applies a layout that fits in code and names it, without a writer repair', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 1));
    const page = rawPage(
      1,
      [
        rawPanel({ n: 1, size: 'wide', shot: 'establishing' }),
        rawPanel({ n: 2, size: 'small', castIds: ['ch_maya', 'ch_arjun'], lines: [say('ch_maya', 14), say('ch_arjun', 14, 4)] }),
        rawPanel({ n: 3, size: 'small', shot: 'close_up' }),
        rawPanel({ n: 4, size: 'small', shot: 'close_up', castIds: ['ch_arjun'] })
      ],
      { layout: 'Row 1: one wide panel. Row 2: three small panels.' }
    );
    const { llm, calls } = fakeLlm([json(plan([page]))]);
    const out = await writePagePlan({ doc, llm });
    expect(calls).toHaveLength(1);
    const [p1] = out.pages;
    expect(p1.layout).not.toBe('Row 1: one wide panel. Row 2: three small panels.');
    expect(p1.layout.startsWith('Row 1: one wide panel.')).toBe(true); // the establishing panel keeps its full-width row
    expect(p1.panels[1].size).toBe('wide');
    expect(out.notes).toEqual(["Page 1's layout changed so the conversation fits: panel 2 now has a full-width row."]);
    // normalizePlan itself (the validator) applies the same fix and asks for no repair.
    const check = normalizePlan(plan([page]), { doc, targets: null, pageCount: 1 });
    expect(check.problems).toEqual([]);
    expect(check.value!.pages[0].layout).toBe(p1.layout);
  });

  it('a storybook set to 4 panels per page plans at most 3, with a note', async () => {
    const doc = baseDoc((d) => {
      d.format.kind = 'storybook';
      d.format.panelsPerPage = 4;
      d.format.pageCount = 1;
    });
    const prompt = writerSystemPrompt(doc);
    expect(prompt).toContain('Panels per page: exactly 3 on every page — a storybook page holds at most 3 large panels (the format asks for 4).');
    expect(prompt).not.toContain('exactly 4 on every page');
    const four = rawPage(1, [1, 2, 3, 4].map((n) => rawPanel({ n, size: n === 1 ? 'wide' : 'medium' })), { layout: 'Row 1: one wide panel. Row 2: three small panels.' });
    const three = rawPage(1, [1, 2, 3].map((n) => rawPanel({ n })));
    const { llm, calls } = fakeLlm([json(plan([four])), json(plan([three]))]);
    const out = await writePagePlan({ doc, llm });
    expect(calls).toHaveLength(2);
    expect(String(calls[1].messages[calls[1].messages.length - 1].content)).toContain('Page 1 has 4 panels; plan exactly 3 (storybook pages hold at most 3).');
    expect(out.pages.every((p) => p.panels.length <= 3)).toBe(true);
    expect(out.notes).toEqual([
      'Storybook pages hold at most 3 large panels, so new pages are planned with 3 (your format asks for 4). Pages already planned keep theirs.'
    ]);
  });

  it('a pov speaker is not pushed into castIds (heard off-panel), while a non-pov speaker still is', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 1));
    const reply = plan([
      rawPage(1, [
        rawPanel({ n: 1, shot: 'pov', castIds: ['ch_maya'], action: "From Maya's view, a cart waits.", lines: [{ kind: 'speech', speakerId: 'ch_arjun', text: 'Over there.' }] }),
        rawPanel({ n: 2, shot: 'medium', castIds: ['ch_maya'], lines: [{ kind: 'speech', speakerId: 'ch_arjun', text: 'Now run.' }] }),
        rawPanel({ n: 3, shot: 'insert', castIds: [], action: 'A ledger.', lines: [{ kind: 'whisper', speakerId: 'Vendor', text: 'Mine.' }] })
      ])
    ]);
    const out = await writePagePlan({ doc, llm: fakeLlm([json(reply)]).llm });
    const [pov, medium, insert] = out.pages[0].panels;
    expect(pov.castIds).toEqual(['ch_maya']);
    expect(pov.lines[0].speakerId).toBe('ch_arjun');
    expect(medium.castIds).toEqual(['ch_maya', 'ch_arjun']);
    const vendor = out.newCast.find((c) => c.name === 'Vendor')!;
    expect(vendor).toBeTruthy(); // an off-panel voice is still a character (kept in newCast)
    expect(insert.castIds).toEqual([]);
    expect(insert.lines[0].speakerId).toBe(vendor.id);
  });

  it('promotes an extra seen in 3 panels on 2 pages to support (it gets a sheet); a one-page walk-on stays an extra', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 2));
    const pip = { name: 'Pip', role: 'duckling', tier: 'extra', kind: 'animal', count: 1, look: { summary: 'A fluffy yellow duckling' }, personality: '', voice: '' };
    const crow = { name: 'Crow', role: '', tier: 'extra', kind: 'animal', count: 1, look: { summary: 'A black crow' }, personality: '', voice: '' };
    const reply = plan(
      [
        rawPage(1, [rawPanel({ n: 1, castIds: ['ch_maya', 'Pip'] }), rawPanel({ n: 2, castIds: ['ch_maya', 'Pip', 'Crow'] }), rawPanel({ n: 3, castIds: ['Crow'] })]),
        rawPage(2, [rawPanel({ n: 1, castIds: ['ch_maya', 'Pip'] }), rawPanel({ n: 2, castIds: ['ch_maya'] })])
      ],
      [pip, crow]
    );
    const out = await writePagePlan({ doc, llm: fakeLlm([json(reply)]).llm });
    expect(out.newCast.find((c) => c.name === 'Pip')!.tier).toBe('support');
    expect(out.newCast.find((c) => c.name === 'Crow')!.tier).toBe('extra');
  });

  it('a format fixed at 1 panel per page is not a splash problem: no repair, exactly one writer call', async () => {
    const doc = baseDoc((d) => {
      d.format.panelsPerPage = 1;
      d.format.pageCount = 3;
    });
    const prompt = writerSystemPrompt(doc);
    expect(prompt).toContain('Panels per page: exactly 1 on every page — the author chose single-panel pages, so every page is one full-page panel.');
    expect(prompt).not.toContain('At most 1 splash');
    const reply = plan([1, 2, 3].map((n) => rawPage(n, [rawPanel({ size: 'splash', shot: 'wide', lines: [say('ch_maya', 6, n)] })], { layout: 'One full-page splash panel.' })));
    expect(normalizePlan(reply, { doc, targets: null, pageCount: 3 }).problems).toEqual([]);
    const { llm, calls } = fakeLlm([json(reply)]);
    const out = await writePagePlan({ doc, llm });
    expect(calls).toHaveLength(1);
    expect(out.pages.map((p) => p.panels.length)).toEqual([1, 1, 1]);
    // An auto comic still spaces its splashes.
    const auto = baseDoc((d) => (d.format.pageCount = 3));
    expect(writerSystemPrompt(auto)).toContain('At most 1 splash (one dominant panel) per 4 pages');
    expect(normalizePlan(reply, { doc: auto, targets: null, pageCount: 3 }).problems).toContain(
      'Page 2 is a splash only 1 page after the splash on page 1: use at most one splash per 4 pages, never two in a row.'
    );
  });

  it('revising a storybook page planned with 4 panels before the clamp keeps its 4 panels: one writer call, no clamp note', async () => {
    const existing: Page = {
      id: 'pg_story1',
      n: 1,
      summary: 'The ducklings cross the road.',
      layout: 'Row 1: two equal panels. Row 2: two equal panels.',
      panels: [1, 2, 3, 4].map((n) => ({
        id: `pn_s${n}`,
        n,
        size: 'medium' as const,
        shot: 'medium' as const,
        action: `Beat ${n}.`,
        castIds: ['ch_maya'],
        lines: [{ id: `ln_s${n}`, kind: 'caption' as const, text: `Old caption ${n}.` }]
      })),
      render: emptyRender(),
      balloons: []
    };
    const doc = baseDoc((d) => {
      d.format.kind = 'storybook';
      d.format.panelsPerPage = 4;
      d.format.pageCount = 1;
      d.pages = [existing];
    });
    const reworded = rawPage(
      1,
      [1, 2, 3, 4].map((n) => rawPanel({ n, action: `Beat ${n}, reworded.`, lines: [{ kind: 'caption', speakerId: '', text: `New caption ${n}.` }] })),
      { layout: existing.layout }
    );
    expect(normalizePlan(plan([reworded]), { doc, targets: [existing], pageCount: 1 }).problems).toEqual([]);
    const { llm, calls } = fakeLlm([json(plan([reworded]))]);
    const out = await writePagePlan({ doc, llm, pageIds: ['pg_story1'], instructions: 'Reword the captions' });
    expect(calls).toHaveLength(1);
    expect(String(calls[0].messages[1].content)).toContain('page 1 may keep up to 4 (it has 4)');
    expect(out.pages[0].panels).toHaveLength(4);
    expect(out.pages[0].panels.map((p) => p.id)).toEqual(['pn_s1', 'pn_s2', 'pn_s3', 'pn_s4']);
    expect(out.notes).toBeUndefined(); // "Pages already planned keep theirs" is a full-plan note
    // More than it had is still a problem, and a NEW page is still clamped to 3.
    const five = rawPage(1, [1, 2, 3, 4, 5].map((n) => rawPanel({ n })));
    expect(normalizePlan(plan([five]), { doc, targets: [existing], pageCount: 1 }).problems).toContain(
      'Page 1 has 5 panels; keep at most 4 (a page planned before the 3-panel storybook limit keeps up to its own count).'
    );
    expect(normalizePlan(plan([reworded]), { doc, targets: null, pageCount: 1 }).problems).toContain('Page 1 has 4 panels; plan exactly 3 (storybook pages hold at most 3).');
  });

  it('a voice heard only in pov and insert panels (never drawn) stays an extra: no model sheet for it', async () => {
    const doc = baseDoc((d) => (d.format.pageCount = 2));
    const radio = { name: 'Radio', role: 'dispatcher voice', tier: 'extra', kind: 'object', count: 1, look: { summary: 'A crackling handheld radio' }, personality: '', voice: '' };
    const hear = (text: string) => ({ kind: 'speech', speakerId: 'Radio', text });
    const reply = plan(
      [
        rawPage(1, [
          rawPanel({ n: 1, shot: 'pov', castIds: ['ch_maya'], action: "From Maya's seat, the road ahead.", lines: [hear('Unit four, respond.')] }),
          rawPanel({ n: 2 }),
          rawPanel({ n: 3, shot: 'insert', castIds: [], action: 'The radio on the dash.', lines: [hear('Respond now.')] })
        ]),
        rawPage(2, [rawPanel({ n: 1, shot: 'pov', castIds: ['ch_maya'], action: 'The gate, from Maya.', lines: [hear('Last call.')] }), rawPanel({ n: 2 })])
      ],
      [radio]
    );
    const out = await writePagePlan({ doc, llm: fakeLlm([json(reply)]).llm });
    const voice = out.newCast.find((c) => c.name === 'Radio')!;
    expect(voice).toBeTruthy();
    expect(voice.tier).toBe('extra');
    expect(out.pages.flatMap((p) => p.panels.flatMap((panel) => panel.castIds))).not.toContain(voice.id);
    // Control: the same voice speaking in 3 panels where it is drawn is still promoted for speaking.
    const drawnReply = plan(
      [rawPage(1, [1, 2, 3].map((n) => rawPanel({ n, castIds: ['ch_maya'], lines: [hear(`Line ${n}.`)] }))), rawPage(2, [rawPanel({ n: 1 }), rawPanel({ n: 2 })])],
      [radio]
    );
    const drawn = await writePagePlan({ doc, llm: fakeLlm([json(drawnReply)]).llm });
    expect(drawn.newCast.find((c) => c.name === 'Radio')!.tier).toBe('support');
  });
});

// ── P5-TRUTH item 2 (COMIC_STORY_FIXES): crowd voices are not the hero's lines ─────────────────────────────────────
describe('P5-TRUTH: crowd lines with COMIC_STORY_FIXES', () => {
  const hanumanDoc = (army = false) =>
    baseDoc((d) => {
      d.format.pageCount = 1;
      d.cast = [
        { id: 'ch_hanuman', name: 'Hanuman', tier: 'lead', kind: 'creature', look: { summary: 'Golden monkey warrior' }, refs: [], sheet: emptyRender() },
        ...(army
          ? [{ id: 'ch_army', name: 'Vanara army', tier: 'support' as const, kind: 'creature' as const, count: 12, look: { summary: 'Brick-built monkey warriors', species: 'Vanara' }, refs: [], sheet: emptyRender() }]
          : [])
      ];
    });
  const cheer = (lines: Record<string, unknown>[], action = 'Hanuman lifts a boulder while tiny Vanara warriors cheer below.') =>
    plan([rawPage(1, [rawPanel({ action, castIds: ['ch_hanuman'], lines })])]);
  const linesOf = (doc: ComicDoc, reply: unknown, storyFixes = true) =>
    normalizePlan(reply, { doc, targets: null, pageCount: 1, storyFixes }).value!.pages[0].panels[0];

  it("{speakerId:'', text:'Hail Hanuman!'} in a one-cast panel keeps no speaker (today it became Hanuman's own line)", () => {
    const reply = cheer([{ kind: 'shout', speakerId: '', text: 'Hail Hanuman!' }]);
    const panel = linesOf(hanumanDoc(), reply);
    expect(panel.lines[0].speakerId).toBeUndefined();
    expect(panel.castIds).toEqual(['ch_hanuman']);
    // Flag off: today's default to the panel's only character.
    expect(linesOf(hanumanDoc(), reply, false).lines[0].speakerId).toBe('ch_hanuman');
  });

  it('with a Vanara army card, the unnamed cheer resolves to the army the panel shows', () => {
    const panel = linesOf(hanumanDoc(true), cheer([{ kind: 'shout', speakerId: '', text: 'Hail Hanuman!' }]));
    expect(panel.lines[0].speakerId).toBe('ch_army');
    // The army is drawn (the action shows it), so it joins the panel's cast like any speaker.
    expect(panel.castIds).toEqual(['ch_hanuman', 'ch_army']);
    // A panel that does not show the army never guesses it into a quiet scene: the plain line stays Hanuman's (today's
    // default for a one-character panel) and the army is not drawn.
    const quiet = linesOf(hanumanDoc(true), cheer([{ kind: 'speech', speakerId: '', text: 'Who goes there?' }], 'Hanuman alone on a cliff at night.'));
    expect(quiet.lines[0].speakerId).toBe('ch_hanuman');
    expect(quiet.castIds).toEqual(['ch_hanuman']);
  });

  it('a group word ("Vanaras", "the army", "the crowd") resolves to the group card instead of a new walk-on', () => {
    for (const token of ['Vanaras', 'the army', 'the crowd', 'Vanara']) {
      const check = normalizePlan(cheer([{ kind: 'shout', speakerId: token, text: 'Jai Shri Ram!' }]), { doc: hanumanDoc(true), targets: null, pageCount: 1, storyFixes: true });
      expect(check.value!.pages[0].panels[0].lines[0].speakerId, token).toBe('ch_army');
      expect(check.value!.newCast, token).toEqual([]);
    }
    // Flag off: "Vanaras" is a new auto extra, as today.
    const today = normalizePlan(cheer([{ kind: 'shout', speakerId: 'Vanaras', text: 'Jai Shri Ram!' }]), { doc: hanumanDoc(true), targets: null, pageCount: 1 });
    expect(today.value!.newCast.map((c) => c.name)).toEqual(['Vanaras']);
    // A real name still wins over a group word.
    const named = normalizePlan(cheer([{ kind: 'speech', speakerId: 'Hanuman', text: 'Stand back.' }]), { doc: hanumanDoc(true), targets: null, pageCount: 1, storyFixes: true });
    expect(named.value!.pages[0].panels[0].lines[0].speakerId).toBe('ch_hanuman');
  });

  it("a bare crowd word never pulls the book's only group card into a panel that does not show it (Lanka court)", () => {
    const lanka = baseDoc((d) => {
      d.format.pageCount = 1;
      d.cast = [
        { id: 'ch_ravana', name: 'Ravana', tier: 'lead', look: { summary: 'Ten-headed demon king' }, refs: [], sheet: emptyRender() },
        { id: 'ch_army', name: 'Vanara army', tier: 'support', kind: 'creature', count: 12, look: { summary: 'Brick-built monkey warriors', species: 'Vanara' }, refs: [], sheet: emptyRender() }
      ];
    });
    const court = (speakerId: string) =>
      plan([rawPage(1, [rawPanel({ action: 'Ravana sits on his throne in the Lanka court; demons bow.', castIds: ['ch_ravana'], shot: 'medium', lines: [{ kind: 'shout', speakerId, text: 'Long live the king!' }] })])]);
    for (const token of ['Everyone', 'All', 'Voices', 'Soldiers', 'Courtiers', 'the crowd']) {
      const out = normalizePlan(court(token), { doc: lanka, targets: null, pageCount: 1, storyFixes: true }).value!;
      const panel = out.pages[0].panels[0];
      expect(panel.castIds, token).not.toContain('ch_army');
      expect(panel.lines[0].speakerId, token).not.toBe('ch_army');
    }
    // A bare crowd word adds no walk-on either: the line stays an unnamed voice, still a shout.
    const everyone = normalizePlan(court('Everyone'), { doc: lanka, targets: null, pageCount: 1, storyFixes: true }).value!;
    expect(everyone.pages[0].panels[0].lines[0]).toMatchObject({ kind: 'shout', text: 'Long live the king!' });
    expect(everyone.pages[0].panels[0].lines[0].speakerId).toBeUndefined();
    expect(everyone.newCast).toEqual([]);
    // Where the army is in the panel, the same crowd word is the army.
    const camp = plan([rawPage(1, [rawPanel({ action: 'Vanara warriors cheer on the shore.', castIds: ['ch_army'], lines: [{ kind: 'shout', speakerId: 'Everyone', text: 'Jai Shri Ram!' }] })])]);
    expect(normalizePlan(camp, { doc: lanka, targets: null, pageCount: 1, storyFixes: true }).value!.pages[0].panels[0].lines[0].speakerId).toBe('ch_army');
  });

  it('a plain solo line with no speaker still goes to the panel\'s only character; only a cheer for them stays unnamed', () => {
    const solo = plan([rawPage(1, [rawPanel({ action: 'Hanuman alone on a cliff at night.', castIds: ['ch_hanuman'], lines: [{ kind: 'speech', speakerId: '', text: 'I must cross the sea.' }] })])]);
    for (const army of [false, true]) {
      const panel = normalizePlan(solo, { doc: hanumanDoc(army), targets: null, pageCount: 1, storyFixes: true }).value!.pages[0].panels[0];
      expect(panel.lines[0].speakerId, String(army)).toBe('ch_hanuman');
      expect(panel.castIds).toEqual(['ch_hanuman']);
    }
  });

  it('a line praising its own speaker gets a free note on the plan card, never a repair round', async () => {
    const reply = cheer([{ kind: 'shout', speakerId: 'Hanuman', text: 'Hail Hanuman! Hail mighty Hanuman!' }]);
    const check = normalizePlan(reply, { doc: hanumanDoc(), targets: null, pageCount: 1, storyFixes: true });
    expect(check.problems).toEqual([]);
    expect(check.value!.speakerNotes).toEqual([
      'Page 1, panel 1: Hanuman cheers Hanuman ("Hail Hanuman! Hail mighty Hanuman!"). A crowd or another character usually says this; change the speaker if so.'
    ]);
    expect(normalizePlan(reply, { doc: hanumanDoc(), targets: null, pageCount: 1 }).value!.speakerNotes).toBeUndefined();
    // Through the writer: one call, the note reaches the plan card's notes.
    let calls = 0;
    const llm: LlmClient = {
      complete: async () => {
        calls += 1;
        return { text: JSON.stringify(reply), json: reply, model: 'stand-in', byok: false, provider: 'openrouter' } as LlmResult;
      }
    };
    const out = await writePagePlan({ doc: hanumanDoc(), llm, storyFixes: true });
    expect(calls).toBe(1);
    expect(out.notes).toContain(check.value!.speakerNotes![0]);
    // Another character's praise is fine.
    const other = cheer([{ kind: 'shout', speakerId: 'Hanuman', text: 'Glory to Rama!' }]);
    expect(normalizePlan(other, { doc: hanumanDoc(), targets: null, pageCount: 1, storyFixes: true }).value!.speakerNotes).toBeUndefined();
  });
});

// ── Composed pages (LAY-1; docs/features/page-compositions.md) ─────────────────────────────────────────────────────

describe('composed pages: the writer names each page’s moment and the Director lays it out', () => {
  const composed = (patch: (d: ComicDoc) => void = () => undefined) =>
    baseDoc((d) => {
      d.format.layoutFamily = 'cinematic';
      d.format.layoutVariety = 'varied';
      d.format.pageCount = 3;
      patch(d);
    });

  it('a book without a page family keeps its prompt byte for byte and its schema', () => {
    // The legacy prompt, pinned: any change here changes what every existing book's writer is told.
    const legacy = writerSystemPrompt(baseDoc());
    expect(createHash('sha256').update(legacy).digest('hex')).toBe(LEGACY_PROMPT_SHA256);
    expect(planSchemaFor(baseDoc())).toBe(PAGE_PLAN_SCHEMA);
    expect(planSchemaFor(baseDoc(), true)).toBe(TITLED_PLAN_SCHEMA);
    expect(legacy).toContain('- layout: a row blueprint covering every panel in reading order');
  });

  it('a composed book asks for a beat (and rarely a MENU id) instead of rows, and the prompt grows less than 15%', () => {
    const legacy = writerSystemPrompt(composed((d) => delete d.format.layoutFamily));
    const prompt = writerSystemPrompt(composed());
    expect(prompt).not.toContain('- layout: a row blueprint');
    expect(prompt).toMatch(/- beat: the page's moment, one of /);
    expect(prompt).toMatch(/- composition: "" \(usual: the Director chooses\), or one MENU id/);
    expect(prompt.length / legacy.length).toBeLessThan(1.15);
    const schema = JSON.stringify(planSchemaFor(composed()));
    expect(schema).toContain('"beat"');
    expect(schema).toContain('"composition"');
    expect(schema).not.toContain('"layout"');
    const walk = (node: unknown, path: string) => {
      if (!node || typeof node !== 'object') return;
      const n = node as Record<string, unknown>;
      if (n.type === 'object') {
        expect(n.additionalProperties, path).toBe(false);
        expect([...(n.required as string[])].sort(), path).toEqual(Object.keys(n.properties as object).sort());
        for (const [k, v] of Object.entries(n.properties as object)) walk(v, `${path}.${k}`);
      }
      if (n.type === 'array') walk(n.items, `${path}[]`);
    };
    walk(planSchemaFor(composed(), true), 'composed');
  });

  it('a manga book reading right to left loses the row-writing line too', () => {
    const prompt = writerSystemPrompt(composed((d) => ((d.format.kind = 'manga'), (d.format.readingDirection = 'rtl'))));
    expect(prompt).toContain('Reading order is RIGHT-TO-LEFT: the first panel of a row is on the right.');
    expect(prompt).not.toContain('Write tall-panel rows as');
  });

  it('normalizePlan lays out every page from its beat, never two the same in a row, and keeps a MENU hint that fits', () => {
    const doc = composed();
    const three = (n: number, over: Record<string, unknown> = {}) =>
      rawPage(n, [1, 2, 3].map((k) => rawPanel({ n: k, size: k === 1 ? 'wide' : 'medium', shot: k === 1 ? 'wide' : 'medium' })), { beat: 'talk', composition: '', ...over });
    const check = normalizePlan(plan([three(1, { beat: 'quiet' }), three(2, { beat: 'action' }), three(3, { beat: 'reveal' })]), { doc, targets: null, pageCount: 3 });
    expect(check.problems).toEqual([]);
    const pages = check.value!.pages;
    expect(pages).toHaveLength(3);
    for (const p of pages) {
      expect(p.composition?.by, `p${p.n}`).toBe('director');
      expect(p.layout, `p${p.n}`).not.toBe('');
    }
    expect(pages.map((p) => p.composition?.beat)).toEqual(['quiet', 'action', 'reveal']);
    for (let i = 1; i < pages.length; i++) expect(pages[i].composition!.id === pages[i - 1].composition!.id && pages[i].layout === pages[i - 1].layout, `p${i + 1}`).toBe(false);
  });

  it('a page the person laid out keeps their layout when a revision returns it with the same panel count', () => {
    const doc = composed();
    const first = normalizePlan(
      plan([1, 2, 3].map((n) => rawPage(n, [1, 2, 3].map((k) => rawPanel({ n: k })), { beat: 'talk', composition: '' }))),
      { doc, targets: null, pageCount: 3 }
    ).value!.pages;
    const planned: ComicDoc = { ...doc, pages: first };
    const mine = first[1].composition!.id === 'three-rows' ? first[0].composition!.id : first[1].composition!.id;
    const target: Page = { ...first[1], composition: { id: mine, v: 1, by: 'person' } };
    const revised = normalizePlan(plan([rawPage(2, [1, 2, 3].map((k) => rawPanel({ n: k })), { beat: 'action', composition: '' })]), {
      doc: { ...planned, pages: planned.pages.map((p) => (p.id === target.id ? target : p)) },
      targets: [target],
      pageCount: 1
    }).value!.pages[0];
    expect(revised.composition).toMatchObject({ id: mine, by: 'person' });
  });
});

describe('writer budget under a page design (LAY-4)', () => {
  it('a design that sets words under the art says so, with the band’s word room; balloons and no design say nothing new', () => {
    const plain = writerSystemPrompt(baseDoc());
    expect(plain).not.toContain('under each page');
    expect(writerSystemPrompt(baseDoc((d) => (d.pageDesign = { id: 'studio' })))).toBe(plain);
    const story = writerSystemPrompt(baseDoc((d) => (d.pageDesign = { id: 'story_under' })));
    expect(story).toMatch(/This book's captions are set as text under each page's art, not in balloons, so they cover none of the picture and do not count against the panel budget\. They are not balloons, so the per-balloon and per-page lettering caps above leave them out: the room under the art is their limit\. Keep those lines to about \d+ words a page together\./);
    const tagged = writerSystemPrompt(baseDoc((d) => (d.pageDesign = { id: 'editorial' })));
    expect(tagged).toContain("This book's captions and dialogue are set as text under each page's art");
    // A Japanese book is measured by the plate, not counted in words.
    const ja = writerSystemPrompt(baseDoc((d) => {
      d.pageDesign = { id: 'story_under' };
      d.format.language = 'ja';
    }));
    expect(ja).toContain('under each page');
    expect(ja).not.toMatch(/about \d+ words a page together/);
  });

  it('a picture book with story text under the art drops the two-sentence caption cap; without a design it stays', () => {
    const storybook = (d: ComicDoc) => (d.format = { ...d.format, kind: 'storybook' });
    const plain = writerSystemPrompt(baseDoc(storybook));
    expect(plain).toContain('short caption lines (2 sentences max each)');
    const picture = writerSystemPrompt(baseDoc((d) => {
      storybook(d);
      d.pageDesign = { id: 'picturebook' };
    }));
    expect(picture).not.toContain('2 sentences max');
    expect(picture).toContain('caption lines set as story text under each picture (a sentence or a short paragraph each)');
    expect(picture).toContain('the per-balloon and per-page lettering caps above leave them out');
  });
});
