// @vitest-environment node
// build_3d_design as the chat loop sees it: one tool per request, built with the design the chat already shows
// (ctx.design3d). No model and no network: the arguments are data, and the tool answers with a card and a text.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DESIGN3D_ARTIFACT_TYPE, DESIGN3D_TOOL_NAME, normalizeScene, type Design3DData, type DesignScene } from '../../../../shared/design3d/index.js';
import { getToolMeta, ROUTABLE_TOOL_NAMES } from '../../../../toolCatalog.js';
import { design3DTool, makeDesign3DTool } from './design3d.js';
import { DESIGN3D_ENV, DESIGN3D_FLAG_DEFAULT, KNOWN_TOOL_NAMES, design3DStage, resolveTools, toToolSpec } from './registry.js';

// A stool written the way the chat model writes one: the seat, then one leg attached under it and repeated.
const SEAT = { id: 'seat', name: 'Seat', kind: 'cylinder', radius: 160, height: 30, material: 'plywood', note: 'Where you sit.' };
const LEG = {
  id: 'leg',
  name: 'Leg',
  kind: 'cylinder',
  radius: 15,
  height: 420,
  material: 'wood',
  attach: { to: 'seat', face: 'bottom', offset: [110, 0, 0] },
  repeat: { type: 'radial', count: 3 },
  note: 'Holds the seat up.'
};
const STOOL = { title: 'Three-leg stool', summary: 'A round plywood seat on three turned legs.', parts: [SEAT, LEG] };

/** The stool as a chat already shows it, at version 4 (what routes/chat.ts puts on the tool context). */
const shown = (): DesignScene => normalizeScene({ ...STOOL, units: 'mm', version: 4 }) as DesignScene;

const cardOf = (out: Awaited<ReturnType<typeof design3DTool.execute>>): Design3DData => {
  expect(out.artifacts).toHaveLength(1);
  expect(out.artifacts![0].type).toBe(DESIGN3D_ARTIFACT_TYPE);
  return out.artifacts![0].data as Design3DData;
};

afterEach(() => vi.unstubAllEnvs());

describe('build_3d_design: a first design', () => {
  it('returns one design_3d card at version 1 and a result that names the size and the mass', async () => {
    const out = await makeDesign3DTool().execute(STOOL);
    const card = cardOf(out);
    expect(card.version).toBe(1);
    expect(card.title).toBe('Three-leg stool');
    expect(card.parts.map((p) => p.id)).toEqual(['seat', 'leg']);
    // Nothing is marked as changed on a first version: everything is new.
    expect(card.changed).toBeUndefined();
    // The seat is 320 mm across and the stool is 450 mm tall; the model reads both, and a mass with a unit.
    expect(out.content).toMatch(/size[^\n]*320[^\n]*450/i);
    expect(out.content).toMatch(/mass[^\n]*\d\s?k?g\b/i);
  });

  it('an empty call returns no card, and says what to send', async () => {
    const tool = makeDesign3DTool();
    for (const args of [{}, { parts: [] }, { title: 'Nothing yet' }]) {
      const out = await tool.execute(args);
      expect(out.artifacts).toBeUndefined();
      expect(out.content).toMatch(/parts/);
    }
    // The chat loop passes {} when the model sent no arguments at all; an absent object must not throw either.
    const none = await tool.execute(undefined as unknown as Record<string, unknown>);
    expect(none.artifacts).toBeUndefined();
  });
});

describe('build_3d_design: changing the design in the chat', () => {
  it('describes the current design to the model, so it can change a part by id', () => {
    const tool = makeDesign3DTool({ design3d: shown() });
    expect(tool.description).toContain('Three-leg stool');
    expect(tool.description).toContain('version 4');
    expect(tool.description).toContain('"id":"leg"');
    // With no design in the chat the description is the guide alone.
    expect(makeDesign3DTool().description).not.toContain('Three-leg stool');
    expect(tool.description.startsWith(makeDesign3DTool().description)).toBe(true);
  });

  it('one changed part gives version base + 1 with that part marked, and the rest kept', async () => {
    const tool = makeDesign3DTool({ design3d: shown() });
    const card = cardOf(await tool.execute({ parts: [{ ...LEG, height: 600 }] }));
    expect(card.version).toBe(5);
    expect(card.changed).toEqual(['leg']);
    expect(card.title).toBe('Three-leg stool');
    expect(card.parts.map((p) => p.id)).toEqual(['seat', 'leg']);
    expect(card.parts.find((p) => p.id === 'leg')?.height).toBe(600);
    expect(card.parts.find((p) => p.id === 'seat')?.radius).toBe(160);
  });

  it('two calls in one answer are still one new version, marked with everything the answer changed', async () => {
    const tool = makeDesign3DTool({ design3d: shown() });
    const first = cardOf(await tool.execute({ parts: [{ ...LEG, height: 600 }] }));
    expect(first.version).toBe(5);
    const cushion = { id: 'cushion', name: 'Cushion', kind: 'cylinder', radius: 150, height: 20, material: 'foam', attach: { to: 'seat', face: 'top' } };
    const second = cardOf(await tool.execute({ parts: [cushion] }));
    expect(second.version).toBe(5);
    expect([...(second.changed ?? [])].sort()).toEqual(['cushion', 'leg']);
    // The second call built on the first: the longer leg is still there.
    expect(second.parts.map((p) => p.id)).toEqual(['seat', 'leg', 'cushion']);
    expect(second.parts.find((p) => p.id === 'leg')?.height).toBe(600);
  });

  it('never changes the design it was given: the next request starts from what the page sends', async () => {
    const base = shown();
    const before = JSON.stringify(base);
    await makeDesign3DTool({ design3d: base }).execute({ parts: [{ ...LEG, height: 600 }], remove: ['seat'] });
    expect(JSON.stringify(base)).toBe(before);
  });
});

