// Client-side registry of user-configured custom MCP servers.
//
// Stored locally (like API keys). Enabled servers are sent in the chat request body;
// the server lists their tools and proxies tool calls into the agentic loop.

import type { McpServerConfig } from '../apiTypes';

const STORAGE = 'dreamstream_mcp_servers';
export const MCP_SERVERS_CHANGED = 'dreamstream:mcp-servers-changed';

const read = (): McpServerConfig[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE);
    const parsed = raw ? (JSON.parse(raw) as McpServerConfig[]) : [];
    return Array.isArray(parsed) ? parsed.filter((s) => s && s.id && s.url) : [];
  } catch {
    return [];
  }
};

const write = (list: McpServerConfig[]) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent(MCP_SERVERS_CHANGED));
  } catch {
    /* ignore */
  }
};

const uuid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `mcp_${Date.now()}`;

// Built-in, one-tap MCP servers — public endpoints that need no key, so they can be
// offered as composer toggles out of the box (no setup). Only no-auth, public servers
// belong here; anything needing a token stays a user-added custom server.
export const BUILTIN_MCP_SERVERS: McpServerConfig[] = [
  { id: 'builtin:deepwiki', name: 'DeepWiki', url: 'https://mcp.deepwiki.com/mcp' }
];

/** Only the user's own configured servers (what the settings UI edits/deletes). */
export const listMcpServers = (): McpServerConfig[] => read();

/** Built-ins + user servers — what the composer offers as toggles. User entries win on id. */
export const listAllMcpServers = (): McpServerConfig[] => {
  const user = read();
  const userIds = new Set(user.map((s) => s.id));
  return [...BUILTIN_MCP_SERVERS.filter((b) => !userIds.has(b.id)), ...user];
};

export const getMcpServersByIds = (ids: string[]): McpServerConfig[] => {
  const all = [...read(), ...BUILTIN_MCP_SERVERS];
  return ids.map((id) => all.find((s) => s.id === id)).filter((s): s is McpServerConfig => Boolean(s));
};

export interface McpPreset {
  name: string;
  url: string;
  /** The header this service reads its key from, as the bare key. Without it: Authorization, as the person types it. */
  authHeader?: string;
  /** Where the person gets their key. */
  keyUrl?: string;
  /** What it does and what it costs them, said beside it before they add it. */
  note?: string;
}

/**
 * Popular remote servers the settings offer to fill in. Each needs the person's own key, so none is a built-in toggle.
 */
export const RECOMMENDED_MCP: McpPreset[] = [
  { name: 'Hugging Face', url: 'https://huggingface.co/mcp' },
  { name: 'Context7', url: 'https://mcp.context7.com/mcp' },
  {
    name: 'Browser Use',
    url: 'https://api.browser-use.com/v3/mcp',
    authHeader: 'X-Browser-Use-API-Key',
    keyUrl: 'https://cloud.browser-use.com',
    note: 'Browser Use runs a real browser on browser-use.com with your own key, and your account there pays for it. A run can take minutes, and it can act on websites. Never put passwords in the chat.'
  }
];

/** The preset an address belongs to, so an address typed by hand is treated the same. */
export const mcpPresetFor = (url: string): McpPreset | undefined =>
  RECOMMENDED_MCP.find((p) => p.url === url.trim().replace(/\/+$/, ''));

/** The header a key is sent in. A service with its own header takes the bare key, so a pasted "Bearer " goes. */
const authHeaders = (value: string, header = 'Authorization'): Record<string, string> | undefined => {
  const key = /^authorization$/i.test(header) ? value.trim() : value.trim().replace(/^Bearer\s+/i, '');
  return key ? { [header]: key } : undefined;
};

export const addMcpServer = (input: { name: string; url: string; authorization?: string; authHeader?: string }): McpServerConfig => {
  const headers = authHeaders(input.authorization ?? '', input.authHeader);
  const entry: McpServerConfig = {
    id: uuid(),
    name: input.name.trim() || 'MCP server',
    url: input.url.trim(),
    ...(headers ? { headers } : {})
  };
  write([...read(), entry]);
  return entry;
};

/** A new key replaces the old one in the header it was in; name another header to move it. */
export const updateMcpServer = (id: string, patch: { name?: string; url?: string; authorization?: string; authHeader?: string }) => {
  write(
    read().map((s) => {
      if (s.id !== id) return s;
      const next: McpServerConfig = { ...s };
      if (typeof patch.name === 'string') next.name = patch.name.trim() || next.name;
      if (typeof patch.url === 'string' && patch.url.trim()) next.url = patch.url.trim();
      if (patch.authorization !== undefined) {
        next.headers = authHeaders(patch.authorization, patch.authHeader ?? Object.keys(s.headers ?? {})[0]);
      }
      return next;
    })
  );
};

export const removeMcpServer = (id: string) => write(read().filter((s) => s.id !== id));

/** Whether a key is saved with the server, whatever header it goes in. */
export const mcpHasKey = (server: McpServerConfig): boolean => Object.keys(server.headers ?? {}).length > 0;

export const onMcpServersChanged = (handler: () => void): (() => void) => {
  if (typeof window === 'undefined') return () => undefined;
  const h = () => handler();
  window.addEventListener(MCP_SERVERS_CHANGED, h);
  return () => window.removeEventListener(MCP_SERVERS_CHANGED, h);
};
