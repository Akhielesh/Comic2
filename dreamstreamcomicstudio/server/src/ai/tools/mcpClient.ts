// Minimal MCP (Model Context Protocol) client over Streamable HTTP / JSON-RPC.
//
// Lets users plug in their own remote MCP servers: we initialize, list their tools,
// and proxy tools/call. The listed tools are wrapped as ChatTools so they flow through
// the same agentic loop as the built-ins.
//
// Scope (v1): JSON-RPC over HTTP POST, JSON *or* single-event SSE responses. SSRF
// guards block private/loopback hosts and require https. Full streaming-SSE servers
// and OAuth flows are follow-ups.

import { createHash } from 'node:crypto';
import type { McpServerConfig } from '../../../../apiTypes.js';
import { MCP_NAME_MARK } from '../../../../shared/mcpToolName.js';
import type { ChatTool, ToolExecResult } from './registry.js';
import { capToolOutput, MCP_TOOL_OUTPUT_MAX } from './capToolOutput.js';
import { envDesignMcpServers } from '../studio/designSystem.js';
import { isPrivateAddress, pinnedFetch, resolveHost } from './safeNet.js';
import { readTextCapped } from './cappedBody.js';
import { failedLookup } from './failedLookup.js';

const MCP_TIMEOUT_MS = 15_000;
/**
 * Largest JSON-RPC response read (after any Content-Encoding is undone). Room for a tool's base64
 * image; a bigger body (or a small compressed one that inflates past it) stops at the cap and the
 * call fails — it is never held in memory whole.
 */
export const MCP_MAX_RESPONSE_BYTES = 8_000_000;
/** An error body is only quoted (200 chars), so only a little of it is read. */
const MCP_ERROR_BODY_BYTES = 16_384;
const TOOLS_CACHE_TTL_MS = 5 * 60_000;
const PROTOCOL_VERSION = '2025-06-18';

const toolsCache = new Map<string, { at: number; tools: McpTool[] }>();

/** The longest a chat turn waits for a server to list its tools; the listing itself goes on. */
export const MCP_LIST_BUDGET_MS = 800;
const FAILURE_WAIT_MS = 60_000;
const FAILURE_WAIT_MAX_MS = 10 * 60_000;
const MAX_FAILURES = 500;
/** Servers that failed to list their tools: not contacted again before `until`, twice as long each time. */
const listFailures = new Map<string, { until: number; waitMs: number }>();
/** Listings under way, so turns that arrive together share one. */
const listing = new Map<string, Promise<McpTool[]>>();

interface McpTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

// --- SSRF guard: only https, block obvious internal hosts. ------------------
const PRIVATE_HOST_RE =
  /^(localhost|127\.|0\.0\.0\.0|10\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|\[?fc|\[?fd)/i;

export const isSafeMcpUrl = (
  url: string,
  opts: { allowInternal?: boolean } = {}
): { ok: boolean; reason?: string } => {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, reason: 'invalid URL' };
  }
  // "Trusted" (operator-configured) servers — e.g. a self-hosted MCP sidecar — may use http and
  // internal hostnames. The strict path (user-supplied URLs) still requires https + public hosts
  // so the SSRF guard isn't weakened for anything a user can set.
  if (opts.allowInternal) {
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return { ok: false, reason: 'must be http(s)' };
    return { ok: true };
  }
  if (parsed.protocol !== 'https:') return { ok: false, reason: 'must use https' };
  if (PRIVATE_HOST_RE.test(parsed.hostname) || parsed.hostname.endsWith('.local')) {
    return { ok: false, reason: 'private/loopback hosts are not allowed' };
  }
  return { ok: true };
};

