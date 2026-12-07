// The Look card (style-from-drawings.md § The Look card): what the one paid read learned from the person's drawings, as
// plain data and words for style/LookCard.tsx and its tests. Pure; the price is the one quote the server gates with
// (shared/comic/style/readQuote.ts), so the button's amount is the amount run.
//
// States: measured (no read yet), studying (a read under way), read, failed (the last read did not finish), stale (the
// drawings changed since the read). What an earlier read learned stays on show while stale or failed (`learned`): the
// pages still follow it, so the person can still see and correct it. Read-state notes: mixed (two styles: which should
// lead? gone once only one style still has drawings in the set), thin (fewer than three drawings), published art
// (inspired only, strength locked), and blocked tiles (a sample the read saw as a photo or writing). Picking a style or
// leaving a picture out keeps the read: some of the drawings it read cost nothing to read again (readQuote.ts).
// The kids card (an under-13 account, or a young or simple voice) shows three rows (Lines, Colours, Faces) of chips of at
// most four words, no strength, no words panel and no model names.
//
// A Studio Original's look (STY-5; § Studio Originals as looks) reads the ONE merged view (shared/comic/style/mix.ts
// lookProfileOf): only the Original leads → its crops, its words and palette, "From: West of the Glass Hills"; the person's
// drawings lead too → each row says where it comes from ("Your drawings" / "Original", a tap swaps it when the other
// source has that row), and until answered the card asks once: "Your drawings and Harbor both lead." [Mix them]
// [Only my drawings].

import type { StudioCaps } from '../../../shared/comic/capabilities';
import { styleSamplesOn } from '../../../shared/comic/capabilities';
import type { ComicDoc, RefAsset, StyleProfile, StyleTrait, StyleTune, TraitAxis, TraitSource } from '../../../shared/comic/doc';
import { kitOf } from '../../../shared/comic/originalStyles';
import { kitRefsOf, lookProfileOf } from '../../../shared/comic/style/mix';
import type { DocOp } from '../../../shared/comic/ops';
import type { StyleStrength } from '../../../shared/comic/style/ops';
import { quoteStyleReadOf } from '../../../shared/comic/style/readQuote';
import { handSamplesOf } from '../../../shared/comic/style/sampleSet';
import {
  AXIS_LABEL,
  fewWords,
  hasRead,
  kidsTraits,
  lookName,
  personBannedWords,
  plainWords,
  profileLine,
  profileStatus,
  TRAIT_CUSTOM_MAX,
  traitValue,
  TUNE_STEPS
} from '../../../shared/comic/style/traits';

export type LookState = 'measured' | 'studying' | 'read' | 'failed' | 'stale';

const drawings = (n: number) => (n === 1 ? '1 drawing' : `${n} drawings`);

