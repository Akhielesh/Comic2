// The lists that name every widget (the demos, the studio, the plain words, the board's catalog) against the one list of
// types the chat can draw, and the board tiles made from a sample against what their tool takes.
import React from 'react';
import { describe, expect, it } from 'vitest';
import { REFRESHABLE_TOOLS } from '../../../apiTypes';
import { ALL_TOOL_NAMES } from '../../../toolCatalog';
import { readCar } from '../../../shared/cars/names';
import { readAsks } from '../../../server/src/ai/tools/medicineLeaflet';
import { readThing } from '../../../server/src/ai/tools/recalls';
import { resolveTools } from '../../../server/src/ai/tools/registry';
import { ARTIFACT_TYPES } from '../artifacts/ChatArtifacts';
import { GALLERY_DEMOS } from '../ComponentGallery';
import { WIDGET_BY_TOOL, WIDGET_CATALOG } from '../widgetCatalog';
import { ARTIFACT_TOOLS, EXAMPLE_PROMPT, MODEL_AUTHORED } from '../widgetStudioMeta';
import { boardTileFor, boardWidgetFor, START, startValues } from './boardTile';
import { buildWallItems } from './wallItems';
import { DEVELOPER_ONLY, WIDGET_COPY } from './widgetCopy';

const types: readonly string[] = ARTIFACT_TYPES;

describe('every widget is in every list', () => {
  it('has a demo, a studio entry and, unless only a developer sees it, an example and plain words', () => {
    const shown = new Set(GALLERY_DEMOS.map((d) => d.type));
    expect(types.filter((t) => !shown.has(t as never)), 'a demo').toEqual([]);
    expect(types.filter((t) => !ARTIFACT_TOOLS[t] && !MODEL_AUTHORED.has(t)), 'a studio entry').toEqual([]);
    expect(types.filter((t) => !EXAMPLE_PROMPT[t] && !DEVELOPER_ONLY.has(t)), 'an example to ask for').toEqual([]);
    expect(types.filter((t) => !(WIDGET_COPY[t]?.label && WIDGET_COPY[t]?.line) && !DEVELOPER_ONLY.has(t)), 'a name and a line').toEqual([]);
  });

  it('names nothing that is not there', () => {
    expect([...GALLERY_DEMOS.map((d) => d.type), ...Object.keys(ARTIFACT_TOOLS), ...MODEL_AUTHORED, ...Object.keys(EXAMPLE_PROMPT), ...DEVELOPER_ONLY].filter((t) => t && !types.includes(t))).toEqual([]);
    expect([...new Set(Object.values(ARTIFACT_TOOLS).flat())].filter((t) => !ALL_TOOL_NAMES.includes(t))).toEqual([]);
  });

  it('shows no sample twice', () => {
    const titles = GALLERY_DEMOS.map((d) => d.title);
    expect(titles.filter((t, i) => titles.indexOf(t) !== i)).toEqual([]);
    // The same card with the same data at the same size is the same sample, whatever it is called.
    const parts = new Map<unknown, number>();
    const nameOf = (part: unknown): number => parts.get(part) ?? parts.set(part, parts.size).size;
    const drawn = (node: React.ReactNode): string =>
      React.isValidElement<Record<string, unknown>>(node)
        ? `${nameOf(node.type)}${JSON.stringify(node.props, (_key, value) => (React.isValidElement(value) ? drawn(value) : typeof value === 'function' ? `f${nameOf(value)}` : value))}`
        : String(node);
    const seen = new Map<string, string>();
    const twice: string[] = [];
    for (const d of GALLERY_DEMOS) {
      const key = drawn(d.node);
      if (seen.has(key)) twice.push(`${seen.get(key)} = ${d.title}`);
      seen.set(key, d.title);
    }
    expect(twice).toEqual([]);
  });
});

// ---------------------------------------------------------------- the tiles ---

type Schema = { type?: string; enum?: unknown[]; items?: Schema; properties?: Record<string, Schema>; required?: string[] };

