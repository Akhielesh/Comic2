// The Director's free effects group (fn-effects; docs/features/pro-edit.md § Effects for everyone): "make it rain on
// page 3" writes the same layer ops a tap in the Effects drawer does. Golden: every tool is free, commits only `layer`,
// `line` and `balloon` ops with origin 'director', never spends, never opens a gate, never puts a drawn page out of
// date, and says what it did in words. Synthetic docs only; no model call.
import { describe, expect, it } from 'vitest';
import { emptyRender, isPageStale, pageSpecHash, type ComicDoc } from '../../../../shared/comic/doc.js';
import { effectsOn, tileOfLayer } from '../../../../shared/comic/assets/effects.js';
import { buildReceipt } from '../../../../shared/comic/receipt.js';
import { newSession, plannedDoc, testContext } from '../orchestrator.fakes.js';
import { buildTurnToolset, createDirectorTurn, GROUP_HINTS } from '../tools.js';
import { MAX_TOOLS_PER_TURN } from '../extensions.js';
import { toolGroups } from './index.js';
import { EFFECTS_RULE, addEffectTool, addSoundWordTool, effectsSummaryLines, effectsToolGroup, removeEffectsTool } from './effects.js';

/** Pages 1 and 2 drawn and current; page 3 not drawn. Overlay lettering unless asked. */
const bookDoc = (lettering: 'overlay' | 'in_art' = 'overlay'): ComicDoc => {
  const doc = plannedDoc();
  doc.format = { ...doc.format, lettering };
  for (const page of doc.pages.slice(0, 2)) {
    page.render = { ...emptyRender(), status: 'ready', asset: { path: `${page.id}.webp`, source: 'generated', at: 1 } };
    page.render.specHash = pageSpecHash(doc, page);
  }
  return doc;
};

const setup = (doc: ComicDoc = bookDoc(), userText = 'make it rain on page 1') => {
  const session = newSession(doc);
  const ctx = testContext(session);
  const turn = createDirectorTurn({ userText });
  return { session, ctx, turn };
};
type Setup = ReturnType<typeof setup>;
const add = async (s: Setup, args: Record<string, unknown>) => String(await addEffectTool(s.ctx, s.turn).execute(args));
const remove = async (s: Setup, args: Record<string, unknown>) => String(await removeEffectsTool(s.ctx, s.turn).execute(args));
const sound = async (s: Setup, args: Record<string, unknown>) => String(await addSoundWordTool(s.ctx, s.turn).execute(args));
const names = (s: Setup) => buildTurnToolset(s.ctx, s.turn, toolGroups()).tools.map((t) => t.spec.function.name);

describe('when the effects group is offered', () => {
  it('on a turn about effects or sound words, with a drawn page; every other turn is as it was', () => {
    for (const say of [
      'make it rain on page 1',
      'add speed lines to panel 2 of page 1',
      'put hearts around Maya on page 2',
      'a BOOM in panel 3',
      'take the snow off page 2',
      'add some sound effects',
      // The ways people ask that the tiles' own words already name: one heart, "it rains", the sound itself.
      'put a heart over Maya on page 2',
      'it rains on page 1',
      'snowfall on page 2',
      'add a POW in panel 2',
      'add a CRASH to panel 3',
      'add a SPLASH! sound in panel 1',
      'BAM! in the last panel'
    ])
      expect(effectsToolGroup.when!(setup(bookDoc(), say).ctx, createDirectorTurn({ userText: say })), say).toBe(true);
    for (const say of ['draw page 3', 'make Maya taller', 'shuffle page 2', 'give her bangs on page 2', 'make the reveal more dramatic', 'zoom in on panel 2'])
      expect(effectsToolGroup.when!(setup(bookDoc(), say).ctx, createDirectorTurn({ userText: say })), say).toBe(false);
    // No drawn page yet: nothing to put an effect on.
    expect(effectsToolGroup.when!(setup(plannedDoc()).ctx, createDirectorTurn({ userText: 'make it rain' }))).toBe(false);
  });

  it('seats its three free tools within the per-turn ceiling, with its rule; GROUP_HINTS reads the same words', () => {
    const s = setup();
    const offered = names(s);
    expect(offered).toEqual(expect.arrayContaining(['add_effect', 'remove_effects', 'add_sound_word']));
    expect(offered.length).toBeLessThanOrEqual(MAX_TOOLS_PER_TURN);
    expect(effectsToolGroup.tools(s.ctx, s.turn).map((t) => t.cost)).toEqual(['free', 'free', 'free']);
    expect(effectsToolGroup.promptRules!(s.session.doc)).toBe(EFFECTS_RULE);
    expect(EFFECTS_RULE).toMatch(/FREE/);
    // FREE first, never over the person's own ask: an effect painted into the art is a redraw, quoted as usual.
    expect(EFFECTS_RULE).toMatch(/unless the person asks for the effect painted into the art itself; then quote the redraw/);
    expect(GROUP_HINTS.effects?.test('make it rain on page 3')).toBe(true);
    expect(names(setup(bookDoc(), 'make Maya taller'))).not.toContain('add_effect');
  });
});

