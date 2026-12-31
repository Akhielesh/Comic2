import { describe, expect, it } from 'vitest';
import { PAGE_MODULES } from '../../../../shared/pageModules.js';
import { buildRule, buildTools, WEBSITE_OUTPUT_TOKENS, websiteGuidance, websiteHoldTokens } from './websiteGuidance.js';

const table = new Set(['web_search', 'run_python', 'image_search', 'more_tools']);
const site = (tools = table) => websiteGuidance({ mode: 'new' }, 'a website for my bakery', tools);
const game = (tools = table) => websiteGuidance({ mode: 'new', app: true }, 'make a snake game', tools);

describe('what the model is told when it builds', () => {
  it('a page and a game both start from one idea, and name every module that can be imported', () => {
    for (const said of [site(), game()]) {
      expect(said).toContain('one signature moment');
      for (const m of PAGE_MODULES) expect(said).toContain(m.replace('three/addons/', ''));
      expect(said).toContain('alive there');
    }
  });

  it('sends it to the tools it has, and says what is found belongs in the page', () => {
    for (const said of [site(), game()]) {
      expect(said).toContain('goes INTO the page');
      expect(said).toContain('more_tools lists all the others');
      expect(said).toContain('image_search');
      expect(said).not.toContain('generate_image');
    }
    expect(site(new Set([...table, 'generate_image']))).toContain('draw them with generate_image, at most three');
  });

  it('says nothing of tools to a model that has none', () => {
    expect(site(new Set())).not.toMatch(/more_tools|image_search|TOOLS FIRST/);
    expect(game(new Set())).not.toMatch(/more_tools|image_search|TOOLS FIRST/);
  });

  it('keeps the rules that bold work must not break', () => {
    expect(site()).toContain('Never make up facts about a real person or business');
    for (const said of [site(), game()]) {
      expect(said).toContain('prefers-reduced-motion');
      expect(said).toContain('4.5:1');
      expect(said).toContain('Never guess an address');
      expect(said).toMatch(/no script from another site|No script or sound from another site/);
    }
  });

  it('a change may be open or named, and may use tools', () => {
    const said = websiteGuidance({ mode: 'edit', page: '<!doctype html><html></html>' }, 'surprise me', table);
    expect(said).toContain('bring one new idea');
    expect(said).toContain('<<<<<<< SEARCH');
    expect(said).toContain('Use tools when the change needs something real');
  });

  it('a request that sounds new may be about a part of the page there is', () => {
    const page = '<!doctype html><html></html>';
    for (const app of [true, undefined] as const) {
      expect(websiteGuidance({ mode: 'new', app, page }, 'make a login form', table)).toContain('already has a page of yours');
      expect(websiteGuidance({ mode: 'new', app }, 'make a login form', table)).not.toContain('already has a page of yours');
    }
  });

  it('every other turn knows where a page and slides belong, except where slides have a tool of their own', () => {
    expect(buildRule(new Set())).toContain('```html');
    expect(buildRule(new Set())).toContain('```slides');
    expect(buildRule(new Set(['deck_create']))).not.toContain('```slides');
  });

  it('a thing with sizes and parts goes to the 3D design tool, where it is on the table', () => {
    const edit = (tools: Set<string>) => websiteGuidance({ mode: 'edit', page: '<!doctype html><html></html>' }, 'design a drone in 3D', tools);
    for (const say of [buildRule, edit]) {
      expect(say(new Set(['build_3d_design']))).toContain('build it with build_3d_design');
      expect(say(new Set())).not.toContain('build_3d_design');
    }
  });

  it('stays small enough to ride on every step', () => {
    expect(Math.max(site().length, game().length)).toBeLessThan(13_000);
    expect(buildRule(new Set()).length).toBeLessThan(1_100);
  });

  it('holds what one full page costs', () => {
    expect(websiteHoldTokens({ mode: 'new' })).toBe(WEBSITE_OUTPUT_TOKENS);
    expect(websiteHoldTokens({ mode: 'edit', page: '' })).toBeLessThan(WEBSITE_OUTPUT_TOKENS);
  });
});

describe('the tools a new page starts with', () => {
  it('are the kit, then what the subject asks for, without cards', () => {
    expect(buildTools(['render_chart', 'get_weather', 'web_search', 'gmail_search', 'ask_user'], 14)).toEqual([
      'web_search', 'read_url', 'image_search', 'run_python', 'wiki_lookup', 'get_weather', 'gmail_search'
    ]);
  });

  it('never more than there is room for', () => {
    expect(buildTools(Array.from({ length: 30 }, (_, i) => `tool_${i}`), 14)).toHaveLength(14);
  });
});
