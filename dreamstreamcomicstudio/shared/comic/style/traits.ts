// What the style read learned, in words (style-from-drawings.md § The Look card): the trait axes and their labels, the
// steps the Lines, Colour and Detail rows write to style.tune, the kids rows, the words that may never appear in a
// trait, a name or a prompt (bannedWords), and the LOOK line the Director and the writer read (profileLine). Pure, $0.
//
// Wording describes the medium, never the maker: no "child", no age, no person's name, no artist or brand.

import type { ComicDoc, DesignFrames, RefAsset, StyleProfile, StyleProfileStatus, StyleTrait, StyleTune, TraitAxis } from '../doc.js';
import { LIBRARY_IP_BLOCKLIST } from '../library.js';
import { handSamplesOf, profileKeyOf } from './sampleSet.js';
import { bordersFromTraits } from '../composition/designs.js';

export const TRAIT_AXES: readonly TraitAxis[] = ['lines', 'colour', 'fill', 'shapes', 'faces', 'bodies', 'texture', 'space', 'backgrounds', 'borders', 'detail'];

export const AXIS_LABEL: Readonly<Record<TraitAxis, string>> = {
  lines: 'Lines',
  colour: 'Colour',
  fill: 'Fill',
  shapes: 'Shapes',
  faces: 'Faces',
  bodies: 'Bodies',
  texture: 'Texture',
  space: 'Space',
  backgrounds: 'Backgrounds',
  borders: 'Panel borders',
  detail: 'Detail'
};

/** Limits of what the read may store and what the person may type. The read looks at this many drawings at most. */
export const STYLE_READ_SAMPLES_MAX = 8;
export const TRAITS_MAX = 8;
export const NEVER_MAX = 8;
export const TRAIT_VALUE_MAX = 60;
export const TRAIT_ALT_MAX = 40;
export const TRAIT_ALTS_MAX = 3;
export const TRAIT_CUSTOM_MAX = 90;
export const NEVER_ITEM_MAX = 50;
export const SUMMARY_MAX = 80;
export const LOOK_NAME_MAX = 40;
export const PROFILE_LINE_MAX = 300;

/** The rows whose chips are the measured steps (written to style.tune, shared with Hands On), less first. */
export const TUNE_STEPS: Readonly<Partial<Record<TraitAxis, { key: keyof StyleTune; less: string; more: string }>>> = {
  lines: { key: 'lines', less: 'Thinner', more: 'Bolder' },
  colour: { key: 'colour', less: 'Softer', more: 'Brighter' },
  detail: { key: 'detail', less: 'Simpler', more: 'Richer' }
};

/** What each tune step says in a prompt ("lines a little bolder than the drawings"). */
const TUNE_WORDS: Readonly<Record<keyof StyleTune, [string, string]>> = {
  lines: ['thinner lines', 'bolder lines'],
  colour: ['softer colour', 'brighter colour'],
  shading: ['less shading', 'more shading'],
  detail: ['simpler, fewer details', 'richer, more details'],
  texture: ['smoother texture', 'more texture']
};

/** "lines a little bolder; softer colour" (empty with no tune): what the person nudged, for the prompt and the LOOK line. */
export const tuneWords = (tune: StyleTune | undefined): string => {
  if (!tune) return '';
  const out: string[] = [];
  for (const key of Object.keys(TUNE_WORDS) as (keyof StyleTune)[]) {
    const v = tune[key];
    if (!v || !Number.isFinite(v)) continue;
    const [less, more] = TUNE_WORDS[key];
    out.push(`${Math.abs(v) >= 2 ? 'much ' : 'a little '}${v < 0 ? less : more}`);
  }
  return out.length ? `${out.join('; ')} than the drawings` : '';
};

/** A trait as the pages draw it: the person's own words, else the alternative they picked, else as drawn. */
export const traitValue = (t: Pick<StyleTrait, 'value' | 'alts' | 'choice' | 'custom'>): string =>
  t.custom?.trim() || (typeof t.choice === 'number' && t.alts[t.choice] ? t.alts[t.choice] : t.value);

/** The traits that are on, in read order. */
export const traitsOn = (profile: Pick<StyleProfile, 'traits'> | undefined): StyleTrait[] => (profile?.traits ?? []).filter((t) => !t.off);

