// The message that carries a card: registry cards receive it, and a Picked card names it when a tile is tapped
// (pick_option). One helper so CardRenderer and OptionsCard never walk the conversation two ways.

import type { ComicDoc, Msg } from '../../../../shared/comic/doc';

/** The newest message whose cards include `cardId`, or undefined. */
export const messageOf = (doc: Pick<ComicDoc, 'conversation'> | null | undefined, cardId: string): Msg | undefined => {
  const list = doc?.conversation;
  if (!list) return undefined;
  for (let i = list.length - 1; i >= 0; i -= 1) if (list[i].cards?.some((c) => c.id === cardId)) return list[i];
  return undefined;
};