describe('add_effect', () => {
  it('rain on a page without a panel goes in every panel, kept to each, free, the page current', async () => {
    const s = setup();
    const before = s.session.doc;
    const hash = pageSpecHash(before, before.pages[0]);
    const out = await add(s, { pages: [1], effect: 'rain' });
    expect(out).toBe('Added rain to page 1 (panels 1, 2 and 3). Free — nothing is redrawn; Undo is on the receipt.');
    const after = s.session.doc;
    const rain = effectsOn(after.pages[0]);
    expect(rain.map((l) => [l.clip, tileOfLayer(l)?.id])).toEqual(after.pages[0].panels.map((p) => [p.id, 'rain']));
    expect(pageSpecHash(after, after.pages[0])).toBe(hash);
    expect(isPageStale(after, after.pages[0])).toBe(false);
    expect(after.spend).toEqual(before.spend);
    expect(after.gate).toEqual(before.gate);
    // Asking again keeps what is there.
    expect(await add(s, { pages: [1], effect: 'rain' })).toBe('Page 1 panel 1, page 1 panel 2 and page 1 panel 3 already have rain.');
    expect(effectsOn(s.session.doc.pages[0])).toHaveLength(3);
  });

  it('other effects take the named panel; an undrawn page is named and left alone; whole_page is one effect', async () => {
    const s = setup(bookDoc(), 'speed lines in panel 2 on pages 1 and 3');
    expect(await add(s, { pages: [1, 3], effect: 'speed-lines', panel: 2 })).toBe(
      "Added speed lines to page 1 (panel 2). Free — nothing is redrawn; Undo is on the receipt. Page 3 isn't drawn yet, so it was left alone (effects go over drawn art)."
    );
    expect(effectsOn(s.session.doc.pages[2])).toEqual([]);
    expect(await add(s, { pages: [2], effect: 'hearts' })).toMatch(/^Error: .*Which panel of page 2 gets hearts\? It has panels 1–3/);
    expect(await add(s, { pages: [9], effect: 'rain' })).toMatch(/^Error: .*pages 1–3/);
    expect(await add(s, { pages: [1], effect: 'lava' })).toMatch(/^Error: .*Pass one of/);
    expect(await add(s, { pages: [2], effect: 'torn paper', whole_page: true })).toBe('Added torn paper to all of page 2. Free — nothing is redrawn; Undo is on the receipt.');
    expect(effectsOn(s.session.doc.pages[1], null).map((l) => tileOfLayer(l)?.id)).toEqual(['torn-paper']);
  });

  it('a page whose art the safety check holds back is named and left alone, as the Effects button hides there', async () => {
    const doc = bookDoc();
    doc.pages[1].render.asset = { ...doc.pages[1].render.asset!, safety: { quarantined: true, at: 1 } };
    const s = setup(doc, 'make it rain on pages 1 and 2');
    expect(await add(s, { pages: [1, 2], effect: 'rain' })).toBe(
      'Added rain to page 1 (panels 1, 2 and 3). Free — nothing is redrawn; Undo is on the receipt. The art on page 2 is held back by the safety check, so it was left alone.'
    );
    expect(effectsOn(s.session.doc.pages[1])).toEqual([]);
  });
});

