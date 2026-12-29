// The planning switches (docs/infrastructure/ENV_MATRIX.md): each is a stage, off | admins | all, read once per request.
// Unset or unreadable = 'off' = the plan is asked for exactly as before. Watching a plan part by part, keeping edits made
// while it is written, one plan card and another format are free software and have no switch.
import { parseFlagStage, stageAllows } from '../../../shared/comic/capabilities.js';

export const PLAN_FLAG_ENV = {
  /** Read the writer's reply as it streams, so a page appears as soon as it is written. The request asks for the same words. */
  stream: 'COMIC_PLAN_STREAM',
  /** Story shapes: the writer is told how this kind of story is paced (shared/comic/storyShape.ts). Changes what is asked. */
  shapes: 'COMIC_STORY_SHAPES',
  /** Longer or shorter on a comic that has pages: the writer is asked for the new pages only (shared/comic/reshape.ts). */
  length: 'COMIC_BOOK_LENGTH'
} as const;
export type PlanFlag = keyof typeof PLAN_FLAG_ENV;

type Env = Readonly<Record<string, string | undefined>>;

export const planFlagOn = (flag: PlanFlag, isAdmin: boolean, env: Env = process.env): boolean =>
  stageAllows(parseFlagStage(env?.[PLAN_FLAG_ENV[flag]], 'off'), isAdmin === true);
