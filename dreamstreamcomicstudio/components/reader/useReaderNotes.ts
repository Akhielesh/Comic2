// The place and the highlights of the open file, wherever they belong: with the item when the file is in the library, on
// this device when it is not. They go along when the file gets into the library, by whichever door (kept here, kept by the
// chat, added on another device), so nothing marked before is lost.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { library, saidWhy } from '../../services/library/store';
import { GUEST } from '../../services/library/owner';
import { useLibrary } from '../../services/library/useLibrary';
import { changeNotes, forgetNotes, MOST_HIGHLIGHTS, notesOf, onNoted, type FileNotes } from '../../services/reader/deviceNotes';
import { passageToAt, placeToAt } from '../../services/reader/place';
import type { OpenFile, ReaderPassage, ReaderPosition } from '../../services/reader/types';
import { freeFileFor } from '../../shared/library/licence';
import { LIBRARY_MAX_HIGHLIGHTS } from '../../shared/library/limits';
import type { LibraryDoc, LibraryHighlight, ReadingPlace } from '../../shared/library/types';
import { notKeptWords } from '../../shared/library/words';

/** How often the place is written while somebody scrolls. */
const PLACE_EVERY_MS = 1_500;

/** `quiet`: it came with a question, so nothing is offered for it. */
export type NewHighlight = { passage: ReaderPassage; hue: number; note?: string; quiet?: boolean };
/** `say`: what happened, or why not; `more`: what else there is to know about it. */
export type KeepOutcome = { ok: boolean; say: string; more?: string };

export interface ReaderNotes {
  /** The item in the library that is this file. */
  doc: LibraryDoc | null;
  highlights: readonly LibraryHighlight[];
  /** Where the reading stopped the last time. Read once, when the file opens. */
  left: ReadingPlace | undefined;
  keepPlace(position: ReaderPosition): void;
  /** The highlight; without one, `say` is why there is no room for it and what to do about it. */
  add(mark: NewHighlight): { mark?: LibraryHighlight; say?: string };
  /** False when there was no room for it. */
  change(id: string, patch: Partial<Pick<LibraryHighlight, 'hue' | 'note'>>): boolean;
  /** Takes it out and returns what puts it back. */
  remove(id: string): (() => void) | null;
  /** This kind of file can be kept, and is not yet; `doc` is then nothing, or only its link. */
  canKeep: boolean;
  keeping: boolean;
  keep(): Promise<KeepOutcome>;
  /** The one quiet offer after a first highlight. */
  offer: boolean;
  declineOffer(): void;
}

/** The offer goes by itself; the menu keeps saying it. */
const OFFER_MS = 20_000;

const EMPTY: readonly LibraryHighlight[] = [];

/** The item this file is: the one it was opened from or kept as, the one with the same bytes, or the one with its address. */
const docOf = (docs: readonly LibraryDoc[], file: OpenFile, keptAs?: string): LibraryDoc | null => {
  const { source } = file;
  const id = source.from === 'library' ? source.itemId : keptAs;
  const byId = id ? docs.find((d) => d.id === id) : undefined;
  if (byId) return byId;
  const same = docs.find((d) => d.hash === file.key);
  if (same || source.from !== 'link') return same ?? null;
  const address = freeFileFor(source.url)?.url ?? source.url;
  const there = docs.filter((d) => d.fileUrl === address || d.fileUrl === source.url);
  return there.find((d) => d.kept !== 'link') ?? there[0] ?? null;
};

