// The words a Studio path puts in New comic (services/studioPaths.ts): loaded only when a path names New comic, so the
// story starters and the style presets stay out of the first load.

import { STORY_STARTERS } from '../components/comicstudio/ComicCreationWorkspace';
import { STORY_SEEDS } from '../components/comicstudio/start/StorySeeds';
import { withLookBrief } from '../components/comicstudio/library/originalLooks';
import { STYLE_PRESETS } from '../shared/comic/stylePresets';
import { HANDMADE_PRESET_ID } from '../shared/comic/handmadePreset';
import type { NewComicSeed } from './studioPaths';

/** A starter's words: the Full form's story starters and Simple start's picture seeds alike. */
export const starterWords = (id: string | undefined): string | undefined =>
  !id ? undefined : STORY_STARTERS.find((s) => s.story === id)?.prompt ?? STORY_SEEDS.find((s) => s.id === id)?.text;

/** A style preset's art direction, as New comic's look lines carry it ("Art direction: <name>. <what to draw>"). */
export const presetBrief = (id: string | undefined): string | undefined => {
  if (!id || id === HANDMADE_PRESET_ID) return undefined;
  const preset = STYLE_PRESETS.find((p) => p.id === id);
  return preset ? `Art direction: ${preset.name}. ${preset.spec.replace(/\s+/g, ' ').trim()}` : undefined;
};

/**
 * New comic's words for a path: the idea, then a starter's words, then the preset's art direction line (the same
 * replace rule as a Library look's lines). Null when nothing it names is known.
 */
export const newComicIdea = (seed: NewComicSeed): string | null => {
  const words = [seed.idea?.trim(), starterWords(seed.starter)].filter((w): w is string => !!w).join('\n\n');
  const brief = presetBrief(seed.preset);
  const idea = brief ? withLookBrief(words, brief) : words;
  return idea.trim() ? idea : null;
};
