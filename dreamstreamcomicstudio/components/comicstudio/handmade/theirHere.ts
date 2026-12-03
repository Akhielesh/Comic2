// "Their page" (Handmade Books, the owner's readers): the handwritten pages behind the comic page(s) on screen. A spread
// shows two comic pages, so both pages' handwriting shows. No imports: the readers carry it without the story builder.

/** The handwritten pages (paths) of the comic pages on screen, in reading order, each once. [] when there are none. */
export const theirPagesHere = (map: Record<string, string[]> | undefined, pageIds: readonly string[]): string[] => {
  if (!map) return [];
  const out: string[] = [];
  for (const id of pageIds) for (const path of map[id] ?? []) if (!out.includes(path)) out.push(path);
  return out;
};
