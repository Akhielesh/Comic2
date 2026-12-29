// A comic whose key is not served the newest everyday image model yet is drawn with the one before it (jobs.ts
// stepBackModel). The studio made that choice, not the person, and only for the quality tiers that draw on the refused
// model: another quality keeps the model it names, and coming back finds the step back still in place. A model the
// person picks replaces it for every tier. A leaf, so the op kernel can read it on the first page load.

import type { QualityTier, Settings } from './doc.js';

/** settings.imageModelOverride at this quality. */
export const overrideFor = (settings: Pick<Settings, 'imageModelOverride' | 'imageModelStepBack'>, tier: QualityTier): string | undefined => {
  const back = settings.imageModelStepBack;
  return back ? (back.tiers.includes(tier) ? back.model : undefined) : settings.imageModelOverride;
};

/** The settings after a patch (the `settings` op): the step back follows the quality, and a picked model ends it. */
export const withSettingsPatch = (settings: Settings, patch: Partial<Settings>): Settings => {
  const next: Settings = { ...settings, ...patch };
  if (!next.imageModelStepBack || ('imageModelOverride' in patch && !patch.imageModelStepBack)) {
    delete next.imageModelStepBack;
    return next;
  }
  const override = overrideFor(next, next.quality);
  if (override) next.imageModelOverride = override;
  else delete next.imageModelOverride;
  return next;
};
