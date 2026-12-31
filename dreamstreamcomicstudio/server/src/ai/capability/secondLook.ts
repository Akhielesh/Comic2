// What a turn does about a finished answer that says "I can't" when the app can (denialCheck.ts finds it). Once per
// turn, either the model is asked again with the right tool on the table, inside the usage held for the turn, or the
// person gets a card that does it. Nothing here writes an answer, and nothing here overrules a refusal: the model may
// keep its answer, and a picture is only ever offered by the model itself.

import { logger } from '../../lib/logger.js';
import type { ChatTool } from '../tools/types.js';
import { abilityById, toolsForAbility, type AbilityId, type CapabilityState } from './abilities.js';
import { toolsAsText } from './toolbox.js';

/**
 * CHAT_SECOND_LOOK: 'on' (default) asks the model once more, 'card' only shows the card, 'off' leaves answers alone.
 */
export const secondLookMode = (): 'on' | 'card' | 'off' => {
  const set = (process.env.CHAT_SECOND_LOOK || '').trim().toLowerCase();
  return set === 'off' || set === 'card' ? set : 'on';
};

/** The tools to ask again with. None when the card does the whole job by itself: a page on GitHub. */
export const toolsToLookWith = (id: AbilityId, state: CapabilityState): string[] => {
  if (id === 'official') return [];
  return toolsForAbility(abilityById(id), state).slice(0, 2);
};

/** What the model reads before it answers again. `asText` for tools it has to be shown in words (the JSON protocol). */
export const lookAgainNote = (tools: readonly string[], asText: readonly ChatTool[] = []): string =>
  `(From the app, not from the person.) That answer says this cannot be done here. If a missing tool was the only reason: ${tools.join(' and ')} ${tools.length > 1 ? 'are' : 'is'} on the table now, so use ${tools.length > 1 ? 'the one that fits' : 'it'} and answer the person's message from the result, without an apology. If there was another reason not to do it (it could hurt someone, it is private to someone else, it is not allowed), keep to that: do not use a tool for it, say in a line that you will not do it, and offer something you can do. Do not mention this note.${asText.length ? `\n${toolsAsText(asText)}` : ''}`;

/** Under an answer that stays as it is while the card below does what it said could not be done. */
export const correctionLine = (id: AbilityId, connects: boolean): string =>
  connects
    ? 'It can be done here once that account is connected: use the card below.'
    : id === 'official'
      ? 'The last step is on GitHub: the card below opens it with the details filled in.'
      : 'It can be done here after all: use the card below.';

/** Counted for the operator, with no word of the chat in it. */
export const logFalseDenial = (capability: AbilityId, outcome: 'asked_again' | 'still_denied' | 'card' | 'left'): void => {
  logger.info('false_denial_caught', { capability, outcome });
};