/** What does not fit the arguments a tool declares. */
const misfits = (schema: Schema | undefined, value: unknown, at: string): string[] => {
  if (!schema) return [`${at} is no argument of it`];
  const is = Array.isArray(value) ? 'array' : typeof value;
  const wants = schema.type === 'integer' ? 'number' : schema.type;
  if (wants && wants !== is) return [`${at} is ${is}, not ${wants}`];
  if (schema.enum && !schema.enum.includes(value)) return [`${at} is ${String(value)}, not one of its choices`];
  if (Array.isArray(value)) return value.flatMap((v, i) => misfits(schema.items ?? {}, v, `${at}[${i}]`));
  if (is !== 'object' || !schema.properties) return [];
  const given = value as Record<string, unknown>;
  return [...Object.entries(given).flatMap(([k, v]) => misfits(schema.properties![k], v, `${at}.${k}`)), ...(schema.required ?? []).filter((k) => given[k] === undefined).map((k) => `${at}.${k} is missing`)];
};

/** Three tools also take what a person types into a tile, beside the shape they ask the chat for. Their own reader says so. */
const TYPED: Record<string, { args: readonly string[]; reads: (args: Record<string, unknown>) => boolean }> = {
  check_recalls: { args: ['brand', 'product', 'model'], reads: (a) => a.mine === true || !!readThing(a) },
  compare_cars: { args: ['cars'], reads: (a) => (a.cars as unknown[]).every((c) => !!readCar(c)?.make) },
  read_medicine_label: { args: ['medicines'], reads: (a) => a.mine === true || (readAsks(a.medicines).asks.length > 0 && readAsks(a.medicines).refused === 0) }
};

const tools = new Map(resolveTools([...REFRESHABLE_TOOLS]).map((t) => [t.name, t]));
const wrong = (tool: string, args: Record<string, unknown>): string[] => {
  const known = tools.get(tool);
  if (!known) return [];
  const typed = TYPED[tool];
  const strict = Object.fromEntries(Object.entries(args).filter(([k]) => !typed?.args.includes(k)));
  return [...misfits(known.parameters as Schema, strict, tool), ...(typed && !typed.reads(args) ? [`${tool} does not read ${JSON.stringify(args)}`] : [])];
};

describe('a sample turned into a board tile', () => {
  const items = buildWallItems(GALLERY_DEMOS);

  it('starts only from questions its form asks', () => {
    for (const [type, start] of Object.entries(START)) {
      const def = boardWidgetFor(type)!;
      expect(def, type).toBeTruthy();
      expect(Object.keys(start).filter((k) => !def.fields.some((f) => f.key === k)), type).toEqual([]);
    }
  });

  it('gives its tool the arguments it takes, by name and by type', () => {
    const asked: string[] = [];
    for (const i of items) {
      const def = boardWidgetFor(i.type);
      const tile = def && boardTileFor(def, startValues(i, def));
      if (!tile || !tools.has(tile.tool)) continue;
      asked.push(tile.tool);
      expect(wrong(tile.tool, tile.args), i.label).toEqual([]);
    }
    expect(new Set(asked).size).toBeGreaterThan(20);
  });

  it('and so does every ready-made tile of the catalog', () => {
    for (const def of WIDGET_CATALOG) for (const p of def.presets ?? []) expect(wrong(def.tool, p.args), `${def.label}: ${p.label}`).toEqual([]);
  });

  it('is the game that the sample shows', () => {
    const games = GALLERY_DEMOS.filter((d) => d.type === 'game' && !d.state);
    expect(games.length).toBeGreaterThan(3);
    for (const d of games) {
      const def = boardWidgetFor('game')!;
      const shown = (d.node as React.ReactElement<{ data: { game: string } }>).props.data.game;
      expect(boardTileFor(def, startValues({ type: 'game', label: d.label! }, def)), d.title).toMatchObject({ args: { game: shown }, label: d.label });
    }
  });

  it('reads a figure as a figure, and never names a tile after it', () => {
    const deals = WIDGET_BY_TOOL.find_game_deals;
    expect(boardTileFor(deals, { max_price: '$15' })).toMatchObject({ args: { max_price: 15 }, label: deals.label });
    expect(boardTileFor(deals, { games: 'Hades', max_price: 'cheap' })).toMatchObject({ args: { games: ['Hades'] }, label: 'Hades' });
    expect(boardTileFor(WIDGET_BY_TOOL.compare_cars, { cars: '2021 Honda CR-V', miles_per_year: '15,000' })).toMatchObject({ args: { cars: ['2021 Honda CR-V'], miles_per_year: 15_000 }, label: '2021 Honda CR-V' });
  });
});