export const LOOK_COPY = {
  overline: 'What I learned',
  kidsTitle: 'Your style',
  unnamed: 'Your look',
  title: 'What I learned from your drawings',
  learned: (n: number) => `Learned from ${drawings(n)}`,
  measured: (n: number) => `Measured from ${drawings(n)}`,
  fresh: (n: number) => `${drawings(n)}, not studied yet`,
  freshLine: 'Read them for the words, and correct anything I get wrong.',
  read: 'Read my drawings',
  readAgain: 'Read again',
  readNote: 'A reading model looks at your drawings.',
  kidsReadNote: 'I look at your drawings to learn how you draw.',
  measuredLine: 'I measured your lines and colours. Read them for the words, and correct anything I get wrong.',
  studying: 'Looking at your lines… colours… faces…',
  studyingLeave: 'You can leave; what I learn appears here.',
  failed: 'I measured your lines and colours. Read again for the details.',
  stale: 'Your drawings changed since I read them.',
  thin: 'Add 1–2 more for a closer match.',
  mixed: 'These look like two styles: which should lead?',
  mixThem: 'Mix them',
  styleTile: (i: number, n: number) => `Style ${i} · ${drawings(n)}`,
  styleTileName: (i: number, n: number) => `Let style ${i} lead (${drawings(n)})`,
  published: 'This looks like published art, so I’ll use it as inspiration only.',
  blocked: 'Looks like a photo or writing, not a drawing.',
  leaveOut: 'Leave it out',
  leftOut: 'Left out. It stays in Style.',
  asDrawn: 'As drawn',
  same: 'Same',
  yourWords: (w: string) => `Your words: ${w}`,
  sayIt: 'Say it your way',
  save: 'Keep my words',
  cancel: 'Cancel',
  notThis: 'Not this',
  bringBack: 'Bring it back',
  offNote: 'Kept off the pages',
  looksRight: 'Looks right',
  kidsYes: 'Yes, like that!',
  confirmed: 'You said it looks right.',
  seeWords: 'See the words',
  hideWords: 'Hide the words',
  wordsNote: 'What the Director and the pages read',
  never: 'Never',
  palette: 'Colours from your drawings',
  nameLabel: 'The look’s name',
  strengthLabel: 'How close to your drawings',
  strengthLocked: 'Published art is followed loosely, as inspiration.',
  banned: (w: string) => `Leave out names, ages and brands (“${w}”).`,
  empty: 'Write a few words, or pick a chip.',
  evidence: (label: string, value: string, n: number) => `${label}: ${value}. From drawing ${n}`,
  kidsQuestion: 'Is this how you draw?',
  stepsLabel: (label: string) => `${label}: a step either way`,
  chipsLabel: (label: string) => `${label}: pick the words`,
  problem: 'Reading didn’t start. Try again in a moment.',
  // A Studio Original's look (STY-5).
  kitOverline: 'The look',
  kitTitle: 'The look you picked',
  fromKit: (title: string) => `From: ${title}`,
  kitCrops: (title: string) => `What the look of ${title} is taken from`,
  bothLead: (title: string) => `Your drawings and ${title} both lead.`,
  bothLeadBefore: 'Your drawings and ',
  bothLeadAfter: ' both lead.',
  mixLine: 'Lines, faces, bodies and shapes from your drawings; colour, fill and texture from the Original.',
  mixDone: 'Your drawings and the Original are mixed.',
  onlyMine: 'Only my drawings',
  onlyMineDone: (title: string) => `The look of ${title} is off. Your drawings lead.`,
  fromSamples: 'Your drawings',
  fromOriginal: 'Original',
  swapLabel: (label: string, now: string, to: string) => `${label} from ${now}. Use ${to} instead`,
  swapped: (label: string, to: string) => `${label}: from ${to}.`
} as const;

/** A crop of a sample (CSS only, no new file): the image's size and offset inside a square box, in percent. */
export interface CropStyle {
  width: string;
  height: string;
  left: string;
  top: string;
}

/**
 * The evidence box (thousandths of the sample's width and height) as a square crop of the sample, centred on the box and
 * kept inside the picture. Unknown sizes count as square.
 */
export const cropOf = (box: readonly [number, number, number, number], w?: number, h?: number): CropStyle => {
  const W = w && w > 0 ? w : 1000;
  const H = h && h > 0 ? h : 1000;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const [bx0, by0, bx1, by1] = box.map((v) => clamp(Number.isFinite(v) ? v : 0, 0, 1000));
  const x0 = (Math.min(bx0, bx1) / 1000) * W;
  const x1 = (Math.max(bx0, bx1) / 1000) * W;
  const y0 = (Math.min(by0, by1) / 1000) * H;
  const y1 = (Math.max(by0, by1) / 1000) * H;
  // A square at least a tenth of the short side, at most the short side.
  const side = clamp(Math.max(x1 - x0, y1 - y0, Math.min(W, H) * 0.1), 1, Math.min(W, H));
  const sx = clamp((x0 + x1) / 2 - side / 2, 0, W - side);
  const sy = clamp((y0 + y1) / 2 - side / 2, 0, H - side);
  const pct = (v: number) => `${Math.round(v * 100) / 100}%`;
  return { width: pct((W / side) * 100), height: pct((H / side) * 100), left: pct((-sx / side) * 100), top: pct((-sy / side) * 100) };
};

export interface LookChip {
  /** 'drawn' | 'alt0'… | 'custom' */
  id: string;
  label: string;
}

export interface LookTraitRow {
  id: string;
  axis: TraitAxis;
  label: string;
  /** What the pages draw now (the person's words, the alternative picked, or as drawn). */
  shown: string;
  chips: LookChip[];
  selected: string;
  custom: string;
  off: boolean;
  /** Lines, Colour, Detail: a step either way, written to the comic's shared tune. */
  tune?: { key: keyof StyleTune; less: string; more: string; value: 'less' | 'same' | 'more' };
  evidence?: { ref: RefAsset; n: number; crop: CropStyle; alt: string };
  /** Mixed with a Studio Original: where this row comes from (its tag). */
  source?: TraitSource;
  /** The source a tap on the tag swaps to (only when that source has this row). */
  swap?: TraitSource;
}

