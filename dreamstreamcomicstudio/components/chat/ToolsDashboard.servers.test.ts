import { describe, expect, it } from 'vitest';
import { MCP_CATALOG } from '../../server/src/ai/tools/mcpCatalog';
import { MCP_MARKETPLACE } from './ToolsDashboard';

describe('the servers people can connect on the Tools page', () => {
  it('are the ones the server lists, at the same addresses', () => {
    const pairs = (list: readonly { id: string; url: string }[]) => list.map((e) => `${e.id} ${e.url}`).sort();
    expect(pairs(MCP_MARKETPLACE)).toEqual(pairs(MCP_CATALOG));
  });
});