describe('remove_effects', () => {
  it('takes one kind, one panel or all of them off, and says what is there when nothing matches', async () => {
    const s = setup();
    await add(s, { pages: [1], effect: 'snow' });
    await add(s, { pages: [1], effect: 'hearts', panel: 2 });
    expect(await remove(s, { pages: [1], effect: 'hearts' })).toBe('Removed hearts from page 1. Free; Undo is on the receipt.');
    expect(await remove(s, { pages: [1], panel: 3 })).toBe('Removed one effect from page 1. Free; Undo is on the receipt.');
    expect(await remove(s, { pages: [1], effect: 'rain' })).toBe('No rain there. On that page: Snow (page 1 panel 1), Snow (page 1 panel 2).');
    expect(await remove(s, { pages: [1] })).toBe('Removed 2 effects from page 1. Free; Undo is on the receipt.');
    expect(effectsOn(s.session.doc.pages[0])).toEqual([]);
  });

  it('a locked effect stays (as the drawer and the handles keep it), named with how to unlock it', async () => {
    const s = setup(bookDoc(), 'take the effects off page 1');
    await add(s, { pages: [1], effect: 'rain' });
    const page = s.session.doc.pages[0];
    const kept = effectsOn(page).find((l) => l.clip === page.panels[1].id)!;
    // Locked in Pro Layers ("lock it so it stays put").
    s.session.commit([{ op: 'layer', pageId: page.id, id: kept.id, patch: { locked: true } }]);
    expect(await remove(s, { pages: [1] })).toBe(
      'Removed 2 effects from page 1. Free; Undo is on the receipt. Rain in page 1 panel 2 is locked, so it stayed. Unlock it in Layers to remove it.'
    );
    expect(effectsOn(s.session.doc.pages[0]).map((l) => l.id)).toEqual([kept.id]);
    expect(await remove(s, { pages: [1], effect: 'rain' })).toBe('Rain in page 1 panel 2 is locked, so it stayed. Unlock it in Layers to remove it.');
    expect(effectsOn(s.session.doc.pages[0]).map((l) => l.id)).toEqual([kept.id]);
  });
});

describe('add_sound_word', () => {
  it('a sound word in the panel, in the look asked for; refused in words where the lettering is painted in', async () => {
    const s = setup(bookDoc(), 'a KRAK in panel 3 of page 1');
    expect(await sound(s, { page: 1, panel: 3, word: 'KRAK!', look: 'shadow' })).toBe('Added “KRAK!” to page 1 panel 3 (Shadow). Free; it moves like any balloon and Undo is on the receipt.');
    const line = s.session.doc.pages[0].panels[2].lines.at(-1)!;
    expect(line).toMatchObject({ kind: 'sfx', text: 'KRAK!', style: { sfxEffect: 'shadow' } });
    expect(s.session.doc.pages[0].balloons.find((b) => b.lineId === line.id)).toMatchObject({ pinned: true });
    expect(isPageStale(s.session.doc, s.session.doc.pages[0])).toBe(false);
    expect(await sound(s, { page: 1, word: 'BOOM!' })).toMatch(/^Error: .*Which panel of page 1/);
    const art = setup(bookDoc('in_art'), 'a BOOM in panel 1');
    expect(await sound(art, { page: 1, panel: 1, word: 'BOOM!' })).toMatch(/drawn into the art.*needs a redraw \(paid\)/);
    expect(art.session.doc.pages[0].panels[0].lines).toEqual(bookDoc('in_art').pages[0].panels[0].lines);
  });

  it('a page not drawn yet, or whose art the safety check holds back, is named and left alone (as add_effect and the drawer do)', async () => {
    const s = setup(bookDoc(), 'put a BOOM on page 3 panel 2');
    const before = JSON.stringify(s.session.doc.pages[2]);
    expect(await sound(s, { page: 3, panel: 2, word: 'BOOM!' })).toBe("Page 3 isn't drawn yet, so it was left alone (sound words go over drawn art).");
    expect(JSON.stringify(s.session.doc.pages[2])).toBe(before);
    const doc = bookDoc();
    doc.pages[1].render.asset = { ...doc.pages[1].render.asset!, safety: { quarantined: true, at: 1 } };
    const held = setup(doc, 'a BOOM on page 2 panel 1');
    const lines = JSON.stringify(held.session.doc.pages[1].panels[0].lines);
    expect(await sound(held, { page: 2, panel: 1, word: 'BOOM!' })).toBe('The art on page 2 is held back by the safety check, so it was left alone.');
    expect(JSON.stringify(held.session.doc.pages[1].panels[0].lines)).toBe(lines);
    expect(held.session.doc.pages[1].balloons).toEqual(doc.pages[1].balloons);
  });
});

