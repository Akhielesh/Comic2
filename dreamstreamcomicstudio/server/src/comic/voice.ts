// How the Director talks to this person, this turn (simple-creation.md). The voice is derived every turn from the comic's
// own choice, the account preference (hint.voice), an under-13 account, a stated young age and how the person writes,
// and never stored except as the comic's explicit choice (doc.settings.voice). COMIC_SIMPLE off (caps.simple false):
// always balanced, and every studio line reads its original wording.

import type { ComicDoc } from '../../../shared/comic/doc.js';
import { hintPageId, type StudioFocus, type StudioHint } from '../../../shared/comic/events.js';
import { firstComicOf, simpleOn, youngCreatorOf, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { minRating, type ContentRating } from '../../../shared/comic/safety.js';
import { isBlockingCard } from '../../../shared/comic/chipPolicy.js';
import { BOOK_LENGTHS } from '../../../shared/comic/bookShape.js';
import { VOICE_SAMPLES, turnIntentOf, voiceProfile, type TurnIntent, type Voice, type VoiceProfile } from '../../../shared/comic/voice.js';
import { statedYoungIn, voiceOfDoc, youngPersonIn } from '../../../shared/comic/voiceDoc.js';
import type { StudioContext } from './types.js';
import { studioLine, type LineKey, type LineVars } from './voice/lines/index.js';

// The conversation's own reading (shared with the client's useVoice).
export { VOICE_HISTORY, YOUNG_AGE, signalTextsOf, statedYoungIn } from '../../../shared/comic/voiceDoc.js';

/** The turn's rating: a stated young age lowers it to PG at most (never raises it; nothing is stored). */
export const turnRating = (rating: ContentRating, doc: Pick<ComicDoc, 'conversation'> | null | undefined, text = ''): ContentRating =>
  statedYoungIn(doc, text) ? minRating(rating, 'PG') : rating;

export interface TurnVoice {
  voice: Voice;
  profile: VoiceProfile;
  /**
   * A young creator (an under-13 account, or a young age said in this comic), whatever voice they chose: the young-only
   * rules (no personal details, no Library) and "Ask a grown-up for more" follow the person, not the way of talking.
   */
  young: boolean;
  /** Seeds which variant a studio line reads (absent with the voices off: every line reads its original wording). */
  seed?: string;
}

type VoiceCtx = Pick<StudioContext, 'caps' | 'hint'>;

/** The voice for this person on this comic (`text`: the message this turn answers, when there is one). */
export const voiceFor = (ctx: VoiceCtx, doc: Pick<ComicDoc, 'conversation' | 'settings'> | null | undefined, text = ''): Voice =>
  voiceOfDoc({ simpleOn: simpleOn(ctx.caps), youngCreator: youngCreatorOf(ctx.caps), preference: ctx.hint?.voice, fixed: ctx.hint?.fixed }, doc, text);

/**
 * A young creator this turn (owner decisions #1-#4): an under-13 account, or a young age said in this comic. Not gated
 * by the voice or by COMIC_SIMPLE: these are protections, not a way of talking.
 */
export const youngCreatorFor = (ctx: Pick<StudioContext, 'caps'>, doc: Pick<ComicDoc, 'conversation'> | null | undefined, text = ''): boolean =>
  youngPersonIn(youngCreatorOf(ctx.caps), doc, text);

/** The voice, its profile on this surface, and the seed for studio lines (`seed`: the turn or message id). */
export const turnVoiceOf = (ctx: VoiceCtx, doc: Pick<ComicDoc, 'conversation' | 'settings'> | null | undefined, opts: { text?: string; seed?: string } = {}): TurnVoice => {
  const voice = voiceFor(ctx, doc, opts.text || '');
  const profile = voiceProfile(voice, ctx.hint?.surface ?? 'desktop');
  const young = voice === 'young' || youngCreatorFor(ctx, doc, opts.text || '');
  return { voice, profile, young, ...(simpleOn(ctx.caps) && opts.seed ? { seed: opts.seed } : {}) };
};

/** One studio line in this person's voice (the original wording with the voices off). */
export const sayLine = (ctx: VoiceCtx, doc: Pick<ComicDoc, 'conversation' | 'settings'> | null | undefined, key: LineKey, vars: LineVars = {}, seed?: string): string => {
  const { voice, seed: s } = turnVoiceOf(ctx, doc, { seed });
  return studioLine(key, voice, vars, s);
};

/** The words a cast member goes by besides the name: "dragon" from "a small red dragon", "villain" from the role. */
const castWords = (doc: ComicDoc | null | undefined): string[] =>
  (doc?.cast || []).flatMap((c) =>
    [c?.look?.species, c?.role].flatMap((s) => (typeof s === 'string' ? s.toLowerCase().match(/[a-z][a-z'-]{2,}/g) || [] : [])).filter((w) => !/^(?:the|and|with|for|who|its|his|her|one|small|big|little|old|young)$/.test(w))
  );

/**
 * What a message asks for, with this comic's names (a cast name or kind, a place, the title) never read as a side
 * question, and never a side question while the last reply waits for an answer (an open question, the open approval,
 * a plan of work to approve): a typed answer to those is about the comic.
 */
export const turnIntentFor = (doc: ComicDoc | null | undefined, text: string): TurnIntent => {
  const names = [
    ...(doc?.cast || []).map((c) => c?.name),
    ...castWords(doc),
    ...(doc?.places || []).map((p) => p?.name),
    doc?.brief?.title
  ].filter((n): n is string => typeof n === 'string' && n.trim().length >= 2);
  const intent = turnIntentOf(text, { names });
  if (intent !== 'side') return intent;
  if (doc?.gate?.status === 'open' || doc?.workPlan?.status === 'proposed') return 'act';
  const conv = Array.isArray(doc?.conversation) ? doc!.conversation : [];
  const lastReply = [...conv].reverse().find((m) => m?.role === 'assistant');
  return (lastReply?.cards || []).some((c) => isBlockingCard(c, doc)) ? 'act' : intent;
};

// ── VOICE block (the director's prompt) ──────────────────────────────────────

const WORDS: Readonly<Record<VoiceProfile['words'], string>> = {
  kid: 'Everyday words a 7-year-old knows; no studio terms.',
  plain: 'Plain words, no jargon.',
  craft: 'Craft terms welcome (beat, splash, gutter).'
};

/** A first comic's suggested length: KID-3's shortest book (bookShape.ts BOOK_LENGTHS), never a second list. */
export const FIRST_COMIC_PAGES = BOOK_LENGTHS[0];

/**
 * Which of the first-comic coach's offers fit this comic now (director.ts firstComicVoice): the short book only while no
 * page is planned (a plan has its length), the free looks only while suggest_presets is offered this turn (the library
 * group's own rule: the style is still open and the person's drawings do not lead it). Explaining each step always fits.
 */
export interface FirstComicVoice {
  pages?: boolean;
  looks?: boolean;
}

/**
 * What a first comic's VOICE line carries this turn, or false (not a first comic, or a handmade book: its length is the
 * child's own pages and its bench walks its own steps, as the studio's coach stays off it). `offered` is this turn's
 * tool names: the free looks are named only when suggest_presets is among them.
 */
export const firstComicVoice = (caps: Pick<StudioCaps, 'firstComic'> | null | undefined, doc: Pick<ComicDoc, 'pages' | 'handmade'> | null | undefined, offered: readonly string[]): FirstComicVoice | false => {
  if (!firstComicOf(caps) || doc?.handmade) return false;
  return { pages: !(Array.isArray(doc?.pages) && doc.pages.length > 0), looks: offered.includes('suggest_presets') };
};

/** The first-comic line for these offers (each clause only when it fits; "explain each step" always). */
export const firstComicLine = (o: FirstComicVoice = {}): string => {
  const offers = [o.pages ? `suggest ${FIRST_COMIC_PAGES} pages` : '', o.looks ? 'free looks (suggest_presets)' : ''].filter(Boolean).join(', ');
  return `First comic: ${offers ? `${offers}; ` : ''}explain each step in a sentence.`;
};

/**
 * The first-comic coach's three lines at their longest (first-comic-coach.md; fn-coach), inside VOICE: suggest a short
 * book, offer the free looks (suggest_presets, which shows only looks with sample art for a first comic: rankPresets'
 * withSampleArt), and say what each stage does in one sentence.
 */
export const FIRST_COMIC_LINES = firstComicLine({ pages: true, looks: true });

/**
 * The VOICE block (≤ 450 characters, voice.test.ts): lengths for this surface and intent, the question rule, the recap
 * rule, a short why for each change (the receipt under the reply lists the what) and three sample replies; in the
 * young voice also "a friendly art buddy". A young creator (`young`: an under-13 account or a young age said here)
 * always gets the young-only rules, no personal details and no Library, whatever voice they chose. A first comic
 * (`firstComic`: caps.firstComic, with the offers that fit: FirstComicVoice) adds its line (FIRST_COMIC_LINES at its
 * longest) and keeps one sample reply, so the block stays within 450.
 */
export const voiceRules = (profile: VoiceProfile, intent: TurnIntent = 'act', opts: { young?: boolean; firstComic?: boolean | FirstComicVoice } = {}): string => {
  const talk = intent === 'discuss' || intent === 'side';
  const words = talk ? profile.discussWords : profile.actWords;
  const young = profile.voice === 'young' || opts.young === true;
  const parts = [
    `VOICE (${profile.voice}):`,
    profile.voice === 'young' ? 'you are a friendly art buddy for a child.' : '',
    `Lead with the point in ${profile.shown} short sentences; ${words} words at most.`,
    WORDS[profile.words],
    // The why of a change (the reply's receipt lists what changed, shared/comic/receipt.ts): the voices that never ask
    // say why they chose in the same breath; the others get one short line on turns that act.
    profile.questions === 0 ? 'Never ask before Approve: choose, say what and why, say it can change.' : `At most one question, ${profile.options} options at most.`,
    profile.recap ? 'Early turns: open with what you understood.' : '',
    talk || profile.questions === 0 ? '' : 'Say why you changed it.',
    young ? 'Never ask for names, age, school or home. Never suggest the Library.' : '',
    opts.firstComic ? firstComicLine(opts.firstComic === true ? { pages: true, looks: true } : opts.firstComic) : '',
    `E.g. ${VOICE_SAMPLES[profile.voice].slice(0, opts.firstComic ? 1 : undefined).map((s) => `“${s}”`).join(' ')}`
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
