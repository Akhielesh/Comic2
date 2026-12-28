// What a page holds, as a short stamp: a structure change's Undo, a proposal and an idea are offered only while the pages
// they name still match. A leaf (the chat's settle rules read it on every card), so it imports nothing but the hash.

import type { ComicDoc, Page } from '../doc.js';
import { hashString } from '../hash.js';

export const pageStamp = (page: Page | undefined): string =>
  page
    ? hashString(
        JSON.stringify([
          page.layout,
          page.render?.asset?.path ?? '',
          page.panels.map((p) => [p.id, p.size, p.shot, p.action, p.castIds, p.lines.map((l) => [l.id, l.kind, l.speakerId ?? '', l.text])])
        ])
      ).slice(0, 12)
    : '';

/** The stamps of these pages, by id. */
export const stampsOf = (doc: Pick<ComicDoc, 'pages'>, ids: readonly string[]): Record<string, string> =>
  Object.fromEntries(ids.slice(0, 40).flatMap((id): [string, string][] => {
    const page = doc.pages.find((p) => p.id === id);
    return page ? [[id, pageStamp(page)]] : [];
  }));

/** Every page named is still as it was stamped. */
export const stampsHold = (doc: Pick<ComicDoc, 'pages'>, stamps: Readonly<Record<string, string>> | undefined): boolean => {
  const ids = Object.keys(stamps ?? {});
  return ids.length > 0 && ids.every((id) => pageStamp(doc.pages.find((p) => p.id === id)) === stamps![id]);
};
