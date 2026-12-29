// JSON tool-protocol fallback (Phase 10).
//
// Native function-calling (OpenAI-style `tools` + `tool_calls`) is OpenRouter-only here.
// Models reached through other providers (NVIDIA, and any non-tool-calling free model)
// otherwise can't use ANY of our live tools. This is the bridge: we describe the tools in
// the system prompt and ask the model to emit a small JSON object when it wants to call
// one; we parse it, run the tool, feed the result back as text, and loop — the same
// observe→act cycle as the native loop, just over plain text.
//
// This module is the dependency-free, fully-testable core: build the instruction block,
// detect a tool call in a model reply, and strip it back out of the final answer. The
// actual loop is driven by `runChat` when the protocol is enabled for a non-OpenRouter
// provider.

import type { ChatTool } from './types.js';

export interface ParsedToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

/**
 * The system-prompt block that teaches a non-tool-calling model the protocol. Lists every
 * available tool with its description and JSON parameter schema, and specifies the exact
 * shape to emit for a call vs. a final answer.
 */
export const buildJsonToolSystemBlock = (tools: ChatTool[]): string => {
  if (!tools.length) return '';
  const catalog = tools
    .map((t) => {
      const schema = JSON.stringify(t.parameters?.properties ? t.parameters : { type: 'object', properties: {} });
      return `- ${t.name}: ${t.description}\n  parameters: ${schema}`;
    })
    .join('\n');

  return `LIVE TOOLS ARE AVAILABLE to you this turn through a JSON protocol (your provider has no native function-calling, so use this format instead). You DO have internet access through these tools.

Available tools:
${catalog}

HOW TO CALL A TOOL — when you need live/factual/current data, reply with ONLY a single JSON object on its own, nothing else:
{"tool_call": {"name": "<tool_name>", "arguments": { ... }}}
To run several independent tools at once, list them in one object:
{"tool_calls": [{"name": "<tool_name>", "arguments": { ... }}, {"name": "<other_tool>", "arguments": { ... }}]}
You will then receive a message beginning with "TOOL_RESULT" for each call, containing what the tool returned. You may call tools several times in sequence. Call a tool whenever the answer depends on current, factual, numeric, or post-training information — do not answer such questions from memory.

HOW TO ANSWER — when you have enough information (or no tool is needed), reply normally in prose/Markdown with NO JSON tool_call object. Never fabricate data: if a tool failed or returned nothing useful, say so plainly and answer from your own knowledge with a clear "not from a live source" caveat.`;
};

// Walk a balanced, string-aware JSON object starting at `start` ('{') and return the
// substring through its matching '}'. Used to pull out an explicit {"tool_call":…} wrapper
// without tripping over braces inside string values.
const extractBalanced = (s: string, start: number): string | null => {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i += 1) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return s.slice(start, i + 1);
    }
  }
  return null;
};

const toCall = (obj: unknown): ParsedToolCall | null => {
  if (!obj || typeof obj !== 'object') return null;
  const root = obj as Record<string, unknown>;
  const candidate = (root.tool_call ?? root) as Record<string, unknown>;
  if (!candidate || typeof candidate !== 'object') return null;
  const name = typeof candidate.name === 'string' ? candidate.name.trim() : '';
  if (!name) return null;
  const rawArgs = candidate.arguments ?? candidate.args ?? candidate.parameters ?? {};
  const args =
    rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
      ? (rawArgs as Record<string, unknown>)
      : {};
  return { name, arguments: args };
};

/**
 * A call written without its wrapper: a name and an object of arguments. JSON the person asked for has names
 * too, so the name must be a tool `offered` this turn; an unknown one counts only with nothing else beside it.
 */
const isBareCall = (obj: unknown, offered?: ReadonlySet<string>): boolean => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const { name, arguments: given, args = given } = obj as Record<string, unknown>;
  if (typeof name !== 'string' || !args || typeof args !== 'object' || Array.isArray(args)) return false;
  return offered ? offered.has(name.trim()) : Object.keys(obj).length === 2;
};

/** The calls of a parsed `{"tool_call": {...}}` or `{"tool_calls": [...]}`; none unless every entry is a call. */
const wrappedCalls = (obj: unknown): ParsedToolCall[] => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [];
  const { tool_call: one, tool_calls: list } = obj as { tool_call?: unknown; tool_calls?: unknown };
  const entries = Array.isArray(list) ? list : [list ?? one];
  const calls = entries.map(toCall);
  return calls.every((c): c is ParsedToolCall => c !== null) ? calls : [];
};

