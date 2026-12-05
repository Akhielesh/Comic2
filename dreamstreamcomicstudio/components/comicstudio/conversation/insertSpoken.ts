/**
 * Put spoken words into a draft where the person left the cursor: they replace the selection (or go in at the
 * caret), joined by one space to the text on each side unless that side is empty or already ends in white space.
 * Returns the new draft and where the caret goes (just after the words). The studio composer and New comic's Simple
 * start (start/SimpleStart.tsx) both use it; its own module so New comic does not load the composer.
 */
export const insertSpoken = (draft: string, words: string, sel?: { start: number; end: number } | null): { text: string; caret: number } => {
  const clamp = (n: number) => Math.max(0, Math.min(draft.length, Number.isFinite(n) ? n : draft.length));
  const start = sel ? clamp(Math.min(sel.start, sel.end)) : draft.length;
  const end = sel ? clamp(Math.max(sel.start, sel.end)) : draft.length;
  const before = draft.slice(0, start);
  const after = draft.slice(end);
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const trail = after && !/^\s/.test(after) ? ' ' : '';
  const head = `${before}${lead}${words}`;
  return { text: `${head}${trail}${after}`, caret: head.length };
};