// Resolve the host and ensure NO resolved IP is private (a public name pointing at
// 169.254.169.254/127.0.0.1 is refused with a clear error before anything is sent). The
// connection itself is pinned too: untrusted requests go through pinnedFetch (safeNet.ts),
// whose lookup hook re-checks the address the socket actually connects to, so a rebinding
// answer between this check and the connect is refused as well.
// Trusted (operator-configured) servers skip this.
const assertResolvedHostSafe = async (url: string, allowInternal: boolean): Promise<void> => {
  if (allowInternal) return;
  let hostname: string;
  try {
    hostname = new URL(url).hostname.replace(/^\[|\]$/g, '');
  } catch {
    throw new Error('invalid URL');
  }
  let addrs: { address: string }[] = [];
  try {
    addrs = await resolveHost(hostname);
  } catch {
    throw new Error('MCP server host could not be resolved');
  }
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) {
    throw new Error('MCP server resolves to a private/internal address');
  }
};

// Reusable SSRF gate for outbound fetches of USER/MODEL-supplied URLs (e.g. fetching an
// image to convert): requires https + a public hostname AND verifies every resolved IP
// is public (defeats DNS rebinding). Throws on anything unsafe. Combines the two guards
// above so callers don't reimplement SSRF protection.
export const assertSafePublicUrl = async (url: string): Promise<void> => {
  const r = isSafeMcpUrl(url);
  if (!r.ok) throw new Error(r.reason || 'unsafe URL');
  await assertResolvedHostSafe(url, false);
};

/**
 * Fetch a USER-supplied URL with the full SSRF gate applied to EVERY redirect hop
 * (default `redirect: 'follow'` would let a public site 302 the server into
 * 127.0.0.1 / cloud metadata). Validates, fetches with manual redirects, and
 * re-validates each Location before following, up to maxRedirects. Every hop connects
 * through pinnedFetch, so the IP the socket reaches is the one that passed the check.
 */
export const fetchPublicUrl = async (
  url: string,
  init: RequestInit = {},
  maxRedirects = 3
): Promise<Response> => {
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    await assertSafePublicUrl(current);
    const res = await pinnedFetch(current, { ...init, redirect: 'manual' });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return res;
      await res.body?.cancel().catch(() => undefined); // free the hop's connection
      current = new URL(location, current).toString();
      continue;
    }
    return res;
  }
  throw new Error('too many redirects');
};

// Parse a JSON-RPC result from a JSON body or a (single-event) SSE body.
const parseRpcBody = (text: string): any => {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    // SSE: collect data: lines and parse the last JSON object.
    const datas = trimmed
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim());
    for (let i = datas.length - 1; i >= 0; i -= 1) {
      try {
        return JSON.parse(datas[i]);
      } catch {
        /* keep looking */
      }
    }
    return null;
  }
};

/** Belong to the connection, never to a person's settings: Host would aim the request at another site on that address. */
const CONNECTION_HEADERS = /^(?:host|connection|content-length|transfer-encoding|te|trailer|upgrade|expect|keep-alive|proxy-.*)$/i;

/**
 * The headers a person's server is sent, whatever their names (a service may read its key from its own header). One that
 * could not be sent is left out: the transport's own error for it would quote the value, which is their key.
 */
const personHeaders = (headers: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) return out;
  for (const [name, value] of Object.entries(headers)) {
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || CONNECTION_HEADERS.test(name)) continue;
    if (typeof value === 'string' && /^[\t\x20-\x7e\x80-\xff]*$/.test(value)) out[name] = value;
  }
  return out;
};

interface McpSession {
  sessionId?: string;
  /** Version the server negotiated at initialize — echoed on every later request. */
  protocolVersion: string;
}