/** The traits the person struck ("Not this"): kept off the pages. */
export const traitsOff = (profile: Pick<StyleProfile, 'traits'> | undefined): StyleTrait[] => (profile?.traits ?? []).filter((t) => t.off);

/**
 * LAY-4: the page-design frame look a read's "Panel borders" trait describes (clean, brush, rough, none, soft,
 * shadow), when the trait is on and its words name one. A page design follows it while the comic's drawings lead
 * and the person picked no frame look (composition/designs.ts designOf).
 */
export const bordersTrait = (profile: Pick<StyleProfile, 'traits'> | undefined): DesignFrames | undefined => bordersFromTraits(traitsOn(profile));

// ── Status ───────────────────────────────────────────────────────────────────

/** Whether the profile carries a read (for this set or another). */
export const hasRead = (profile: Pick<StyleProfile, 'readKey'> | undefined): boolean => typeof profile?.readKey === 'string' && profile.readKey.length > 0;

const keyOfPaths = (paths: readonly string[]): string => profileKeyOf(paths.map((path) => ({ path })));

/**
 * Whether the profile's read covers this set of drawings (hand sample paths): the same set, or some of the drawings it
 * read (one style picked to lead, a drawing left out). Nothing new to read then: the read stays 'read' and costs nothing.
 * A drawing the read never saw makes it stale.
 */
export const readCovers = (profile: Pick<StyleProfile, 'readKey' | 'readPaths'> | undefined, paths: readonly string[]): boolean => {
  if (!hasRead(profile) || !paths.length) return false;
  if (profile!.readKey === keyOfPaths(paths)) return true;
  const read = profile!.readPaths;
  return !!read?.length && paths.every((p) => read.includes(p));
};

/** Whether the read covers the set the profile measured (its samples stand for its key only when every one was measured). */
const readCoversMeasured = (profile: Pick<StyleProfile, 'readKey' | 'readPaths' | 'key' | 'samples'>): boolean =>
  profile.readKey === profile.key || (!!profile.samples?.length && keyOfPaths(profile.samples) === profile.key && readCovers(profile, profile.samples));

/** The profile's status as the card reads it: an older comic's profile with no status is measured. */
export const profileStatus = (profile: Pick<StyleProfile, 'status' | 'readKey' | 'readPaths' | 'key' | 'samples'> | undefined): StyleProfileStatus | null => {
  if (!profile) return null;
  if (profile.status === 'reading' || profile.status === 'failed') return profile.status;
  if (hasRead(profile)) return readCoversMeasured(profile) ? 'read' : 'stale';
  return 'measured';
};

/** The read fields a re-measure keeps (the same set again reads 'read' at no cost). */
const READ_FIELDS = ['readKey', 'readPaths', 'readAt', 'readModel', 'medium', 'finish', 'colour', 'traits', 'never', 'summary', 'groups', 'published', 'notDrawings', 'figures', 'name', 'confirmedAt'] as const;

/**
 * A freshly measured profile with what the earlier profile read carried over: status 'read' when the read covers the set
 * (the same drawings, or some of them), else 'stale'. A read under way keeps its lease (it commits its own result). With
 * no earlier read: the measured profile.
 */
export const carryRead = (next: StyleProfile, prev: StyleProfile | undefined): StyleProfile => {
  if (!prev) return next;
  const out: StyleProfile = { ...next };
  if (hasRead(prev)) {
    for (const k of READ_FIELDS) if (prev[k] !== undefined) (out as unknown as Record<string, unknown>)[k] = prev[k];
    out.status = readCoversMeasured(out) ? 'read' : 'stale';
  }
  if (prev.status === 'reading' && typeof prev.leaseUntil === 'number') {
    out.status = 'reading';
    out.leaseUntil = prev.leaseUntil;
  }
  return out;
};

/** The drawings a read looks at: the hand samples (not hidden, not only an inspiration), the starred one first, ≤ 8. */
export const readSamplesOf = (doc: Pick<ComicDoc, 'style'>): RefAsset[] => {
  const hand = handSamplesOf(doc);
  return [...hand.filter((r) => r.best), ...hand.filter((r) => !r.best)].slice(0, STYLE_READ_SAMPLES_MAX);
};

