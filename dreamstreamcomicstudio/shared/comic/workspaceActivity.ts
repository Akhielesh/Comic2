import type { ComicDoc, RenderState } from './doc.js';
import { anyRenderBusy, needsYouOf, type NeedsWhy } from './attention.js';
import { canServeToOwner } from './safety.js';
import { stageFacts, type StageFacts } from './stage.js';

export type WorkAttention = NeedsWhy | 'interrupted' | 'render_failed';
export const FINISHED_KINDS = ['plan', 'pages', 'cover', 'sheets', 'looks', 'translation', 'reply', 'published'] as const;
export type FinishedKind = (typeof FINISHED_KINDS)[number];
export type FinishedWork = { kind: FinishedKind; at: number; count?: number };
/** Only coarse outcomes go into this private listing projection. No prompts, prices, messages, asset paths or signed URLs. */
export interface ComicWorkSummary {
  v: 1;
  attention: WorkAttention | null;
  working: boolean;
  finished: FinishedWork[];
  /** Where the comic stands (stage.ts): counts and keys only. Absent in summaries written before stages. */
  stage?: StageFacts;
  /**
   * PUB-2/PUB-3: this comic is a series or a collection (how many issues or stories it holds; a family shelf says so).
   * Absent on every comic.
   */
  set?: { kind: 'series' | 'collection'; count: number; family?: true; wrapper?: 'magazine' | 'anthology' | 'treasury' | 'zine' };
  /** PUB-2: this comic is issue `n` of the series `setId`. Absent on every comic not in one. */
  series?: { setId: string; n: number };
}

const SAFE_SET_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * A stored summary's series facts, read back whole or not at all (My comics and the side panel group by them; a
 * malformed value groups nothing, never guesses).
 */
export function readSetFacts(summary: { set?: unknown; series?: unknown } | null | undefined): Pick<ComicWorkSummary, 'set' | 'series'> {
  const out: Pick<ComicWorkSummary, 'set' | 'series'> = {};
  const set = summary?.set as { kind?: unknown; count?: unknown } | undefined;
  if (set && (set.kind === 'series' || set.kind === 'collection') && Number.isInteger(set.count) && (set.count as number) >= 0 && (set.count as number) <= 100) {
    const wrapper = (set as { wrapper?: unknown }).wrapper;
    out.set = {
      kind: set.kind,
      count: set.count as number,
      ...(set.kind === 'collection' && (set as { family?: unknown }).family === true ? { family: true as const } : {}),
      // A collection's wrapper, so My comics says "Magazine · 4 stories" (a zine and a magazine read differently).
      ...(set.kind === 'collection' && (wrapper === 'magazine' || wrapper === 'anthology' || wrapper === 'treasury' || wrapper === 'zine') ? { wrapper } : {})
    };
  }
  const series = summary?.series as { setId?: unknown; n?: unknown } | undefined;
  if (series && typeof series.setId === 'string' && SAFE_SET_ID.test(series.setId) && Number.isInteger(series.n) && (series.n as number) >= 1 && (series.n as number) <= 100) {
    out.series = { setId: series.setId, n: series.n as number };
  }
  return out;
}

export function summarizeComicWork(doc: ComicDoc): ComicWorkSummary {
  const finished: FinishedWork[] = [];
  let renderFailed = false;
  const renders = (kind: FinishedKind, targets: (RenderState | undefined)[]) => {
    let latest = 0;
    let count = 0;
    for (const render of targets) {
      if (render?.status === 'failed') renderFailed = true;
      const asset = render?.asset;
      if (!asset || asset.source !== 'generated' || !asset.at || !canServeToOwner(asset)) continue;
      count += 1;
      latest = Math.max(latest, asset.at);
    }
    if (count) finished.push({ kind, at: latest, count });
  };
  renders('pages', (doc.pages ?? []).map((page) => page.render));
  renders('cover', [doc.cover?.render]);
  renders('sheets', [...(doc.cast ?? []).map((person) => person.sheet), ...(doc.places ?? []).map((place) => place.sheet)]);
  renders('looks', (doc.style?.options ?? []).map((option) => option.render));

  let translatedAt = 0;
  for (const edition of Object.values(doc.i18n?.editions ?? {})) {
    for (const text of [...Object.values(edition?.lines ?? {}), ...Object.values(edition?.cover ?? {}), ...Object.values(edition?.brief ?? {})]) {
      if (text && text.status !== 'edited' && text.at > translatedAt) translatedAt = text.at;
    }
  }
  if (translatedAt) finished.push({ kind: 'translation', at: translatedAt });
  if (doc.publication?.status === 'live') finished.push({ kind: 'published', at: doc.publication.publishedAt });
  // Include a Director reply only after an actual request, never a canned welcome or a background notice.
  let requested = false;
  let replyAt = 0;
  let planAt = 0;
  for (const message of doc.conversation ?? []) {
    if (message.role === 'assistant' && message.cards?.some((card) => card.type === 'plan' || card.type === 'breakdown' && card.view === 'plan')) planAt = message.at;
    if (message.role === 'user') requested = true;
    else if (requested && !message.runAt && !message.cards?.length && message.text?.trim()) replyAt = message.at;
  }
  if (replyAt) finished.push({ kind: 'reply', at: replyAt });

  if (planAt && doc.pages.length) finished.push({ kind: 'plan', at: planAt });

  const need = needsYouOf(doc)?.why ?? (doc.directorDraft?.status === 'interrupted' ? 'interrupted' : doc.directorDraft?.status === 'review' && doc.planStatus === 'draft' ? 'plan' : null);
  const pointer = doc.memberOf?.find((p) => p.kind === 'series');
  return {
    v: 1, attention: need ?? (renderFailed ? 'render_failed' : null),
    working: anyRenderBusy(doc) || doc.directorDraft?.status === 'planning',
    finished: finished.sort((a, b) => b.at - a.at),
    // A series has no stages of its own (nothing is drawn in it): its card reads its issues instead.
    ...(doc.set
      ? {
          set: {
            kind: doc.set.kind,
            count: doc.set.members.length,
            ...(doc.set.family ? { family: true as const } : {}),
            ...(doc.set.kind === 'collection' && doc.set.wrapper ? { wrapper: doc.set.wrapper } : {})
          }
        }
      : { stage: stageFacts(doc) }),
    ...(pointer ? { series: { setId: pointer.setId, n: pointer.n } } : {})
  };
}
