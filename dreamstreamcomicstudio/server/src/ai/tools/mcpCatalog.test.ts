import { describe, expect, it } from 'vitest';
import { MCP_CATALOG } from './mcpCatalog.js';

describe('the list of servers people can connect', () => {
  it('has only addresses our client can talk to: it does not hold an SSE stream open', () => {
    expect(MCP_CATALOG.length).toBeGreaterThan(8);
    for (const { url } of MCP_CATALOG) {
      expect(url).toMatch(/^https:\/\//);
      expect(new URL(url).pathname).not.toMatch(/\/sse\/?$/);
    }
  });
});