const rpc = async (
  server: McpServerConfig,
  method: string,
  params: Record<string, unknown> | undefined,
  session: { sessionId?: string; protocolVersion?: string } | undefined,
  isNotification: boolean,
  signal?: AbortSignal,
  allowInternal = false
): Promise<{ result: any; sessionId?: string }> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MCP_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  // Operator-configured servers (allowInternal) may live on internal hosts, so they use the
  // plain fetch; every other server connects only to the address its lookup checked.
  const send = allowInternal ? fetch : pinnedFetch;
  try {
    const res = await send(server.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        // Spec MUST: send the negotiated protocol version on all post-initialize requests
        // (strict servers 400 without it). Omitted on the initialize call itself.
        ...(session?.protocolVersion ? { 'MCP-Protocol-Version': session.protocolVersion } : {}),
        ...(session?.sessionId ? { 'Mcp-Session-Id': session.sessionId } : {}),
        ...(allowInternal ? server.headers || {} : personHeaders(server.headers))
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        ...(isNotification ? {} : { id: Math.floor(Math.random() * 1e9) }),
        method,
        ...(params ? { params } : {})
      }),
      // Don't auto-follow redirects: a 3xx to an internal host is a classic SSRF escape
      // past the resolved-IP guard. MCP endpoints don't legitimately redirect.
      redirect: 'manual',
      signal: controller.signal
    });
    const sid = res.headers.get('mcp-session-id') || session?.sessionId;
    if (res.status >= 300 && res.status < 400) {
      throw new Error(`MCP ${method} returned a redirect (${res.status}) — not followed for security`);
    }
    if (isNotification) return { result: null, sessionId: sid };
    if (!res.ok) {
      const body = await readTextCapped(res, MCP_ERROR_BODY_BYTES).then((r) => r.text, () => '');
      throw new Error(`MCP ${method} failed: ${res.status} ${body.slice(0, 200)}`);
    }
    const { text, truncated } = await readTextCapped(res, MCP_MAX_RESPONSE_BYTES);
    if (truncated) throw new Error(`MCP ${method} response too large (over ${Math.round(MCP_MAX_RESPONSE_BYTES / 1_000_000)} MB)`);
    const json = parseRpcBody(text);
    if (json?.error) throw new Error(`MCP ${method} error: ${json.error.message || 'unknown'}`);
    return { result: json?.result, sessionId: sid };
  } catch (err) {
    // One name for being cut off: fetch and node:http word it differently, and differently again once an answer has begun.
    if (controller.signal.aborted) throw Object.assign(new Error(`MCP ${method} was cut off`), { name: 'AbortError' });
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
};

const handshake = async (server: McpServerConfig, signal?: AbortSignal, allowInternal = false): Promise<McpSession> => {
  const init = await rpc(
    server,
    'initialize',
    {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'DreamStream Chat', version: '1.0' }
    },
    undefined,
    false,
    signal,
    allowInternal
  );
  // Honor the version the server negotiated (it may downgrade); fall back to ours.
  const negotiated =
    typeof init.result?.protocolVersion === 'string' ? init.result.protocolVersion : PROTOCOL_VERSION;
  const session: McpSession = { sessionId: init.sessionId, protocolVersion: negotiated };
  // Best-effort "initialized" notification (some servers require it before tools/list).
  await rpc(server, 'notifications/initialized', undefined, session, true, signal, allowInternal).catch(() => undefined);
  return session;
};

// Cache discovery per (url + headers): two users hitting the same URL with different auth
// must NOT share a tool list (keying by url alone leaked one user's tools to another).
const cacheKey = (server: McpServerConfig): string => `${server.url}::${JSON.stringify(server.headers || {})}`;

export const listMcpTools = async (
  server: McpServerConfig,
  signal?: AbortSignal,
  allowInternal = false
): Promise<McpTool[]> => {
  // The URL check runs before the cache: a list cached for an operator (trusted) server must
  // never be handed to an untrusted caller of the same URL.
  const safe = isSafeMcpUrl(server.url, { allowInternal });
  if (!safe.ok) throw new Error(`MCP server URL rejected: ${safe.reason}`);
  const key = cacheKey(server);
  const cached = toolsCache.get(key);
  if (cached && Date.now() - cached.at < TOOLS_CACHE_TTL_MS) return cached.tools;
  return fetchMcpTools(server, signal, allowInternal);
};

