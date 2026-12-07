// What a page drawn while the drawings lead was drawn from (style-from-drawings.md § When a page goes out of date): the
// pictures sent with it, the Library looks in Style, and a digest of the look's words. doc.ts pageSpecTuple adds these
// three after ['samples', strength], so a page reads out of date when the look it was drawn in changes (another Studio
// Original, a Look card correction, another starred drawing), never when something is only measured or written back.
//
// Pure, and light on purpose: doc.ts carries it, so it reads the raw doc (never style/mix.ts, which carries the
// Originals' data). Every part is a string or an array of strings, so the legacy JSON.stringify hash (doc.ts
// legacySpecHashFor) reads it exactly as stableStringify does.
//
// Left out on purpose, because measuring or a page save writes them: fingerprints, the measured centre, palette and
// bands, the profile's key, status and timestamps, figures, groups, the pilot, QC reports, and when a picture was
// added. A Studio Original's own words are a function of its key (the look id below), so only the person's corrections
// to them are hashed: a measure that brings the kit's words in moves nothing.

import type { ComicDoc, StyleOriginalLook, StyleProfile, StyleTrait, StyleTune } from '../doc.js';
import { hashString, stableStringify } from '../hash.js';
import { handSamplesOf, pickSamples, SAMPLES_MAX, sampleSet, styleSamplesOf, type SampleItem } from './sampleSet.js';

/** A Library look's id from a picture's provenance (sourceRules.ts itemIdOf's form), or '' for the person's own. */
const lookIdOf = (p: NonNullable<SampleItem['ref']>['provenance']): string =>
  p?.kind === 'original' ? `original:${p.key}` : p?.kind === 'preset' ? `preset:${p.presetId}` : '';

/**
 * One sent picture: how it is named (an own drawing, or a source when only inspiring), then the person's own by path; a
 * Library look's picture by its look and its bytes (dhash), so the same look adopted again (an Undo) is the same picture.
 */
const sentIdOf = (s: SampleItem): string => {
  const look = lookIdOf(s.ref?.provenance);
  return `${s.inspiration ? 'source' : 'drawing'}:${look ? `${look}#${s.ref?.dhash || s.path}` : s.path}`;
};

const chosenAlt = (t: Pick<StyleTrait, 'alts' | 'choice'>): string => (typeof t.choice === 'number' ? (t.alts[t.choice] ?? '') : '');

/** A trait as the words use it: its axis, words as read, the person's pick or own words, "Not this", its source. */
const traitPart = (t: StyleTrait): string[] => [t.axis, t.value, chosenAlt(t), t.custom?.trim() ?? '', t.off ? 'off' : '', t.from ?? ''];

/** What the read learned (absent before a read; a measure keeps it as it is). */
const readPart = (p: StyleProfile | undefined): unknown[] => [p?.medium ?? '', p?.finish ?? '', (p?.traits ?? []).map(traitPart), p?.never ?? []];

/** Only what the person did to a Studio Original's look: picks, own words, "Not this", and which rows follow which source. */
const originalPart = (o: StyleOriginalLook | undefined): unknown[] => [
  (o?.traits ?? []).filter((t) => typeof t.choice === 'number' || !!t.custom?.trim() || t.off).map((t) => [t.axis, chosenAlt(t), t.custom?.trim() ?? '', t.off ? 'off' : '']),
  Object.entries(o?.mix ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
];

/** The Look card's steps that are not zero, by name. */
const tunePart = (tune: StyleTune | undefined): unknown[] =>
  Object.entries(tune ?? {})
    .filter(([, v]) => typeof v === 'number' && v !== 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/**
 * The three parts a samples-led page's spec hash adds (see the file comment):
 * 1. the pictures sent, in order: the one shared picker over the sample set (pickSamples(sampleSet, SAMPLES_MAX)); every
 *    model sends a leading part of it, so a change a page could have seen moves it, and a hidden 4th picture never sent
 *    does not;
 * 2. the Library looks in Style (`original:<key>`, `preset:<id>`), sorted;
 * 3. a short digest of the look's words: the read and the person's corrections, the person's corrections to a Studio
 *    Original's look and its mix, the Look card's steps, and whether drawings of the person's own are in the set (with a
 *    Studio Original, that decides whether the kit's words stand alone).
 */
export const drawnLookOf = (doc: Pick<ComicDoc, 'style' | 'handmade'>): [string[], string[], string] => {
  const sent = pickSamples(sampleSet(doc), SAMPLES_MAX).map(sentIdOf);
  const looks = [...new Set(styleSamplesOf(doc).map((r) => lookIdOf(r.provenance)).filter(Boolean))].sort();
  const profile = doc.style.profile;
  const digest = hashString(
    stableStringify([readPart(profile), originalPart(profile?.original), tunePart(doc.style.tune), handSamplesOf(doc).length > 0 ? 'own' : ''])
  );
  return [sent, looks, digest];
};
