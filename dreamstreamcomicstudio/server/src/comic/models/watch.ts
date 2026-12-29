// Which image models are new, retiring or gone, for the admin model console (Admin → Model Lab).
//
// Built from what the app already holds: OpenRouter's image list (catalog.ts S1, read when someone opens a page that
// needs it and kept six hours, never on a timer), our registry (shared/comic/models.ts) and the vendors' shutdown dates
// (shared/imageModelLifecycle.ts). It only reports. A model is offered, and a price is trusted, when a person adds it to
// the registry with its facts and their source (docs/infrastructure/CATALOG_MAINTENANCE.md).

import type { ModelWatch, WatchedImageModel } from '../../../../shared/comic/modelCatalog.js';
import { IMAGE_MODELS, NEW_MODEL_DAYS, modelRetirement, type ImageModelSpec } from '../../../../shared/comic/models.js';
import { RETIREMENTS_CHECKED_ON, imageModelRetirement, retirementWords } from '../../../../shared/imageModelLifecycle.js';
import type { OrImageModel } from './catalog.js';

const DAY_MS = 86_400_000;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const values = (m: OrImageModel, key: string): string[] => {
  const p = m.supported_parameters?.[key] as { values?: unknown } | undefined;
  return Array.isArray(p?.values) ? p.values.filter((v): v is string => typeof v === 'string') : [];
};
const maxOf = (m: OrImageModel, key: string): number | undefined => {
  const p = m.supported_parameters?.[key] as { max?: unknown } | undefined;
  return typeof p?.max === 'number' && Number.isFinite(p.max) ? p.max : undefined;
};

/** What OpenRouter's list says about a model we have no entry for (nothing is filled in when it is silent). */
const knownOf = (m: OrImageModel): string[] => {
  const sizes = values(m, 'resolution');
  const shapes = values(m, 'aspect_ratio');
  const refs = maxOf(m, 'input_references');
  return [
    ...(sizes.length ? [`Sizes ${sizes.join(', ')}`] : []),
    ...(refs === undefined ? [] : [refs > 0 ? `Up to ${refs} reference ${refs === 1 ? 'picture' : 'pictures'}` : 'No reference pictures']),
    ...(shapes.length ? [shapes.includes('2:3') ? 'Draws 2:3 pages' : 'No 2:3 pages'] : [])
  ];
};
const toCheckOf = (m: OrImageModel): string[] => [
  'Price for each size',
  ...(values(m, 'resolution').length ? [] : ['Sizes']),
  ...(maxOf(m, 'input_references') === undefined ? ['Reference pictures'] : []),
  'Terms on using your pictures',
  'One test page'
];

const usedBy = (spec: ImageModelSpec): string => (spec.pickable ? 'Offered in the picker' : 'Only comics already drawn with it');

const retiring = (spec: ImageModelSpec, listed: boolean, now: number): WatchedImageModel | undefined => {
  const r = modelRetirement(spec);
  const id = spec.routes.openrouter ?? spec.routes.gemini ?? spec.id;
  if (!r && listed && spec.lifecycle !== 'deprecated') return undefined;
  return {
    id,
    name: spec.nickname,
    status: 'retiring',
    known: [
      ...(r ? [retirementWords(r, now)] : listed ? ['Its maker calls it deprecated and gives no date yet.'] : ['OpenRouter no longer lists it.']),
      usedBy(spec)
    ],
    check: r
      ? [`Replacement: ${r.useName}`, 'Comics locked to it, before that day']
      : ["The maker's page for a shutdown date", ...(listed ? [] : ['Whether it still draws']), 'What takes its place']
  };
};

/** Pure: the report from one reading of OpenRouter's list (undefined = it could not be read, so nothing is called gone). */
export const buildModelWatch = (
  list: ReadonlyMap<string, OrImageModel> | undefined,
  opts: { now: number; fetchedAt?: string; stale?: boolean; registry?: readonly ImageModelSpec[] }
): ModelWatch => {
  const registry = opts.registry ?? IMAGE_MODELS;
  const ours = new Set(registry.flatMap((m) => (m.routes.openrouter ? [m.routes.openrouter] : [])));
  const unknown = [...(list?.values() ?? [])].filter((m) => !ours.has(m.id)).sort((a, b) => (b.created ?? 0) - (a.created ?? 0));
  const isRecent = (m: OrImageModel) => typeof m.created === 'number' && opts.now - m.created * 1000 < NEW_MODEL_DAYS * DAY_MS;

  const models: WatchedImageModel[] = [];
  for (const spec of registry) {
    const hit = retiring(spec, !list || !spec.routes.openrouter || list.has(spec.routes.openrouter), opts.now);
    if (hit) models.push(hit);
  }
  for (const m of unknown.filter(isRecent)) {
    const r = imageModelRetirement(m.id);
    models.push({ id: m.id, name: m.name ?? m.id, status: 'new', listedOn: day((m.created as number) * 1000), known: [...knownOf(m), ...(r ? [retirementWords(r, opts.now)] : [])], check: toCheckOf(m) });
  }
  return {
    models,
    alsoListed: unknown.filter((m) => !isRecent(m)).map((m) => m.name ?? m.id),
    read: !!list,
    ...(opts.fetchedAt ? { fetchedAt: opts.fetchedAt } : {}),
    stale: !!opts.stale,
    datesCheckedOn: RETIREMENTS_CHECKED_ON
  };
};
