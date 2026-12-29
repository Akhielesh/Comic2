// Why a tile could not load, in words a person can act on. Never the raw error.

export interface TileFailure {
  /** One short sentence. */
  text: string;
  /** What to do next: try the same thing again, or change what the tile asks for. */
  fix: 'retry' | 'edit' | 'signin';
  /** Nothing is wrong with the tile: the device is offline or the person is signed out. It never counts against it. */
  passing?: true;
}

const looksInternal = (s: string) => /[{}<>]|https?:|\b(undefined|null|NaN|TypeError|ECONN|fetch|JSON|syntax|schema|uuid|HTTP)\b|_/.test(s);
/** Tool text is often written for the model ("Tell the user ..."). That is not a sentence to show. */
const forTheModel = (s: string) => /\bthe (user|person)\b|\bsay so\b|\b(suggest|do not|don't) (invent|guess|make up|opening)|\btool\b/i.test(s);

/** The read failed: no answer, or an error answer. */
export const describeReadError = (cause: unknown, online = true): TileFailure => {
  const status = (cause as { status?: unknown } | null)?.status;
  const text = String((cause as Error | null)?.message ?? '').toLowerCase();
  if (!online) return { text: 'You are offline.', fix: 'retry', passing: true };
  if (status === 401 || /sign(ed)? in|unauthori[sz]ed|\b401\b/.test(text)) return { text: 'Sign in again to load this.', fix: 'signin', passing: true };
  if (status === 429 || /too many|rate limit|\b429\b/.test(text)) return { text: 'Too many requests just now. Try again in a minute.', fix: 'retry' };
  if (/failed to fetch|network|load failed|connection/.test(text)) return { text: 'The connection dropped.', fix: 'retry' };
  if (/timed? ?out|aborted/.test(text)) return { text: 'The source took too long to answer.', fix: 'retry' };
  return { text: 'The source did not answer.', fix: 'retry' };
};

/** The read worked but brought nothing to show. The tool's own reason is used when it is written for people. */
export const describeEmptyRead = (reason: string | undefined): TileFailure => {
  const said = (reason ?? '').trim().split('\n')[0];
  if (said && said.length <= 160 && !looksInternal(said) && !forTheModel(said)) {
    const passing = /busy|rate.?limit|later|temporar|unavailable|timed? ?out|did not answer|didn't answer|right now/i.test(said);
    return { text: /[.!?]$/.test(said) ? said : `${said}.`, fix: passing ? 'retry' : 'edit' };
  }
  return { text: 'Nothing came back for this. Check what the tile asks for.', fix: 'edit' };
};
