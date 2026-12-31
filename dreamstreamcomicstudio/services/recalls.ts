// What the recall card does beyond the browser: look things up again. Only the words needed to find a thing are sent
// (what it is, its brand, a vehicle's year), never the model, the lot or anything else on the person's list.
import type { RecallAnswer, RecallArea, RecallThing, RecallWatchArtifact } from '../apiTypes';
import type { BelongingsData, OwnedThing } from '../shared/board/data/types';
import { fitAnswer, keepCheck, questionFor } from '../shared/recalls/things';

/** Things in one request: the tool's own limit. */
export const THINGS_AT_ONCE = 6;

/** One answer for each thing, in the same order. Throws when the check itself could not be made. */
export const checkRecalls = async (things: readonly RecallThing[], areas: readonly RecallArea[]): Promise<RecallAnswer[]> => {
  const { refreshArtifact } = await import('./chatApi');
  const { artifacts, notice } = await refreshArtifact('check_recalls', { things: [...things], countries: [...areas] });
  const data = artifacts.find((a) => a.type === 'recall_watch')?.data as RecallWatchArtifact | undefined;
  if (data?.answers?.length !== things.length) throw new Error(notice?.message ?? 'The recall check did not answer.');
  return data.answers;
};

/** The change that keeps what a check found for some of the person's things, each read with its own model and lot. */
export const keepAnswers = (things: readonly OwnedThing[], answers: readonly RecallAnswer[], areas: readonly RecallArea[]) => (d: BelongingsData): BelongingsData =>
  things.reduce((now, t, i) => {
    // As it is on the list now: it may have been edited while the check ran.
    const mine = now.things.find((x) => x.id === t.id);
    return mine ? keepCheck(now, t.id, fitAnswer(mine, answers[i]), areas) : now;
  }, d);

export const questionsFor = (things: readonly OwnedThing[]): RecallThing[] => things.map(questionFor);