/**
 * How many drawings a read of this comic would look at now (0: no read is due). Due when the drawings lead, at least one
 * describes the hand, and the set has no current read and none under way. The same set read before costs nothing: its
 * profile says 'read' (carryRead), so no read is due.
 */
export const styleReadDue = (doc: Pick<ComicDoc, 'style' | 'handmade'>): number => {
  if (doc.handmade || doc.style.lead !== 'samples') return 0;
  const hand = handSamplesOf(doc);
  if (!hand.length) return 0;
  const profile = doc.style.profile;
  if (profile?.status === 'reading') return 0;
  // Keyed on the set as it is now (a drawing just added may not be measured yet); some of the drawings read is read.
  if (readCovers(profile, hand.map((r) => r.path))) return 0;
  return Math.min(hand.length, STYLE_READ_SAMPLES_MAX);
};

// ── Words that never appear ──────────────────────────────────────────────────

/** Accents folded ("Mœbius" → "Moebius", "Hergé" → "Herge") so the name lists match every spelling. */
export const foldAccents = (text: string): string =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').replace(/œ/g, 'oe').replace(/Œ/g, 'Oe').replace(/æ/g, 'ae').replace(/Æ/g, 'Ae');

/** Artists and titles the library blocklist misses, often asked for as a look (the Director's set_style refuses them too). */
export const STYLE_NAME_RE =
  /\b(?:junji ito|ito junji|mignola|hellboy|tezuka|astro boy|spider[- ]?verse|calvin (?:and|&) hobbes|watterson|frank miller|sin city|jim lee|alex ross|otomo|uderzo|goscinny|asterix|schulz|kirby)\b/i;