export const useReaderNotes = (file: OpenFile): ReaderNotes => {
  const { owner, docs, where } = useLibrary();
  const [keptAs, setKeptAs] = useState<string | undefined>(undefined);
  const doc = useMemo(() => docOf(docs, file, keptAs), [docs, file, keptAs]);
  const docId = doc?.id;
  const [notes, setNotes] = useState<FileNotes | null>(() => notesOf(owner, file.key));
  const [keeping, setKeeping] = useState(false);
  const [offer, setOffer] = useState(false);
  useEffect(() => {
    const read = () => setNotes(notesOf(owner, file.key));
    read();
    return onNoted((key) => void (key === file.key && read()));
  }, [owner, file.key]);
  useEffect(() => {
    if (!offer) return;
    const timer = setTimeout(() => setOffer(false), OFFER_MS);
    return () => clearTimeout(timer);
  }, [offer]);

  const [left] = useState<ReadingPlace | undefined>(() => {
    const known = docOf(library.state().docs, file)?.place;
    const here = notes?.place;
    return known && here ? (known.when >= here.when ? known : here) : (known ?? here);
  });

  const change = useCallback((how: (n: FileNotes) => FileNotes): boolean => {
    const ok = changeNotes(owner, file.key, file.name, how);
    setNotes(notesOf(owner, file.key));
    return ok;
  }, [owner, file.key, file.name]);

  // ── The place ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const pending = useRef<ReaderPosition | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const writePlace = useRef<() => void>(() => undefined);
  writePlace.current = () => {
    timer.current = null;
    const at = pending.current;
    pending.current = null;
    if (!at) return;
    const place = { at: placeToAt(at.place), percent: at.percent, ...(at.label ? { label: at.label } : {}) };
    if (docId) void library.setPlace(docId, place).catch(() => undefined);
    // Straight to the device, with no word to the page: nothing on the screen depends on it.
    else changeNotes(owner, file.key, file.name, (n) => ({ ...n, place: { ...place, when: Date.now() } }));
  };
  const keepPlace = useCallback((position: ReaderPosition) => {
    pending.current = position;
    timer.current ??= setTimeout(() => writePlace.current(), PLACE_EVERY_MS);
  }, []);
  useEffect(() => {
    const now = () => {
      if (timer.current) clearTimeout(timer.current);
      writePlace.current();
    };
    const hidden = () => document.visibilityState === 'hidden' && now();
    window.addEventListener('pagehide', now);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pagehide', now);
      document.removeEventListener('visibilitychange', hidden);
      now();
      void library.flush();
    };
  }, []);

  // ── Highlights ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const highlights = useMemo(() => {
    const here = notes?.highlights ?? EMPTY;
    if (!doc) return here;
    // On their way into the library they are still drawn, so none of them goes away for a moment.
    const coming = here.filter((h) => !doc.highlights.some((d) => d.id === h.id));
    return coming.length ? [...doc.highlights, ...coming].sort((a, b) => a.createdAt - b.createdAt) : doc.highlights;
  }, [doc, notes]);
  const latest = useRef(highlights);
  latest.current = highlights;

  /** What was left in the file while it was not in the library goes with the item. What the item has no room for stays. */
  const carry = useCallback(async (into: string): Promise<void> => {
    const mine = notesOf(owner, file.key);
    if (!mine) return;
    const there = new Set(library.state().docs.find((d) => d.id === into)?.highlights.map((h) => h.id));
    const gone = await Promise.all(mine.highlights.map((h) => there.has(h.id) || library.putHighlight(into, h).then(() => true, () => false)));
    if (mine.place) await library.setPlace(into, mine.place).catch(() => undefined);
    const moved = new Set(mine.highlights.filter((_h, i) => gone[i]).map((h) => h.id));
    const left = notesOf(owner, file.key)?.highlights.filter((h) => !moved.has(h.id)) ?? [];
    if (left.length) changeNotes(owner, file.key, file.name, (n) => ({ ...n, highlights: left }));
    else forgetNotes(owner, file.key);
    setNotes(notesOf(owner, file.key));
  }, [owner, file.key, file.name]);
  useEffect(() => {
    if (docId) void carry(docId);
  }, [docId, carry]);

  const put = useCallback((mark: LibraryHighlight): boolean => {
    // Known at once: a passage that is asked about is marked and gets its question in one go.
    const before = latest.current;
    latest.current = [...before.filter((h) => h.id !== mark.id), mark];
    if (docId) {
      void library.putHighlight(docId, mark).catch(() => undefined);
      return true;
    }
    const ok = change((n) => ({ ...n, highlights: [...n.highlights.filter((h) => h.id !== mark.id), mark].sort((a, b) => a.createdAt - b.createdAt) }));
    if (!ok) latest.current = before;
    return ok;
  }, [docId, change]);

  // An account can try again for a file of which it has the link: there may be room now, or the site may answer.
  const canKeep = (!doc || (doc.kept === 'link' && where === 'account')) && Boolean(file.format);
  const add: ReaderNotes['add'] = ({ passage, hue, note, quiet }) => {
    const full = latest.current.length >= (docId ? LIBRARY_MAX_HIGHLIGHTS : MOST_HIGHLIGHTS);
    const orKeep = canKeep && !doc;
    if (full) return { say: `This file has as many highlights as ${docId ? 'it can hold' : 'this device can hold for it'}. ${orKeep ? 'Keep the file in your library, or remove one.' : 'Remove one, then try again.'}` };
    const now = Date.now();
    const mark: LibraryHighlight = {
      id: crypto.randomUUID(),
      at: passageToAt(passage),
      text: passage.text,
      hue,
      ...(passage.label ? { label: passage.label } : {}),
      ...(note ? { note } : {}),
      asked: [],
      createdAt: now,
      updatedAt: now
    };
    if (!put(mark)) return { say: `This device has no room for more. ${orKeep ? 'Keep the file in your library, then try again.' : 'Remove highlights you no longer need, then try again.'}` };
    if (orKeep && !quiet && !notes?.offered) {
      setOffer(true);
      change((n) => ({ ...n, offered: true }));
    }
    return { mark };
  };
  const find = (id: string) => latest.current.find((h) => h.id === id);

  // ── Into the library ───────────────────────────────────────────────────────────────────────────────────────────────
  const keep = async (): Promise<KeepOutcome> => {
    setKeeping(true);
    try {
      const { about, connected, chatId } = file.request;
      const words = { addedBy: 'chat' as const, ...(chatId ? { chatId } : {}), ...(connected ? { connected: true } : {}) };
      const facts = { title: about?.title || file.name.replace(/\.[a-z0-9]{1,5}$/i, ''), ...(about?.author ? { author: about.author } : {}) };
      const address = file.source.from === 'link' ? file.source.url : doc?.kept === 'link' ? doc.fileUrl : undefined;
      const out = address
        ? await library.save({ url: address, ...facts, sizeBytes: file.size, ...(file.format ? { kind: file.format } : {}), ...(about?.pageUrl ? { pageUrl: about.pageUrl } : {}), ...(about?.licence ? { licence: about.licence } : {}), ...(about?.coverUrl ? { coverUrl: about.coverUrl } : {}) }, words)
        : await library.addFile(file.blob, { ...facts, name: file.name, ...words });
      setOffer(false);
      setKeptAs(out.doc.id);
      await carry(out.doc.id);
      if (out.outcome !== 'link' && out.doc.kept !== 'link') return { ok: true, say: out.outcome === 'already' ? 'It is in your library already' : 'Kept in your library' };
      const now = library.state();
      const more = out.outcome === 'link' && out.why
        ? notKeptWords(out.why, { sizeBytes: file.size, maxFileBytes: now.usage?.maxFileBytes })
        : now.owner === GUEST ? 'Sign in to keep the file itself.' : undefined;
      return { ok: true, say: 'Its link is in your library', ...(more ? { more } : {}) };
    } catch (err) {
      return { ok: false, say: saidWhy(err, 'It could not be kept just now. Try again.') };
    } finally {
      setKeeping(false);
    }
  };

  return {
    doc,
    highlights,
    left,
    keepPlace,
    add,
    change: (id, patch) => {
      const mark = find(id);
      return Boolean(mark && put({ ...mark, ...patch, updatedAt: Date.now() }));
    },
    remove: (id) => {
      const mark = find(id);
      if (!mark) return null;
      if (docId) void library.removeHighlight(docId, id).catch(() => undefined);
      // On its way into the library it is still here as well.
      if (!docId || notes?.highlights.some((h) => h.id === id)) change((n) => ({ ...n, highlights: n.highlights.filter((h) => h.id !== id) }));
      return () => void put(mark);
    },
    canKeep,
    keeping,
    keep,
    offer: offer && canKeep && !doc,
    declineOffer: () => setOffer(false)
  };
};
