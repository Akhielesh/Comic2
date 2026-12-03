// The voice a comic's conversation implies (docs/features/simple-creation.md). Shared by the server (every Director
// turn) and the client (useVoice: the live draft folds and the chips cap the same way the server will), so the two
// never disagree about who is talking. Pure; nothing here is stored.

import type { ComicDoc, Msg } from './doc.js';
import { deriveVoice, latestStatedAge, writingSignals, type SignalText, type Voice, type VoiceChoice } from './voice.js';

/** How far back the person's own messages are read for a stated age and writing signals. */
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

/** Whether the newest age the person stated in this comic (this message included) is under 13. Recomputed every turn. */
export const statedYoungIn = (doc: Pick<ComicDoc, 'conversation'> | null | undefined, text = ''): boolean => {
  const texts = signalTextsOf(doc).filter((m) => !m.option).map((m) => m.text);
  if (text.trim()) texts.push(text);
  const age = latestStatedAge(texts);
  return age !== null && age < YOUNG_AGE;
};

export interface DocVoiceInputs {
  /** COMIC_SIMPLE admits this person (caps.simple). */
  simpleOn: boolean;
  /** An under-13 account (caps.youngCreator). */
  youngCreator?: boolean;
  /** The account preference (Preferences; the hint's `voice`). Absent = Automatic. */
  preference?: VoiceChoice;
}

/** The voice for this person on this comic (`text`: the message being answered, when there is one). */
export const voiceOfDoc = (i: DocVoiceInputs, doc: Pick<ComicDoc, 'conversation' | 'settings'> | null | undefined, text = ''): Voice => {
  if (!i.simpleOn) return 'balanced';
  const msgs = signalTextsOf(doc);
  if (text.trim()) msgs.push({ text });
  return deriveVoice({
    simpleOn: true,
    choice: doc?.settings?.voice,
    preference: i.preference,
    youngCreator: i.youngCreator === true,
    statedYoung: statedYoungIn(doc, text),
    lean: writingSignals(msgs)
  });
};
