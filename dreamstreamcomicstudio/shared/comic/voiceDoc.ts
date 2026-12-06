// The voice a comic's conversation implies (docs/features/simple-creation.md). Shared by the server (every Director
// turn) and the client (useVoice: the live draft folds and the chips cap the same way the server will), so the two
// never disagree about who is talking. Pure; nothing here is stored.

import type { ComicDoc, Msg } from './doc.js';
import { deriveVoice, isPaste, latestStatedAge, writingSignals, type SignalText, type Voice, type VoiceChoice } from './voice.js';

/** How far back the person's own messages are read for writing signals (a stated age reads every message the comic holds). */
export const VOICE_HISTORY = 40;
/** A stated age below this makes the turn young and clamps its rating to PG (owner decision #2). */
export const YOUNG_AGE = 13;

const norm = (s: unknown): string => (typeof s === 'string' ? s.toLowerCase().replace(/\s+/g, ' ').trim() : '');

/** Whether `text` is one of the taps the assistant message before it offered (an option, a chip): the studio's words. */
const answersOffer = (text: string, prev: Msg | undefined): boolean => {
  const t = norm(text);
  if (!t || !prev) return false;
  for (const card of prev.cards || []) {
    if (card.type === 'options' && card.choices.some((c) => norm(c.label) === t || norm(c.reply) === t)) return true;
  }
  if ((prev.nextSteps || []).some((s) => norm(s.say ?? s.label) === t || norm(s.label) === t)) return true;
  return (prev.suggestions || []).some((s) => norm(s) === t);
};

/** The person's own messages in this comic (oldest first), each marked when it only tapped an offer. */
export const signalTextsOf = (doc: Pick<ComicDoc, 'conversation'> | null | undefined, limit = VOICE_HISTORY): SignalText[] => {
  const conv = Array.isArray(doc?.conversation) ? doc!.conversation : [];
  const out: SignalText[] = [];
  let prev: Msg | undefined;
  for (const m of conv) {
    if (m?.role === 'assistant') prev = m;
    else if (m?.role === 'user' && typeof m.text === 'string' && m.text.trim()) out.push({ text: m.text, ...(answersOffer(m.text, prev) ? { option: true } : {}) });
  }
  return out.slice(-limit);
};

/** Whether `text` answers what the newest assistant message offered (an option, a chip): the studio's words, not the
 *  person's ("Keep it simple" tapped on a question about the background is an answer, never a way of talking). */
export const answersLastOffer = (doc: Pick<ComicDoc, 'conversation'> | null | undefined, text: string): boolean => {
  const conv = Array.isArray(doc?.conversation) ? doc!.conversation : [];
  for (let i = conv.length - 1; i >= 0; i -= 1) if (conv[i]?.role === 'assistant') return answersOffer(text, conv[i]);
  return false;
};

/**
 * This comic's typed messages plus `text` (the message being answered), once: a turn whose message is already in the
 * conversation (the Director's) never counts it twice.
 */
const withCurrent = (msgs: SignalText[], text: string): SignalText[] => {
  if (!text.trim()) return msgs;
  const last = msgs[msgs.length - 1];
  return last && last.text === text ? msgs : [...msgs, { text }];
};

/**
 * Whether the newest age the person stated in this comic (this message included) is under 13. Recomputed every turn
 * from every message the comic holds (never only the last VOICE_HISTORY: a long chat keeps its PG clamp and young
 * voice); nothing is stored. Pastes (a script, notes) and option taps never state the person's age.
 */
export const statedYoungIn = (doc: Pick<ComicDoc, 'conversation'> | null | undefined, text = ''): boolean => {
  const texts = withCurrent(signalTextsOf(doc, Number.MAX_SAFE_INTEGER), text)
    .filter((m) => !m.option && !isPaste(m.text))
    .map((m) => m.text);
  const age = latestStatedAge(texts);
  return age !== null && age < YOUNG_AGE;
};

/**
 * A young creator (owner decisions #1-#4): an under-13 account, or a young age said in this comic. The protections
 * follow the person, not the voice they chose: no personal details asked, no Library suggested, "Ask a grown-up for
 * more" when the allowance runs out.
 */
export const youngPersonIn = (youngCreator: boolean, doc: Pick<ComicDoc, 'conversation'> | null | undefined, text = ''): boolean =>
  youngCreator || statedYoungIn(doc, text);

/**
 * The kids' finishing touches and next steps (fn-premiere: the "While it draws" kids card, the premiere's Read it again ·
 * Read to me · Make another): a young person (above), or anyone writing in the young or simple voice.
 */
export const kidsFinishFor = (youngCreator: boolean, doc: Pick<ComicDoc, 'conversation'> | null | undefined, voice: string): boolean =>
  youngPersonIn(youngCreator, doc) || voice === 'young' || voice === 'simple';

export interface DocVoiceInputs {
  /** COMIC_SIMPLE admits this person (caps.simple). */
  simpleOn: boolean;
  /** An under-13 account (caps.youngCreator). */
  youngCreator?: boolean;
  /** The account preference (Preferences; the hint's `voice`). Absent = Automatic. */
  preference?: VoiceChoice;
  /** How many words typing help fixed in the message this turn answers (the hint's `fixed`, KID-5). */
  fixed?: number;
}

/** The voice for this person on this comic (`text`: the message being answered, when there is one). */
export const voiceOfDoc = (i: DocVoiceInputs, doc: Pick<ComicDoc, 'conversation' | 'settings'> | null | undefined, text = ''): Voice => {
  if (!i.simpleOn) return 'balanced';
  const msgs = withCurrent(signalTextsOf(doc), text);
  // Typing help's count belongs to the message this turn answers: the newest of the person's own (never stored).
  const last = msgs[msgs.length - 1];
  if (last && typeof i.fixed === 'number' && i.fixed > 0) msgs[msgs.length - 1] = { ...last, fixed: i.fixed };
  return deriveVoice({
    simpleOn: true,
    choice: doc?.settings?.voice,
    preference: i.preference,
    youngCreator: i.youngCreator === true,
    statedYoung: statedYoungIn(doc, text),
    lean: writingSignals(msgs)
  });
};
