// What changed while the person was away (RES-1, dr-resume item 4; docs/features/reliability.md): one calm line after a
// catch-up read finds a newer comic than the one on screen. "While you were away: pages 3–5 finished and 1 new
// message" when the work was this person's own (a run this tab started or watched), "Updated on another device: page 2
// and 1 message" when someone typed or edited somewhere else. Pure: the two docs in, the words out (null when nothing a
// person would notice changed: a saved setting, a revision bump).

import type { ComicDoc, Msg, Page } from '../../../shared/comic/doc';

/** "3", "3 and 5", "3–5", "1, 3 and 5–6": page numbers as a person reads them. */
export const pageRun = (numbers: readonly number[]): string => {
  const ns = [...new Set(numbers.filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
  const runs: string[] = [];
  for (let i = 0; i < ns.length; ) {
    let j = i;
    while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j += 1;
    runs.push(j - i >= 1 ? `${ns[i]}–${ns[j]}` : String(ns[i]));
    i = j + 1;
  }
  return runs.length <= 1 ? runs.join('') : `${runs.slice(0, -1).join(', ')} and ${runs[runs.length - 1]}`;
};

const pagesWord = (numbers: readonly number[]): string => {
  const run = pageRun(numbers);
  return numbers.length === 1 && !run.includes('–') ? `page ${run}` : `pages ${run}`;
};

const listOf = (parts: string[]): string => (parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

/** The page's words and frames, without its drawing (a drawing finishing is not an edit). */
const contentOf = (p: Page): string => {
  const { render: _render, ...rest } = p;
  return JSON.stringify(rest);
};

const isReady = (status: string | undefined) => status === 'ready';

/**
 * The server's copy of a message this tab sent, among the messages `after` has that `before` did not (RES-1): the one
 * with its words, as typed or with a note the server added after them ("[Photos assigned: …]", "[One image was
 * removed …]"), else the first new message a person typed rather than steered in (the server may have replaced the words
 * entirely, as it does for a message the content rules hid). The same rule the reducer uses when a stream brings the
 * server's copy: a new user message is this tab's bubble arriving. Null when no person's message is new.
 */
export function ownMessageIn(before: ComicDoc | null | undefined, after: ComicDoc, ownText: string): Msg | null {
  const known = new Set((before?.conversation ?? []).map((m) => m.id));
  const typed = after.conversation.filter((m) => m.role === 'user' && !known.has(m.id) && !m.steered);
  if (!typed.length) return null;
  const words = ownText.trim();
  if (words) {
    const same = typed.find((m) => {
      const t = (m.text || '').trim();
      return t === words || t.startsWith(`${words}\n\n[`);
    });
    if (same) return same;
  }
  return typed[0];
}

export interface AwayOptions {
  /** The words of a message this tab sent that the read may bring back (not someone else's): see ownMessageIn. */
  ownText?: string;
}

/** The line, or null when nothing the person would notice changed (or `after` is not newer). */
export function awayLine(before: ComicDoc | null | undefined, after: ComicDoc | null | undefined, opts: AwayOptions = {}): string | null {
  if (!before || !after || before.id !== after.id || after.rev <= before.rev) return null;
  const was = new Map(before.pages.map((p) => [p.id, p]));
  const finished: number[] = [];
  const changed: number[] = [];
  for (const p of after.pages) {
    const old = was.get(p.id);
    const drawn = isReady(p.render?.status) && (!old || !isReady(old.render?.status) || old.render?.asset?.path !== p.render?.asset?.path);
    if (drawn) finished.push(p.n);
    else if (!old || contentOf(old) !== contentOf(p)) changed.push(p.n);
  }
  const coverDone = isReady(after.cover?.render?.status) && (!isReady(before.cover?.render?.status) || before.cover?.render?.asset?.path !== after.cover?.render?.asset?.path);
  const known = new Set(before.conversation.map((m) => m.id));
  const fresh: Msg[] = after.conversation.filter((m) => !known.has(m.id) && (m.text || '').trim());
  // This tab's own message coming back (its words, or as the server rewrote them) is neither news nor someone else's.
  const ownId = opts.ownText !== undefined ? ownMessageIn(before, after, opts.ownText)?.id : undefined;
  const theirs = fresh.filter((m) => m.role === 'user' && m.id !== ownId);
  const messages = fresh.filter((m) => m.id !== ownId).length;
  const elsewhere = theirs.length > 0;

  const parts: string[] = [];
  if (elsewhere) {
    const pages = [...new Set([...changed, ...finished])];
    if (pages.length) parts.push(pagesWord(pages));
    if (coverDone) parts.push('the cover');
    if (messages) parts.push(`${messages} ${messages === 1 ? 'message' : 'messages'}`);
    return parts.length ? `Updated on another device: ${listOf(parts)}` : null;
  }
  if (finished.length) parts.push(`${pagesWord(finished)} finished`);
  if (coverDone) parts.push('the cover finished');
  if (changed.length && !finished.length) parts.push(`${pagesWord(changed)} changed`);
  if (messages) parts.push(`${messages} new ${messages === 1 ? 'message' : 'messages'}`);
  return parts.length ? `While you were away: ${listOf(parts)}` : null;
}