const fetchMcpTools = async (server: McpServerConfig, signal: AbortSignal | undefined, allowInternal: boolean): Promise<McpTool[]> => {
  await assertResolvedHostSafe(server.url, allowInternal);

  const session = await handshake(server, signal, allowInternal);
  const { result } = await rpc(server, 'tools/list', {}, session, false, signal, allowInternal);
  const tools: McpTool[] = Array.isArray(result?.tools)
    ? result.tools
        .filter((t: any) => t && typeof t.name === 'string')
        .map((t: any) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }))
    : [];
  toolsCache.set(cacheKey(server), { at: Date.now(), tools });
  return tools;
};

/**
 * A server's tools for a chat turn, without letting the server hold the turn up: a known list is used
 * at once (an old one is renewed in the background), an unknown one is waited for up to `budgetMs`, and
 * a server that failed is left alone for a while. Null: no list in time.
 */
export const listMcpToolsFast = async (
  server: McpServerConfig,
  opts: { budgetMs?: number; allowInternal?: boolean } = {}
): Promise<McpTool[] | null> => {
  const allowInternal = opts.allowInternal === true;
  // Before the cache, as in listMcpTools.
  const safe = isSafeMcpUrl(server.url, { allowInternal });
  if (!safe.ok) throw new Error(`MCP server URL rejected: ${safe.reason}`);
  const key = cacheKey(server);
  const cached = toolsCache.get(key);
  if (cached && Date.now() - cached.at < TOOLS_CACHE_TTL_MS) return cached.tools;

  const failure = listFailures.get(key);
  if (failure && Date.now() < failure.until) return cached?.tools ?? null;

  const run = `${allowInternal}:${key}`;
  let fetching = listing.get(run);
  if (!fetching) {
    fetching = fetchMcpTools(server, undefined, allowInternal)
      .then((tools) => {
        listFailures.delete(key);
        return tools;
      })
      .catch((err) => {
        const waitMs = Math.min(FAILURE_WAIT_MAX_MS, (listFailures.get(key)?.waitMs ?? FAILURE_WAIT_MS / 2) * 2);
        listFailures.delete(key);
        listFailures.set(key, { until: Date.now() + waitMs, waitMs });
        if (listFailures.size > MAX_FAILURES) listFailures.delete(listFailures.keys().next().value as string);
        throw err;
      })
      .finally(() => listing.delete(run));
    // The turn may have gone on without it.
    fetching.catch(() => undefined);
    listing.set(run, fetching);
  }
  if (cached) return cached.tools;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const outOfTime = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), opts.budgetMs ?? MCP_LIST_BUDGET_MS);
  });
  try {
    return await Promise.race([fetching.catch(() => null), outOfTime]);
  } finally {
    clearTimeout(timer);
  }
};

