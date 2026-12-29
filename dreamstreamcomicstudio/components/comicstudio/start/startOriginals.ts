// The Studio Original behind a start's lines ("Start a comic like this", "Use this page design"), so New comic can show
// that book's picture and name instead of a paragraph of art direction.

import { ORIGINAL_SLUGS } from '../../../shared/comic/originals';
import { KIT_KEYS, kitOf, type PublishableOriginalKey } from '../../../shared/comic/originalStyles';
import type { StartLines } from '../../../shared/comic/startLines';
import { originalLook } from '../library/originalLooks';

export interface StartOriginal {
  key: PublishableOriginalKey;
  title: string;
  thumb: string;
}
const of = (key: string | undefined): StartOriginal | undefined => {
  const kit = kitOf(key);
  return kit && { key: kit.key, title: kit.title, thumb: kit.thumb };
};

/** The book whose own Art direction line these lines still carry, word for word. */
export const originalOfLook = (lines: StartLines): StartOriginal | undefined =>
  lines.art ? of(KIT_KEYS.find((key) => originalLook(ORIGINAL_SLUGS[key])?.brief.split('\n').includes(lines.art!))) : undefined;

/** The book whose page design these lines name. */
export const originalOfDesign = (lines: StartLines): StartOriginal | undefined => of(/^design:\s+(\S+)\s*$/i.exec(lines.design ?? '')?.[1]);
