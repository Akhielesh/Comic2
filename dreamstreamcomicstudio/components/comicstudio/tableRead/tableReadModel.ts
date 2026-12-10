// The owner's cast Table read on the client (TR-1; docs/features/table-read.md). Pure: what the sheet shows for an
// edition (shared tableReadStatus: the cast, the lines, what is current, changed or missing), what Approve costs (the one
// price function, shared priceBook estimateTableRead), and which recording the reader plays for a spoken line.

import type { ComicDoc } from '../../../shared/comic/doc';
import { estimateTableRead } from '../../../shared/comic/priceBook';
import {
  castHints,
  lengthWords,
  pendingWork,
  tableReadOffered,
  tableReadRunning,
  tableReadStatus,
  tableReadVoice,
  voiceChoices,
  type TableReadCastMember,
  type TableReadStatus,
  type TableReadVoice
} from '../../../shared/comic/tableRead';
import type { StudioController } from '../types';
import { tableReadLineKey, type NarrationLine } from '../immersive/narration';

export type TableReadState = 'offer' | 'ready' | 'changed' | 'recording';

export interface TableReadView {
  lang: string;
  status: TableReadStatus;
  state: TableReadState;
  /** Lines to record now (missing + changed): Approve's count. */
  pending: number;
  /** Seconds of the whole read. */
  length: string;
  /** What Approve (or Update) costs for this person (charged USD; the caller formats it). */
  usd: number;
  /** The run under way: lines done of total. */
  progress?: { done: number; total: number };
  cast: { member: TableReadCastMember; voice: TableReadVoice | undefined; choices: TableReadVoice[] }[];
}

/** The sheet's view of an edition (byok: the person's own key, so no markup in the quote; model: the server's voice
 *  model, caps.tableReadModel, so the quote matches what the server charges). */
export const tableReadView = (doc: ComicDoc, lang: string, opts: { byok?: boolean; model?: string; now?: number } = {}): TableReadView => {
  const status = tableReadStatus(doc, lang);
  const pending = status.changed.length + status.missing.length;
  const running = tableReadRunning(doc, status.lang, opts.now);
  const state: TableReadState = running ? 'recording' : !status.current.length ? 'offer' : pending ? 'changed' : 'ready';
  const usd = estimateTableRead(pendingWork(status), { byok: !!opts.byok, ...(opts.model ? { model: opts.model } : {}) }).usd;
  const cast = status.cast.map((member) => {
    const c = doc.cast.find((x) => x.id === member.id);
    return { member, voice: tableReadVoice(member.voice), choices: voiceChoices(member, status.cast, c ? castHints(c) : { age: 'adult' }) };
  });
  return {
    lang: status.lang,
    status,
    state,
    pending,
    length: lengthWords(status.seconds),
    usd,
    ...(running && status.run ? { progress: { done: status.run.done, total: status.run.total } } : {}),
    cast
  };
};

/** The quote of "Do these lines again" for these flagged line keys (they must have a recording to redo). */
export const redoQuote = (doc: ComicDoc, lang: string, keys: readonly string[], byok: boolean, model?: string): { keys: string[]; usd: number } => {
  const status = tableReadStatus(doc, lang);
  const recorded = new Set(Object.keys(doc.tableRead?.editions[status.lang]?.clips ?? {}));
  const want = new Set(keys.filter((k) => recorded.has(k)));
  const inOrder = status.script.filter((l) => want.has(l.key)).map((l) => l.key);
  return { keys: inOrder, usd: estimateTableRead(pendingWork(status, inOrder), { byok, redo: true, ...(model ? { model } : {}) }).usd };
};

/** The cast Table read is offered for this comic and person (the flag, a settled story). */
export const tableReadAvailable = (doc: ComicDoc | null | undefined, caps: StudioController['caps']): boolean => !!doc && caps?.tableRead === true && tableReadOffered(doc);

/** Nothing can record a table read for this person (the server said no voice key): the sheet says why, nothing paid. */
export const tableReadNoKey = (caps: StudioController['caps']): boolean => caps?.tableReadKey === false;

/**
 * The reader's lookup: the current recording of a spoken line in this edition, with a playable URL from the studio's
 * signer (urlFor asks for any it has not signed yet). `pending`: recordings exist but none is signed yet (a reader
 * opened to listen waits for them).
 */
export const clipLookup = (
  doc: ComicDoc,
  status: TableReadStatus,
  urlFor: StudioController['urlFor']
): { clipFor(line: NarrationLine): { key: string; url: string } | undefined; pending: boolean; count: number } => {
  const clips = doc.tableRead?.editions[status.lang]?.clips ?? {};
  const current = status.current;
  let signed = 0;
  for (const key of current) if (urlFor(clips[key].path)) signed += 1;
  return {
    count: current.length,
    pending: current.length > 0 && signed === 0,
    clipFor: (line) => {
      const key = tableReadLineKey(line);
      if (!key) return undefined;
      const clip = clips[key];
      if (!clip || clip.hash !== status.hashes[key]) return undefined;
      const url = urlFor(clip.path);
      return url ? { key: clip.path, url } : undefined;
    }
  };
};
