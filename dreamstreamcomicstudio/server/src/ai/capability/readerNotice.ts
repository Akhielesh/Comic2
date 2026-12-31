// The notices under an answer are for the person reading it. A tool writes its notice for whoever runs the app too
// ("set this variable"), and that half stays in the capability log (ai/capabilities.ts), which has every notice whole.

import type { CapabilityNotice } from '../../../../apiTypes.js';

/** The name of a setting on the server: SOME_NAME, with at least one underscore. */
const SETTING_NAME = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/;
const NOT_SET_UP = /\bnot (?:configured|set up on)\b/i;
/** "No <service> key is set, so <what happens instead>." */
const NO_KEY_SO = /^No [\w .-]{2,40} key is set, so (.+)$/i;

const upperFirst = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

const plainMessage = (message: string): string => {
  const instead = NO_KEY_SO.exec(message)?.[1];
  if (instead && !SETTING_NAME.test(instead)) return upperFirst(instead);
  return SETTING_NAME.test(message) || NOT_SET_UP.test(message) ? 'One part of this is not set up here yet, so it was left out.' : message;
};

/** The notice as a person reads it: what happened, and a fix only when it is one they can carry out. */
export const readerNotice = <T extends Pick<CapabilityNotice, 'message' | 'fix'>>(notice: T): T => {
  const { fix, ...rest } = notice;
  const theirs = fix && !SETTING_NAME.test(fix) ? { fix } : {};
  return { ...rest, message: plainMessage(notice.message), ...theirs } as T;
};

/** The same for a list, each line once. */
export const readerNotices = (notices: CapabilityNotice[] | undefined): CapabilityNotice[] | undefined => {
  if (!notices?.length) return notices;
  const seen = new Set<string>();
  return notices.map(readerNotice).filter((n) => {
    const key = `${n.message}|${n.fix ?? ''}`;
    return seen.has(key) ? false : Boolean(seen.add(key));
  });
};
