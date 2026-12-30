// @vitest-environment node
// Watch the plan, keep the edits (docs/features/comic-studio-v4.md § Watch the plan).
import { describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, type ComicDoc } from '../../../shared/comic/doc.js';
import type { StudioEvent } from '../../../shared/comic/events.js';
import { planPages } from './jobs.js';
import { newSession, plannedDoc, scriptedLlm, testContext } from './orchestrator.fakes.js';
import { fitPlanToNow, storyChangedLine, storyChanges } from './planMerge.js';
import { planReporter, runningPlanProgress, streamedPages } from './planProgress.js';
import { StudioError, type LlmRequest } from './types.js';

type Progress = Extract<StudioEvent, { type: 'plan_progress' }>;
const listen = (session: ReturnType<typeof newSession>) => {
  const events: StudioEvent[] = [];
  session.subscribe((e) => events.push(e));
  return { events, progress: () => events.filter((e): e is Progress => e.type === 'plan_progress') };
};

const story = (pages: number): ComicDoc => {
  const doc = createEmptyDoc('p');
  doc.brief = { title: 'The Tide Clock', premise: 'Ada mends the clock that turns the tide.', logline: '', notes: [] };
  doc.format.pageCount = pages;
  return doc;
};
const rawPage = (n: number) => ({
  n, summary: `Ada at stop ${n}.`, layout: '', turnHook: `What waits at ${n + 1}?`,
  panels: [1, 2, 3].map((k) => ({ n: k, size: 'medium', shot: k === 1 ? 'wide' : 'medium', angle: '', action: `Ada climbs the tower, step ${k} of page ${n}.`, castIds: ['Ada'], placeId: '', mood: '', lines: k === 2 ? [{ kind: 'speech', speakerId: 'Ada', text: 'Hold still.' }] : [] }))
});
const ada = { name: 'Ada', role: 'clockmaker', tier: 'lead', look: { summary: 'Short woman, brass goggles, grey plait' }, personality: '', voice: '' };
/** A writer that answers an outline or the pages it was asked for. */
const reply = (req: LlmRequest, total: number) => {
  if (req.jsonSchema?.name === 'comic_page_outline') return { pages: Array.from({ length: total }, (_, i) => ({ n: i + 1, summary: `Beat ${i + 1}.`, turnHook: 'And then?', characters: ['Ada'], place: '' })), newCast: [ada] };
  const m = /write pages (\d+)–(\d+)/.exec(String(req.messages.at(-1)!.content));
  const [from, to] = m ? [Number(m[1]), Number(m[2])] : [1, total];
  return { pages: Array.from({ length: to - from + 1 }, (_, i) => rawPage(from + i)), newCast: [ada] };
};
const writes = (total: number, before?: (req: LlmRequest) => void) =>
  scriptedLlm({ writer: Array.from({ length: 12 }, () => (req: LlmRequest) => { before?.(req); const json = reply(req, total); return { json, text: JSON.stringify(json) }; }) });

describe('a whole new plan, watched', () => {
  it('a long book shows its outline, then its pages part by part, and the previews are the pages that land', async () => {
    const session = newSession(story(12));
    const heard = listen(session);
    let seenWhileWriting: ReturnType<typeof runningPlanProgress> = null;
    const llm = writes(12, (req) => { if (req.jsonSchema?.name !== 'comic_page_outline') { expect(session.doc.pages).toHaveLength(0); seenWhileWriting = runningPlanProgress(session); } });
    await planPages(testContext(session, { llm }), {});
    const progress = heard.progress();
    expect(progress.map((e) => e.phase)).toEqual(['outline', 'pages', 'pages', 'pages', 'pages', 'checking', 'done']);
    expect(new Set(progress.map((e) => e.id)).size).toBe(1);
    expect(progress[1].outline).toHaveLength(12);
    // A tab that joins half-way is given the whole state so far.
    expect(seenWhileWriting).toMatchObject({ total: 12, outline: expect.arrayContaining([{ n: 1, summary: 'Beat 1.' }]) });
    const shown = progress.flatMap((e) => e.pages ?? []).sort((a, b) => a.n - b.n);
    expect(shown.map((p) => [p.n, p.summary, p.panels.length])).toEqual(session.doc.pages.map((p) => [p.n, p.summary, p.panels.length]));
    expect(progress.at(-2)).toMatchObject({ done: 12, total: 12 });
    expect(runningPlanProgress(session)).toBeNull();
    // The one activity line of the step says where the writer is.
    const words = heard.events.flatMap((e) => (e.type === 'activity' ? [e.label] : []));
    expect(words).toContain('Pacing the story over 12 pages');
    expect(words).toContain('Writing page 6 of 12');
  });

  it('a short book has no outline; a plan that fails leaves the comic as it was and takes its previews back', async () => {
    const ok = newSession(story(2));
    const heard = listen(ok);
    await planPages(testContext(ok, { llm: writes(2) }), {});
    expect(heard.progress().map((e) => [e.phase, e.done])).toEqual([['pages', 0], ['pages', 2], ['checking', 2], ['done', 2]]);

    const bad = newSession(story(2));
    const rev = bad.doc.pages;
    const lost = listen(bad);
    await expect(planPages(testContext(bad, { llm: scriptedLlm({ writer: [new StudioError('PROVIDER_ERROR', 'Down.', { status: 502 })] }) }), {})).rejects.toBeTruthy();
    expect(lost.progress().map((e) => e.phase)).toEqual(['pages', 'failed']);
    expect(bad.doc.pages).toEqual(rev);
    expect(bad.doc.planStatus).toBe('none');
  });

  it('rewriting some pages shows no plan preview', async () => {
    const session = newSession(plannedDoc());
    const heard = listen(session);
    await planPages(testContext(session, { llm: writes(1) }), { pageIds: [session.doc.pages[0].id], instructions: 'Make it rain.' });
    expect(heard.progress()).toEqual([]);
  });

  it('a preview that cannot be built never stops the plan', () => {
    const emit = vi.fn();
    const report = planReporter({ emit, doc: story(1) }, 1, { outlined: false });
    expect(() => report.onPages([{ n: 1, panels: null } as never], 1, 1)).not.toThrow();
    report.end(true);
    report.end(false);
    expect(emit.mock.calls.map(([e]) => e.phase)).toEqual(['pages', 'done']);
  });
});

