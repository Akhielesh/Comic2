// Read to me (fn-readaloud): what the reader says, in which order, and in which voice. Pure.
//
// The script is the comic as it reads on screen: the cover's title and tagline, then each page's panels in the visual
// reading order Guided View uses (pageTranscript.panelOrder over guidedModel.readingOrder, right to left for a
// right-to-left book), and each panel's lines in their written order. A two-page spread is two reader items, already
// in reading order. Only the words are spoken, never the transcript's framing ("Panel 2.", "says:"): the voice tells
// who is speaking. Captions and titles get the narrator's voice; each speaker gets a stable voice, pitch and rate for
// the edition's language, seeded by the character's id. Whispers are softer and slower, shouts quicker, thoughts a
// little quieter; sound effects can be skipped.
//
// Everything here runs on the device: the script is built from the localized doc already in the reader, and voices
// are the device's own local ones (services/speech.ts). Nothing is sent anywhere. The owner's cast Table read (TR-1),
// and "Readers hear the cast" on a published comic, play the cast's recording of a line instead when it has a current
// one (useNarration clipFor; tableReadLineKey and ClipSource below).

import { castPlateMembers } from '../../../shared/comic/finish';
import { hashString } from '../../../shared/comic/hash';
import type { ComicDoc, Line } from '../../../shared/comic/doc';
import { scriptLinesOfPage } from '../../../shared/comic/tableRead';
import { langBase, langKey, localVoicesFor } from '../../../services/readAloud';
import { fieldLanguage, type ReaderItem } from '../reader/readerModel';

export type NarrationKind = 'title' | 'tagline' | Line['kind'];

/** One spoken line of the script. */
export interface NarrationLine {
  /** Stable within a script: `${itemIndex}:${lineId | 'title' | 'tagline'}`. */
  id: string;
  /** The reader item (cover or page) the line is on. */
  itemIndex: number;
  pageId?: string;
  /** Index into page.panels (not the reading ordinal). */
  panelIndex?: number;
  lineId?: string;
  kind: NarrationKind;
  speakerId?: string;
  text: string;
  /** The line's own language when it differs from the edition's (an untranslated line keeps its source's). */
  lang?: string;
}

export interface NarrationOptions {
  /** Leave sound effects out (the reader's "Skip sound effects"). */
  skipSfx?: boolean;
  /** The doc the localized one came from: names the language of an untranslated title or tagline. */
  source?: ComicDoc;
}

const clean = (t: string | undefined) => (t || '').replace(/\s+/g, ' ').trim();

/** The whole book as spoken lines, in reading order. Withheld pages and wordless pages add nothing. */
export function narrationScript(doc: ComicDoc, items: readonly ReaderItem[], opts: NarrationOptions = {}): NarrationLine[] {
  const out: NarrationLine[] = [];
  const lang = doc.format.language || 'en';
  const source = opts.source && opts.source !== doc ? opts.source : undefined;
  const fieldLang = (pick: (d: ComicDoc) => string | undefined) => {
    const l = source ? fieldLanguage(source, doc, pick) : lang;
    return l && l !== lang ? l : undefined;
  };
  items.forEach((item, itemIndex) => {
    if (item.withheld) return;
    if (item.kind === 'plate' && item.plate && item.plate !== 'cast') return; // Previously…, the Extras: read on screen, not aloud
    if (item.kind === 'plate') {
      // Meet the cast (fn-premiere): one caption naming who is in the book.
      const names = castPlateMembers(doc).map((m) => m.name);
      if (names.length) out.push(withLang({ id: `${itemIndex}:cast`, itemIndex, kind: 'caption', text: `Meet the cast: ${names.join(', ')}.` }, lang === 'en' ? undefined : 'en'));
      return;
    }
    if (item.kind === 'cover' || !item.page) {
      const title = clean(doc.cover.title) || clean(doc.brief.title);
      const tagline = clean(doc.cover.tagline) || clean(doc.brief.logline);
      if (title) out.push(withLang({ id: `${itemIndex}:title`, itemIndex, kind: 'title', text: title }, fieldLang((d) => clean(d.cover.title) || clean(d.brief.title))));
      if (tagline) out.push(withLang({ id: `${itemIndex}:tagline`, itemIndex, kind: 'tagline', text: tagline }, fieldLang((d) => clean(d.cover.tagline) || clean(d.brief.logline))));
      return;
    }
    const page = item.page;
    // The one per-page walk (shared/comic/tableRead.ts): the cast Table read records exactly these lines in this order.
    for (const { panelIndex, line, text, speakerId } of scriptLinesOfPage(doc, page, { skipSfx: opts.skipSfx })) {
      const entry: NarrationLine = { id: `${itemIndex}:${line.id}`, itemIndex, pageId: page.id, panelIndex, lineId: line.id, kind: line.kind, text };
      if (speakerId) entry.speakerId = speakerId;
      out.push(withLang(entry, line.lang && line.lang !== lang ? line.lang : undefined));
    }
  });
  return out;
}

const withLang = (line: NarrationLine, lang: string | undefined): NarrationLine => (lang ? { ...line, lang } : line);

/** Index of the first line on any of these items (a view's items), or -1 when they have none. */
export const firstLineOf = (script: readonly NarrationLine[], itemIndices: readonly number[]): number => script.findIndex((l) => itemIndices.includes(l.itemIndex));

/**
 * What a screen reader hears when the person steps to a line by hand (NarrationBar's polite live region): who says it,
 * when someone does and the cast names them, then the words. Never the voice's own lines while it reads.
 */
export const lineAnnouncement = (line: NarrationLine | null, cast: readonly { id: string; name?: string }[]): string => {
  if (!line) return '';
  const who = line.speakerId ? cast.find((c) => c.id === line.speakerId)?.name?.trim() : '';
  return who ? `${who}: ${line.text}` : line.text;
};

