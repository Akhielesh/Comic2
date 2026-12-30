// @vitest-environment node
// "Your drawings lead" (style-from-drawings.md) on the server, with fakes only (no network, nothing spent, synthetic
// drawings): the drawings are measured for free when they lead or the set changes (sharp under the shared gate, numbers
// only, logs without paths); "like my drawings" makes them lead with no question and no style words; a preset never
// replaces them unasked, and asked (switchFrom) it hands the look back with the drawings kept in Style; the drawings
// card makes them lead (young and simple) or asks what a drawing is for (everyone else); the Director hears its rule
// and the STYLE_SAMPLES line only with the flag on; the writer's STYLE line says the comic is drawn in the artist's own
// style. With the flag off every one of these is today's.
import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readyRender } from '../../../shared/comic/__fixtures__/consistencyBooks.js';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities.js';
import type { ComicDoc, RefAsset } from '../../../shared/comic/doc.js';
import type { DocOp } from '../../../shared/comic/ops.js';
import { synthStyle } from '../../../shared/comic/style/__fixtures__/synthStyles.js';
import { STYLE_SAMPLES_RULE, runDirectorTurn, styleSamplesLine } from './director.js';
import { JOB_TIMINGS, nextStepsFor, sanitizePatchOps, startAction } from './jobs.js';
import { newSession, plannedDoc, scriptedLlm, testContext, type TestContext } from './orchestrator.fakes.js';
import { drawingsAsk, drawingsPicked } from './refs/carried.js';
import { applySimpleDefaults } from './simpleStart.js';
import { handSamplesOf, measureStyleSamples, profileKeyOf, wantsMeasure, youngExactOps } from './style/measure.js';
import { buildDirectorTools, createDirectorTurn, type DirectorTool } from './tools.js';
import { libraryToolGroup } from './tools/library.js';
import { writerUserMessage } from './writer.js';

const ON = { ...DEFAULT_CAPS, styleSamples: true };
const OFF = { ...DEFAULT_CAPS, styleSamples: false };
const D1 = 'u/user-1/p/proj-1/img/d1.png';
const D2 = 'u/user-1/p/proj-1/img/d2.png';
const D3 = 'u/user-1/p/proj-1/img/d3.png';
const NEW = 'u/user-1/p/proj-1/img/new.png';

const drawing = (path: string, extra: Partial<RefAsset> = {}): RefAsset => ({ path, source: 'upload', at: 1, w: 384, h: 512, photo: false, addedBy: 'user', ...extra });

const pngOf = async (img: ReturnType<typeof synthStyle>) =>
  `data:image/png;base64,${(await sharp(Buffer.from(img.data.buffer, img.data.byteOffset, img.data.byteLength), { raw: { width: img.w, height: img.h, channels: 4 } }).png().toBuffer()).toString('base64')}`;

const FILES: Record<string, string> = {};
beforeAll(async () => {
  FILES[D1] = await pngOf(synthStyle({ medium: 'marker_crayon', w: 384, h: 512 }));
  FILES[D2] = await pngOf(synthStyle({ medium: 'ink_pen', w: 384, h: 512 }));
  FILES[D3] = await pngOf(synthStyle({ medium: 'pencil', w: 384, h: 512 }));
  FILES[NEW] = await pngOf(synthStyle({ medium: 'watercolour', w: 384, h: 512 }));
});

/** plannedDoc with three drawings in Style (the second starred, the third hidden); `lead` makes them lead. */
const styleDoc = (lead = true, refs: RefAsset[] = [drawing(D1), drawing(D2, { best: true }), drawing(D3, { hidden: true })]): ComicDoc => {
  const doc = plannedDoc();
  doc.style = { ...doc.style, refs, ...(lead ? { lead: 'samples' as const, strength: 'exact' as const } : {}) };
  return doc;
};

const withFiles = (ctx: TestContext) => {
  for (const [path, url] of Object.entries(FILES)) ctx.assetsFake.files.set(path, url);
  return ctx;
};

const logs = () => JSON.stringify([...vi.mocked(console.info).mock.calls, ...vi.mocked(console.warn).mock.calls, ...vi.mocked(console.log).mock.calls]);

beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('measuring the drawings ($0, no timer)', () => {
  it('measures each drawing that describes the hand once, commits the set profile, and skips an unchanged set', async () => {
    const session = newSession(styleDoc());
    const ctx = withFiles(testContext(session, { caps: ON }));
    const out = await measureStyleSamples(ctx);
    expect(out).toEqual({ status: 'measured', measured: 2, failed: 0 });
    const refs = session.doc.style.refs;
    expect(refs.find((r) => r.path === D1)?.fp).toBeDefined();
    expect(refs.find((r) => r.path === D2)?.fp).toBeDefined();
    // A hidden drawing is kept but neither sent nor measured.
    expect(refs.find((r) => r.path === D3)?.fp).toBeUndefined();
    const profile = session.doc.style.profile!;
    expect(profile).toMatchObject({ v: 1, status: 'measured', key: profileKeyOf(handSamplesOf(session.doc)) });
    expect(profile.samples).toEqual([D1, D2]);
    expect(profile.palette.length).toBeGreaterThan(0);
    // The marker drawing and the pen drawing differ, so the set's band is wider than either drawing alone.
    expect(profile.bands.strokeW[1]).toBeGreaterThanOrEqual(profile.bands.strokeW[0]);
    const rev = session.doc.rev;
    expect(await measureStyleSamples(ctx)).toEqual({ status: 'unchanged' });
    expect(session.doc.rev).toBe(rev);
    // Counts only: no path, no name in any log line.
    expect(logs()).not.toContain('/img/');
  });

  it('a drawing that cannot be read is counted, and the rest still make the profile', async () => {
    const session = newSession(styleDoc());
    const ctx = withFiles(testContext(session, { caps: ON }));
    ctx.assetsFake.missing.add(D1);
    expect(await measureStyleSamples(ctx)).toEqual({ status: 'measured', measured: 1, failed: 1 });
    expect(session.doc.style.profile?.samples).toEqual([D2]);
  });

  it('no drawing left that describes the hand: a stale profile is cleared; nothing to clear is nothing', async () => {
    const session = newSession(styleDoc());
    const ctx = withFiles(testContext(session, { caps: ON }));
    await measureStyleSamples(ctx);
    expect(session.doc.style.profile).toBeDefined();
    session.commit(
      session.doc.style.refs.filter((r) => !r.hidden).map((r): DocOp => ({ op: 'style_sample', path: r.path, hidden: true })),
      { origin: 'user' }
    );
    await measureStyleSamples(ctx);
    expect(session.doc.style.profile ?? null).toBeNull();
    expect(await measureStyleSamples(ctx)).toEqual({ status: 'nothing' });
  });

  it('a change that makes the drawings lead measures them in the background of the request; with the flag off it is refused', async () => {
    const session = newSession(styleDoc(false));
    const ctx = withFiles(testContext(session, { caps: ON }));
    const lead: DocOp = { op: 'style_lead', lead: 'samples', strength: 'exact' };
    expect(wantsMeasure({ ...session.doc, style: { ...session.doc.style, lead: 'samples' } }, [lead])).toBe(true);
    expect(wantsMeasure(session.doc, [{ op: 'style', patch: { name: 'x' } }])).toBe(false);
    const started = await startAction(ctx, { type: 'patch', ops: [lead] }, { confirmed: true });
    expect(started.outcome.status).toBe('done');
    await ctx.settled();
    expect(session.doc.style.lead).toBe('samples');
    expect(session.doc.style.profile?.samples).toEqual([D1, D2]);

    const offSession = newSession(styleDoc(false));
    const off = withFiles(testContext(offSession, { caps: OFF }));
    const refused = await startAction(off, { type: 'patch', ops: [lead] }, { confirmed: true }).then((s) => s.outcome, (err: Error) => ({ status: 'blocked', message: err.message }));
    expect(refused.status).not.toBe('done');
    expect(offSession.doc.style.lead).toBeUndefined();
  });
});

