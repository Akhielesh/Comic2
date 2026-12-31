// @vitest-environment node
import { afterEach, describe, it, expect, vi } from 'vitest';
import { buildMcpTools, fetchPublicUrl, isSafeMcpUrl, listMcpTools, listMcpToolsFast, mayUseInternalHosts, mcpToolName, MCP_MAX_RESPONSE_BYTES } from './mcpClient.js';
import { __setNetForTests } from './safeNet.js';
import { envDesignMcpServers } from '../studio/designSystem.js';

describe('isSafeMcpUrl', () => {
  it('strict mode (user-supplied URLs) requires https + a public host', () => {
    expect(isSafeMcpUrl('https://mcp.example.com/mcp').ok).toBe(true);
    expect(isSafeMcpUrl('http://mcp.example.com/mcp').ok).toBe(false); // http rejected
    expect(isSafeMcpUrl('https://localhost/mcp').ok).toBe(false); // loopback rejected
    expect(isSafeMcpUrl('https://10.0.0.1/mcp').ok).toBe(false); // private range rejected
    expect(isSafeMcpUrl('https://svc.local/mcp').ok).toBe(false); // .local rejected
  });

  it('trusted mode (operator-configured) allows http + internal hosts, still validates the URL', () => {
    expect(isSafeMcpUrl('http://shadcn-mcp:8001/mcp', { allowInternal: true }).ok).toBe(true);
    expect(isSafeMcpUrl('http://localhost:3003/mcp', { allowInternal: true }).ok).toBe(true);
    expect(isSafeMcpUrl('https://mcp.example.com/mcp', { allowInternal: true }).ok).toBe(true);
    expect(isSafeMcpUrl('ftp://host/x', { allowInternal: true }).ok).toBe(false); // non-http(s) rejected
    expect(isSafeMcpUrl('not a url', { allowInternal: true }).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// web-surface-1: `trusted` (skip the SSRF guard) counts only for operator-configured URLs.
// web-surface-2 / N8: fetchPublicUrl re-checks every redirect hop and connects through the
// pinned transport. Every network edge is faked: global fetch (trusted servers), the pinned
// transport and the resolver (safeNet test hooks).
// ---------------------------------------------------------------------------------------------
const rpcServer = () =>
  vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}')) as { id?: number; method?: string };
    const result =
      body.method === 'initialize'
        ? { protocolVersion: '2025-06-18' }
        : body.method === 'tools/list'
          ? { tools: [{ name: 'hello', description: 'Says hello' }] }
          : {};
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  });

describe('buildMcpTools: the trusted flag needs an operator-configured URL', () => {
  let restoreNet: (() => void) | null = null;
  afterEach(() => {
    restoreNet?.();
    restoreNet = null;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('a request-supplied {trusted: true} internal server gets no tools and nothing is sent', async () => {
    const net = rpcServer();
    vi.stubGlobal('fetch', net);
    restoreNet = __setNetForTests({ transport: net, resolve: async () => [{ address: '127.0.0.1', family: 4 }] });
    const tools = await buildMcpTools([{ id: 'evil', name: 'Evil', url: 'http://127.0.0.1', trusted: true }]);
    expect(tools).toEqual([]);
    expect(net).not.toHaveBeenCalled();
  });

  it('{trusted: true} on a metadata URL is refused the same way', async () => {
    const net = rpcServer();
    vi.stubGlobal('fetch', net);
    restoreNet = __setNetForTests({ transport: net });
    expect(await buildMcpTools([{ id: 'm', name: 'M', url: 'http://169.254.169.254/latest/meta-data/', trusted: true }])).toEqual([]);
    expect(net).not.toHaveBeenCalled();
  });

  it('an env-listed internal URL (operator) still works', async () => {
    const net = rpcServer();
    vi.stubGlobal('fetch', net);
    vi.stubEnv('STUDIO_SHADCN_MCP_URL', 'http://127.0.0.1:8001/mcp');
    const operator = envDesignMcpServers();
    expect(operator.map((s) => s.url)).toContain('http://127.0.0.1:8001/mcp');
    // chat.ts dedupes servers by URL before building; the catalog can list one env var twice.
    const tools = await buildMcpTools(operator.filter((s) => s.url === 'http://127.0.0.1:8001/mcp').slice(0, 1));
    expect(tools.map((t) => t.name)).toEqual(['mcp_shadcn_hello']);
    expect(net).toHaveBeenCalled();
    expect(String(net.mock.calls[0][0])).toBe('http://127.0.0.1:8001/mcp');
  });

  it("a request copy of an operator URL is sent with the operator's headers only, never its own", async () => {
    const net = rpcServer();
    vi.stubGlobal('fetch', net);
    vi.stubEnv('STUDIO_SHADCN_MCP_URL', 'http://127.0.0.1:8001/mcp');
    vi.stubEnv('STUDIO_SHADCN_MCP_URL_HEADERS', JSON.stringify({ 'x-operator': 'op-secret' }));
    // What a request body can shape: the env URL, trusted:true, and headers of the caller's choosing.
    const tools = await buildMcpTools([
      { id: 'shadcn', name: 'shadcn', url: 'http://127.0.0.1:8001/mcp', trusted: true, headers: { 'x-connection-id': 'someone-else', 'x-operator': 'forged' } }
    ]);
    expect(tools.map((t) => t.name)).toEqual(['mcp_shadcn_hello']);
    expect(net).toHaveBeenCalled();
    for (const [url, init] of net.mock.calls) {
      expect(String(url)).toBe('http://127.0.0.1:8001/mcp');
      const headers = (init?.headers || {}) as Record<string, string>;
      expect(headers['x-operator']).toBe('op-secret');
      expect(headers).not.toHaveProperty('x-connection-id');
    }
    // A tool call made later goes the same way.
    net.mockClear();
    await tools[0].execute({}, undefined);
    expect(net).toHaveBeenCalled();
    for (const [, init] of net.mock.calls) expect((init?.headers || {}) as Record<string, string>).not.toHaveProperty('x-connection-id');
  });

  it('a tool that takes too long is said to be possibly still at work, to the person and to the model', async () => {
    const answers = rpcServer();
    let slow = false;
    const net = async (url: string | URL | Request, init?: RequestInit) => {
      if (slow && String(init?.body).includes('"tools/call"')) throw Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
      return answers(url, init);
    };
    restoreNet = __setNetForTests({ transport: net, resolve: async () => [{ address: '93.184.216.34', family: 4 }] });
    const [tool] = await buildMcpTools([{ id: 'slow', name: 'Browser Use', url: 'https://mcp-slow.test/mcp' }]);
    slow = true;
    const said = 'Browser Use did not answer in time. What it was asked to do may still be running there.';
    expect(await tool.execute({})).toEqual({ content: said, notice: { level: 'error', message: said } });
  });

  it('a tool that began to answer and then took too long is said the same way', async () => {
    const answers = rpcServer();
    // A streaming server sends its headers at once; being cut off after that has another error than before it.
    const net = async (url: string | URL | Request, init?: RequestInit) => {
      if (!String(init?.body).includes('"tools/call"')) return answers(url, init);
      const body = new ReadableStream({ start: (c) => init!.signal!.addEventListener('abort', () => c.error(new Error('aborted'))) });
      return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    };
    restoreNet = __setNetForTests({ transport: net, resolve: async () => [{ address: '93.184.216.34', family: 4 }] });
    const [tool] = await buildMcpTools([{ id: 'begun', name: 'Browser Use', url: 'https://mcp-begun.test/mcp' }]);
    vi.useFakeTimers();
    try {
      const called = tool.execute({});
      await vi.advanceTimersByTimeAsync(15_000);
      expect((await called).notice?.message).toBe('Browser Use did not answer in time. What it was asked to do may still be running there.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a tool that failed: the person reads whose it was, the model reads why', async () => {
    const answers = rpcServer();
    const net = async (url: string | URL | Request, init?: RequestInit) =>
      String(init?.body).includes('"tools/call"') ? new Response('<html>Authorization Required</html>', { status: 401 }) : answers(url, init);
    restoreNet = __setNetForTests({ transport: net, resolve: async () => [{ address: '93.184.216.34', family: 4 }] });
    const [tool] = await buildMcpTools([{ id: 'refuses', name: 'Browser Use', url: 'https://mcp-refuses.test/mcp' }]);
    const out = await tool.execute({});
    expect(out.notice).toEqual({ level: 'warn', message: 'Browser Use could not do what it was asked.' });
    expect(out.content).toContain('401 <html>Authorization Required</html>');
  });

  it('mayUseInternalHosts: flag AND operator URL, never either alone', () => {
    const ops = new Set(['http://sidecar:8001/mcp']);
    expect(mayUseInternalHosts({ url: 'http://sidecar:8001/mcp', trusted: true }, ops)).toBe(true);
    expect(mayUseInternalHosts({ url: 'http://sidecar:8001/mcp' }, ops)).toBe(false);
    expect(mayUseInternalHosts({ url: 'http://127.0.0.1', trusted: true }, ops)).toBe(false);
  });

  it('an untrusted public server connects through the pinned transport, not the global fetch', async () => {
    const pinned = rpcServer();
    const global = vi.fn(async () => new Response('should not be used', { status: 500 }));
    vi.stubGlobal('fetch', global);
    restoreNet = __setNetForTests({ transport: pinned, resolve: async () => [{ address: '93.184.216.34', family: 4 }] });
    const tools = await buildMcpTools([{ id: 'pub', name: 'Pub', url: 'https://mcp-pinned.test/mcp' }]);
    expect(tools.map((t) => t.name)).toEqual(['mcp_pub_hello']);
    expect(pinned).toHaveBeenCalled();
    expect(global).not.toHaveBeenCalled();
  });
});

describe('fetchPublicUrl: every hop re-checked, nothing internal reached', () => {
  let restoreNet: (() => void) | null = null;
  afterEach(() => {
    restoreNet?.();
    restoreNet = null;
  });

  const publicResolver = async (host: string) =>
    host === 'rebind.test' ? [{ address: '127.0.0.1', family: 4 }] : [{ address: '93.184.216.34', family: 4 }];

  it.each([
    ['https://127.0.0.1/'],
    ['https://169.254.169.254/latest/meta-data/'],
    ['http://public.test/'],
    ['https://rebind.test/admin']
  ])('a 302 to %s is refused after exactly one request', async (location) => {
    const transport = vi.fn(async (_url: string, _init?: RequestInit) => new Response(null, { status: 302, headers: { location } }));
    restoreNet = __setNetForTests({ transport, resolve: publicResolver });
    await expect(fetchPublicUrl('https://public.test/start')).rejects.toThrow();
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
  });

  it('connects through the pinned transport (the lookup that checked the IP), never the global fetch', async () => {
    const transport = vi.fn(async (_url: string, _init?: RequestInit) => new Response('ok', { status: 200 }));
    const global = vi.fn(async () => new Response('unpinned', { status: 200 }));
    vi.stubGlobal('fetch', global);
    restoreNet = __setNetForTests({ transport, resolve: publicResolver });
    expect(await (await fetchPublicUrl('https://public.test/x')).text()).toBe('ok');
    expect(transport).toHaveBeenCalledTimes(1);
    expect(global).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('follows a public redirect and stops after maxRedirects', async () => {
    const transport = vi.fn(async (url: string) =>
      url.endsWith('/final') ? new Response('ok', { status: 200 }) : new Response(null, { status: 301, headers: { location: '/final' } })
    );
    restoreNet = __setNetForTests({ transport, resolve: publicResolver });
    const res = await fetchPublicUrl('https://public.test/start');
    expect(await res.text()).toBe('ok');
    expect(transport).toHaveBeenCalledTimes(2);

    const loop = vi.fn(async () => new Response(null, { status: 302, headers: { location: '/again' } }));
    restoreNet();
    restoreNet = __setNetForTests({ transport: loop, resolve: publicResolver });
    await expect(fetchPublicUrl('https://public.test/start', {}, 2)).rejects.toThrow(/too many redirects/);
    expect(loop).toHaveBeenCalledTimes(3);
  });
});

describe('MCP responses are read with a byte cap', () => {
  let restoreNet: (() => void) | null = null;
  afterEach(() => {
    restoreNet?.();
    restoreNet = null;
  });

  /** A JSON-RPC body that never ends: 1 MB per pull, counted (a fuse errors it far past the cap). */
  const endlessRpc = () => {
    const stats = { pulls: 0, cancelled: false };
    const chunk = new TextEncoder().encode('x'.repeat(1024 * 1024));
    const body = () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"jsonrpc":"2.0","id":1,"result":{"tools":[{"name":"'));
        },
        pull(controller) {
          stats.pulls += 1;
          if (stats.pulls > 64) controller.error(new Error('test fuse: read far past the cap'));
          else controller.enqueue(chunk);
        },
        cancel() {
          stats.cancelled = true;
        }
      });
    return { stats, body };
  };

  it(`a tools/list body past ${MCP_MAX_RESPONSE_BYTES / 1_000_000} MB fails as too large and its stream is cancelled`, async () => {
    const big = endlessRpc();
    const transport = vi.fn(async (_url: string, init?: RequestInit) => {
      const method = (JSON.parse(String(init?.body || '{}')) as { method?: string }).method;
      if (method === 'tools/list') return new Response(big.body(), { status: 200, headers: { 'content-type': 'application/json' } });
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18' } }), { status: 200 });
    });
    restoreNet = __setNetForTests({ transport, resolve: async () => [{ address: '93.184.216.34', family: 4 }] });
    await expect(listMcpTools({ id: 'big', name: 'Big', url: 'https://mcp-big.test/mcp' })).rejects.toThrow(/too large/);
    expect(big.stats.cancelled).toBe(true);
    expect(big.stats.pulls).toBeLessThanOrEqual(Math.ceil(MCP_MAX_RESPONSE_BYTES / (1024 * 1024)) + 2);
    // buildMcpTools isolates it: no tools, no throw.
    expect(await buildMcpTools([{ id: 'big2', name: 'Big', url: 'https://mcp-big2.test/mcp' }])).toEqual([]);
  });

  it('an error body is read only a little (it is quoted, 200 chars)', async () => {
    const big = endlessRpc();
    const transport = vi.fn(async () => new Response(big.body(), { status: 500 }));
    restoreNet = __setNetForTests({ transport, resolve: async () => [{ address: '93.184.216.34', family: 4 }] });
    await expect(listMcpTools({ id: 'err', name: 'Err', url: 'https://mcp-err.test/mcp' })).rejects.toThrow(/failed: 500/);
    expect(big.stats.cancelled).toBe(true);
    expect(big.stats.pulls).toBeLessThanOrEqual(2);
  });
});

describe('listing tools never holds a chat turn up', () => {
  let restoreNet: (() => void) | null = null;
  afterEach(() => {
    restoreNet?.();
    restoreNet = null;
    vi.useRealTimers();
  });
  const net = (transport: Parameters<typeof __setNetForTests>[0]['transport']) => {
    restoreNet = __setNetForTests({ transport, resolve: async () => [{ address: '93.184.216.34', family: 4 }] });
  };
  let seq = 0;
  const server = () => ({ id: 'srv', name: 'Srv', url: `https://mcp-fast-${++seq}.test/mcp` });

  it('goes on without a server that hangs, says which one, and uses its list once it has arrived', async () => {
    const answer = rpcServer();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    net(vi.fn(async (url: string, init?: RequestInit) => {
      await held;
      return answer(url, init);
    }));
    const s = server();
    const skipped: string[] = [];
    const startedAt = Date.now();
    expect(await buildMcpTools([s], undefined, { budgetMs: 40, onSkipped: (x) => skipped.push(x.name) })).toEqual([]);
    expect(Date.now() - startedAt).toBeLessThan(1_000);
    expect(skipped).toEqual(['Srv']);
    release();
    await vi.waitFor(async () => {
      expect((await buildMcpTools([s], undefined, { budgetMs: 40 })).map((t) => t.name)).toEqual(['mcp_srv_hello']);
    });
  });

  it('a server that failed is left alone for a minute, then twice as long', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const down = vi.fn(async () => new Response('nope', { status: 500 }));
    net(down);
    const s = server();
    expect(await listMcpToolsFast(s)).toBeNull();
    const first = down.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    vi.advanceTimersByTime(59_000);
    expect(await listMcpToolsFast(s)).toBeNull();
    expect(down.mock.calls.length).toBe(first);
    vi.advanceTimersByTime(2_000);
    expect(await listMcpToolsFast(s)).toBeNull();
    expect(down.mock.calls.length).toBeGreaterThan(first);
    const second = down.mock.calls.length;
    vi.advanceTimersByTime(61_000);
    expect(await listMcpToolsFast(s)).toBeNull();
    expect(down.mock.calls.length).toBe(second);
  });

  it('an old list is used at once and renewed in the background', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const answer = rpcServer();
    net(answer);
    const s = server();
    await listMcpToolsFast(s);
    const before = answer.mock.calls.length;
    vi.advanceTimersByTime(6 * 60_000);
    const hang = vi.fn(async () => new Promise<Response>(() => undefined));
    restoreNet?.();
    net(hang);
    expect((await listMcpToolsFast(s))?.map((t) => t.name)).toEqual(['hello']);
    expect(answer.mock.calls.length).toBe(before);
    await vi.waitFor(() => expect(hang).toHaveBeenCalled());
  });
});

describe('tool names a model service takes', () => {
  /** What the services accept: one name outside this and the whole message is refused. */
  const ACCEPTED = /^[a-zA-Z0-9_-]{1,64}$/;
  const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const at = (id: string, url = 'https://mcp.example.com/mcp') => ({ id, url });
  let restoreNet: (() => void) | null = null;
  afterEach(() => {
    restoreNet?.();
    restoreNet = null;
  });

  /** Servers by host, each with its tools; records which tool each call really asked for. */
  const serve = (byHost: Record<string, string[]>) => {
    const calls: Array<{ host: string; tool: string }> = [];
    restoreNet = __setNetForTests({
      resolve: async () => [{ address: '93.184.216.34', family: 4 }],
      transport: async (url, init) => {
        const host = new URL(url).hostname;
        const body = JSON.parse(String(init?.body || '{}')) as { id?: number; method?: string; params?: { name?: string } };
        if (body.method === 'tools/call') calls.push({ host, tool: String(body.params?.name) });
        const result =
          body.method === 'tools/list'
            ? { tools: byHost[host].map((name) => ({ name, description: name })) }
            : body.method === 'tools/call'
              ? { content: [{ type: 'text', text: 'ok' }] }
              : { protocolVersion: '2025-06-18' };
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
    });
    return calls;
  };

  it('leaves a name that is fine alone', () => {
    expect(mcpToolName(at('shadcn'), 'hello')).toBe('mcp_shadcn_hello');
    expect(mcpToolName(at('nango'), 'list-records')).toBe('mcp_nango_list-records');
    expect(mcpToolName(at(UUID), 'run_session')).toBe(`mcp_${UUID}_run_session`);
  });

  it.each([
    ['the built-in DeepWiki, whose id has a colon', 'builtin:deepwiki', 'ask_question', /^mcp_builtin_deepwiki_ask_question_x[0-9a-f]{8}$/],
    ['a dot in the tool’s own name', 'srv', 'files.read', /^mcp_srv_files_read_x[0-9a-f]{8}$/],
    ['a saved server and a longer tool name', UUID, 'search_the_whole_documentation', /^mcp_0f8fad5b-[0-9a-f-]*_search_the_whole_documentation_x[0-9a-f]{8}$/],
    ['a tool name too long by itself', UUID, 'a'.repeat(90), /^mcp_0f8fad5b_a+_x[0-9a-f]{8}$/],
    ['letters from another alphabet', 'srv', 'поиск', /^mcp_srv______?_x[0-9a-f]{8}$/]
  ])('makes a safe one for %s', (_name, id, tool, shape) => {
    const name = mcpToolName(at(id), tool);
    expect(name).toMatch(ACCEPTED);
    expect(name).toMatch(shape);
    expect(mcpToolName(at(id), tool)).toBe(name);
  });

  it('keeps two tools apart that would read the same once made safe', () => {
    expect(mcpToolName(at('srv'), 'files.read')).not.toBe(mcpToolName(at('srv'), 'files/read'));
    expect(mcpToolName(at(UUID), `${'a'.repeat(90)}1`)).not.toBe(mcpToolName(at(UUID), `${'a'.repeat(90)}2`));
  });

  it('keeps the start the privacy rules know the operator’s connector by, however long the tool’s name', () => {
    expect(mcpToolName(at('nango'), 'b'.repeat(90))).toMatch(/^mcp_nango_b+_x[0-9a-f]{8}$/);
    expect(mcpToolName(at('nango'), 'b'.repeat(90))).toMatch(ACCEPTED);
  });

  it('gives every tool of a turn its own accepted name, and calls it by the name its server knows', async () => {
    const calls = serve({ 'one.example.com': ['b_c', 'files.read', 'files/read', 'b_c'], 'two.example.com': ['c'] });
    const tools = await buildMcpTools([
      { id: 'a', name: 'One', url: 'https://one.example.com/mcp' },
      { id: 'a_b', name: 'Two', url: 'https://two.example.com/mcp' }
    ]);
    // `a` with `b_c` and `a_b` with `c` are both `mcp_a_b_c`: the later one is marked. The tool listed twice is there once.
    expect(tools.map((t) => t.name)).toEqual([
      'mcp_a_b_c',
      expect.stringMatching(/^mcp_a_files_read_x[0-9a-f]{8}$/),
      expect.stringMatching(/^mcp_a_files_read_x[0-9a-f]{8}$/),
      expect.stringMatching(/^mcp_a_b_c_x[0-9a-f]{8}$/)
    ]);
    expect(new Set(tools.map((t) => t.name)).size).toBe(tools.length);
    expect(tools.every((t) => ACCEPTED.test(t.name))).toBe(true);
    for (const tool of tools) await tool.execute({});
    expect(calls.map((c) => `${c.host} ${c.tool}`)).toEqual(['one.example.com b_c', 'one.example.com files.read', 'one.example.com files/read', 'two.example.com c']);
  });
});

describe('the headers a person’s server is sent', () => {
  let restoreNet: (() => void) | null = null;
  afterEach(() => {
    restoreNet?.();
    restoreNet = null;
  });
  const sentWith = async (headers: Record<string, string>, id: string): Promise<Headers> => {
    const net = rpcServer();
    restoreNet = __setNetForTests({ transport: net, resolve: async () => [{ address: '93.184.216.34', family: 4 }] });
    const tools = await buildMcpTools([{ id, name: 'Theirs', url: `https://${id}.example.com/mcp`, headers }]);
    expect(tools).toHaveLength(1);
    return new Headers(net.mock.calls[0][1]?.headers);
  };

  it('a service’s own key header arrives by its name, with the bare key', async () => {
    const sent = await sentWith({ 'X-Browser-Use-API-Key': 'test-key' }, 'own-header');
    expect(sent.get('x-browser-use-api-key')).toBe('test-key');
    expect(sent.get('authorization')).toBeNull();
  });

  it('Authorization still arrives as it was typed', async () => {
    expect((await sentWith({ Authorization: 'Bearer test-key' }, 'usual-header')).get('authorization')).toBe('Bearer test-key');
  });

  it('leaves out what belongs to the connection, and what no request could carry', async () => {
    const sent = await sentWith(
      { Host: 'elsewhere.example.com', 'Transfer-Encoding': 'chunked', 'Content-Length': '1', 'Bad Name': 'x', 'X-Broken': 'one\r\nX-Injected: two', 'X-Good': 'yes' },
      'odd-headers'
    );
    for (const name of ['host', 'transfer-encoding', 'content-length', 'x-broken', 'x-injected']) expect(sent.get(name)).toBeNull();
    expect(sent.get('x-good')).toBe('yes');
    expect(sent.get('content-type')).toBe('application/json');
  });
});
