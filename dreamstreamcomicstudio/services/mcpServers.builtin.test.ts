import { afterEach, describe, it, expect } from 'vitest';
import {
  BUILTIN_MCP_SERVERS,
  RECOMMENDED_MCP,
  addMcpServer,
  getMcpServersByIds,
  listAllMcpServers,
  listMcpServers,
  mcpHasKey,
  mcpPresetFor,
  updateMcpServer
} from './mcpServers';

describe('built-in MCP servers', () => {
  it('ships DeepWiki as a public, no-auth built-in', () => {
    const deepwiki = BUILTIN_MCP_SERVERS.find((s) => s.id === 'builtin:deepwiki');
    expect(deepwiki).toBeTruthy();
    expect(deepwiki?.url).toMatch(/deepwiki/);
    expect(deepwiki?.headers).toBeUndefined(); // no token
  });

  it('listAllMcpServers includes the built-ins', () => {
    expect(listAllMcpServers().some((s) => s.id === 'builtin:deepwiki')).toBe(true);
  });

  it('getMcpServersByIds resolves a built-in id (so it is sent in the request)', () => {
    const resolved = getMcpServersByIds(['builtin:deepwiki']);
    expect(resolved).toHaveLength(1);
    expect(resolved[0].name).toBe('DeepWiki');
  });
});

describe('servers that need the person’s own key', () => {
  afterEach(() => window.localStorage.clear());
  const browserUse = RECOMMENDED_MCP.find((p) => p.name === 'Browser Use')!;

  it('offers Browser Use at its own address, with its own header, as a key the person brings', () => {
    expect(browserUse).toMatchObject({
      url: 'https://api.browser-use.com/v3/mcp',
      authHeader: 'X-Browser-Use-API-Key',
      keyUrl: 'https://cloud.browser-use.com'
    });
    // Never a one-tap toggle: it needs a key and it spends that account's money.
    expect(BUILTIN_MCP_SERVERS.some((s) => /browser-use/.test(s.url))).toBe(false);
  });

  it('says beside it what it does, who pays, how long it takes, and to keep passwords out', () => {
    expect(browserUse.note).toMatch(/real browser on browser-use\.com/);
    expect(browserUse.note).toMatch(/your account there pays/);
    expect(browserUse.note).toMatch(/can take minutes/);
    expect(browserUse.note).toMatch(/act on websites/);
    expect(browserUse.note).toMatch(/Never put passwords in the chat/);
    // No price, and no em dash.
    expect(browserUse.note).not.toMatch(/[$€£]|\d|\u2014/);
  });

  it('knows a preset by its address, a trailing slash or a space more included', () => {
    expect(mcpPresetFor(' https://api.browser-use.com/v3/mcp/ ')).toBe(browserUse);
    expect(mcpPresetFor('https://api.browser-use.com.example.com/v3/mcp')).toBeUndefined();
    expect(mcpPresetFor('')).toBeUndefined();
  });

  it('sends the bare key in the preset’s header, also when "Bearer " was pasted with it', () => {
    const plain = addMcpServer({ name: 'Browser Use', url: browserUse.url, authorization: ' test-key ', authHeader: browserUse.authHeader });
    expect(plain.headers).toEqual({ 'X-Browser-Use-API-Key': 'test-key' });
    const pasted = addMcpServer({ name: 'Browser Use', url: browserUse.url, authorization: 'Bearer test-key', authHeader: browserUse.authHeader });
    expect(pasted.headers).toEqual({ 'X-Browser-Use-API-Key': 'test-key' });
    expect(getMcpServersByIds([plain.id])[0].headers).toEqual({ 'X-Browser-Use-API-Key': 'test-key' });
  });

  it('keeps every other server on Authorization, word for word, and without a key on no header', () => {
    expect(addMcpServer({ name: 'Mine', url: 'https://mcp.example.com/mcp', authorization: 'Bearer abc' }).headers).toEqual({ Authorization: 'Bearer abc' });
    const open = addMcpServer({ name: 'Open', url: 'https://open.example.com/mcp', authorization: '  ' });
    expect(open).not.toHaveProperty('headers');
    expect(mcpHasKey(open)).toBe(false);
  });

  it('a new key goes in the header the old one was in; an empty one removes it', () => {
    const custom = addMcpServer({ name: 'Browser Use', url: browserUse.url, authorization: 'one', authHeader: browserUse.authHeader });
    const usual = addMcpServer({ name: 'Mine', url: 'https://mcp.example.com/mcp', authorization: 'Bearer one' });
    updateMcpServer(custom.id, { authorization: 'two' });
    updateMcpServer(usual.id, { authorization: 'Bearer two' });
    const saved = () => Object.fromEntries(listMcpServers().map((s) => [s.name, s.headers]));
    expect(saved()).toEqual({ 'Browser Use': { 'X-Browser-Use-API-Key': 'two' }, Mine: { Authorization: 'Bearer two' } });
    expect(listMcpServers().every(mcpHasKey)).toBe(true);
    updateMcpServer(custom.id, { authorization: '' });
    expect(saved()['Browser Use']).toBeUndefined();
  });

  it('a server saved before there were presets is read as it was', () => {
    const old = { id: 'old', name: 'Old', url: 'https://mcp.example.com/mcp', headers: { Authorization: 'Bearer old' } };
    window.localStorage.setItem('dreamstream_mcp_servers', JSON.stringify([old]));
    expect(listMcpServers()).toEqual([old]);
    updateMcpServer('old', { name: 'Renamed' });
    expect(listMcpServers()).toEqual([{ ...old, name: 'Renamed' }]);
  });
});