/** How a wrapper this protocol taught opens, for one that cannot be read. */
const OPENS_LIKE_A_CALL = /^\{\s*"tool_calls?"\s*:\s*(?:\[\s*)?\{\s*"name"\s*:/;

interface Wrapper {
  start: number;
  end: number;
  /** Empty when the wrapper is unfinished or unreadable: nothing to run, and nothing to show either. */
  calls: ParsedToolCall[];
}

/**
 * The next tool-call wrapper in a text, in either form, whatever is written around it. JSON that only
 * looks similar (another service's message format in an answer) is passed over.
 */
const wrapperIn = (text: string, from = 0): Wrapper | null => {
  const key = /"tool_calls?"\s*:/g;
  key.lastIndex = from;
  for (let hit = key.exec(text); hit; hit = key.exec(text)) {
    const start = text.lastIndexOf('{', hit.index);
    if (start < from) continue;
    const slice = extractBalanced(text, start);
    // Cut off part-way: only the wrapper's own opening tells it from an example that was cut.
    if (slice === null) {
      if (/^\{\s*$/.test(text.slice(start, hit.index))) return { start, end: text.length, calls: [] };
      continue;
    }
    let calls: ParsedToolCall[] = [];
    try {
      calls = wrappedCalls(JSON.parse(slice));
    } catch {
      /* unreadable */
    }
    if (calls.length || OPENS_LIKE_A_CALL.test(slice)) return { start, end: start + slice.length, calls };
  }
  return null;
};

/** The calls of the first wrapper in a text that has any. */
const callsIn = (text: string): ParsedToolCall[] => {
  for (let w = wrapperIn(text); w; w = wrapperIn(text, w.end)) if (w.calls.length) return w.calls;
  return [];
};

/**
 * Detect a tool call in a model reply. STRICT by design: a call is recognized only when
 * (1) the WHOLE reply is a JSON object (the instructed shape) that names a tool `offered` this
 * turn, when those are given, or is nothing but a call, or (2) the reply contains an
 * explicit `{"tool_call": {...}}` wrapper. A bare `{"name":...}` found mid-prose is NOT
 * promoted — that produced false positives (normal answers that merely contained JSON were
 * mistaken for tool calls, corrupting the reply). Returns null for a normal answer.
 */
export const extractToolCall = (text: string, offered?: ReadonlySet<string>): ParsedToolCall | null => {
  if (!text || typeof text !== 'string') return null;
  if (!text.includes('{')) return null;

  // Unwrap a reply that is entirely a single ```json fenced block.
  let body = text.trim();
  const fence = body.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) body = fence[1].trim();

  // 1) The whole reply is a JSON object (what the protocol asks the model to emit).
  if (body.startsWith('{') && body.endsWith('}')) {
    try {
      const parsed = JSON.parse(body);
      const call = toCall(parsed);
      if (call && (!offered || parsed.tool_call || offered.has(call.name) || isBareCall(parsed))) return call;
    } catch {
      /* fall through to the explicit-wrapper scan */
    }
  }

  // 2) An explicit {"tool_call": {...}} wrapper anywhere in the reply.
  return callsIn(body)[0] ?? null;
};

/** A reply that is entirely one ```json block, without its fence. */
const unfenced = (text: string): string => /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text.trim())?.[1].trim() ?? text.trim();

/** The most calls run from one reply (a runaway list is cut, not executed). */
const MAX_CALLS_PER_REPLY = 6;

/**
 * Every tool call in a reply: a bare array of calls as the whole reply, else the first explicit wrapper
 * anywhere in it, else the single call `extractToolCall` finds. As strict as that one: a list counts only
 * when every entry in it is a call.
 */
export const extractToolCalls = (text: string, offered?: ReadonlySet<string>): ParsedToolCall[] => {
  if (!text || typeof text !== 'string') return [];
  const body = unfenced(text);
  if (body.startsWith('[')) {
    try {
      const list = JSON.parse(body) as unknown[];
      if (list.length && list.every((entry) => isBareCall(entry, offered))) {
        return wrappedCalls({ tool_calls: list }).slice(0, MAX_CALLS_PER_REPLY);
      }
    } catch {
      /* not a list: look for a wrapper */
    }
  }
  const wrapped = callsIn(body);
  if (wrapped.length) return wrapped.slice(0, MAX_CALLS_PER_REPLY);
  const one = extractToolCall(text, offered);
  return one ? [one] : [];
};

/** Could this opening still become a tool call (an object, an array or a json fence)? */
const mayOpenCall = (start: string): boolean => {
  if (!start) return true;
  if (start[0] === '{') return true;
  // An array of calls, not an answer that opens with a link.
  if (start[0] === '[') return /^\[\s*(?:\{|$)/.test(start);
  if (!start.startsWith('```')) return '```'.startsWith(start);
  const inside = start.slice(3).replace(/^json/i, '');
  return 'json'.startsWith(start.slice(3).toLowerCase()) || /^\s*(?:[[{]|$)/.test(inside);
};

/** Where a wrapper after some prose begins, whole or still arriving: a trailing piece may be its first characters. */
const openWrapper = (text: string): number => {
  const whole = /\{\s*"tool_calls?"/.exec(text);
  if (whole) return whole.index;
  const at = text.lastIndexOf('{');
  if (at === -1) return -1;
  const tail = text.slice(at + 1).trimStart();
  return '"tool_call"'.startsWith(tail) || '"tool_calls"'.startsWith(tail) ? at : -1;
};

/**
 * Streams a JSON-protocol reply without ever showing a tool call. An opening that could still be a
 * call is held; prose goes out as it arrives; a call wrapper after prose is held from its brace.
 * `flush` releases what is held once the finished reply turned out to be an answer, without a call that
 * was cut off part-way.
 */
export const createToolCallGate = (deliver: (text: string) => void, offered?: ReadonlySet<string>) => {
  let held = '';
  let open = false;
  return {
    push(chunk: string): void {
      held += chunk;
      if (!open) {
        if (mayOpenCall(held.trimStart())) return;
        open = true;
      }
      const cut = openWrapper(held);
      const out = cut === -1 ? held : held.slice(0, cut);
      held = cut === -1 ? '' : held.slice(cut);
      if (out) deliver(out);
    },
    flush(): void {
      const rest = stripToolCallJson(held, offered);
      if (rest) deliver(rest);
      held = '';
    }
  };
};

const readJson = (json: string | null): unknown => {
  try {
    return json ? JSON.parse(json) : null;
  } catch {
    return null;
  }
};

/**
 * Remove tool-call JSON from a reply so a model that bundled prose around its call (it shouldn't, but
 * they do) doesn't leak raw JSON into the final answer. JSON that is part of the answer stays as it is,
 * so a reply that was only a call comes back empty.
 */
export const stripToolCallJson = (text: string, offered?: ReadonlySet<string>): string => {
  if (!text) return '';
  const whole = readJson(unfenced(text));
  const entries = Array.isArray(whole) ? whole : [whole];
  if (entries.length && entries.every((entry) => isBareCall(entry) || isBareCall(entry, offered))) return '';
  let out = text;
  const cut = (start: number, end: number) => {
    // A fence that held only the call goes with it.
    const before = out.slice(0, start).replace(/```(?:json)?\s*$/i, '');
    const after = before.length < start ? out.slice(end).replace(/^\s*```/, '') : out.slice(end);
    out = before + after;
    return before.length;
  };
  for (let w = wrapperIn(out); w; ) {
    const from = cut(w.start, w.end);
    w = wrapperIn(out, from);
  }
  const lineStart = /^[ \t]*\{(?=\s*"(?:name|arguments|args)"\s*:)/gm;
  for (let hit = lineStart.exec(out); hit; hit = lineStart.exec(out)) {
    const start = hit.index + hit[0].length - 1;
    const slice = extractBalanced(out, start);
    // An entry of a list belongs to the list around it.
    if (/(?:\[|\},)\s*$/.test(out.slice(0, start))) continue;
    if (slice && isBareCall(readJson(slice), offered)) lineStart.lastIndex = cut(start, start + slice.length);
  }
  return out.trim();
};

/** Format a tool's text output as the message fed back to the model. */
export const formatToolResult = (toolName: string, content: string): string =>
  `TOOL_RESULT (${toolName}):\n${content}`;
