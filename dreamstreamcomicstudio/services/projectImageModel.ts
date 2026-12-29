// The image model a classic Studio project goes on drawing with.
//
// Only the comic studio locks a comic to its model. A classic project has no lock: with no model chosen in Settings its
// panels, sheets and covers are drawn on the everyday default, so a new default would change the look (and the price) of
// a project that is half drawn. The model that drew each panel is on record, though: generateImage writes it to the
// project's artifacts. So a project with drawn panels keeps the model its latest panel was drawn with for as long as that
// model is served (after that, shared/imageModelLifecycle.ts names the replacement and its note says so). When there is
// no such model on record the person is told once which model draws now and what an image costs.
// A model somebody chose in Settings always wins; this only takes the place of the default.

import type { ComicPanel, GenerationArtifact, ImageResolution } from '../types';
import { getModelForTask } from './appSettings';
import { createSystemNotification, loadArtifactsForProject } from './db';
import { GEMINI_IMAGE_MODEL_ID, getImageModelById } from './imageModels';
import { getSelectedImageModel } from './modelSelection';

type Drawn = Pick<ComicPanel, 'imageId' | 'imageUrl'>;

const PANEL_STAGES = new Set(['panel', 'panel_regen']);
/** 'google/gemini-2.5-flash-image' (what OpenRouter answers with) and 'gemini-2.5-flash-image' are one model. */
const bareId = (id: string): string => id.trim().replace(/^(google|models)\//, '');

/**
 * A model a project may keep by itself: one this studio draws with, that takes reference pictures, and that needs no
 * plan of its own (Nano Banana Pro is dearer, so somebody has to choose it).
 */
const keepable = (id: string): boolean => {
  const model = getImageModelById(id);
  return Boolean(model?.supportsReferences && !model.minimumPlanTier);
};

/**
 * Pure: what the record says about a project's panels. `keep`: the model of the latest one drawn with a model the project
 * can go on with (a drawing that fell back to another model counts only when there is no other). `last`: the latest one's.
 */
export const panelModelsOnRecord = (artifacts: readonly GenerationArtifact[]): { keep?: string; last?: string } => {
  const drawn = artifacts
    .filter((a) => a.type === 'image' && a.success !== false && !!a.outputImageId && !!a.model && PANEL_STAGES.has(a.stage || ''))
    .sort((a, b) => b.timestamp - a.timestamp);
  const usable = drawn.filter((a) => keepable(bareId(a.model)));
  const keep = usable.find((a) => !a.fallbackOccurred) ?? usable[0];
  return { ...(keep ? { keep: bareId(keep.model) } : {}), ...(drawn[0] ? { last: bareId(drawn[0].model) } : {}) };
};

type CostWords = typeof import('./costDisplay');
type Allowance = typeof import('./usageAllowance');

const told = new Set<string>();

/** "Each one costs about $0.07." · "Each one costs about 2% of your usage." · "Each one uses a little of your usage." */
const costSentence = (usd: number, { UNKNOWN_USAGE_SHARE, costContextFromAllowance, formatCostForUser }: CostWords, { getLastAllowanceStatus }: Allowance): string => {
  const cost = formatCostForUser(usd, costContextFromAllowance(getLastAllowanceStatus()));
  if (cost === UNKNOWN_USAGE_SHARE) return `Each one ${cost}.`;
  return `Each one costs ${cost.startsWith('<') ? `less than ${cost.slice(1)}` : `about ${cost.replace(/^≈/, '')}`}.`;
};

/**
 * Said once a visit to a project: which model draws now, and what one image costs. Best effort, never throws. The model
 * catalogue and the cost words load here, when there is something to say: this module is in every page's first load.
 */
const tellModelChanged = async (projectId: string, last: string | undefined, resolution: ImageResolution | undefined): Promise<void> => {
  if (told.has(projectId)) return;
  told.add(projectId);
  const [{ getImageModel, imageJobUsd, nearestResolution }, words, allowance] = await Promise.all([
    import('../shared/comic/models'),
    import('./costDisplay'),
    import('./usageAllowance')
  ]);
  const spec = getImageModel(GEMINI_IMAGE_MODEL_ID);
  if (!spec) return;
  const before = last ? getImageModelById(last)?.label ?? last : undefined;
  const size = nearestResolution(spec, resolution === '2K' || resolution === '4K' ? resolution : '1K');
  await createSystemNotification(
    `${before ? `This project's earlier panels were drawn with ${before}.` : "We have no record of which model drew this project's earlier panels."}` +
      ` New images use ${spec.nickname}. ${costSentence(imageJobUsd(spec, size, 'panel'), words, allowance)}`,
    { projectId, stage: 'panel' }
  );
};

/** generateImage options that keep a project's own model (empty: draw as before). */
export type KeptModel = { lockedModelId?: string; keepsProjectModel?: true };

/**
 * The options for a step (`task`, as appSettings getModelForTask reads it) of a project with these panels. Empty when
 * nothing is drawn yet, or when somebody chose the model: in Settings, or on the Models page for their own key.
 */
export const keepProjectModel = async (
  task: string,
  project: { id: string | undefined; panels: readonly Drawn[] | undefined; resolution?: ImageResolution }
): Promise<KeptModel> => {
  if (!project.id || !(project.panels ?? []).some((p) => Boolean(p.imageId || p.imageUrl))) return {};
  const chosen = getImageModelById(getModelForTask(task));
  // Panels are always drawn from references, so a chosen model that takes none (Ideogram) was never the one drawing them.
  if ((chosen && (chosen.supportsReferences || task !== 'panel')) || getSelectedImageModel()) return {};
  let record: ReturnType<typeof panelModelsOnRecord> = {};
  try {
    record = panelModelsOnRecord(await loadArtifactsForProject(project.id));
  } catch {
    /* no record: said below */
  }
  if (record.keep) return { lockedModelId: record.keep, keepsProjectModel: true };
  void tellModelChanged(project.id, record.last, project.resolution).catch(() => undefined);
  return {};
};

/** Tests only. */
export const __resetProjectImageModel = (): void => told.clear();
