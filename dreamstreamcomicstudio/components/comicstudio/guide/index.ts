// Client feature module "guide" (pro plan §10 Wave 3; C6 GUIDE), filled by fn-coach (docs/features/first-comic-coach.md):
// the first-comic coach (the trail line under the header and the one-time tips) and the Studio guide inside the comic.
// They are studio chrome, not a card, tab, header slot or admin section, so the studio mounts them itself
// (ComicStudio.tsx) and this module still registers nothing: features.ts leaves it out of featureModules() and every
// registry is exactly what it was.

import type { FeatureModule } from '../extensions';

export const feature: FeatureModule = {};

export { CoachLine } from './CoachLine';
export { StudioGuideSheet, StudioGuideBody } from './StudioGuideSheet';
export { useCoach, type Coach } from './useCoach';
export { EditorCoachTipContext, useEditorCoachTip, type EditorCoachTip } from './editorTip';
export * from './guideModel';