describe('set_style {drawings:true} ("like my drawings")', () => {
  const toolsFor = (doc: ComicDoc, caps: typeof ON, attachments: RefAsset[] = [], userText = 'draw it like my drawings') => {
    const session = newSession(doc);
    const ctx = withFiles(testContext(session, { caps }));
    const turn = createDirectorTurn({ userText, attachments });
    const tools = new Map<string, DirectorTool>(buildDirectorTools(ctx, turn).map((t) => [t.spec.function.name, t]));
    return { session, ctx, call: (args: Record<string, unknown>) => tools.get('set_style')!.execute(args), spec: tools.get('set_style')!.spec };
  };

  it('files this turn\'s drawing to Style and makes the drawings lead, Exactly like mine, with no style words written', async () => {
    const empty = plannedDoc();
    empty.style = { status: 'empty', refs: [], options: [] };
    const { session, ctx, call } = toolsFor(empty, ON, [drawing(NEW)]);
    const out = await call({ drawings: true, attachmentRefs: [1] });
    expect(out).toMatch(/^Style: led by their drawings \(1 in Style\)/);
    expect(session.doc.style).toMatchObject({ lead: 'samples', strength: 'exact', status: 'drafted' });
    expect(session.doc.style.refs.map((r) => r.path)).toEqual([NEW]);
    expect(session.doc.style.spec ?? '').toBe('');
    await ctx.settled();
    // Measured at adoption.
    expect(session.doc.style.profile?.samples).toEqual([NEW]);
  });

  it('with no drawing in Style, it says to attach one (nothing changes)', async () => {
    const { session, call } = toolsFor(plannedDoc(), ON);
    expect(await call({ drawings: true })).toMatch(/^Error: There is no drawing in Style yet/);
    expect(session.doc.style.lead).toBeUndefined();
  });

  it('flag off: the tool has no drawings field and its description is today\'s', () => {
    const off = toolsFor(plannedDoc(), OFF).spec.function;
    const on = toolsFor(plannedDoc(), ON).spec.function;
    expect(Object.keys((off.parameters as { properties: object }).properties)).not.toContain('drawings');
    expect(Object.keys((off.parameters as { properties: object }).properties)).not.toContain('switchFrom');
    expect(off.description).not.toMatch(/drawings/);
    expect(Object.keys((on.parameters as { properties: object }).properties)).toEqual(expect.arrayContaining(['drawings', 'switchFrom']));
  });

  it('a preset or spec never replaces the drawings unasked; asked (switchFrom) the words lead again and the drawings stay', async () => {
    const { session, call } = toolsFor(styleDoc(), ON, [], 'use noir instead');
    const before = session.doc.style.spec;
    expect(await call({ presetId: 'noir-ink' })).toMatch(/^Error: Their drawings lead this comic's look/);
    expect(await call({ name: 'Mine', spec: 'Thick pencil lines and soft grey shading with paper texture.' })).toMatch(/^Error: Their drawings lead/);
    expect(session.doc.style.spec).toBe(before);
    expect(session.doc.style.lead).toBe('samples');
    expect(await call({ presetId: 'noir-ink', switchFrom: 'samples' })).toMatch(/^Style: /);
    expect(session.doc.style.presetId).toBe('noir-ink');
    expect(session.doc.style.lead ?? null).toBeNull();
    expect(session.doc.style.refs.map((r) => r.path)).toEqual([D1, D2, D3]);
  });
});

describe('use_preset and the library tools while the drawings lead', () => {
  it('refused without switchFrom (a stale client, a Director pick); with it the preset is set and the drawings kept', async () => {
    const session = newSession(styleDoc());
    const ctx = testContext(session, { caps: ON });
    const refused = await startAction(ctx, { type: 'use_preset', presetId: 'noir-ink' }, { confirmed: true });
    expect(refused.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(session.doc.style.presetId).toBeUndefined();
    const done = await startAction(ctx, { type: 'use_preset', presetId: 'noir-ink', switchFrom: 'samples' }, { confirmed: true });
    expect(done.outcome.status).toBe('done');
    expect(done.outcome.message).toContain('Your drawings are kept in Style.');
    expect(session.doc.style).toMatchObject({ presetId: 'noir-ink' });
    expect(session.doc.style.lead ?? null).toBeNull();
    expect(session.doc.style.refs).toHaveLength(3);
  });

  it('a drawn look (pick_style) is refused without switchFrom; with it the look is locked and the drawings kept', async () => {
    const doc = styleDoc();
    doc.style.options = [{ id: 'opt_1', name: 'Soft wash', spec: 'Soft watercolour washes with thin brown ink lines.', render: readyRender('u/user-1/p/proj-1/style/opt_1.webp') }];
    const session = newSession(doc);
    const ctx = testContext(session, { caps: ON });
    const refused = await startAction(ctx, { type: 'pick_style', optionId: 'opt_1' }, { confirmed: true });
    expect(refused.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(session.doc.style.status).not.toBe('locked');
    const done = await startAction(ctx, { type: 'pick_style', optionId: 'opt_1', switchFrom: 'samples' }, { confirmed: true });
    expect(done.outcome.status).toBe('done');
    expect(done.outcome.message).toContain('Your drawings are kept in Style.');
    expect(session.doc.style).toMatchObject({ status: 'locked', name: 'Soft wash' });
    expect(session.doc.style.lead ?? null).toBeNull();
    expect(session.doc.style.refs).toHaveLength(3);
  });

  it('flag off: a preset is set as today (and hands the look back)', async () => {
    const session = newSession(styleDoc());
    const ctx = testContext(session, { caps: OFF });
    const done = await startAction(ctx, { type: 'use_preset', presetId: 'noir-ink' }, { confirmed: true });
    expect(done.outcome.status).toBe('done');
    expect(session.doc.style.presetId).toBe('noir-ink');
  });

  it('suggest_presets / use_preset are not offered over the drawings, and no look chip', () => {
    const led = styleDoc();
    led.style.status = 'drafted';
    led.style.spec = '';
    expect(libraryToolGroup.when!(testContext(newSession(led), { caps: ON }), createDirectorTurn({ userText: 'hi' }))).toBe(false);
    expect(libraryToolGroup.when!(testContext(newSession(led), { caps: OFF }), createDirectorTurn({ userText: 'hi' }))).toBe(true);
    const look = (d: Parameters<typeof nextStepsFor>[0]) => nextStepsFor(d).filter((s) => /\blooks?\b/i.test(s.label));
    expect(look(led)).toEqual([]);
    const notLed = styleDoc(false);
    notLed.style.spec = '';
    expect(look(notLed)).toHaveLength(1);
  });
});

describe('the drawings card', () => {
  const doc = () => {
    const d = plannedDoc();
    d.style = { status: 'empty', refs: [], options: [] };
    return d;
  };

  it('young and simple (flag on): the Picked card makes the drawings lead, the same as set_style {drawings:true}; "Just the hero" hands the look back', () => {
    const picked = drawingsPicked(doc(), [drawing(NEW)], 'young', { samples: true })!;
    const lead = { op: 'style_lead', lead: 'samples', strength: 'exact' };
    expect(picked.ops).toContainEqual(lead);
    const [both, hero, look] = picked.card.type === 'options' ? picked.card.choices : [];
    expect([both.label, hero.label, look.label]).toEqual(['Draw like this', 'Just the hero', 'Just the look']);
    expect(both.action?.type === 'patch' && both.action.ops).toContainEqual(lead);
    expect(look.action?.type === 'patch' && look.action.ops).toContainEqual(lead);
    expect(hero.action?.type === 'patch' && hero.action.ops).toContainEqual({ op: 'style_lead', lead: null });
  });

  it('flag off: KID-2\'s card, op for op (no lead anywhere)', () => {
    const picked = drawingsPicked(doc(), [drawing(NEW)], 'young')!;
    expect(JSON.stringify(picked)).not.toContain('style_lead');
    expect(picked.ops.some((o) => o.op === 'style')).toBe(false);
  });

  it('a look nobody chose yet counts as chosen once the drawings lead: the default, a tile and a patch all draft it', async () => {
    const picked = drawingsPicked(doc(), [drawing(NEW)], 'young', { samples: true })!;
    expect(picked.ops[0]).toEqual({ op: 'style', patch: { status: 'drafted' } });
    // A tile's patch (and any client patch that makes them lead) is drafted by the server in the same commit.
    const session = newSession(doc());
    const ctx = withFiles(testContext(session, { caps: ON }));
    const both = picked.card.type === 'options' ? picked.card.choices[0] : undefined;
    const started = await startAction(ctx, { type: 'patch', ops: both?.action?.type === 'patch' ? both.action.ops : [] }, { confirmed: true });
    expect(started.outcome.status).toBe('done');
    expect(session.doc.style).toMatchObject({ lead: 'samples', status: 'drafted' });
    await ctx.settled();
    // ...and the drawing the tile filed is measured, as on every way the drawings come to lead.
    expect(session.doc.style.profile?.samples).toEqual([NEW]);
  });

  it('the Simple start: the drawings lead, the look counts as chosen, and the hand is measured for free', async () => {
    const session = newSession(doc());
    const ctx = withFiles(testContext(session, { caps: { ...ON, simple: true } }));
    const set = applySimpleDefaults(ctx, { voice: 'simple', young: false }, 'a dragon who is scared of the dark', [drawing(NEW)], (commit) => commit());
    expect(set?.card).toBeDefined();
    expect(session.doc.style).toMatchObject({ lead: 'samples', strength: 'exact', status: 'drafted' });
    await ctx.settled();
    expect(session.doc.style.profile?.samples).toEqual([NEW]);
    // Flag off: filed as today, nothing leads and nothing is measured.
    const offSession = newSession(doc());
    const off = withFiles(testContext(offSession, { caps: { ...OFF, simple: true } }));
    applySimpleDefaults(off, { voice: 'simple', young: false }, 'a dragon who is scared of the dark', [drawing(NEW)], (commit) => commit());
    await off.settled();
    expect(offSession.doc.style.lead).toBeUndefined();
    expect(offSession.doc.style.profile).toBeUndefined();
  });

  it('a tile\'s patch (file to Style and lead, one batch) passes the sanitizer with the flag on, and is refused with it off', () => {
    const picked = drawingsPicked(doc(), [drawing(NEW)], 'simple', { samples: true })!;
    const both = picked.card.type === 'options' ? picked.card.choices[0] : undefined;
    const ops = both?.action?.type === 'patch' ? both.action.ops : [];
    const base = doc();
    const sctx = (caps: typeof ON) => ({ userId: 'user-1', caps, rating: 'PG-13' as const, now: 2 });
    const clean = sanitizePatchOps(base, ops, sctx(ON));
    expect(clean.map((o) => o.op)).toContain('style_lead');
    expect(() => sanitizePatchOps(base, ops, sctx(OFF))).toThrow(/isn't available/);
  });

  it('the composer\'s "Use my drawings" (inbox drawings moved to Style and leading, one batch) passes with the flag on', () => {
    const base = doc();
    base.refInbox = [drawing(NEW)];
    const ops: DocOp[] = [
      { op: 'ref_transfer', from: { kind: 'inbox' }, to: { kind: 'style' }, path: NEW },
      { op: 'style_lead', lead: 'samples', strength: 'exact' }
    ];
    const clean = sanitizePatchOps(base, ops, { userId: 'user-1', caps: ON, rating: 'PG-13', now: 2 });
    expect(clean.map((o) => o.op)).toEqual(['ref_transfer', 'style_lead']);
    // Without the drawing in the same batch there is nothing to lead.
    expect(() => sanitizePatchOps(doc(), [ops[1]], { userId: 'user-1', caps: ON, rating: 'PG-13', now: 2 })).toThrow(/Add a drawing to Style first/);
  });

  it('a young creator’s own drawings lead Exactly: Inspired is set to Exactly, but never on published art or a Library look alone', () => {
    const young = { userId: 'user-1', caps: { ...ON, youngCreator: true as const }, rating: 'PG-13' as const, now: 2 };
    const inspired: DocOp = { op: 'style_lead', lead: 'samples', strength: 'inspired' };
    expect(sanitizePatchOps(styleDoc(false), [inspired], young)).toEqual([{ op: 'style_lead', lead: 'samples', strength: 'exact' }]);
    // Everyone else keeps the strength they chose.
    expect(sanitizePatchOps(styleDoc(false), [inspired], { ...young, caps: ON })).toEqual([inspired]);
    // Published art stays Inspired (owner decision 10).
    const published = styleDoc(false);
    published.style.profile = { v: 1, key: 'k', status: 'read', readKey: 'k', at: 1, samples: [D1], centre: {}, bands: {}, palette: [], traits: [], published: true } as unknown as NonNullable<ComicDoc['style']['profile']>;
    expect(sanitizePatchOps(published, [inspired], young)).toEqual([inspired]);
    // A Studio Original's crops alone are STYLE SOURCES: Inspired stays.
    const kit = styleDoc(false, [drawing(D1, { role: 'inspiration', provenance: { kind: 'original', key: 'harbor', title: 'Harbor', item: 'original:harbor' } })]);
    expect(sanitizePatchOps(kit, [inspired], young)).toEqual([inspired]);
  });

  it('a young creator’s own drawing added to a look a Studio Original led at Inspired turns it Exactly; everyone else keeps Inspired', async () => {
    const kitLed = (): ComicDoc => {
      const d = styleDoc(false, [drawing(D1, { role: 'inspiration', provenance: { kind: 'original', key: 'harbor', title: 'Harbor', item: 'original:harbor' } })]);
      d.style = { ...d.style, lead: 'samples', strength: 'inspired' };
      return d;
    };
    const add: DocOp = { op: 'ref_add', owner: { kind: 'style' }, ref: drawing(D2) };
    const run = async (caps: typeof ON) => {
      const session = newSession(kitLed());
      const ctx = withFiles(testContext(session, { caps }));
      const started = await startAction(ctx, { type: 'patch', ops: [add] }, { confirmed: true });
      expect(started.outcome.status).toBe('done');
      await ctx.settled();
      return session.doc.style;
    };
    expect(youngExactOps(kitLed(), { youngCreator: true })).toEqual([]);
    const young = await run({ ...ON, youngCreator: true as const });
    expect(young).toMatchObject({ lead: 'samples', strength: 'exact' });
    expect((await run(ON)).strength).toBe('inspired');
    // Published art stays Inspired; the flag off changes nothing.
    const mixed = kitLed();
    mixed.style.refs = [...mixed.style.refs, drawing(D2)];
    expect(youngExactOps(mixed, { youngCreator: true })).toEqual([{ op: 'style_lead', lead: 'samples', strength: 'exact' }]);
    mixed.style.profile = { published: true } as unknown as NonNullable<ComicDoc['style']['profile']>;
    expect(youngExactOps(mixed, { youngCreator: true })).toEqual([]);
  }, 30_000);

  it('everyone else (flag on): "What should I do with this drawing?", leading with "This is how I draw"; photos are not asked here', () => {
    const card = drawingsAsk(doc(), [drawing(NEW)])!;
    expect(card).toMatchObject({ type: 'options', question: 'What should I do with this drawing?', about: 'drawing' });
    const choices = card.type === 'options' ? card.choices : [];
    expect(choices[0]).toMatchObject({ label: 'This is how I draw', reply: 'Image 1 is how I draw: draw my comic like it' });
    expect(choices.every((c) => !c.action)).toBe(true);
    expect(drawingsAsk(doc(), [{ ...drawing(NEW), photo: true }])).toBeNull();
    expect(drawingsAsk(doc(), [drawing(NEW), drawing(D1)])!).toMatchObject({ question: 'What should I do with these drawings?' });
  });
});

describe('the Director and the writer', () => {
  const systemOf = (llm: ReturnType<typeof scriptedLlm>) => JSON.stringify(llm.calls[0].messages.filter((m) => m.role === 'system'));

  it('the drawings rule and the STYLE_SAMPLES line only with the flag on', async () => {
    for (const caps of [ON, OFF]) {
      const llm = scriptedLlm({ director: [{ text: 'Noted.' }] });
      const session = newSession(styleDoc());
      await runDirectorTurn(testContext(session, { llm, caps }), { text: 'hello', attachments: [] });
      const system = systemOf(llm);
      expect(system.includes(JSON.stringify(STYLE_SAMPLES_RULE).slice(1, -1)), `caps ${caps.styleSamples}`).toBe(caps === ON);
      expect(system.includes('STYLE_SAMPLES:'), `caps ${caps.styleSamples}`).toBe(caps === ON);
    }
    expect(styleSamplesLine(styleDoc())).toMatch(/^STYLE_SAMPLES: led by their own drawings \(2 in Style, exactly like theirs\)/);
    expect(styleSamplesLine(styleDoc(false))).toMatch(/^STYLE_SAMPLES: 2 drawings in Style, not leading/);
  });

  it('an unfiled drawing at the end of a turn: asked (flag on) instead of filed; KID-2\'s Picked card (flag off)', async () => {
    for (const caps of [ON, OFF]) {
      const llm = scriptedLlm({ director: [{ text: 'Lovely.' }] });
      const d = plannedDoc();
      d.style = { status: 'empty', refs: [], options: [] };
      const session = newSession(d);
      await runDirectorTurn(withFiles(testContext(session, { llm, caps })), { text: 'here', attachments: [drawing(NEW)] });
      const reply = session.doc.conversation.at(-1)!;
      const card = reply.cards?.find((c) => c.type === 'options' && c.about === 'drawing');
      if (caps === ON) {
        expect(card).toMatchObject({ question: 'What should I do with this drawing?' });
        expect(session.doc.style.refs).toHaveLength(0);
      } else {
        expect(card).toMatchObject({ blocking: false });
        expect(session.doc.style.refs.map((r) => r.path)).toEqual([NEW]);
        expect(session.doc.style.lead).toBeUndefined();
      }
    }
  });

  it('a young voice\'s drawing at the end of a turn (flag on): the Picked card makes it lead, drafted, and measures it', async () => {
    const llm = scriptedLlm({ director: [{ text: 'Lovely.' }] });
    const d = plannedDoc();
    d.style = { status: 'empty', refs: [], options: [] };
    const session = newSession(d);
    const ctx = withFiles(testContext(session, { llm, caps: { ...ON, simple: true, youngCreator: true } }));
    await runDirectorTurn(ctx, { text: 'here', attachments: [drawing(NEW)] });
    await ctx.settled();
    const card = session.doc.conversation.at(-1)!.cards?.find((c) => c.type === 'options' && c.about === 'drawing');
    expect(card).toMatchObject({ blocking: false });
    expect(session.doc.style).toMatchObject({ lead: 'samples', status: 'drafted' });
    expect(session.doc.style.profile?.samples).toEqual([NEW]);
  });

  it('the writer: "drawn in the artist\'s own style (2 drawings)" when they lead; today\'s line otherwise', () => {
    const led = styleDoc();
    const message = writerUserMessage(led, { styleSamples: true });
    expect(message).toMatch(/STYLE \(keep it consistent on every page\): drawn in the artist's own style \(2 drawings\): /);
    expect(writerUserMessage(led, {})).toBe(writerUserMessage(styleDoc(false), {}));
    expect(writerUserMessage(styleDoc(false), { styleSamples: true })).toBe(writerUserMessage(styleDoc(false), {}));
  });
});

describe('Undo of a removed drawing keeps its marks', () => {
  it('a client ref_add to Style keeps star, hide and role, never a measured hand', () => {
    const doc = styleDoc(true, [drawing(D1)]);
    const op = { op: 'ref_add', owner: { kind: 'style' }, ref: { path: D2, best: true, hidden: true, role: 'inspiration', fp: { strokeW: 1 } } };
    const [clean] = sanitizePatchOps(doc, [op], { userId: 'user-1', caps: ON, rating: 'PG-13', now: 2 });
    expect(clean).toMatchObject({ op: 'ref_add', ref: { path: D2, best: true, hidden: true, role: 'inspiration' } });
    expect((clean as Extract<DocOp, { op: 'ref_add' }>).ref.fp).toBeUndefined();
  });
});