/** Age and person words: a trait, a look name or a prompt describes the medium, never who drew it. */
export const AGE_PERSON_RE =
  /\b(?:child(?:ren|ish|like|'s)?|kids?|kiddie|toddlers?|infants?|preschool(?:ers?)?|kindergarten(?:ers?)?|(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[- ]?(?:years?|yrs?)[- ]?old|aged? \d{1,2}|\d{1,2} ?(?:yo|y\/o)|(?:first|second|third|fourth|fifth|sixth|1st|2nd|3rd|[4-6]th)[- ]grade(?:rs?)?|grade[- ]school|schoolchild(?:ren)?|my (?:son|daughter|niece|nephew|grandson|granddaughter|boy|girl)|son|daughter|signed by|signature of)\b/i;

/**
 * The words in `text` that may never appear in a trait, a look name, the LOOK line or a prompt: artist, studio and brand
 * names (the library blocklist and STYLE_NAME_RE, accents folded), and age and person words. `more` adds a caller's own
 * matcher (the server passes its trademark table). Empty when the text is fine.
 */
export const bannedWords = (text: string, more?: (text: string) => string[]): string[] => {
  const t = foldAccents(text || '');
  if (!t.trim()) return [];
  const found: string[] = [];
  for (const re of [LIBRARY_IP_BLOCKLIST, STYLE_NAME_RE, AGE_PERSON_RE]) {
    const m = t.match(re);
    if (m) found.push(m[0].toLowerCase());
  }
  if (more) for (const w of more(t)) found.push(w);
  return [...new Set(found)];
};

/** A capitalised name said as the maker ("Maya’s style", "drawn like Sam", "by Ana"); "It’s" and the like are words. */
export const NAMED_MAKER_RE = /\b(?!(?:It|That|What|There|Here|Where|Who|He|She|Let)['’]s)[A-Z]\p{Ll}+['’]s\b|\b(?:[Ll]ike|[Bb]y)\s+[A-Z]\p{Ll}+/u;

/**
 * The banned words in what the person typed (a trait in their words, the Look's name): bannedWords, and a name said as
 * the maker. Their other capitals are theirs ("Crayon Days", "thick Black outlines"): the blanket proper-noun rule
 * (hasProperNoun) is for what the read writes. The client and the server check the same way.
 */
export const personBannedWords = (text: string, more?: (text: string) => string[]): string[] => {
  const found = bannedWords(text, more);
  const maker = foldAccents(text || '').match(NAMED_MAKER_RE);
  return maker ? [...new Set([...found, maker[0]])] : found;
};

/** A capitalised word after the first, outside a short list of plain words: a proper noun (a name, a brand, a place). */
export const hasProperNoun = (text: string): boolean => {
  const words = (text || '').trim().split(/\s+/).slice(1);
  return words.some((w) => /^[A-Z][\p{Ll}'’-]+/u.test(w.replace(/^[("“'‘]+/, '')) && !/^(?:I|OK)$/.test(w));
};

/** Plain, single-line, bounded text (control characters and markup brackets out). */
export const plainWords = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f<>{}`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim() : '';

/** Whether words the person or the read wrote may be kept: plain, not empty, no banned word. */
export const wordsAllowed = (text: string, more?: (text: string) => string[]): boolean => !!text && bannedWords(text, more).length === 0;

// ── The kids card ────────────────────────────────────────────────────────────

/** The kids card's three rows (Lines, Colours, Faces), each with picture chips of at most 4 words. */
export interface KidsRow {
  axis: 'lines' | 'colour' | 'faces';
  label: string;
  /** The trait the row edits (absent: the read found none for this axis; the row shows its step chips only). */
  traitId?: string;
  /** As drawn, at most 4 words. */
  value: string;
}

const KIDS_AXES: readonly KidsRow['axis'][] = ['lines', 'colour', 'faces'];
const KIDS_LABEL: Readonly<Record<KidsRow['axis'], string>> = { lines: 'Lines', colour: 'Colours', faces: 'Faces' };

/** At most `n` words. */
export const fewWords = (text: string, n = 4): string => text.split(/\s+/).filter(Boolean).slice(0, n).join(' ').replace(/[,;:]$/, '');

/** The kids card's rows from the read: Lines, Colours, Faces, each as at most 4 words. */
export const kidsTraits = (profile: Pick<StyleProfile, 'traits'> | undefined): KidsRow[] =>
  KIDS_AXES.flatMap((axis) => {
    const t = (profile?.traits ?? []).find((x) => x.axis === axis);
    if (!t) return [];
    return [{ axis, label: KIDS_LABEL[axis], traitId: t.id, value: fewWords(traitValue(t)) }];
  });

// ── The LOOK line ────────────────────────────────────────────────────────────

const MEDIUM_NAME: Readonly<Record<NonNullable<StyleProfile['medium']>, string>> = {
  marker_crayon: 'Marker & crayon',
  ink_pen: 'Ink pen',
  pencil: 'Pencil',
  watercolour: 'Watercolour',
  paint: 'Paint',
  digital_flat: 'Flat digital',
  digital_painted: 'Painted digital',
  screentone: 'Ink & screentone',
  mixed: 'Mixed media'
};
const COLOUR_WORDS: Readonly<Record<NonNullable<StyleProfile['colour']>, string>> = { full: 'full colour', limited: 'a few colours', bw: 'black and white' };

/** The Look's name: the person's own, else the medium the read named ("Marker & crayon"), else "Your drawings". */
export const lookName = (profile: Pick<StyleProfile, 'name' | 'medium'> | undefined): string =>
  profile?.name?.trim() || (profile?.medium ? MEDIUM_NAME[profile.medium] : 'Your drawings');

/**
 * The LOOK line for the Director and the writer (≤ 300 characters): the look's name, finish and colour, the traits that
 * are on (as the person corrected them), what it never does, and the tune. '' before the drawings were read (the
 * measured words stand in).
 */
export const profileLine = (profile: StyleProfile | undefined, tune?: StyleTune): string => {
  if (!profile || !hasRead(profile)) return '';
  const head = [lookName(profile), profile.finish ? `${profile.finish} finish` : '', profile.colour ? COLOUR_WORDS[profile.colour] : ''].filter(Boolean).join(', ');
  const traits = traitsOn(profile).map((t) => `${AXIS_LABEL[t.axis]}: ${traitValue(t)}`);
  const never = [...(profile.never ?? []), ...traitsOff(profile).map((t) => t.value)];
  const parts = [head, ...traits];
  if (never.length) parts.push(`never ${never.join(', ')}`);
  const tw = tuneWords(tune);
  if (tw) parts.push(tw);
  let line = `${parts.join('; ')}.`;
  if (line.length > PROFILE_LINE_MAX) line = `${line.slice(0, PROFILE_LINE_MAX - 1).replace(/[;,]?\s*\S*$/, '')}…`;
  return line;
};