describe('the work receipt', () => {
  it('words an effect by its name, with its own Undo', async () => {
    const s = setup();
    const before = s.session.doc;
    await add(s, { pages: [1], effect: 'hearts', panel: 2 });
    const added = s.session.doc.pages[0].layers!;
    const receipt = buildReceipt({ commits: [{ before, ops: added.map((l) => ({ op: 'layer', pageId: 'pg_1', id: l.id, patch: l })) }], doc: s.session.doc });
    expect(receipt?.items.map((i) => i.label)).toEqual(['Added hearts']);
    expect(receipt?.items[0].undo?.length).toBeGreaterThan(0);
  });

  it('words weather spread over every panel by its name ("make it rain on page 1"), adding and taking it off', async () => {
    const s = setup();
    const before = s.session.doc;
    await add(s, { pages: [1], effect: 'rain' });
    const rain = s.session.doc.pages[0].layers!.filter((l) => l.kind === 'effect');
    expect(rain).toHaveLength(3);
    const added = buildReceipt({ commits: [{ before, ops: rain.map((l) => ({ op: 'layer' as const, pageId: 'pg_1', id: l.id, patch: l })) }], doc: s.session.doc });
    expect(added?.items.map((i) => i.label)).toEqual(['Added rain to 3 panels']);
    const withRain = s.session.doc;
    await remove(s, { pages: [1], effect: 'rain' });
    const removed = buildReceipt({ commits: [{ before: withRain, ops: rain.map((l) => ({ op: 'layer' as const, pageId: 'pg_1', id: l.id, patch: null })) }], doc: s.session.doc });
    expect(removed?.items.map((i) => i.label)).toEqual(['Removed rain from 3 panels']);
    // Mixed effects are counted.
    const mixedBefore = s.session.doc;
    await add(s, { pages: [1], effect: 'snow', panel: 1 });
    await add(s, { pages: [1], effect: 'hearts', panel: 2 });
    const mixed = s.session.doc.pages[0].layers!.filter((l) => l.kind === 'effect');
    const counted = buildReceipt({ commits: [{ before: mixedBefore, ops: mixed.map((l) => ({ op: 'layer' as const, pageId: 'pg_1', id: l.id, patch: l })) }], doc: s.session.doc });
    expect(counted?.items.map((i) => i.label)).toEqual(['Added 2 effects']);
  });

  it('says both when one turn swaps an effect for another', async () => {
    const s = setup();
    await add(s, { pages: [1], effect: 'rain', panel: 1 });
    const before = s.session.doc;
    const rain = before.pages[0].layers!.find((l) => l.kind === 'effect')!;
    await add(s, { pages: [1], effect: 'snow', panel: 1 });
    await remove(s, { pages: [1], effect: 'rain' });
    const snow = s.session.doc.pages[0].layers!.find((l) => l.kind === 'effect' && l.id !== rain.id)!;
    const ops = [
      { op: 'layer' as const, pageId: 'pg_1', id: snow.id, patch: snow },
      { op: 'layer' as const, pageId: 'pg_1', id: rain.id, patch: null }
    ];
    const receipt = buildReceipt({ commits: [{ before, ops }], doc: s.session.doc });
    // The receipt's own wording: the first change by name, the rest counted (before, the removal went unsaid).
    expect(receipt?.items.map((i) => i.label)).toEqual(['Added snow and 1 more change']);
  });
});

describe('the summary line', () => {
  it('names each effect by page and panel', async () => {
    const s = setup();
    expect(effectsSummaryLines(s.session.doc)).toEqual(['Effects: none yet']);
    await add(s, { pages: [1], effect: 'sparkles', panel: 1 });
    expect(effectsSummaryLines(s.session.doc)).toEqual(['Effects: p1 panel 1 Sparkles']);
  });
});
