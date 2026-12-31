import { describe, expect, it } from 'vitest';
import { ROUTABLE_TOOL_NAMES } from '../../../../toolCatalog.js';
import { makeMoreTools, MORE_TOOLS_NAME, toolsFor } from './moreTools.js';
import { resolveTools, toToolSpec } from './registry.js';
import type { ChatTool } from './types.js';

const rest = resolveTools(ROUTABLE_TOOL_NAMES, { savesBoards: true });
const table = () => {
  const seated: ChatTool[] = [];
  return { seated, tool: makeMoreTools(rest, (tools) => void seated.push(...tools)) };
};
const mcp = (name: string, description: string): ChatTool => ({ name, description, parameters: { type: 'object', properties: {} }, execute: async () => ({ content: '' }) });

describe('more_tools', () => {
  it('names every tool that is not on the table, in less room than three of their descriptions take', () => {
    const { tool } = table();
    for (const t of rest) expect(tool.description).toContain(t.name);
    expect(JSON.stringify(toToolSpec(tool)).length).toBeLessThan(4_000);
  });

  it('puts the tools asked for by name on the table and says what each is for', async () => {
    const { tool, seated } = table();
    const out = await tool.execute({ names: ['country_info', 'space_launches'] });
    expect(seated.map((t) => t.name).sort()).toEqual(['country_info', 'space_launches']);
    expect(out.content).toMatch(/country_info: \S/);
  });

  it.each([
    ['the weather in Lisbon this week', 'get_weather'],
    ['photos of real lighthouses', 'image_search'],
    ['a cocktail recipe', 'find_cocktail'],
    ['earthquakes of the last day', 'earthquakes']
  ])('finds a tool by need: %s', async (need, name) => {
    const { tool, seated } = table();
    await tool.execute({ need });
    expect(seated.map((t) => t.name)).toContain(name);
    expect(seated.length).toBeLessThanOrEqual(6);
  });

  it('takes a name it does not know as a need', async () => {
    const { tool, seated } = table();
    await tool.execute({ names: ['weather_forecast'] });
    expect(seated.map((t) => t.name)).toContain('get_weather');
  });

  it.each([
    [{ names: 'country_info' }, ['country_info']],
    [{ names: 'country_info, space_launches' }, ['country_info', 'space_launches']],
    [{ names: [{ name: 'country_info' }] }, ['country_info']],
    [{ name: 'country_info' }, ['country_info']],
    [{ tools: ['country_info', 'space_launches'] }, ['country_info', 'space_launches']],
    [{ names: [], name: 'country_info' }, ['country_info']]
  ] as [Record<string, unknown>, string[]][])('reads names however they come: %j', async (args, names) => {
    const { tool, seated } = table();
    expect((await tool.execute(args)).content).toContain('On the table from your next step');
    expect(seated.map((t) => t.name).sort()).toEqual(names);
  });

  it('says that a tool on the table can be called now, and brings nothing in its place', async () => {
    const onTable = new Set(['web_search', MORE_TOOLS_NAME]);
    const seated: ChatTool[] = [];
    const tool = makeMoreTools(rest.filter((t) => t.name !== 'web_search'), (tools) => tools.forEach((t) => (seated.push(t), onTable.add(t.name))), { onTable });
    expect((await tool.execute({ names: ['web_search'] })).content).toBe('On the table already, call it now: web_search.');
    expect(seated).toEqual([]);
    expect((await tool.execute({ names: 'web_search, web_search' })).content).toBe('On the table already, call it now: web_search.');
    const both = (await tool.execute({ names: ['web_search', 'country_info'] })).content;
    expect(both).toContain('call it now: web_search.');
    expect(both).toMatch(/next step:\n- country_info: \S/);
    expect(seated.map((t) => t.name)).toEqual(['country_info']);
    // It was brought a moment ago, so it is there now.
    expect((await tool.execute({ names: ['country_info'] })).content).toBe('On the table already, call it now: country_info.');
  });

  it('says so when nothing fits, and seats nothing', async () => {
    const { tool, seated } = table();
    expect((await tool.execute({ need: 'zzzz qqqq' })).content).toMatch(/No tool here does that/);
    expect(seated).toEqual([]);
  });

  it("finds the tools of a person's own server by their words, however many there are", async () => {
    const many = Array.from({ length: 400 }, (_, i) => mcp(`mcp_shop_action_${i}`, 'Something else.'));
    const orders = mcp('mcp_shop_list_orders', 'List the orders of the shop.');
    const tool = makeMoreTools([...many, orders], () => undefined);
    expect(tool.description.length).toBeLessThan(5_000);
    expect(tool.description).toMatch(/and \d+ more, found by need/);
    expect(toolsFor('orders from my shop', [...many, orders])[0].name).toBe('mcp_shop_list_orders');
  });

  it('writes out the parameters for a model that is told its tools in words', async () => {
    const tool = makeMoreTools(rest, () => undefined, { withParameters: true });
    expect((await tool.execute({ names: ['get_weather'] })).content).toContain('"location"');
  });

  it('and the whole guide of each, as far as there is room', async () => {
    const guide = (name: string, chars: number) => mcp(name, `Builds things for a garden. ${'How to do it well. '.repeat(chars / 19)}The last rule of ${name}.`);
    const tool = makeMoreTools([guide('short', 9_000), guide('second', 9_000), guide('third', 9_000)], () => undefined, { withParameters: true });
    const { content } = await tool.execute({ names: ['short', 'second', 'third'] });
    expect(content).toContain('The last rule of second.');
    expect(content).toContain('- third: Builds things for a garden.\n  parameters:');
    expect(content.length).toBeLessThan(24_000);
  });

  it('a long guide does not make a tool fit every need', () => {
    expect(rest.map((t) => t.name)).toContain('build_3d_design');
    for (const need of ['draw a picture', 'compute statistics from a list of numbers']) expect(toolsFor(need, rest).map((t) => t.name), need).not.toContain('build_3d_design');
    expect(toolsFor('a 3D model of a drone', rest)[0].name).toBe('build_3d_design');
  });
});
