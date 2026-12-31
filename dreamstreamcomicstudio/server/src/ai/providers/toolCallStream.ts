// The tool calls of one streamed reply, put together from their pieces.
//
// Every piece should carry the `index` of its call. Some services leave it out, some send the same index for every
// call, and some send several whole calls at once; joined under one key, two scripts would become one unreadable one.
// So a piece with a new id and a name starts a call of its own, and so does one without an index that has either.

import type { ToolCall } from './types.js';

interface Pending {
  id: string;
  name: string;
  args: string;
}

export interface ToolCallStream {
  readonly size: number;
  /** One entry of `delta.tool_calls` (the OpenAI shape every compatible service streams). */
  piece(tc: { index?: unknown; id?: unknown; function?: { name?: unknown; arguments?: unknown } } | null | undefined): void;
  /** The calls so far that have a name, each with an id of its own. Undefined when there are none. */
  calls(): ToolCall[] | undefined;
}

export const createToolCallStream = (): ToolCallStream => {
  const pending: Pending[] = [];
  /** The call each index stands for now. */
  const byIndex = new Map<number, Pending>();
  let last: Pending | undefined;
  return {
    get size() {
      return pending.length;
    },
    piece(tc) {
      if (!tc) return;
      const index = typeof tc.index === 'number' ? tc.index : undefined;
      const named = Boolean(tc.function?.name);
      let cur = index === undefined ? last : byIndex.get(index);
      const newId = Boolean(tc.id && tc.id !== cur?.id);
      if (!cur || (index === undefined ? named || newId : named && newId && Boolean(cur.id))) {
        cur = { id: '', name: '', args: '' };
        pending.push(cur);
        if (index !== undefined) byIndex.set(index, cur);
      }
      last = cur;
      if (tc.id) cur.id = String(tc.id);
      if (tc.function?.name) cur.name = String(tc.function.name);
      const args = tc.function?.arguments;
      // A whole object instead of its text (a few local servers).
      if (typeof args === 'string') cur.args += args;
      else if (args && typeof args === 'object') cur.args = JSON.stringify(args);
    },
    calls() {
      const named = pending.filter((t) => t.name);
      return named.length ? withCallIds(named.map((t) => ({ id: t.id, name: t.name, arguments: t.args || '{}' }))) : undefined;
    }
  };
};

/** A result is matched to its call by id, so a missing or repeated one gets an id of its own. */
export const withCallIds = (calls: ToolCall[], prefix = 'call'): ToolCall[] => {
  const used = new Set<string>();
  return calls.map((call, i) => {
    let id = call.id;
    if (!id || used.has(id)) id = `${prefix}_${i}_${call.name}`;
    used.add(id);
    return id === call.id ? call : { ...call, id };
  });
};