/** A Studio Original's look on the comic: its crops (alt "Texture: cut paper") and where it is from. */
export interface LookKit {
  key: string;
  title: string;
  /** "From: West of the Glass Hills". */
  from: string;
  crops: { ref: RefAsset; alt: string }[];
}

export interface LookGroup {
  index: number;
  paths: string[];
  cover?: RefAsset;
}

export interface LookBlocked {
  ref: RefAsset;
  n: number;
}

export interface LookCardView {
  /** The flag is on, the drawings lead and at least one describes the hand (off: the card shows nothing). */
  on: boolean;
  state: LookState;
  /** What a read learned is on show: read, stale, or failed with an earlier read (the pages still follow it). */
  learned: boolean;
  kids: boolean;
  name: string;
  nameEdited: boolean;
  /** No profile yet (the drawings lead but nothing is measured): the card says they are not studied yet. */
  fresh: boolean;
  /** "Learned from 4 drawings" (read), "Measured from 4 drawings", or "4 drawings, not studied yet". */
  from: string;
  count: number;
  /** The hand samples, in Style's order with their strip numbers (the card's own strip). */
  samples: { ref: RefAsset; n: number }[];
  palette: string[];
  rows: LookTraitRow[];
  never: string[];
  /** The LOOK line (adults' "See the words"). */
  words: string;
  /** What a read costs now (0: read already). */
  readUsd: number;
  /** Offer the Read button (measured, failed, stale). */
  canRead: boolean;
  thin: boolean;
  mixed: LookGroup[] | null;
  published: boolean;
  blocked: LookBlocked[];
  confirmed: boolean;
  strength: StyleStrength;
  strengthLocked: boolean;
  /** A Studio Original's look is on this comic. */
  kit: LookKit | null;
  /** Only the Original leads (no drawing of the person's own). */
  kitOnly: boolean;
  /** The drawings and an Original both lead and "Mix them" is not answered yet. */
  mixOffer: boolean;
}

/** The ops a tag's tap writes: this row from the other source (free; the studio's Undo puts it back). */
export const swapOp = (row: Pick<LookTraitRow, 'axis' | 'swap'>): DocOp[] => (row.swap ? [{ op: 'style_mix', axis: row.axis, from: row.swap }] : []);

/** "Mix them": the question is answered (the pages already follow the mix). */
export const mixOp = (at: number): DocOp => ({ op: 'style_mix', confirmed: true, at });

/** "Only my drawings": the Original's crops leave Style (the kit goes with them; the drawings lead as before). */
export const onlyMineOps = (doc: Pick<ComicDoc, 'style'>): DocOp[] => kitRefsOf(doc).map((r): DocOp => ({ op: 'ref_remove', owner: { kind: 'style' }, path: r.path }));

/** The tag's words. */
export const sourceWord = (source: TraitSource): string => (source === 'original' ? LOOK_COPY.fromOriginal : LOOK_COPY.fromSamples);

const chipsOf = (t: StyleTrait, kids: boolean): LookChip[] => {
  const words = (s: string) => (kids ? fewWords(s) : s);
  const chips: LookChip[] = [{ id: 'drawn', label: kids ? words(t.value) : LOOK_COPY.asDrawn }];
  t.alts.forEach((alt, i) => {
    if (alt.trim()) chips.push({ id: `alt${i}`, label: words(alt) });
  });
  if (!kids && t.custom?.trim()) chips.push({ id: 'custom', label: LOOK_COPY.yourWords(t.custom.trim()) });
  return chips;
};

const selectedOf = (t: StyleTrait, kids: boolean): string => {
  if (!kids && t.custom?.trim()) return 'custom';
  return typeof t.choice === 'number' && t.alts[t.choice] ? `alt${t.choice}` : 'drawn';
};

/** The op a chip writes: an alternative (or as drawn); the person's own words are cleared by any other chip. */
export const chipOp = (traitId: string, chip: string): DocOp => {
  const m = /^alt(\d+)$/.exec(chip);
  return { op: 'style_trait', id: traitId, choice: m ? Number(m[1]) : null, custom: null };
};