describe('build_3d_design in the registry and the catalogue', () => {
  it('is a known, routable, documented tool with a callable spec', () => {
    expect(KNOWN_TOOL_NAMES).toContain(DESIGN3D_TOOL_NAME);
    expect(ROUTABLE_TOOL_NAMES).toContain(DESIGN3D_TOOL_NAME);
    expect(getToolMeta(DESIGN3D_TOOL_NAME)).toMatchObject({ label: '3D design', category: 'dataviz', kind: 'builtin', auth: 'none' });
    const [tool] = resolveTools([DESIGN3D_TOOL_NAME]);
    expect(toToolSpec(tool).function).toMatchObject({ name: DESIGN3D_TOOL_NAME, parameters: { type: 'object' } });
  });

  it('is built per request: the design on the context reaches it, and no two requests share an answer', async () => {
    const [a] = resolveTools([DESIGN3D_TOOL_NAME], { design3d: shown() });
    const [b] = resolveTools([DESIGN3D_TOOL_NAME], { design3d: shown() });
    expect(a).not.toBe(b);
    expect(a).not.toBe(design3DTool);
    expect(a.description).toContain('Three-leg stool');
    expect(cardOf(await a.execute({ parts: [{ ...LEG, height: 600 }] })).changed).toEqual(['leg']);
    // The other request never saw that call: its own change is the only one marked.
    const other = cardOf(await b.execute({ parts: [{ ...SEAT, radius: 180 }] }));
    expect(other.version).toBe(5);
    expect(other.changed).toEqual(['seat']);
    expect(other.parts.find((p) => p.id === 'leg')?.height).toBe(420);
    // A request with no design starts from nothing, whatever an earlier request built.
    await resolveTools([DESIGN3D_TOOL_NAME])[0].execute(STOOL);
    const fresh = resolveTools([DESIGN3D_TOOL_NAME])[0];
    expect(fresh.description).not.toContain('Three-leg stool');
    expect((await fresh.execute({})).artifacts).toBeUndefined();
  });
});

describe('the CHAT_3D_DESIGN switch (off | admins | all)', () => {
  it('reads the stage with the house parser; unset means everyone', () => {
    expect(DESIGN3D_ENV).toBe('CHAT_3D_DESIGN');
    expect(DESIGN3D_FLAG_DEFAULT).toBe('all');
    expect(design3DStage({})).toBe('all');
    expect(design3DStage({ CHAT_3D_DESIGN: ' Off ' })).toBe('off');
    expect(design3DStage({ CHAT_3D_DESIGN: 'admins' })).toBe('admins');
    expect(design3DStage({ CHAT_3D_DESIGN: 'everyone' })).toBe('all');
    // A bare switch is admins only, as for every staged flag; an unreadable value keeps the default.
    expect(design3DStage({ CHAT_3D_DESIGN: 'true' })).toBe('admins');
    expect(design3DStage({ CHAT_3D_DESIGN: 'maybe' })).toBe('all');
  });

  it('off: no path builds the tool; admins and all: it is built (the chat route decides who is offered it)', () => {
    vi.stubEnv('CHAT_3D_DESIGN', 'off');
    expect(resolveTools([DESIGN3D_TOOL_NAME], { design3d: shown() })).toEqual([]);
    expect(resolveTools(['web_search', DESIGN3D_TOOL_NAME]).map((t) => t.name)).toEqual(['web_search']);
    for (const stage of ['admins', 'all']) {
      vi.stubEnv('CHAT_3D_DESIGN', stage);
      expect(resolveTools([DESIGN3D_TOOL_NAME]).map((t) => t.name)).toEqual([DESIGN3D_TOOL_NAME]);
    }
  });

  it('is admins first in production vars, and its one matrix row names the stages and the way back', () => {
    const read = (file: string) => readFileSync(fileURLToPath(new URL(`../../../../${file}`, import.meta.url)), 'utf8');
    // The backend vars of api-proxy/wrangler.jsonc: its comments are whole lines.
    const vars = (
      JSON.parse(
        read('api-proxy/wrangler.jsonc')
          .split('\n')
          .filter((line) => !/^\s*\/\//.test(line))
          .join('\n')
          .replace(/,(\s*[}\]])/g, '$1')
      ) as { vars: Record<string, string> }
    ).vars;
    expect(vars.CHAT_3D_DESIGN).toBe('admins');
    expect(design3DStage(vars)).toBe('admins');
    const rows = read('docs/infrastructure/ENV_MATRIX.md')
      .split('\n')
      .filter((l) => l.startsWith('| `CHAT_3D_DESIGN` |'));
    expect(rows).toHaveLength(1);
    for (const stage of ['`off`', '`admins`', '`all`']) expect(rows[0]).toContain(stage);
    expect(rows[0]).toContain('**Production: `admins`**');
    expect(rows[0]).toContain('Kill switch');
    expect(rows[0]).toContain('no model call');
  });
});