/** Index of the last line on any of these items, or -1. */
export const lastLineOf = (script: readonly NarrationLine[], itemIndices: readonly number[]): number => {
  for (let i = script.length - 1; i >= 0; i--) if (itemIndices.includes(script[i].itemIndex)) return i;
  return -1;
};

// ── Voices ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The part of a device voice narration needs (SpeechSynthesisVoice, or a test's stand-in). */
export interface NarrationVoice {
  name: string;
  lang: string;
  localService: boolean;
  default?: boolean;
}

/** How a line sounds: the voice, its language, and pitch/rate/volume (1 = the voice's own). */
export interface LineVoice<V extends NarrationVoice = NarrationVoice> {
  voice: V | null;
  lang: string;
  pitch: number;
  rate: number;
  volume: number;
}

/** The person's reading speed choices (readerPrefs readRate; absent = 1). */
export const READ_RATES = [0.75, 1, 1.25] as const;
export type ReadRate = (typeof READ_RATES)[number];

const byName = (a: NarrationVoice, b: NarrationVoice) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/**
 * The local voices that speak a language: the exact locale, then the same language (services/readAloud
 * localVoicesFor, the same voices Listen picks from, novelty voices such as Bubbles or Zarvox left out). Each group is
 * sorted by name, so a character's voice never depends on the order the device lists its voices in.
 */
export const voicesForLang = <V extends NarrationVoice>(voices: readonly V[], lang: string): V[] => {
  const list = localVoicesFor(voices, lang);
  const key = langKey(lang);
  const exact = list.filter((v) => langKey(v.lang) === key).sort(byName);
  const same = list.filter((v) => langKey(v.lang) !== key).sort(byName);
  return [...exact, ...same];
};

/** The narrator: the device's default voice for the language (else the first of its voices), or null. */
export const narratorVoice = <V extends NarrationVoice>(voices: readonly V[], lang: string): V | null => {
  const list = voicesForLang(voices, lang);
  return list.find((v) => v.default) ?? list[0] ?? null;
};

/** A number in [0, 1) from a string (FNV-1a), stable across sessions and devices. */
const unit = (seed: string): number => parseInt(hashString(seed), 16) / 0x1_0000_0000;

const KIND_SOUND: Partial<Record<NarrationKind, { rate: number; volume: number; pitch?: number }>> = {
  whisper: { rate: 0.92, volume: 0.55, pitch: 0.95 },
  shout: { rate: 1.12, volume: 1 },
  thought: { rate: 0.96, volume: 0.8 },
  sfx: { rate: 1.05, volume: 1 },
  title: { rate: 0.95, volume: 1 }
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * How one line sounds. The narrator (titles, captions, sound effects and lines nobody speaks) uses the device's default
 * voice for the language at its own pitch. A speaker's voice is picked from the language's other local voices by a hash
 * of their character id and the language, with a pitch in 0.85–1.2 and a rate in 0.94–1.06 from the same hash: the same
 * character always sounds the same in that language, on every page. The kind softens or quickens it, and the person's
 * speed multiplies the rate (clamped to 0.5–2).
 */
export function lineVoice<V extends NarrationVoice>(line: NarrationLine, voices: readonly V[], editionLang: string, speed: number = 1): LineVoice<V> {
  const lang = line.lang || editionLang;
  const narrator = narratorVoice(voices, lang) ?? narratorVoice(voices, editionLang);
  let voice: V | null = narrator;
  let pitch = 1;
  let rate = 1;
  if (line.speakerId) {
    const seed = `${line.speakerId}|${langBase(lang)}`;
    const pool = voicesForLang(voices, lang);
    const others = pool.filter((v) => v !== narrator);
    const from = others.length ? others : pool;
    if (from.length) voice = from[Math.floor(unit(`${seed}|voice`) * from.length)];
    pitch = 0.85 + unit(`${seed}|pitch`) * 0.35;
    rate = 0.94 + unit(`${seed}|rate`) * 0.12;
  }
  const kind = KIND_SOUND[line.kind];
  if (kind) {
    rate *= kind.rate;
    if (kind.pitch) pitch *= kind.pitch;
  }
  return {
    voice,
    lang: voice?.lang || lang,
    pitch: round2(clamp(pitch, 0.5, 2)),
    rate: round2(clamp(rate * speed, 0.5, 2)),
    volume: kind?.volume ?? 1
  };
}

/**
 * The Table read key of a spoken line (shared/comic/tableRead.ts TableReadLine.key): its line id, or 'title', 'tagline'
 * and 'cast' for the cover and the Meet the cast plate. The owner's reader plays the cast's recording under this key.
 */
export const tableReadLineKey = (line: NarrationLine): string | undefined =>
  line.lineId ?? (line.kind === 'title' ? 'title' : line.kind === 'tagline' ? 'tagline' : line.id.endsWith(':cast') ? 'cast' : undefined);

/**
 * The cast's recording of a spoken line in a reader (TR-1): its key (the stored audio's path) and a playable URL, or
 * `pending` while its link is still on its way (the owner's: signed just ahead of the line; a reader's: fetched).
 */
export type ClipRef = { key: string; url: string; pending?: undefined } | { key: string; url?: undefined; pending: true };

/** Where a reader finds the cast's recordings: the owner's Table read, or "Readers hear the cast" on a published comic. */
export interface ClipSource {
  /** The line has a current recording (a lookup only: nothing is signed or fetched). */
  has(line: NarrationLine): boolean;
  /** Its recording, asking for its link when it has none yet (`pending`); undefined: no current recording. */
  clipFor(line: NarrationLine): ClipRef | undefined;
}