/** The tune op a step chip writes (Same clears the key). */
export const tuneOp = (key: keyof StyleTune, step: 'less' | 'same' | 'more'): DocOp => ({
  op: 'style_tune',
  tune: { [key]: step === 'same' ? null : step === 'less' ? -1 : 1 }
});

/** The person's own words for a trait, checked as the server checks them: '' clears; a banned word comes back. */
export const customWordsOf = (text: string): { words: string; banned: string | null } => {
  const words = plainWords(text, TRAIT_CUSTOM_MAX);
  const found = words ? personBannedWords(words) : [];
  return { words, banned: found[0] ?? null };
};

/** The ops that let one style lead: the other styles' drawings are hidden (kept in Style, not sent). */
export const groupLeadOps = (doc: Pick<ComicDoc, 'style'>, groups: readonly LookGroup[], pick: number): DocOp[] => {
  const keep = new Set(groups.find((g) => g.index === pick)?.paths ?? []);
  const refs = doc.style.refs ?? [];
  const hide = new Set(groups.filter((g) => g.index !== pick).flatMap((g) => g.paths));
  return refs.filter((r) => hide.has(r.path) && !keep.has(r.path) && !r.hidden).map((r): DocOp => ({ op: 'style_sample', path: r.path, hidden: true }));
};

/** The strip's numbering: every picture in Style with a path, in Style's order (YourDrawingsTile numbers them so). */
const stripNumbers = (doc: Pick<ComicDoc, 'style'>): Map<string, number> =>
  new Map((doc.style.refs ?? []).filter((r) => !!r.path).map((r, i) => [r.path, i + 1]));

const stateOf = (profile: StyleProfile | undefined): LookState => {
  const s = profileStatus(profile);
  if (s === 'reading') return 'studying';
  if (s === 'read' || s === 'stale' || s === 'failed') return s;
  return 'measured';
};

export interface LookViewOptions {
  kids: boolean;
  byok?: boolean;
}

