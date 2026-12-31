// The reader: one frame for every kind of file. The adapter draws the pages (services/reader/types.ts); this gives them
// the bar, contents, find, highlights, asking in the chat, reading aloud and the keys.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { askAgain, askAttachment, askInChat, askPicture, showTurn, type AskAttachment, type AskPlace } from '../../services/reader/askAbout';
import { atToPlace, samePlace } from '../../services/reader/place';
import type { OpenFile, OpenRequest, OutlineItem, ReaderHandle, ReaderMark, ReaderPassage, ReaderPlace, ReaderPosition, ReaderViewProps, ReaderZoom } from '../../services/reader/types';
import { downloadBlob } from '../../services/download';
import { getHotSession } from '../../services/chatStreams';
import type { LibraryHighlight } from '../../shared/library/types';
import { useReaderLook, DEFAULT_LOOK } from '../chat/artifacts/news/readerLook';
import { CLIP_TEXT, FADE_IN, HAIRLINE, MUTED, OVERLAY, RISE_IN, WIDGET_CAPTION, WRAP_TEXT, Z } from '../chat/studioDesign';
import { announce } from '../ds/announce';
import { Button } from '../ds/Button';
import { isImeComposing } from '../ds/enterKey';
import { ErrorBoundary } from '../ds/ErrorBoundary';
import { IconButton } from '../ds/IconButton';
import { BottomSheet } from '../ds/sheet';
import { storedBoolean, useStoredState } from '../ds/storage';
import { toast } from '../ds/Toast';
import { useReducedMotion } from '../ds/useReducedMotion';
import { useBackLayer } from '../comicstudio/mobile/backStack';
import { Icon } from '../icons';
import { ABOUT_MARKS, ABOUT_WORDS, aboutPage, AskBox } from './AskBox';
import { AnswerSheet } from './AnswerSheet';
import { FindBar } from './FindBar';
import { Floating } from './Floating';
import { largerText, typeOf } from './LookPanel';
import { copyWords, lastHue, markOf, passageOf, rememberHue, withSource } from './marks';
import { PlainBar, ProgressLine, ReaderBar, WHOLE } from './ReaderBar';
import { DetailsDialog, KeysDialog, keyRows, LinkDialog } from './ReaderDialogs';
import { ReaderRail, railTabs, type RailTab } from './ReaderRail';
import { OpeningPage, TroublePage } from './ReaderStates';
import { MarkMenu, SelectionMenu } from './SelectionMenu';
import { toneStyle } from './tone';
import { keepTyped, typedIn } from './typed';
import { useDocument } from './useDocument';
import { useFind } from './useFind';
import { SPEAKING, useReadAloud } from './useReadAloud';
import { useReaderNotes } from './useReaderNotes';
import { nameOf, pageOf } from './words';
import { firstZoom, scaleIn, stepZoom } from './zoom';

/** Under this the bar is slim and its place stands under the name. */
const NARROW = 560;
/** Under this only what is needed all the time stands in the bar; the rest is in its menu. */
const SLIM = 340;
/** From here on the contents stand beside the page instead of over it. */
const RAIL_BESIDE = 900;
const NOTE_MS = 9_000;
const ASKING = 'asking';
const SHOWN = 'shown';

export interface ReaderShellProps {
  file: OpenFile;
  /** What asked for it last: the place, the words to show. */
  request: OpenRequest;
  /** It lies over the whole app, not beside the chat. */
  cover: boolean;
  /** Full screen is on; and whether there is anything to switch. */
  fullOn: boolean;
  canFull: boolean;
  onFull: () => void;
  /** The chat is in sight, so an answer needs no window of its own here. */
  chatBeside: boolean;
  /** A chat is open, beside the reader or behind it: a question goes there. */
  chatOpen?: boolean;
  /** It was open a moment ago and is stepped back to. */
  returning?: boolean;
  touch: boolean;
  onBack?: () => void;
  onClose: () => void;
  /** Show the chat; the reader steps aside where it covers it. */
  onOpenChat?: (place?: Pick<AskPlace, 'chatId' | 'turnId'>) => void;
  onOpen: (request: OpenRequest) => void;
  /** A sample in the gallery: everything works, and nothing that is asked goes to a chat. */
  sample?: boolean;
  /** Filled in by the reader: closes its innermost open thing, or says there is none. */
  escapeRef?: React.MutableRefObject<() => boolean>;
}

type Asking = { what: 'words'; passage: ReaderPassage; highlightId?: string; note?: string } | { what: 'page'; position: ReaderPosition } | { what: 'marks'; marks: readonly LibraryHighlight[] };
type Dialogs = { what: 'details' } | { what: 'keys' } | { what: 'link'; url: string };
/** One quiet line at the foot of the page, with what can be done about it. */
interface Note {
  say: string;
  action?: { label: string; run: () => void };
}

/** The words of that line stand beside what can be done, or above it where they do not fit: a long name, or text set very large. */
const NOTE_WORDS = 'flex-auto';

/** Where the drawn pieces of a mark stand together. */
const markBox = (area: Element | null, id: string): DOMRect | null => {
  const boxes = [...(area?.querySelectorAll(`[data-mark="${CSS.escape(id)}"]`) ?? [])].flatMap((el) => [...el.getClientRects()]).filter((r) => r.width && r.height);
  if (!boxes.length) return null;
  const left = Math.min(...boxes.map((r) => r.left));
  const top = Math.min(...boxes.map((r) => r.top));
  return new DOMRect(left, top, Math.max(...boxes.map((r) => r.right)) - left, Math.max(...boxes.map((r) => r.bottom)) - top);
};

const useWidth = (ref: React.RefObject<HTMLElement | null>): number => {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return width || (typeof window === 'undefined' ? 1024 : window.innerWidth);
};

/** The start of the page, slide or sheet a place is on. */
const pageStart = (place: ReaderPlace): ReaderPlace => (place.in === 'page' ? { in: 'page', page: place.page } : place);
/** What the first of all places looks like, for a file whose places look like this one. */
const firstPlace = (now: ReaderPlace | undefined, outline: readonly OutlineItem[] | null): ReaderPlace | null => {
  switch (now?.in) {
    case 'page':
      return { in: 'page', page: 1 };
    case 'slide':
      return { in: 'slide', slide: 1 };
    case 'words':
      return { in: 'words', offset: 0 };
    case 'line':
      return { in: 'line', line: 1 };
    case 'time':
      return { in: 'time', seconds: 0 };
    case 'path':
      return { in: 'path', path: '' };
    default:
      return outline?.[0]?.place ?? null;
  }
};