describe('edits made while the plan is written', () => {
  it('are kept, never cancel the plan, and a story change is named with a priced way to update', async () => {
    const session = newSession(story(3));
    const llm = writes(3, () => {
      session.commit([
        { op: 'brief', patch: { premise: 'Ada breaks the clock on purpose.' } },
        { op: 'style', patch: { status: 'locked', name: 'Ink wash', spec: 'ink wash' } },
        { op: 'character', id: 'ch_mine', patch: { name: 'Ada', tier: 'lead', look: { summary: 'Tall, red coat' }, refs: [] } as never }
      ]);
    });
    const out = await planPages(testContext(session, { llm }), {});
    expect(out.status).toBe('done');
    const doc = session.doc;
    expect(doc.pages).toHaveLength(3);
    expect(doc.brief.premise).toBe('Ada breaks the clock on purpose.');
    expect(doc.style.name).toBe('Ink wash');
    // The writer's Ada is the Ada the person just made, with the look they gave her.
    expect(doc.cast.filter((c) => c.name === 'Ada').map((c) => c.id)).toEqual(['ch_mine']);
    expect(doc.pages[0].panels[0].castIds).toEqual(['ch_mine']);
    const msg = doc.conversation.at(-1)!;
    expect(msg.text).toContain("You changed the premise and the cast while I was writing. Your changes are saved, and this plan doesn't use them yet. Update the plan?");
    expect(msg.nextSteps?.[0]).toMatchObject({ label: 'Update the plan', action: { type: 'plan_pages' } });
    expect(msg.nextSteps![0].usd).toBeGreaterThan(0);
    // Planning again really writes: this plan was made from the older story.
    const again = writes(3);
    // The chip's own action: it carries the price it shows, so its tap is the yes.
    const update = msg.nextSteps![0].action as { replaces: true; quotedUsd: number; of: string };
    await planPages(testContext(session, { llm: again }), { replaces: update.replaces, quotedUsd: update.quotedUsd, of: update.of });
    expect(again.calls.length).toBeGreaterThan(0);
  });

  it('a look changed meanwhile says nothing, and an unchanged story is not planned twice', async () => {
    const session = newSession(story(3));
    await planPages(testContext(session, { llm: writes(3, () => session.commit([{ op: 'format', patch: { colorMode: 'bw' } }])) }), {});
    expect(session.doc.conversation.at(-1)!.text).not.toContain('while I was writing');
    expect(session.doc.format.colorMode).toBe('bw');
  });

  it('a page the person made meanwhile follows the plan', async () => {
    const session = newSession(story(3));
    const mine = { ...plannedDoc().pages[0], id: 'pg_mine', n: 1 };
    await planPages(testContext(session, { llm: writes(3, () => { if (!session.doc.pages.length) session.commit([{ op: 'pages', pages: [mine] }]); }) }), {});
    expect(session.doc.pages.map((p) => p.n)).toEqual([1, 2, 3, 4]);
    expect(session.doc.pages.at(-1)!.id).toBe('pg_mine');
    expect(session.doc.pages.at(-1)!.panels).toEqual(mine.panels);
  });

  it('names what changed in words, and nobody removed comes back through a page', () => {
    const read = plannedDoc();
    const now = JSON.parse(JSON.stringify(read)) as ComicDoc;
    now.format.pageCount = read.format.pageCount + 2;
    now.source.script = 'A new script.';
    const gone = now.cast.shift()!;
    expect(storyChanges(read, now)).toEqual(['the script', 'the page count', 'the cast']);
    expect(storyChangedLine(['the script', 'the page count', 'the cast'])).toMatch(/^You changed the script, the page count and the cast while/);
    const fitted = fitPlanToNow(now, { pages: read.pages, newCast: [] });
    expect(JSON.stringify(fitted.pages)).not.toContain(gone.id);
    expect(fitted.pages.map((p) => p.panels.length)).toEqual(read.pages.map((p) => p.panels.length));
    // Nothing to fit: the same pages, untouched.
    expect(fitPlanToNow(read, { pages: read.pages, newCast: [] }).pages).toBe(read.pages);
  });
});

describe('pages read out of a reply that is still streaming', () => {
  it('hands over each page once it is whole, however the text is cut', () => {
    const pages = [{ n: 1, summary: 'A "quoted } brace"', panels: [{ lines: [{ text: 'a\\b' }] }] }, { n: 2, summary: 'two', panels: [] }];
    const text = JSON.stringify({ title: 'pages', newCast: [{ name: 'Ada' }], pages });
    for (const size of [1, 7, text.length]) {
      const got: unknown[] = [];
      const read = streamedPages((page, cast) => got.push([page, cast.length]));
      for (let i = 0; i < text.length; i += size) read(text.slice(i, i + size));
      expect(got).toEqual([[pages[0], 1], [pages[1], 1]]);
    }
  });

  it('a cut reply gives only its whole pages', () => {
    const got: unknown[] = [];
    streamedPages((page) => got.push(page.n))('```json\n{"pages":[{"n":1,"panels":[]},{"n":2,"pan');
    expect(got).toEqual([1]);
  });
});