export const lookView = (doc: ComicDoc, caps: StudioCaps | null | undefined, opts: LookViewOptions): LookCardView => {
  const kids = opts.kids;
  const hand = handSamplesOf(doc);
  const profile = doc.style.profile;
  // A Studio Original's look: the card shows it even with no drawing of the person's own (the look leads alone).
  const kitLook = profile?.original;
  const on = styleSamplesOn(caps) && !doc.handmade && doc.style.lead === 'samples' && (hand.length > 0 || !!kitLook);
  const look = lookProfileOf(profile);
  const kitOnly = !!kitLook && hand.length === 0;
  let state = stateOf(profile);
  // The read is of another set than the one measured now: the card says so even before the profile is re-measured.
  const current = quoteStyleReadOf(doc, { byok: !!opts.byok });
  if (state === 'read' && current.usd > 0) state = 'stale';
  const numbers = stripNumbers(doc);
  const byPath = new Map((doc.style.refs ?? []).map((r) => [r.path, r]));
  // A failed read again keeps what the earlier read learned: the pages still follow it, so the card still shows it.
  const readWords = !kitOnly && (state === 'read' || state === 'stale' || (state === 'failed' && hasRead(profile)));
  // The Original brings its own words: the rows show at once (the merged view: each axis from its source).
  const hasWords = readWords || !!kitLook;
  const traits = hasWords ? (look?.traits ?? []) : [];
  const readTraits = hasRead(profile) ? (profile?.traits ?? []) : [];
  const mixedRows = !!kitLook && !kitOnly;

  const rows: LookTraitRow[] = (kids ? kidsTraits(look).map((k) => traits.find((t) => t.id === k.traitId)).filter((t): t is StyleTrait => !!t) : traits).map((t) => {
    const label = kids ? (t.axis === 'colour' ? 'Colours' : AXIS_LABEL[t.axis]) : AXIS_LABEL[t.axis];
    const shown = kids ? fewWords(traitValue(t)) : traitValue(t);
    const step = !kids ? TUNE_STEPS[t.axis] : undefined;
    const tv = step ? (doc.style.tune?.[step.key] ?? 0) : 0;
    const ev = t.evidence ? byPath.get(t.evidence.sample) : undefined;
    const n = ev ? numbers.get(ev.path) : undefined;
    const source: TraitSource = t.from ?? 'samples';
    const other: TraitSource = source === 'original' ? 'samples' : 'original';
    const otherHas = other === 'original' ? !!kitLook?.traits.some((k) => k.axis === t.axis) : readTraits.some((k) => k.axis === t.axis);
    return {
      id: t.id,
      axis: t.axis,
      label,
      shown,
      chips: chipsOf(t, kids),
      selected: selectedOf(t, kids),
      custom: t.custom?.trim() ?? '',
      off: !!t.off,
      ...(step ? { tune: { key: step.key, less: step.less, more: step.more, value: tv < 0 ? ('less' as const) : tv > 0 ? ('more' as const) : ('same' as const) } } : {}),
      ...(ev && n && t.evidence && !ev.hidden ? { evidence: { ref: ev, n, crop: cropOf(t.evidence.box, ev.w, ev.h), alt: LOOK_COPY.evidence(label, shown, n) } } : {}),
      ...(mixedRows ? { source, ...(otherHas && !kids ? { swap: other } : {}) } : {})
    };
  });
  const kitTitle = kitLook ? (kitOf(kitLook.key)?.title ?? kitLook.title) : '';
  const kit: LookKit | null = kitLook
    ? { key: kitLook.key, title: kitTitle, from: LOOK_COPY.fromKit(kitTitle), crops: kitRefsOf(doc).map((ref) => ({ ref, alt: ref.caption?.trim() || LOOK_COPY.fromKit(kitTitle) })) }
    : null;

  const handPaths = new Set(hand.map((r) => r.path));
  // Each style by the drawings it still has in the set (a picked style hides the others: the question is answered).
  const groups = readWords && !profile?.confirmedAt && (profile?.groups?.length ?? 0) >= 2 ? profile!.groups! : null;
  const styles: LookGroup[] = (groups ?? [])
    .map((paths, i) => {
      const kept = paths.filter((p) => handPaths.has(p));
      return { index: i + 1, paths: kept, cover: byPath.get(kept[0] ?? '') };
    })
    .filter((g) => g.paths.length > 0);
  const mixed: LookGroup[] | null = styles.length >= 2 ? styles : null;
  const blocked: LookBlocked[] = readWords
    ? (profile?.notDrawings ?? []).filter((p) => handPaths.has(p)).map((p) => ({ ref: byPath.get(p)!, n: numbers.get(p) ?? 0 }))
    : [];
  const published = readWords && profile?.published === true;
  const count = hand.length;

  return {
    on,
    state,
    learned: hasWords,
    kids,
    // Before the words (or a read that found no medium) the title is "Your look", never a second "Your drawings"
    // beside the strip's own heading.
    name: kids ? LOOK_COPY.kidsTitle : hasWords && (look?.name?.trim() || look?.medium) ? lookName(look) : LOOK_COPY.unnamed,
    nameEdited: !!profile?.name?.trim(),
    fresh: !profile,
    from: kitOnly ? LOOK_COPY.fromKit(kitTitle) : readWords ? LOOK_COPY.learned(count) : profile ? LOOK_COPY.measured(count) : LOOK_COPY.fresh(count),
    count,
    samples: hand.map((ref) => ({ ref, n: numbers.get(ref.path) ?? 0 })),
    palette: (look?.palette ?? []).slice(0, 8),
    rows,
    never: hasWords && !kids ? (look?.never ?? []) : [],
    words: hasWords && !kids ? profileLine(look, doc.style.tune) : '',
    readUsd: current.usd,
    canRead: on && (state === 'measured' || state === 'failed' || state === 'stale') && current.usd > 0,
    thin: count > 0 && count < 3,
    mixed: mixed && mixed.length >= 2 ? mixed : null,
    published,
    blocked,
    confirmed: readWords && typeof profile?.confirmedAt === 'number',
    // The server keeps published art at Inspired whatever the card shows (sanitize/style.ts): the lock follows it.
    strength: profile?.published === true ? 'inspired' : (doc.style.strength ?? 'exact'),
    strengthLocked: profile?.published === true,
    kit,
    kitOnly,
    mixOffer: mixedRows && typeof kitLook?.mixedAt !== 'number'
  };
};

/** The Look's spoken summary for Read to me (the kids card): the question, then each row in a few words. */
export const kidsSpeech = (view: Pick<LookCardView, 'rows'>): string[] => view.rows.map((r) => `${r.label}: ${r.shown}`);