const callMcpTool = async (
  server: McpServerConfig,
  toolName: string,
  args: Record<string, unknown>,
  allowInternal: boolean,
  signal?: AbortSignal
): Promise<ToolExecResult> => {
  await assertResolvedHostSafe(server.url, allowInternal);
  const session = await handshake(server, signal, allowInternal);
  const { result } = await rpc(server, 'tools/call', { name: toolName, arguments: args }, session, false, signal, allowInternal);
  const content = Array.isArray(result?.content) ? result.content : [];

  // Map the FULL MCP content array — previously only text survived, so image/data tools
  // looked like they "returned nothing".
  const textParts: string[] = [];
  const images: NonNullable<ToolExecResult['images']> = [];
  for (const c of content) {
    if (!c || typeof c !== 'object') continue;
    if (c.type === 'text' && typeof c.text === 'string') textParts.push(c.text);
    else if (c.type === 'image' && typeof c.data === 'string') {
      const mime = typeof c.mimeType === 'string' ? c.mimeType : 'image/png';
      const url = c.data.startsWith('data:') ? c.data : `data:${mime};base64,${c.data}`;
      images.push({ url, source: server.name });
    } else if (c.type === 'resource_link' && typeof c.uri === 'string') {
      textParts.push(`[resource] ${c.name || c.uri}: ${c.uri}`);
    } else if (c.type === 'resource' && c.resource && typeof c.resource === 'object') {
      const r = c.resource as Record<string, unknown>;
      if (typeof r.text === 'string') textParts.push(r.text);
      else if (typeof r.uri === 'string') textParts.push(`[resource] ${r.uri}`);
    }
  }
  // Structured tool output (MCP `structuredContent`) — serialize so the model can use it.
  if (result?.structuredContent && typeof result.structuredContent === 'object') {
    try {
      textParts.push('```json\n' + JSON.stringify(result.structuredContent, null, 2) + '\n```');
    } catch {
      /* ignore unserializable structured content */
    }
  }

  // Cap third-party MCP output at the source (tighter than built-ins): `textParts.join`
  // and the `structuredContent` JSON above are both unbounded, so a verbose MCP server
  // could otherwise blow the model's context window. Empty/short results pass through.
  const text = capToolOutput(textParts.join('\n').trim(), { max: MCP_TOOL_OUTPUT_MAX, toolName });
  if (result?.isError) {
    return {
      content: text || 'The tool reported an error.',
      notice: { level: 'error', message: `${server.name}: ${toolName} reported an error.` }
    };
  }
  return {
    content: text || (images.length ? `Returned ${images.length} image(s).` : 'The tool returned no content.'),
    ...(images.length ? { images } : {})
  };
};

