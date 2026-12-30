// "Page 1 in 4 looks" (docs/features/comic-studio-v4.md § Choosing a look): the picture a person picks becomes that page,
// so nothing is drawn or paid twice. Pure, shared by the server (which keeps it) and every card that says so.
//
// Two facts are derived, never stored on the page:
//  - pageSigOf: what the page's own panels and words were. A look's picture may become the page only while they are the
//    same, whatever the look or the characters' pictures do meanwhile.
//  - isKeptLook: the page's current drawing is the look's own picture (one of the comic's looks, or its look picture).

import { hashString, scenesOf, stableStringify, type ComicDoc, type Line, type Page, type PageContinuity, type PanelDirection, type StyleOption } from './doc.js';

/**
 * What a line changes in a drawing: who speaks and how. Its words count only when they are drawn into the art; lettered
 * over it, a corrected word leaves the picture exactly right (as it does for every drawn page: doc.ts pageSpecTuple).
 */
const lineSig = (l: Line, inArt: boolean): unknown[] => [l.kind, l.speakerId ?? '', ...(inArt ? [l.text] : [])];

/**
 * Fingerprint of everything a drawing of this page shows except its look: the layout, the panels, who speaks, who is on
 * it and how they are described, where it happens, what carries over from the page before, its shape and its lettering
 * mode. Left out on purpose: the look itself (each picture has its own), its colours, and the characters' pictures (a
 * look is chosen before they are drawn).
 */
export const pageSigOf = (doc: ComicDoc, page: Page): string => {
  const castIds = new Set(page.panels.flatMap((p) => p.castIds));
  const placeIds = new Set(page.panels.map((p) => p.placeId).filter((id): id is string => !!id));
  const before = doc.pages.find((p) => p.n === page.n - 1);
  const { by: _by, ...continuity }: Partial<PageContinuity> = page.continuity ?? {};
  const inArt = doc.format.lettering === 'in_art';
  return hashString(
    stableStringify([
      page.layout,
      page.panels.map((p) => {
        const { by: _writer, ...direction }: Partial<PanelDirection> = p.direction ?? {};
        return [p.id, p.size, p.shot, p.angle ?? '', p.action, p.castIds, p.placeId ?? '', p.mood ?? '', direction, p.lines.map((l) => lineSig(l, inArt))];
      }),
      doc.cast.filter((c) => castIds.has(c.id)).map((c) => [c.id, c.name, c.look, c.kind ?? 'person', c.count ?? 1]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      doc.places.filter((p) => placeIds.has(p.id)).map((p) => [p.id, p.look]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      before?.panels.at(-1)?.action ?? '',
      continuity,
      page.continuity?.sceneId ? (scenesOf(doc).find((s) => s.id === page.continuity?.sceneId) ?? null) : null,
      doc.format.pageAspect,
      doc.format.lettering
    ])
  );
};

/** Whether a page's current drawing is a look's own picture: the person picked it, and nothing has drawn over it since. */
export const isKeptLook = (doc: Pick<ComicDoc, 'style'>, page: Pick<Page, 'id' | 'render'>): boolean => {
  const path = page.render.asset?.path;
  if (!path) return false;
  return doc.style.board?.path === path || doc.style.options.some((o) => o.pageId === page.id && o.render.asset?.path === path);
};

/** The look the comic uses now, when it is one of the drawn ones (its picture, else its name and words). */
export const chosenLookId = (doc: Pick<ComicDoc, 'style'>): string | null => {
  const { style } = doc;
  if (style.status !== 'locked') return null;
  const board = style.board?.path;
  const byPicture = board ? style.options.find((o) => o.render.asset?.path === board) : undefined;
  return (byPicture ?? style.options.find((o) => o.name === style.name && o.spec === style.spec))?.id ?? null;
};

const isBusyLook = (o: StyleOption): boolean => o.render.status === 'queued' || o.render.status === 'rendering';

/** The newest set of looks: the ones drawn for the same page (or the same small sample) as the last one asked for. */
export const newestLooks = (doc: Pick<ComicDoc, 'style'>): StyleOption[] => {
  const { options } = doc.style;
  const last = options[options.length - 1];
  return last ? options.filter((o) => (o.pageId ?? '') === (last.pageId ?? '')) : [];
};

/**
 * Whether a set of looks waits for the person's choice: at least one is drawn or on its way, and they have not chosen
 * since it was drawn (style.chosen). An older comic never said: there it waits only while the comic has no look at all.
 * A set where every picture failed waits for nothing (the card offers to try again).
 */
export const looksWaiting = (doc: Pick<ComicDoc, 'style'>): boolean => {
  const { style } = doc;
  const drawn = style.options.some((o) => isBusyLook(o) || (o.render.status === 'ready' && !!o.render.asset?.path));
  return drawn && (style.chosen === false || (style.chosen == null && !style.spec));
};

/**
 * Whether the look choice is open in the chat right now: looks are drawing, or the newest look card still waits. The
 * person's next message closes it, whatever they said, so nothing (the Book card) can wait on it for ever.
 */
export const lookChoiceOpen = (doc: Pick<ComicDoc, 'style' | 'conversation'>): boolean => {
  if (!looksWaiting(doc)) return false;
  if (doc.style.options.some(isBusyLook)) return true;
  for (let i = doc.conversation.length - 1; i >= 0; i -= 1) {
    const m = doc.conversation[i];
    if (m.role === 'user') return false;
    if (m.cards?.some((c) => c.type === 'style_choice')) return true;
  }
  return false;
};

/** Trying looks again that did not draw. */
export interface LookRetry {
  /** What each picture is priced and drawn as: a page's look is that page. */
  kind: 'page' | 'style_option';
  count: number;
  action: { type: 'render_style_options'; directions: { name: string; spec: string }[]; pageId?: string };
}

/** The way to try these looks again, each as what it was: small samples together, a page's looks as that page. */
export const lookRetries = (options: readonly StyleOption[]): LookRetry[] => {
  const byPage = new Map<string, StyleOption[]>();
  for (const o of options) if (o.name && o.spec) byPage.set(o.pageId ?? '', [...(byPage.get(o.pageId ?? '') ?? []), o]);
  return [...byPage].map(([pageId, list]) => ({
    kind: pageId ? 'page' : 'style_option',
    count: list.length,
    action: { type: 'render_style_options', directions: list.map((o) => ({ name: o.name, spec: o.spec })), ...(pageId ? { pageId } : {}) }
  }));
};