const isTyping = (el: Element | null): boolean => Boolean(el?.closest('input:not([type="range"],[type="checkbox"],[type="radio"],[type="button"]), textarea, select, [contenteditable=""], [contenteditable="true"]'));

export const ReaderShell: React.FC<ReaderShellProps> = ({ file, request, cover, fullOn, canFull, onFull, chatBeside, chatOpen = chatBeside, returning, touch, onBack, onClose, onOpenChat, onOpen, sample = false, escapeRef }) => {
  const name = nameOf(request, file);
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const chrome = useRef<HTMLDivElement>(null);
  const still = useReducedMotion();
  const width = useWidth(root);
  const narrow = width < NARROW;
  const phone = cover && narrow;

  const { state, again, fail } = useDocument(file);
  const notes = useReaderNotes(file);
  const [handle, setHandle] = useState<ReaderHandle | null>(null);
  const c = handle?.capabilities ?? null;
  useEffect(() => {
    if (state.at !== 'ready') setHandle(null);
  }, [state.at]);

  const [position, setPosition] = useState<ReaderPosition | null>(null);
  const here = useRef<ReaderPosition | null>(null);
  const [look, setLook] = useReaderLook();
  const [zoom, setZoom] = useState<ReaderZoom>(() => firstZoom(file.kind));
  const [two, setTwo] = useState(false);
  const [night, setNight] = useStoredState('ds.reader.night.v1', false, { parse: storedBoolean });
  const [railKept, setRailKept] = useStoredState('ds.reader.rail.v1', false, { parse: storedBoolean });
  const beside = width >= RAIL_BESIDE;
  const [railOver, setRailOver] = useState(false);
  const [railTab, setRailTab] = useState<RailTab>('contents');
  const railOpen = beside ? railKept : railOver;
  const setRail = (open: boolean) => {
    if (beside) return setRailKept(open);
    // It opens over the page, and over whatever stands beside a mark there.
    if (open) {
      setPicked(null);
      setOpenMark(null);
    }
    setRailOver(open);
  };

  const [finding, setFinding] = useState(false);
  const find = useFind(handle, finding, () => here.current?.place ?? null);
  const listen = useReadAloud(handle);
  const [placeOpen, setPlaceOpen] = useState(false);
  const [picked, setPicked] = useState<ReaderPassage | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const askingNow = useRef(asking);
  askingNow.current = asking;
  const [openMark, setOpenMark] = useState<string | null>(null);
  const [answer, setAnswer] = useState<AskPlace | null>(null);
  const [shown, setShown] = useState<ReaderPassage | null>(null);
  const [dialog, setDialog] = useState<Dialogs | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [quiet, setQuiet] = useState(false);
  /** The bar went away because somebody is reading. */
  const [reading, setReading] = useState(false);
  const [hue, setHue] = useState(lastHue);
  const outline = useRef<readonly OutlineItem[] | null>(null);
  const one = c?.steps?.one ?? (file.kind === 'image' ? 'picture' : file.kind === 'book' ? 'chapter' : c?.outline ? 'section' : 'part');
  const canAsk = Boolean(c) && file.kind !== 'zip' && file.kind !== 'other' && ((file.kind !== 'audio' && file.kind !== 'video') || c?.select === true);

  // ── Where to begin ─────────────────────────────────────────────────────────────────────────────────────────────────
  const [start] = useState<ReaderPlace | undefined>(() => {
    const marked = request.highlightId ? notes.highlights.find((h) => h.id === request.highlightId) : undefined;
    const asked = atToPlace(marked?.at) ?? atToPlace(request.at);
    return asked ?? (request.show ? undefined : (atToPlace(notes.left?.at) ?? undefined));
  });

  /** The page is being moved by hand. What the reader scrolls itself, to a place that was asked for, is not reading on. */
  const byHand = useRef(false);
  const goTo = useCallback((place: ReaderPlace, smooth = false) => {
    byHand.current = false;
    handle?.goTo(place, { smooth: smooth && !still });
  }, [handle, still]);
  /** A jump somebody may want back from: contents, a link, a page typed in. */
  const jump = useCallback(
    (place: ReaderPlace) => {
      const from = here.current;
      goTo(place);
      if (!from || samePlace(pageStart(from.place), pageStart(place))) return;
      const back = from.label.replace(/ of [\d,.]+$/, '');
      setNote({ say: '', action: { label: back ? `Back to ${/^[A-Z][a-z]+ \d/.test(back) ? back[0].toLowerCase() + back.slice(1) : back}` : 'Back to where you were', run: () => goTo(from.place) } });
    },
    [goTo]
  );
  const toStart = useCallback(() => {
    const first = firstPlace(here.current?.place, outline.current);
    if (first) jump(first);
    const scroller = stage.current?.querySelector('[data-reader-scroll]');
    if (scroller && here.current?.place.in === 'block') scroller.scrollTop = 0;
  }, [jump]);
  const toStep = useCallback(
    (step: number) => {
      const now = here.current?.place;
      const count = c?.steps?.count ?? 0;
      const n = Math.min(Math.max(1, step), count);
      if (now?.in === 'page') jump({ in: 'page', page: n });
      else if (now?.in === 'slide') jump({ in: 'slide', slide: n });
      else {
        // Sheets and chapters are known by name: the contents say which one is the third.
        const top = (outline.current ?? []).filter((o) => o.depth === 0);
        const item = (outline.current ?? []).find((o) => o.step === n - 1) ?? (top.length === count ? top : (outline.current ?? []))[n - 1];
        if (item) jump(item.place);
      }
    },
    [c?.steps?.count, jump]
  );

  useEffect(() => {
    if (!handle) return;
    let gone = false;
    outline.current = null;
    handle.outline().then((items) => void (gone || (outline.current = items))).catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [handle]);

  // ── What was asked for: a place, a highlight, the words of a citation ──────────────────────────────────────────────
  const arrived = useRef<OpenRequest | null>(null);
  useEffect(() => {
    if (!handle || arrived.current === request) return;
    const first = arrived.current === null;
    arrived.current = request;
    const marked = request.highlightId ? notes.highlights.find((h) => h.id === request.highlightId) : undefined;
    const at = atToPlace(marked?.at) ?? atToPlace(request.at);
    if (at && !first) goTo(at);
    if (marked) return;
    if (request.show) {
      const words = request.show.replace(/\s+/g, ' ').trim();
      if (at) return setShown({ text: words, from: at, label: '' });
      const stop = new AbortController();
      void (async () => {
        // The whole passage may run over a line the file breaks elsewhere: its first words are enough to find it.
        for (const part of [words, words.split(' ').slice(0, 8).join(' '), words.split(' ').slice(0, 4).join(' ')]) {
          for await (const hit of handle.find(part, { signal: stop.signal })) {
            setShown({ text: hit.match, from: hit.place, before: hit.before, after: hit.after, label: hit.label });
            return goTo(hit.place);
          }
        }
        setNote({ say: 'These words were not found in the file. It may have changed since.' });
      })().catch(() => undefined);
      return () => stop.abort();
    }
    const { left } = notes;
    if (first && !at && !returning && left && left.percent > 1 && left.percent < 99 && start) {
      setNote({ say: left.label ? `You stopped at ${left.label.replace(/ of [\d,.]+$/, '').replace(/^Page/, 'page').replace(/^Slide/, 'slide')}` : 'You are back where you stopped', action: { label: 'Go to the start', run: toStart } });
    }
    // The notes are read once, as they were when the file opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, request]);

  // A scan has pages and no words, and a person should know why find has nothing before trying it.
  useEffect(() => {
    if (!handle || file.kind !== 'pdf') return;
    let gone = false;
    const timer = setTimeout(async () => {
      const page = here.current?.place.in === 'page' ? here.current.place.page : 1;
      const count = handle.capabilities.steps?.count ?? 1;
      for (const p of [page, page + 1, 1]) if (p <= count && (await handle.wordsAt({ in: 'page', page: p }).catch(() => ' '))) return;
      if (!gone) setNote({ say: 'These pages are pictures, so there are no words to mark or find.', action: { label: 'Ask about this page', run: () => askPage() } });
    }, 1_200);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, file.kind]);

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);

  // ── Marks on the page ──────────────────────────────────────────────────────────────────────────────────────────────
  const marks = useMemo<ReaderMark[]>(() => {
    const own = notes.highlights.flatMap((h) => markOf(h) ?? []);
    const hits = finding ? find.hits.map((h, i): ReaderMark => ({ id: `hit-${i}`, as: i === find.at ? 'current-hit' : 'hit', passage: { text: h.match, from: h.place, before: h.before, after: h.after, label: h.label } })) : [];
    return [
      ...own,
      ...hits,
      ...(shown ? [{ id: SHOWN, as: 'shown' as const, passage: shown }] : []),
      // While the words are still marked by hand, that is mark enough; typing a question takes the browser's marking away.
      ...(asking?.what === 'words' && !asking.highlightId && !picked ? [{ id: ASKING, as: 'shown' as const, passage: asking.passage }] : []),
      ...(listen.mark ? [listen.mark] : [])
    ];
  }, [notes.highlights, finding, find.hits, find.at, shown, asking, picked, listen.mark]);
  useEffect(() => handle?.setMarks(marks), [handle, marks]);

  // The sentence being read stays in sight, unless the person is looking elsewhere.
  const lookedAway = useRef(0);
  useEffect(() => {
    if (!listen.mark || !handle || Date.now() - lookedAway.current < 4_000) return;
    const { from } = listen.mark.passage;
    const frame = requestAnimationFrame(() => {
      const area = stage.current?.getBoundingClientRect();
      const box = markBox(stage.current, SPEAKING);
      if (!area || !box) {
        const now = here.current?.place;
        if (now && !samePlace(pageStart(now), from) && from.in !== 'block' && from.in !== 'words') goTo(from);
        return;
      }
      if (box.top < area.top + 72 || box.bottom > area.bottom - 72) stage.current?.querySelector(`[data-mark="${SPEAKING}"]`)?.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [listen.mark, handle, goTo, still]);
  useEffect(() => {
    if (listen.notice) toast({ title: listen.notice, tone: 'attention' });
  }, [listen.notice]);

  // ── Marking words ──────────────────────────────────────────────────────────────────────────────────────────────────
  const pressing = useRef(false);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readSelection = useCallback(
    (wait: number) => {
      if (settle.current) clearTimeout(settle.current);
      settle.current = setTimeout(() => {
        if (pressing.current) return;
        const passage = handle?.selection() ?? null;
        // A question that is being written stays about the words it was begun on.
        const about = askingNow.current?.what === 'words' ? askingNow.current.passage.text : null;
        const other = Boolean(askingNow.current) && passage?.text !== about;
        setPicked(passage?.text.trim() && !other ? passage : null);
        if (passage?.text.trim()) setOpenMark(null);
      }, wait);
    },
    [handle]
  );
  useEffect(() => {
    const up = () => {
      if (!pressing.current) return;
      pressing.current = false;
      readSelection(10);
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (settle.current) clearTimeout(settle.current);
    };
  }, [readSelection]);
  const unpick = () => {
    window.getSelection()?.removeAllRanges();
    setPicked(null);
  };

  const highlight = (passage: ReaderPassage, colour: number) => {
    const out = notes.add({ passage, hue: colour });
    if (!out.mark) return toast({ title: 'Not highlighted', message: out.say, tone: 'attention' });
    setHue(colour);
    rememberHue(colour);
    unpick();
    announce('Highlighted');
  };
  const remove = (mark: LibraryHighlight) => {
    const undo = notes.remove(mark.id);
    setOpenMark(null);
    if (undo) toast({ title: 'Highlight removed', action: { label: 'Undo', onClick: undo } });
  };
  const copy = async (text: string, said = 'Copied') => {
    const ok = await copyWords(text);
    toast(ok ? { title: said, duration: 2_500 } : { title: 'Not copied', message: 'Your browser did not allow it.', tone: 'attention' });
  };
  const copyAll = (all: readonly LibraryHighlight[]) =>
    void copy(`${name}\n\n${all.map((m) => [`“${m.text.trim()}”`, m.label, m.note ? `Note: ${m.note}` : ''].filter(Boolean).join('\n')).join('\n\n')}`, all.length === 1 ? '1 highlight copied' : `${all.length} highlights copied`);

  const noteOn = (id: string, text: string): boolean => {
    const ok = notes.change(id, { note: text || undefined });
    keepTyped(`note:${id}`, ok ? '' : text);
    if (!ok) toast({ title: 'Your note was not saved', message: 'This device has no room for more. Remove highlights you no longer need, then open this one again: your note is still there.', tone: 'attention' });
    return ok;
  };

  // ── Asking ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  /** Where a half-written question of this file waits, and the one under an answer. */
  const question = `ask:${file.key}`;
  const further = `more:${file.key}`;
  const notSent = () => void toast({ title: 'Your question was not sent', message: 'Open a chat, then ask again.', tone: 'attention' });
  const send = (text: string, attachments: AskAttachment[], highlightId?: string): void => {
    if (sample) return void toast({ title: 'This is a sample, so nothing was sent', message: 'Open a file of your own to ask about it.' });
    const place = askInChat({ text, attachments, ...(request.chatId && !chatOpen ? { chatId: request.chatId } : {}) });
    setAskedAbout(highlightId ?? null);
    if (!place) return notSent();
    // Words of one's own are let go of only now that they are on their way.
    if (typedIn(question).trim() === text) keepTyped(question, '');
    if (chatBeside) announce(place.waiting ? 'Asked. It goes when the answer being written is done.' : 'Asked. The answer is coming in the chat.');
    else setAnswer(place);
  };
  // On a narrow page the answer covers the lower part: the words it is about move up, so both can be read.
  const [askedAbout, setAskedAbout] = useState<string | null>(null);
  useEffect(() => {
    if (!answer || !narrow || !askedAbout) return;
    const frame = requestAnimationFrame(() => {
      const area = stage.current?.getBoundingClientRect();
      const box = markBox(stage.current, askedAbout);
      if (!area || !box || box.bottom < area.top + area.height * 0.36) return;
      stage.current?.querySelector('[data-reader-scroll]')?.scrollBy({ top: box.top - area.top - 72, behavior: still ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [answer, narrow, askedAbout, still]);
  /** The words of the page in view, or its picture when it has none. */
  const pageAttachments = async (at: ReaderPosition): Promise<AskAttachment[]> => {
    if (!handle) return [];
    const from = pageStart(at.place);
    const label = at.label.replace(/ of [\d,.]+$/, '');
    const text = (await handle.wordsAt(from).catch(() => '')).trim();
    if (text) return [askAttachment(file, { part: 'page', passage: { text, from, label } }, notes.doc ?? undefined)];
    if (!handle.thumb) return [];
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    await handle.thumb(at.step ?? 0, canvas, new AbortController().signal);
    return [askPicture(file, { from, label }, canvas.toDataURL('image/jpeg', 0.85), notes.doc ?? undefined)];
  };
  const ask = async (text: string, about: Asking) => {
    setAsking(null);
    if (about.what === 'words') {
      // What was asked about stays marked, so it can be found again, with its answer.
      const highlightId = about.highlightId ?? (c?.highlight ? notes.add({ passage: about.passage, hue, quiet: true }).mark?.id : undefined);
      send(text, [askAttachment(file, { passage: about.passage, ...(about.note ? { note: about.note } : {}), ...(highlightId ? { highlightId } : {}) }, notes.doc ?? undefined)], highlightId);
      return unpick();
    }
    if (about.what === 'page') {
      const attachments = await pageAttachments(about.position).catch(() => []);
      if (!attachments.length) return void toast({ title: `There are no words on this ${one} to ask about`, message: `Go to a ${one} with words, then ask again.`, tone: 'attention' });
      return send(text, attachments);
    }
    const list = about.marks.map((m, i) => `${i + 1}. ${m.text.trim()}${m.label ? ` (${m.label})` : ''}${m.note ? `\n   Note: ${m.note}` : ''}`).join('\n');
    const from = atToPlace(about.marks[0]?.at);
    if (from) send(text, [askAttachment(file, { passage: { text: list, from, label: about.marks.length === 1 ? '1 highlight' : `${about.marks.length} highlights` } }, notes.doc ?? undefined)]);
  };
  const lookUp = (passage: ReaderPassage) => {
    const word = passage.text.trim();
    // The words around it say which meaning is meant.
    const around = `${passage.before ?? ''}${passage.text}${passage.after ?? ''}`.trim();
    send(word.length <= 60 ? `What does “${word}” mean here? Keep it short.` : 'What does this mean? Keep it short.', [askAttachment(file, { passage: { ...passage, text: around } }, notes.doc ?? undefined)]);
    unpick();
  };
  const askPage = () => {
    if (!canAsk || !here.current) return;
    setPicked(null);
    setOpenMark(null);
    setAsking({ what: 'page', position: here.current });
  };
  const askPicked = () => {
    if (picked) setAsking({ what: 'words', passage: picked });
    else askPage();
  };
  const seeAsked = (mark: LibraryHighlight) => {
    const last = mark.asked[mark.asked.length - 1];
    if (!last) return;
    setOpenMark(null);
    // The answer is still at hand: it shows here, over the page. Else the chat opens at it.
    if (!chatBeside && getHotSession(last.chatId)?.turns.some((t) => t.id === last.turnId)) return setAnswer({ ...last, waiting: false });
    if (onOpenChat) return onOpenChat(last);
    if (!showTurn(last)) toast({ title: 'That chat is no longer there', tone: 'attention' });
  };

  // ── Everything else in the menu ────────────────────────────────────────────────────────────────────────────────────
  const keep = async () => {
    const out = await notes.keep();
    toast(out.ok ? { title: out.say, message: out.more } : { title: 'Not kept', message: out.say, tone: 'attention' });
  };
  const print = async () => {
    try {
      await handle?.print?.();
    } catch {
      toast({ title: 'This file could not be printed', message: 'Download it and print it from there.', tone: 'attention' });
    }
  };
  const zoomBy = (by: 1 | -1) => {
    if (c?.type) return setLook((l) => largerText(l, by));
    const next = stepZoom(zoom, scaleIn(stage.current?.querySelector('[data-reader-scroll]') ?? null), by);
    setZoom(next);
    handle?.setZoom?.(next);
  };
  const zoomTo = (next: ReaderZoom) => {
    setZoom(next);
    handle?.setZoom?.(next);
  };
  const openFind = () => {
    if (!c?.find) return;
    setQuiet(false);
    setPicked(null);
    if (finding) root.current?.querySelector<HTMLInputElement>('[role="search"] input')?.select();
    setFinding(true);
  };
  const closeFind = () => {
    setFinding(false);
    find.setQuery('');
    if (railTab === 'found') setRailTab('contents');
    root.current?.focus({ preventScroll: true });
  };
  const toggleRail = (tab?: RailTab) => {
    if (!c) return;
    const tabs = railTabs(c, finding);
    if (!tabs.length) return;
    setQuiet(false);
    if (tab) setRailTab(tab);
    setRail(tab ? !(railOpen && railTab === tab) || !railOpen : !railOpen);
  };
  const listenHere = () => {
    const from = picked?.from ?? here.current?.place;
    if (from) listen.play(from);
  };
  const beQuiet = () => {
    setQuiet(true);
    setFinding(false);
    setRailOver(false);
    setReading(true);
    setNote({ say: touch ? 'Tap the page to bring the bar back' : 'Press Esc to bring the bar back' });
  };

  // Two pages stand side by side by themselves where there is room: the switch says what is shown when it opens.
  useEffect(() => {
    if (handle?.across) setTwo(handle.across() === 'two');
  }, [handle, zoom, width]);

  // ── The bar over a phone's page ────────────────────────────────────────────────────────────────────────────────────
  const over = phone || quiet;
  const barHidden = over && reading && !finding && !listen.playing && !placeOpen && !asking;
  const [chromeHeight, setChromeHeight] = useState(48);
  useLayoutEffect(() => {
    const el = chrome.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => setChromeHeight(el.offsetHeight));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    const scroller = stage.current?.querySelector<HTMLElement>('[data-reader-scroll]');
    if (!scroller) return;
    const pad = phone ? `${chromeHeight}px` : '';
    scroller.style.paddingTop = pad;
    scroller.style.scrollPaddingTop = pad;
    scroller.style.paddingBottom = phone ? 'var(--sa-bottom, 0px)' : '';
  }, [handle, phone, chromeHeight]);
  useEffect(() => {
    if (!over) return setReading(false);
    const area = stage.current;
    let last = -1;
    let moved = 0;
    const hand = (): void => void (byHand.current = true);
    const onScroll = (e: Event) => {
      const el = e.target as HTMLElement;
      if (!el.matches?.('[data-reader-scroll]')) return;
      const by = last < 0 ? 0 : el.scrollTop - last;
      last = el.scrollTop;
      if (el.scrollTop <= 4) return phone && !quiet ? setReading(false) : undefined;
      if (!byHand.current) return;
      moved = Math.sign(by) === Math.sign(moved) ? moved + by : by;
      if (moved > 24) setReading(true);
      else if (moved < -48 && !quiet) setReading(false);
    };
    const hands = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const;
    for (const kind of hands) area?.addEventListener(kind, hand, { capture: true, passive: true });
    area?.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => {
      for (const kind of hands) area?.removeEventListener(kind, hand, { capture: true });
      area?.removeEventListener('scroll', onScroll, { capture: true });
    };
  }, [over, phone, quiet]);

  /** A press on the page that only closed something does not also bring the bar. */
  const closedSomething = useRef(false);
  const onStageDown = (e: React.PointerEvent) => {
    const el = e.target as HTMLElement;
    if (el.closest('[data-reader-floating],[data-answer-sheet],[data-reader-note],[data-reader-drawer]')) return;
    lookedAway.current = 0;
    pressing.current = true;
    // A half-written question stays open: only its own Close, Esc and Back put it away.
    const writing = Boolean(asking && typedIn(question).trim());
    closedSomething.current = Boolean(picked || openMark || asking);
    if (!asking || writing) setPicked(null);
    setOpenMark(null);
    setShown(null);
    if (!writing) setAsking(null);
  };
  const onStageClick = (e: React.MouseEvent) => {
    if (!over || closedSomething.current || e.defaultPrevented) return;
    const el = e.target as HTMLElement;
    // A menu of the page stands elsewhere in the document, and its presses still come by here.
    if (!e.currentTarget.contains(el)) return;
    if (el.closest('a,button,input,textarea,select,audio,video,[role="button"],[data-mark],[data-reader-floating],[data-answer-sheet],[data-reader-note],[data-reader-drawer]')) return;
    if (handle?.selection()?.text.trim()) return;
    setReading((r) => !r);
    if (quiet && reading) setQuiet(false);
  };

  // ── Keys ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  /** Closes the innermost open thing. False when there is nothing left but the reader itself. */
  const escape = (): boolean => {
    if (dialog) setDialog(null);
    else if (asking) setAsking(null);
    else if (openMark) setOpenMark(null);
    else if (picked) unpick();
    else if (finding) closeFind();
    else if (railOpen && !beside) setRailOver(false);
    else if (answer) setAnswer(null);
    else if (shown) setShown(null);
    else if (listen.playing) listen.stop();
    else if (quiet) {
      setQuiet(false);
      setReading(false);
    } else if (!handle?.key?.('Escape', false)) return false; // Cells or lines that are still marked are let go first.
    root.current?.focus({ preventScroll: true });
    return true;
  };
  if (escapeRef) escapeRef.current = escape;
  // Over the app, Back puts these away before it leaves the file.
  useBackLayer(cover && Boolean(answer), () => setAnswer(null), 'reader-answer');
  useBackLayer(cover && Boolean(asking), () => setAsking(null), 'reader-ask');
  const onKey = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || isImeComposing(e)) return;
    const el = e.target as HTMLElement;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f') {
      if (!c?.find) return;
      e.preventDefault();
      return openFind();
    }
    if (e.key === 'Escape') {
      if (escape()) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (mod || e.altKey || isTyping(el) || el.closest('[data-reader-floating] button')) return;
    const scroller = stage.current?.querySelector<HTMLElement>('[data-reader-scroll]') ?? null;
    const steps = c?.steps && (here.current?.place.in === 'page' || here.current?.place.in === 'slide') ? c.steps : null;
    const step = (here.current?.step ?? 0) + 1;
    const scroll = (by: number) => {
      // Where the page itself has the focus the browser does this, and does it better.
      if (!scroller || scroller.contains(document.activeElement)) return false;
      scroller.scrollBy({ top: by, behavior: still ? 'auto' : 'smooth' });
      return true;
    };
    const act = (): boolean => {
      // A book that is read page by page turns its own pages.
      if (!el.closest(e.key === ' ' ? 'button,a,audio,video' : '[role="radio"],[role="tab"],[role="slider"],audio,video') && handle?.key?.(e.key, e.shiftKey)) return true;
      switch (e.key) {
        case 'g':
        case 'G':
          if (!c?.steps || c.steps.count < 2) return false;
          setQuiet(false);
          setPlaceOpen(true);
          return true;
        case '+':
        case '=':
          if (!c?.zoom && !c?.type) return false;
          zoomBy(1);
          return true;
        case '-':
          if (!c?.zoom && !c?.type) return false;
          zoomBy(-1);
          return true;
        case '0':
          if (c?.type) setLook((l) => ({ ...l, size: DEFAULT_LOOK.size }));
          else if (c?.zoom) zoomTo(firstZoom(file.kind));
          else return false;
          return true;
        case 'h':
        case 'H':
          if (!picked || !c?.highlight) return false;
          highlight(picked, hue);
          return true;
        case 'a':
        case 'A':
          if (!canAsk) return false;
          askPicked();
          return true;
        case 'b':
        case 'B':
          toggleRail();
          return true;
        case 'f':
        case 'F':
          if (!canFull) return false;
          onFull();
          return true;
        case 'p':
        case 'P':
          if (!c?.present || !handle?.present) return false;
          handle.present();
          return true;
        case '?':
          setDialog({ what: 'keys' });
          return true;
        case 'ArrowRight':
        case 'ArrowLeft': {
          // A page wider than the window is moved sideways with these.
          if (!steps || (scroller && scroller.scrollWidth > scroller.clientWidth + 1)) return false;
          const next = step + (e.key === 'ArrowRight' ? 1 : -1);
          if (next < 1 || next > steps.count) return true;
          goTo(steps && here.current?.place.in === 'slide' ? { in: 'slide', slide: next } : { in: 'page', page: next });
          return true;
        }
        case 'ArrowDown':
          return scroll(64);
        case 'ArrowUp':
          return scroll(-64);
        case 'PageDown':
          return scroll((scroller?.clientHeight ?? 0) * 0.9);
        case 'PageUp':
          return scroll((scroller?.clientHeight ?? 0) * -0.9);
        case ' ':
          return el.closest('button,a,[role="radio"]') ? false : scroll((scroller?.clientHeight ?? 0) * (e.shiftKey ? -0.9 : 0.9));
        case 'Home':
          toStart();
          return Boolean(scroller) || Boolean(steps);
        case 'End':
          if (steps) toStep(steps.count);
          else if (scroller) scroller.scrollTop = scroller.scrollHeight;
          return true;
        default:
          return false;
      }
    };
    if (act()) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  const keys = useRef(onKey);
  keys.current = onKey;
  // Beside the chat the reader hears only the keys pressed in it. Pressed on nothing at all they are its own when it had the
  // focus last (a button that goes away after its press leaves it nowhere), and always when it lies over the app.
  const focusHere = useRef(false);
  // A box that closes takes the focus with it: it goes back to the page it was opened from.
  const boxes = Number(Boolean(asking)) + Number(Boolean(answer)) + Number(Boolean(dialog));
  const boxesBefore = useRef(0);
  useEffect(() => {
    if (boxes < boxesBefore.current && document.activeElement === document.body) root.current?.focus({ preventScroll: true });
    boxesBefore.current = boxes;
  }, [boxes]);
  useEffect(() => {
    const away = (e: Event) => {
      const to = e.target as Node;
      // A menu stands outside of the reader on the page, and belongs to whoever opened it.
      if (to instanceof Element && to.closest('[data-radix-popper-content-wrapper]')) return;
      if (!root.current?.contains(to)) focusHere.current = false;
    };
    const onWindow = (e: KeyboardEvent) => {
      if ((e.target === document.body || e.target === document.documentElement) && (cover || focusHere.current)) keys.current(e);
    };
    document.addEventListener('focusin', away);
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', onWindow);
    return () => {
      document.removeEventListener('focusin', away);
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', onWindow);
    };
  }, [cover]);
  const onRootKey = (e: React.KeyboardEvent) => {
    // A menu or a dialog of the reader stands outside of it on the page and answers for itself.
    if (root.current?.contains(e.target as Node)) keys.current(e.nativeEvent);
    if (e.nativeEvent.defaultPrevented) e.stopPropagation();
  };

  // ── Drawing ────────────────────────────────────────────────────────────────────────────────────────────────────────
  const marked = openMark ? notes.highlights.find((h) => h.id === openMark) : undefined;
  const frozen = useRef<DOMRect | null>(null);
  const pickedBox = () => (frozen.current = handle?.selectionBox() ?? frozen.current);
  const askingBox = () => {
    if (asking?.what !== 'words') return null;
    return markBox(stage.current, asking.highlightId ?? ASKING) ?? (picked ? pickedBox() : frozen.current);
  };
  const rail =
    handle && c ? (
      <ReaderRail
        handle={handle}
        capabilities={c}
        position={position}
        tab={railTab}
        onTab={setRailTab}
        onGo={(place) => {
          jump(place);
          if (!beside) setRailOver(false);
        }}
        onStep={(step) => {
          toStep(step);
          if (!beside) setRailOver(false);
        }}
        hits={finding ? find.hits : null}
        hitAt={find.at}
        onHit={(i) => {
          find.go(i);
          if (!beside) setRailOver(false);
        }}
        marks={notes.highlights}
        onGoHighlight={(m) => {
          const passage = passageOf(m);
          if (passage) jump(passage.from);
          if (!beside) setRailOver(false);
        }}
        onEdit={(m) => {
          const passage = passageOf(m);
          if (passage) goTo(passage.from);
          if (!beside) setRailOver(false);
          setOpenMark(m.id);
        }}
        onRemove={remove}
        onShowAsked={seeAsked}
        onCopyAll={copyAll}
        {...(canAsk ? { onAskAll: (all) => { if (!beside) setRailOver(false); setAsking({ what: 'marks', marks: all }); } } : {})}
        {...(beside ? { onClose: () => setRail(false) } : phone ? {} : { onClose: () => setRailOver(false) })}
        className={beside ? 'w-[21.5rem] shrink-0 border-e border-[var(--ds-hairline)]' : 'h-full'}
      />
    ) : null;

  const askCopy = asking
    ? asking.what === 'words'
      ? { about: asking.passage.label || 'Marked words', quote: asking.passage.text, ready: ABOUT_WORDS }
      : asking.what === 'page'
        ? { about: asking.position.label.replace(/ of [\d,.]+$/, '') || `This ${one}`, quote: undefined, ready: aboutPage(one) }
        : { about: asking.marks.length === 1 ? '1 highlight' : `${asking.marks.length} highlights`, quote: undefined, ready: ABOUT_MARKS }
    : null;

  // An adapter may hold on to the first of these it is given: they stay the same and always do what is right now.
  const hears = useRef<Pick<ReaderViewProps<unknown>, 'onReady' | 'onMove' | 'onSelect' | 'onMark' | 'onLink' | 'onZoom' | 'onOpen'>>(null!);
  hears.current = {
    onReady: setHandle,
    onMove: (next) => {
      here.current = next;
      setPosition(next);
      notes.keepPlace(next);
    },
    onSelect: () => readSelection(asking ? 0 : touch ? 260 : 60),
    onMark: (id) => {
      if (!notes.highlights.some((h) => h.id === id)) return;
      unpick();
      setOpenMark(id);
    },
    onLink: (link) => ('place' in link ? jump(link.place) : setDialog({ what: 'link', url: link.url })),
    onZoom: setZoom,
    onOpen
  };
  const [said] = useState<typeof hears.current>(() => ({
    onReady: (h) => hears.current.onReady(h),
    onMove: (next) => hears.current.onMove(next),
    onSelect: () => hears.current.onSelect(),
    onMark: (id) => hears.current.onMark(id),
    onLink: (link) => hears.current.onLink(link),
    onZoom: (z) => hears.current.onZoom(z),
    onOpen: (request) => hears.current.onOpen(request)
  }));

  const View = state.at === 'ready' ? state.adapter.View : null;
  const flowing = Boolean(c?.type);
  const foot = notes.offer ? 'offer' : note ? 'note' : null;

  return (
    <div
      ref={root}
      tabIndex={-1}
      role="region"
      aria-label={`Reader: ${name}`}
      data-reader-root=""
      data-reader-tone={flowing ? look.tone : undefined}
      onKeyDown={onRootKey}
      onFocusCapture={(e) => (focusHere.current = root.current?.contains(e.target) ?? false)}
      style={{ ...(flowing ? toneStyle(look) : {}), ...(cover ? ({ '--reader-top': 'var(--sa-top, 0px)' } as React.CSSProperties) : {}) }}
      className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--ds-canvas)] text-[var(--ds-ink)] outline-none"
      onPointerMove={quiet && !touch ? (e) => {
        const top = e.clientY - (root.current?.getBoundingClientRect().top ?? 0);
        if (top < 40 && reading) setReading(false);
        else if (top > chromeHeight + 40 && !reading) setReading(true);
      } : undefined}
    >
      <div
        ref={chrome}
        data-reader-chrome=""
        inert={barHidden}
        className={cn('shrink-0', over && cn(Z.chrome, 'absolute inset-x-0 top-0 transition-transform duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)] motion-reduce:transition-none'), barHidden && '-translate-y-full')}
      >
        {state.at === 'trouble' ? (
          <PlainBar name={name} onBack={onBack} onClose={onClose} />
        ) : (
          <ReaderBar
            file={file}
            name={name}
            narrow={narrow}
            cover={cover}
            fullOn={fullOn}
            canFull={canFull}
            position={position}
            capabilities={c}
            ready={Boolean(handle)}
            onBack={onBack}
            onClose={onClose}
            placeOpen={placeOpen}
            onPlaceOpen={setPlaceOpen}
            onStep={toStep}
            onStart={toStart}
            onFind={() => (finding ? closeFind() : openFind())}
            look={look}
            onLook={setLook}
            zoom={zoom}
            onZoom={zoomTo}
            onZoomStep={zoomBy}
            scaleNow={() => scaleIn(stage.current?.querySelector('[data-reader-scroll]') ?? null)}
            two={two}
            onTwo={c?.across && handle?.setAcross ? (on) => { handle.setAcross!(on ? 'two' : 'one'); setTwo(on); } : undefined}
            onTurn={c?.turn && handle?.turn ? () => handle.turn!(1) : undefined}
            railOpen={railOpen}
            onRail={toggleRail}
            canAsk={canAsk}
            one={one}
            slim={!cover && width < SLIM}
            asks={picked ? `Ask about the marked ${file.kind === 'sheet' ? 'cells' : 'words'}` : `Ask about this ${one}`}
            onAsk={askPicked}
            highlights={notes.highlights.length}
            canListen={listen.can}
            onListen={listenHere}
            night={night}
            onNight={setNight}
            onQuiet={beQuiet}
            onPresent={c?.present && handle?.present ? () => handle.present!() : undefined}
            onPrint={c?.print && handle?.print ? () => void print() : undefined}
            onDownload={() => downloadBlob(file.blob, file.name)}
            canKeep={notes.canKeep}
            kept={notes.doc ? (notes.doc.kept === 'link' ? 'link' : 'file') : null}
            keeping={notes.keeping}
            onKeep={() => void keep()}
            onDetails={() => setDialog({ what: 'details' })}
            page={pageOf(file.request)}
            onFull={onFull}
            onKeys={() => setDialog({ what: 'keys' })}
            onOpenChat={!chatBeside && onOpenChat ? () => onOpenChat() : undefined}
          />
        )}
        {finding ? <FindBar finding={find} narrow={narrow} listOpen={railOpen && railTab === 'found'} onList={() => toggleRail('found')} onClose={closeFind} /> : null}
        {listen.playing ? (
          <div role="group" aria-label="Reading aloud" className={cn('flex shrink-0 items-center gap-1 border-b border-[var(--ds-hairline)] bg-[var(--ds-canvas)] px-2 py-1.5', FADE_IN)}>
            <IconButton label="Stop reading aloud" size="sm" onClick={listen.stop}><Icon name="stop" className="size-4" /></IconButton>
            <IconButton label="Sentence before" size="sm" onClick={() => listen.step(-1)}><Icon name="chevron-left" className="size-4 rtl:-scale-x-100" /></IconButton>
            <IconButton label="Next sentence" size="sm" onClick={() => listen.step(1)}><Icon name="chevron-right" className="size-4 rtl:-scale-x-100" /></IconButton>
            <span className={cn('flex-1 ps-1', CLIP_TEXT, WIDGET_CAPTION)}>Reading aloud</span>
            <Button variant="ghost" size="sm" onClick={listen.nextRate} aria-label={`Reading speed ${listen.rate} times. Change it`} className="tabular-nums">{listen.rate}×</Button>
          </div>
        ) : null}
      </div>
      <div className="flex min-h-0 min-w-0 flex-1">
        {beside && railOpen && !quiet ? rail : null}
        <div
          ref={stage}
          data-reader-stage=""
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
          onPointerDownCapture={onStageDown}
          onClick={onStageClick}
          onWheelCapture={() => (lookedAway.current = Date.now())}
          onTouchMoveCapture={() => (lookedAway.current = Date.now())}
        >
          {state.at === 'trouble' ? <TroublePage error={state.error} request={request} file={file} onAgain={again} onClose={onClose} /> : null}
          {state.at === 'loading' ? <OpeningPage done={state.done} /> : null}
          {state.at === 'ready' && View ? (
            <ErrorBoundary resetKeys={[state.doc]} onError={fail} fallback={null}>
              {/* A layer of its own: whatever stands above what in a file, the panels of the reader stand above all of it. */}
              <div className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col">
                <View
                  file={file}
                  doc={state.doc}
                  start={start}
                  zoom={zoom}
                  night={night}
                  type={typeOf(look)}
                  {...said}
                />
              </div>
            </ErrorBoundary>
          ) : null}

          {picked && !asking ? (
            <Floating box={pickedBox} prefer={touch ? 'below' : 'above'} within={stage} label="Marked words" keepSelection>
              <SelectionMenu
                canAsk={canAsk}
                canHighlight={Boolean(c?.highlight)}
                rows={touch || narrow}
                hue={hue}
                onAsk={askPicked}
                onHighlight={(colour) => highlight(picked, colour)}
                onCopy={() => void copy(picked.text).then(() => setPicked(null))}
                onCopyWithSource={() => void copy(withSource(picked.text, name, picked.label), 'Copied with its source').then(() => setPicked(null))}
                onLookUp={() => lookUp(picked)}
              />
            </Floating>
          ) : null}
          {marked && !asking ? (
            <Floating key={marked.id} box={() => markBox(stage.current, marked.id)} prefer={touch ? 'below' : 'above'} within={stage} label="Highlight">
              <MarkMenu
                mark={marked}
                canAsk={canAsk}
                onColour={(next) => {
                  notes.change(marked.id, { hue: next });
                  setHue(next);
                  rememberHue(next);
                }}
                unsaved={typedIn(`note:${marked.id}`)}
                onNote={(text) => noteOn(marked.id, text)}
                onAsk={() => {
                  const passage = passageOf(marked);
                  setOpenMark(null);
                  if (passage) setAsking({ what: 'words', passage, highlightId: marked.id, ...(marked.note ? { note: marked.note } : {}) });
                }}
                onCopy={() => void copy(withSource(marked.text, name, marked.label ?? ''), 'Copied with its source')}
                onRemove={() => remove(marked)}
                onShowAsked={() => seeAsked(marked)}
                onClose={() => setOpenMark(null)}
              />
            </Floating>
          ) : null}
          {asking && askCopy ? (
            <Floating key={asking.what} box={askingBox} prefer={touch ? 'below' : 'above'} within={stage} label="Ask in the chat" rest={narrow || touch ? 'bottom' : 'top-end'} stays className="w-[22rem]">
              <AskBox {...askCopy} touch={touch} draft={typedIn(question)} onDraft={(text) => keepTyped(question, text)} onAsk={(text) => void ask(text, asking)} onClose={() => setAsking(null)} />
            </Floating>
          ) : null}

          {foot && !answer && !asking && !picked && !marked ? (
            <div data-reader-note="" className={cn('pointer-events-none absolute inset-x-0 bottom-0 flex justify-center px-3 pb-[calc(1rem+var(--sa-bottom,0px))]', still ? '' : RISE_IN)}>
              <div role="status" className={cn('pointer-events-auto flex max-w-full flex-wrap items-center justify-end gap-1 py-1 pe-1 ps-3', OVERLAY, HAIRLINE)}>
                {foot === 'offer' ? (
                  <>
                    <span className={cn('min-w-0 text-[length:var(--ds-text-sm)] leading-5', NOTE_WORDS, WRAP_TEXT)}>Keep this file and your highlights in your library?</span>
                    <Button size="sm" variant="ghost" disabled={notes.keeping} onClick={() => void keep()}>Keep it</Button>
                    <IconButton label="Not now" size="sm" onClick={notes.declineOffer}><Icon name="close" className="size-4" /></IconButton>
                  </>
                ) : note ? (
                  <>
                    {note.say ? <span className={cn('text-[length:var(--ds-text-sm)] leading-5', !note.action && 'pe-2', NOTE_WORDS, WRAP_TEXT)}>{note.say}</span> : null}
                    {note.action ? <Button size="sm" variant="ghost" className={note.say ? '' : '-ms-2'} onClick={() => { setNote(null); note.action?.run(); }}>{note.say ? null : <Icon name="arrow-left" className={cn('size-4 rtl:-scale-x-100', MUTED)} />}{note.action.label}</Button> : null}
                    <IconButton label="Close" title={null} size="sm" onClick={() => setNote(null)}><Icon name="close" className="size-4" /></IconButton>
                  </>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* A new question comes before the answer to the last one, which is back when that is put away. */}
          {answer && !asking ? (
            <AnswerSheet
              place={answer}
              narrow={narrow}
              onOpenChat={() => {
                setAnswer(null);
                if (onOpenChat) onOpenChat(answer);
                else showTurn(answer);
              }}
              onAgain={(answerId) => askAgain(answer.chatId, answerId)}
              draft={typedIn(further)}
              onDraft={(text) => keepTyped(further, text)}
              onMore={(text) => {
                const next = askInChat({ text, attachments: [], chatId: answer.chatId });
                if (next) setAnswer(next);
                else notSent();
                return Boolean(next);
              }}
              onClose={() => setAnswer(null)}
            />
          ) : null}

          {railOpen && !beside && !phone && rail ? (
            <div data-reader-drawer="" className="absolute inset-0 flex">
              <div className={cn('h-full w-[21.5rem] max-w-[85%] border-e border-[var(--ds-hairline)] bg-[var(--ds-canvas)] shadow-[shadow:var(--ds-shadow-overlay)]', FADE_IN)}>{rail}</div>
              <button type="button" tabIndex={-1} aria-hidden="true" className="min-w-0 flex-1 cursor-default" onClick={() => setRailOver(false)} />
            </div>
          ) : null}
        </div>
      </div>

      {barHidden && !WHOLE.has(file.kind) ? <ProgressLine percent={position?.percent ?? 0} className="top-[var(--sa-top,0px)]" /> : null}

      {phone && rail ? (
        <BottomSheet open={railOpen} onClose={() => setRailOver(false)} label="Contents and highlights" detents={['half', 'full']}>
          {rail}
        </BottomSheet>
      ) : null}
      {dialog?.what === 'details' ? <DetailsDialog file={file} doc={notes.doc} position={position} capabilities={c} onClose={() => setDialog(null)} /> : null}
      {dialog?.what === 'keys' ? <KeysDialog rows={keyRows(c, canAsk)} onClose={() => setDialog(null)} /> : null}
      {dialog?.what === 'link' ? <LinkDialog url={dialog.url} onClose={() => setDialog(null)} /> : null}
    </div>
  );
};