/** The longest tool name every model service takes, and all it may be made of. */
const TOOL_NAME_MAX = 64;
const TOOL_NAME_OK = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Namespaced tool id so MCP tools never collide with built-ins or each other. One name a model service does not take
 * fails the whole message, so a name that is too long (a saved server's UUID alone is 36 characters) or holds other
 * characters ("builtin:deepwiki", a dot in the tool's own name) is changed: the odd characters become "_", the server's
 * id gives way before the tool's name does, and a mark made from the originals keeps it unique and the same every time.
 * An id of up to eight characters is never cut: the privacy rules know the operator's `mcp_nango_` by its start.
 */
export const mcpToolName = (server: { id: string; url: string }, tool: string, marked = false): string => {
  const plain = `mcp_${server.id}_${tool}`;
  if (!marked && TOOL_NAME_OK.test(plain)) return plain;
  const mark = MCP_NAME_MARK + createHash('sha256').update(JSON.stringify([server.id, server.url, tool])).digest('hex').slice(0, 8);
  const safe = (text: string) => text.replace(/[^a-zA-Z0-9_-]/g, '_');
  const room = TOOL_NAME_MAX - 'mcp__'.length - mark.length;
  const id = safe(server.id).slice(0, Math.max(8, room - tool.length));
  return `mcp_${id}_${safe(tool).slice(0, room - id.length)}${mark}`;
};

/**
 * Build ChatTools for all tools exposed by the given MCP servers (best-effort per server).
 * Servers flagged `trusted` (operator-configured, e.g. a self-hosted sidecar) may use http/internal
 * hosts; user-supplied servers stay behind the strict https + public-host SSRF guard.
 */

/**
 * Whether a server may skip the user-URL SSRF guard. The `trusted` flag alone is not enough —
 * it travels on objects a request body can shape — so it counts only for a URL the operator
 * configured (envDesignMcpServers, read from env at call time). Exported for tests.
 */
export const mayUseInternalHosts = (
  server: { url: string; trusted?: boolean },
  operatorUrls: ReadonlySet<string> = new Set(envDesignMcpServers().map((s) => s.url))
): boolean => server.trusted === true && operatorUrls.has(server.url);

/**
 * A trusted server as the operator configured it: same id/name for tool naming, but the URL and
 * headers come from the env entry (the one whose headers match, else the first for that URL).
 */
const withOperatorConfig = <S extends McpServerConfig & { trusted?: boolean }>(
  server: S,
  operatorServers: readonly { url: string; headers?: Record<string, string> }[]
): S => {
  const sameUrl = operatorServers.filter((o) => o.url === server.url);
  const want = JSON.stringify(server.headers || {});
  const op = sameUrl.find((o) => JSON.stringify(o.headers || {}) === want) || sameUrl[0];
  if (!op) return server;
  const next: S = { ...server, url: op.url };
  if (op.headers) next.headers = op.headers;
  else delete next.headers;
  return next;
};
// Cap tools imported from a single server so one chatty server can't flood the model's
// tool list (and blow past provider tool limits).
const MAX_TOOLS_PER_SERVER = 40;

export const buildMcpTools = async (
  servers: (McpServerConfig & { trusted?: boolean })[],
  signal?: AbortSignal,
  opts: {
    /** Wait no longer than this for a server that has no known tool list (listMcpToolsFast). */
    budgetMs?: number;
    /** A server left out because it did not list its tools. */
    onSkipped?: (server: McpServerConfig) => void;
  } = {}
): Promise<ChatTool[]> => {
  const wrap = (server: McpServerConfig & { trusted?: boolean }, tool: McpTool, allowInternal: boolean): ChatTool => ({
    name: mcpToolName(server, tool.name),
    description: `[${server.name}] ${tool.description || tool.name}`,
    parameters:
      tool.inputSchema && typeof tool.inputSchema === 'object'
        ? tool.inputSchema
        : { type: 'object', properties: {} },
    execute: async (args, sig): Promise<ToolExecResult> => {
      try {
        return await callMcpTool(server, tool.name, args, allowInternal, sig);
      } catch (err) {
        // Cut off by the clock: the server may still be at work, so neither the person nor the model may take it for undone.
        if ((err as Error)?.name === 'AbortError') {
          const waited = `${server.name} did not answer in time. What it was asked to do may still be running there.`;
          return { content: waited, notice: { level: 'error', message: waited } };
        }
        const message = (err as Error)?.message || 'unknown error';
        return failedLookup(`MCP call failed: ${message}`, `${server.name} could not do what it was asked.`);
      }
    }
  });

  // Discover servers in PARALLEL — a slow/broken one no longer serializes latency across
  // all of them (and never fails the chat: per-server failures are isolated).
  const operatorServers = envDesignMcpServers();
  const operatorUrls = new Set(operatorServers.map((s) => s.url));
  const settled = await Promise.allSettled(
    servers.map(async (requested): Promise<{ server: McpServerConfig; tool: McpTool; built: ChatTool }[]> => {
      const allowInternal = mayUseInternalHosts(requested, operatorUrls);
      // The internal (unpinned, http-allowed) path talks to the operator's server exactly as the
      // operator configured it: its URL and ITS headers (env *_HEADERS), never headers a request
      // body attached to a copy of that URL (e.g. a connector-scoping header of the caller's choosing).
      const server = allowInternal ? withOperatorConfig(requested, operatorServers) : requested;
      if (!isSafeMcpUrl(server.url, { allowInternal }).ok) return [];
      const tools = opts.budgetMs ? await listMcpToolsFast(server, { budgetMs: opts.budgetMs, allowInternal }) : await listMcpTools(server, signal, allowInternal);
      if (!tools) {
        opts.onSkipped?.(requested);
        return [];
      }
      const once = [...new Map(tools.map((tool) => [tool.name, tool])).values()];
      return once.slice(0, MAX_TOOLS_PER_SERVER).map((tool) => ({ server, tool, built: wrap(server, tool, allowInternal) }));
    })
  );
  // Two servers can still meet on one name (`a` with `b_c`, `a_b` with `c`): the later one takes its marked name.
  const taken = new Set<string>();
  const out: ChatTool[] = [];
  for (const { server, tool, built } of settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))) {
    const name = [built.name, mcpToolName(server, tool.name, true)].find((n) => !taken.has(n));
    if (!name) continue;
    taken.add(name);
    out.push({ ...built, name });
  }
  return out;
};
