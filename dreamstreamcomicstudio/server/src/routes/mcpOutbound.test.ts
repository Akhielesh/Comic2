// @vitest-environment node
//
// POST /api/connect/mcp bearer check: tokens are compared by SHA-256 digest in constant time, so
// any presented value (multibyte, longer or shorter than the token) is a plain 401, never an
// error. MCP_OUTBOUND_TOKEN may hold "old|new" while a token is rotated: either one is accepted.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { EventEmitter } from 'node:events';

// Read by config.ts at import, so it is set before anything loads it; restored after the file.
const env = vi.hoisted(() => {
  const before = process.env.MCP_OUTBOUND_TOKEN;
  const OLD = 'old-outbound-token-0123456789';
  const NEW = 'new-outbound-token-9876543210';
  process.env.MCP_OUTBOUND_TOKEN = `${OLD}|${NEW}`;
  return { before, OLD, NEW };
});
const { OLD, NEW } = env;

const express = (await import('express')).default;
const { mcpOutboundRouter, outboundTokenOk, outboundTokens } = await import('./mcp.js');

describe('outboundTokens', () => {
  it('reads one token, or "old|new" during a rotation, ignoring blank parts', () => {
    expect(outboundTokens('single-token')).toEqual(['single-token']);
    expect(outboundTokens(` ${OLD} | ${NEW} `)).toEqual([OLD, NEW]);
    expect(outboundTokens('|')).toEqual([]);
    expect(outboundTokens('')).toEqual([]);
  });
});

describe('outboundTokenOk', () => {
  const configured = `${OLD}|${NEW}`;

  it('accepts either token of a rotation, with or without the Bearer prefix', () => {
    expect(outboundTokenOk(`Bearer ${OLD}`, configured)).toBe(true);
    expect(outboundTokenOk(`bearer ${NEW}`, configured)).toBe(true);
    expect(outboundTokenOk(NEW, configured)).toBe(true);
    expect(outboundTokenOk(`Bearer ${NEW}`, NEW)).toBe(true);
  });

  it('refuses a wrong token of any length', () => {
    expect(outboundTokenOk('Bearer x', configured)).toBe(false);
    expect(outboundTokenOk(`Bearer ${OLD}0`, configured)).toBe(false);
    expect(outboundTokenOk(`Bearer ${OLD.slice(0, -1)}`, configured)).toBe(false);
    expect(outboundTokenOk(`Bearer ${'z'.repeat(4096)}`, configured)).toBe(false);
    expect(outboundTokenOk(`Bearer ${OLD}|${NEW}`, configured)).toBe(false);
  });

  it('refuses multibyte input without throwing, including one as long as the token in characters', () => {
    const sameCharLength = 'é'.repeat(OLD.length);
    expect(() => outboundTokenOk(`Bearer ${sameCharLength}`, configured)).not.toThrow();
    expect(outboundTokenOk(`Bearer ${sameCharLength}`, configured)).toBe(false);
    expect(outboundTokenOk('Bearer 🙂🙂🙂', configured)).toBe(false);
  });

  it('refuses a missing, blank or non-string header, and anything when no token is set', () => {
    expect(outboundTokenOk(undefined, configured)).toBe(false);
    expect(outboundTokenOk('', configured)).toBe(false);
    expect(outboundTokenOk('Bearer    ', configured)).toBe(false);
    expect(outboundTokenOk(['Bearer', OLD], configured)).toBe(false);
    expect(outboundTokenOk(`Bearer ${OLD}`, '')).toBe(false);
    expect(outboundTokenOk(`Bearer ${OLD}`, '|')).toBe(false);
  });
});

describe('POST /api/connect/mcp', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/connect', mcpOutboundRouter);
  let server: ReturnType<typeof app.listen>;
  let base = '';
  beforeAll(async () => {
    server = app.listen(0);
    await new Promise<void>((resolve) => (server as unknown as EventEmitter).once('listening', () => resolve()));
    const address = server.address();
    base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (env.before === undefined) delete process.env.MCP_OUTBOUND_TOKEN;
    else process.env.MCP_OUTBOUND_TOKEN = env.before;
  });

  const call = (authorization?: string) =>
    fetch(`${base}/api/connect/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(authorization !== undefined ? { authorization } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })
    });

  it('answers with either token of the rotation', async () => {
    for (const token of [OLD, NEW]) {
      const res = await call(`Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ jsonrpc: '2.0', id: 1, result: {} });
    }
  });

  it('gives the usual 401 for a missing, blank, wrong or multibyte token', async () => {
    const encoder = new TextEncoder();
    for (const authorization of [undefined, '', 'Bearer ', 'Bearer wrong', `Bearer ${OLD}x`]) {
      const res = await call(authorization);
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe('MCP_UNAUTHORIZED');
    }
    // A header with non-ASCII bytes (sent raw, as Latin-1) is refused the same way.
    const raw = String.fromCharCode(...encoder.encode(`Bearer ${'é'.repeat(OLD.length)}`));
    const res = await call(raw);
    expect(res.status).toBe(401);
  });
});
