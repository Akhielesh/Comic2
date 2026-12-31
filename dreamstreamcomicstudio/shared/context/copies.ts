// One record out of two copies of a chat, and the record a copy takes along. Every page loads this with the saved chats,
// so it stays apart from what sums a chat up (record.ts).
import { EARLIER_KEPT, MAX_PINNED } from './limits.js';
import type { ChatContextRecord, ContextSummary } from './record.js';

/**
 * The records of two copies of one chat, made one: what the person kept or switched off on either side stays so, and no
 * summary that was already made is made again. The words the person asked for come first, then the summary of the most
 * turns; the shorter ones stay for when a turn it covers turns out to have changed (validSummary).
 */
export const joinRecords = (newer: ChatContextRecord | undefined, older: ChatContextRecord | undefined): ChatContextRecord | undefined => {
  if (!newer || !older) return newer ?? older;
  const [summary, ...rest] = [newer.summary, older.summary, ...(newer.earlier ?? []), ...(older.earlier ?? [])]
    .filter((s): s is ContextSummary => Boolean(s?.text))
    .sort((a, b) => Number(Boolean(b.asked)) - Number(Boolean(a.asked)) || b.turns - a.turns || b.at - a.at);
  const earlier = rest.filter((s) => s.turns < summary.turns && rest.find((r) => r.print === s.print) === s).sort((a, b) => b.turns - a.turns).slice(0, EARLIER_KEPT);
  const pinned = Array.from(new Set([...(older.pinned ?? []), ...(newer.pinned ?? [])])).slice(-MAX_PINNED);
  const measured = newer.measured ?? older.measured;
  return {
    ...(newer.auto === false || older.auto === false ? { auto: false as const } : {}),
    ...(pinned.length ? { pinned } : {}),
    ...(summary ? { summary } : {}),
    ...(earlier.length ? { earlier } : {}),
    ...(measured ? { measured } : {})
  };
};

/**
 * The record for a copy of the chat whose turns have new ids (a branch). Summaries of turns the copy does not have, and
 * pins on them, stay behind.
 */
export const recordForCopy = (record: ChatContextRecord | undefined, ids: ReadonlyMap<string, string>): ChatContextRecord | undefined => {
  if (!record) return undefined;
  const moved = (s: ContextSummary): ContextSummary[] => (ids.has(s.through) ? [{ ...s, through: ids.get(s.through)! }] : []);
  const [summary, ...earlier] = [record.summary, ...(record.earlier ?? [])].filter((s): s is ContextSummary => Boolean(s)).flatMap(moved);
  const pinned = (record.pinned ?? []).flatMap((id) => (ids.has(id) ? [ids.get(id)!] : []));
  const out: ChatContextRecord = {
    ...(record.auto === false ? { auto: false as const } : {}),
    ...(pinned.length ? { pinned } : {}),
    ...(summary ? { summary } : {}),
    ...(earlier.length ? { earlier } : {}),
    ...(record.measured ? { measured: record.measured } : {})
  };
  return Object.keys(out).length ? out : undefined;
};
