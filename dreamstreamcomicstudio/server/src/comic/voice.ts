// How the Director talks to this person, this turn (simple-creation.md). The voice is derived every turn from the comic's
// own choice, the account preference (hint.voice), an under-13 account, a stated young age and how the person writes,
// and never stored except as the comic's explicit choice (doc.settings.voice). COMIC_SIMPLE off (caps.simple false):
// always balanced, and every studio line reads its original wording.

import type { ComicDoc, Msg } from '../../../shared/comic/doc.js';
import { hintPageId, type StudioFocus, type StudioHint } from '../../../shared/comic/events.js';
import { simpleOn, youngCreatorOf } from '../../../shared/comic/capabilities.js';
import { minRating, type ContentRating } from '../../../shared/comic/safety.js';
import {
  deriveVoice,
  latestStatedAge,
  turnIntentOf,
  voiceProfile,
  writingSignals,
  type SignalText,
  type TurnIntent,
  type Voice,
  type VoiceProfile
} from '../../../shared/comic/voice.js';
import type { StudioContext } from './types.js';
import { studioLine, type LineKey, type LineVars } from './voice/lines/index.js';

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

/** The turn's rating: a stated young age lowers it to PG at most (never raises it; nothing is stored). */
export const turnRating = (rating: ContentRating, doc: Pick<ComicDoc, 'conversation'> | null | undefined, text = ''): ContentRating =>
  statedYoungIn(doc, text) ? minRating(rating, 'PG') : rating;

export interface TurnVoice {
  voice: Voice;
  profile: VoiceProfile;
  /** Seeds which variant a studio line reads (absent with the voices off: every line reads its original wording). */
  seed?: string;
}

type VoiceCtx = Pick<StudioContext, 'caps' | 'hint'>;

/** The voice for this person on this comic (`text`: the message this turn answers, when there is one). */
export const voiceFor = (ctx: VoiceCtx, doc: Pick<ComicDoc, 'conversation' | 'settings'> | null | undefined, text = ''): Voice => {
  const on = simpleOn(ctx.caps);
  if (!on) return 'balanced';
  const msgs = signalTextsOf(doc);
  if (text.trim()) msgs.push({ text });
  return deriveVoice({
    simpleOn: true,
    choice: doc?.settings?.voice,
    preference: ctx.hint?.voice,
    youngCreator: youngCreatorOf(ctx.caps),
    statedYoung: statedYoungIn(doc, text),
    lean: writingSignals(msgs)
  });
};

/** The voice, its profile on this surface, and the seed for studio lines (`seed`: the turn or message id). */
export const turnVoiceOf = (ctx: VoiceCtx, doc: Pick<ComicDoc, 'conversation' | 'settings'> | null | undefined, opts: { text?: string; seed?: string } = {}): TurnVoice => {
  const voice = voiceFor(ctx, doc, opts.text || '');
  const profile = voiceProfile(voice, ctx.hint?.surface ?? 'desktop');
  return { voice, profile, ...(simpleOn(ctx.caps) && opts.seed ? { seed: opts.seed } : {}) };
};

/** One studio line in this person's voice (the original wording with the voices off). */
export const sayLine = (ctx: VoiceCtx, doc: Pick<ComicDoc, 'conversation' | 'settings'> | null | undefined, key: LineKey, vars: LineVars = {}, seed?: string): string => {
  const { voice, seed: s } = turnVoiceOf(ctx, doc, { seed });
  return studioLine(key, voice, vars, s);
};

/** What a message asks for, with this comic's names (a cast name, a place, the title) never read as a side question. */
export const turnIntentFor = (doc: ComicDoc | null | undefined, text: string): TurnIntent => {
  const names = [
    ...(doc?.cast || []).map((c) => c?.name),
    ...(doc?.places || []).map((p) => p?.name),
    doc?.brief?.title
  ].filter((n): n is string => typeof n === 'string' && n.trim().length >= 2);
  return turnIntentOf(text, { names });
};

// ── VOICE block (the director's prompt) ──────────────────────────────────────

/** Three sample replies per voice: how it sounds, never a price (a governed person never reads dollars). */
const SAMPLES: Readonly<Record<Voice, readonly [string, string, string]>> = {
  young: ['Done! Mia has a red cape now.', 'I made the dragon green. You can change it!', 'Your 2 pages are planned. Say draw when you are ready.'],
  simple: ['Done — Mia’s cape is red now.', 'I picked a bright cartoon look; say if you want another.', 'Two pages are planned. Say draw when ready.'],
  balanced: ['Got it — Mia’s cape is red now.', 'Page 2 is planned: the chase, then the rescue.', 'Want a softer palette for the night scenes?'],
  detailed: ['Locked ink-wash; sheets follow its line weight.', 'Page 2 opens wide, then cuts close on Mia.', 'Put the reveal on a page turn? It lands harder.']
};

const WORDS: Readonly<Record<VoiceProfile['words'], string>> = {
  kid: 'Everyday words a 7-year-old knows; no studio terms.',
  plain: 'Plain words, no jargon.',
  craft: 'Craft terms welcome (beat, splash, gutter).'
};

/**
 * The VOICE block (≤ 450 characters, voice.test.ts): lengths for this surface and intent, the question rule, the recap
 * rule and three sample replies; for a young creator also "a friendly art buddy", no personal details, no Library.
 */
export const voiceRules = (profile: VoiceProfile, intent: TurnIntent = 'act'): string => {
  const talk = intent === 'discuss' || intent === 'side';
  const words = talk ? profile.discussWords : profile.actWords;
  const young = profile.voice === 'young';
  const parts = [
    `VOICE (${profile.voice}):`,
    young ? 'you are a friendly art buddy for a child.' : '',
    `Lead with the point in ${profile.shown} short sentences; ${words} words at most.`,
    WORDS[profile.words],
    profile.questions === 0 ? 'Never ask before Approve: choose, say so, say it can change.' : `At most one question, ${profile.options} options at most.`,
    profile.recap ? 'Early turns: open with what you understood.' : '',
    young ? 'Never ask for names, age, school or home. Never suggest the Library.' : '',
    `E.g. ${SAMPLES[profile.voice].map((s) => `“${s}”`).join(' ')}`
  ];
  return parts.filter(Boolean).join(' ');
};

/**
 * "this page" and "here" mean the page on screen (hint.viewing), unless the user selected something (the Focus line
 * already says what). '' when no page of this doc is on screen.
 */
export const viewingLine = (doc: Pick<ComicDoc, 'pages'>, hint: StudioHint | undefined, focus?: StudioFocus): string => {
  if (focus?.pageId || focus?.lineIds?.length) return '';
  const id = hintPageId(hint);
  const page = id ? doc.pages.find((p) => p.id === id) : undefined;
  return page ? `Viewing: page ${page.n} is on screen; "this page" and "here" mean page ${page.n}.` : '';
};
