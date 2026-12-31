import { describe, it, expect } from 'vitest';
import { KNOWN_TOOL_NAMES, PLATFORM_CHAT_TOOL_NAMES, resolveTools, toToolSpec } from './registry.js';
import { TOOL_CATALOG } from '../../../../toolCatalog.js';

// The catalogue (client/dashboard/routing) and the server registry (execution) must
// stay in lock-step: every tool the UI advertises has to be a real, resolvable tool,
// and the server must not expose tools the catalogue doesn't document.
describe('registry ↔ catalogue consistency', () => {
  const catalogNames = TOOL_CATALOG.filter((t) => t.kind !== 'mcp').map((t) => t.name);

  it('every documented (non-MCP) tool is a known server tool', () => {
    for (const name of catalogNames) {
      expect(KNOWN_TOOL_NAMES, `catalogue tool "${name}" missing from server registry`).toContain(name);
    }
  });

  it('every known server tool is documented in the catalogue', () => {
    for (const name of KNOWN_TOOL_NAMES) {
      expect(catalogNames, `server tool "${name}" missing from catalogue`).toContain(name);
    }
  });

  it('resolves every static/contextual tool to a callable spec', () => {
    // Exclude meta-tools built in the routes with provider creds / user keys, and the shared-platform drafts, which
    // resolve only with a request's enabled platformDocs answer (platformTools.test.ts covers them).
    const META = new Set<string>(['run_agent_swarm', 'generate_image', ...PLATFORM_CHAT_TOOL_NAMES]);
    expect(resolveTools([...PLATFORM_CHAT_TOOL_NAMES])).toEqual([]);
    // Paused: no caller gets it, whoever lists it.
    expect(resolveTools(['run_python'])).toEqual([]);
    META.add('run_python');
    const resolvable = KNOWN_TOOL_NAMES.filter((n) => !META.has(n));
    const tools = resolveTools(resolvable, { savesBoards: true });
    expect(tools.length).toBe(resolvable.length);
    for (const t of tools) {
      const spec = toToolSpec(t);
      expect(spec.type).toBe('function');
      expect(spec.function.name).toBe(t.name);
      expect(typeof t.execute).toBe('function');
      expect(spec.function.parameters).toBeTruthy();
    }
  });

  it('leaves out the board tool, and nothing else, for a page that does not save boards', () => {
    const everywhere = resolveTools([...KNOWN_TOOL_NAMES]).map((t) => t.name);
    const withBoards = resolveTools([...KNOWN_TOOL_NAMES], { savesBoards: true }).map((t) => t.name);
    expect(withBoards.filter((n) => !everywhere.includes(n))).toEqual(['pin_live_board']);
  });
});
