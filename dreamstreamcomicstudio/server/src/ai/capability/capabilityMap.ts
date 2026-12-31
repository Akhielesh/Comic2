// The short map of the app that rides on a turn. The model sees a handful of tools at a time; without this it took the
// ones it could not see for things the app cannot do, and said so.

import { ACCOUNTS, type AccountId } from './intents.js';
import type { CapabilityState } from './abilities.js';

/** The tool that opens the others (capability/toolbox.ts). */
export const TOOLBOX_NAME = 'open_toolbox';

const accountNames = (ids: readonly string[]): string =>
  ids
    .filter((id): id is AccountId => Object.hasOwn(ACCOUNTS, id))
    .map((id) => ACCOUNTS[id].name)
    .join(', ');

const PICTURE_LINE: Record<CapabilityState['picture'], string> = {
  draw: 'New pictures: generate_image draws them here.',
  offer: 'New pictures: offer_picture puts a draw button here with its price. It is the way to answer "draw me…".',
  none: ''
};

/** What the app can do on this turn, in about twelve hundred characters. */
export const capabilityMapBlock = (state: CapabilityState): string => {
  const linked = state.withheld ? '' : accountNames(state.linked);
  const unlinked = accountNames(state.connectable);
  const lines = [
    `WHAT THIS APP CAN DO. Your tools are a small part of it: ${TOOLBOX_NAME} brings any other into this same reply, by need or by name. Open it before you say something is not possible.`,
    '- Live: web pages, news, weather, markets, currency, places, routes, flights, flight status, things to buy.',
    '- Home and life: rent or buy and home loan sums, the night sky, medicine leaflets, product recalls, books, cars, PC game prices, recipes, whether a claim is true.',
    '- Pictures, charts, maps and video show as cards in this chat. Existing photos: image_search.',
    PICTURE_LINE[state.picture] && `- ${PICTURE_LINE[state.picture]}`,
    '- Files to keep: documents, spreadsheets, code packs, converted files; run_python runs real code.',
    '- Email drafts and event cards the person confirms; a reminder is an event card (calendar_create_events).',
    '- Keep watching: create_monitor makes a card that reads again whenever the person opens it.',
    '- A GitHub codespace or new repository: official_page opens it filled in, and the person finishes it there.',
    linked && `- Linked accounts: ${linked}.`,
    unlinked && `- Not linked yet: ${unlinked}. Asked about one, say it takes one tap on the Connect card shown under your answer${state.readsAccounts ? '' : ', and a model other than this one'}.`,
    'If something still cannot be done, say so in one line and give the closest thing that can. Never make up a result.'
  ];
  return `\n\n${lines.filter(Boolean).join('\n')}`;
};
