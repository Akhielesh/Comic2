// The files of a chat, as a request brings them: what each one is, and its words, which were taken out in the person's
// browser. They are unpacked here with hard limits, live only in the turn's ToolContext, and are gone when the answer is
// done: never stored, never logged, never part of a run kept for a resume (turnLog.ts keeps answers only).

import { gunzip } from 'node:zlib';
import { promisify } from 'node:util';
import type { ChatFileInput } from '../../../../apiTypes.js';
import {
  CHAT_FILE_TROUBLES,
  freeFileName,
  MAX_ALL_FILE_WORDS_BYTES,
  MAX_ALL_FILE_WORDS_CHARS,
  MAX_CHAT_FILES,
  MAX_FILE_SECTIONS,
  MAX_FILE_WORDS_BYTES,
  MAX_FILE_WORDS_CHARS,
  plainFileName,
  type ChatFileState,
  type ChatFileSteps,
  type ChatFileTrouble,
  type PackedSection
} from '../../../../shared/files/chatFiles.js';
import { jsonParts } from '../../lib/jsonParts.js';

const unzip = promisify(gunzip);
/** A section is a list of three strings, with its commas; the rest is what stands around them. */
const MOST_PARTS = MAX_FILE_SECTIONS * 7 + 100;

/** A place in a file the model can ask for: a page, a slide, or a part of something without pages. */
export interface FilePart {
  /** Its number as the person counts: the page, the slide, else the part in reading order from 1. */
  n: number;
  /** The mark a citation copies: "Page 12", "Sheet1, rows 1 to 40". */
  label: string;
  text: string;
}

export interface ChatFile {
  /** Unique among the files of the request. */
  name: string;
  /** "PDF", "Word document". */
  label: string;
  steps?: ChatFileSteps;
  state: ChatFileState;
  why?: ChatFileTrouble;
  wordless: number;
  /** Pages the model gets as pictures with this request. */
  pictured: number[];
  fresh: boolean;
  connected: boolean;
  /** Its words in reading order; empty when they are not here. */
  parts: FilePart[];
  /** Pages and slides have numbers of their own; the parts of anything else are counted. */
  numbered: 'page' | 'slide' | 'part';
  /** The words here end before the file does. */
  cut: boolean;
}

/** The files that came with the request, and what may not be read. */
export type ReadFiles = { files: ChatFile[] } | { error: string };

const STATES: readonly ChatFileState[] = ['read', 'partly', 'wordless', 'unread'];
const count = (v: unknown, max = 1_000_000): number => (typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= max ? v : 0);
const word = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

const stepsOf = (raw: unknown): ChatFileSteps | undefined => {
  const rec = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const [n, one, many] = [count(rec.count), word(rec.one, 20), word(rec.many, 20)];
  return n && /^[a-z]+$/i.test(one) && /^[a-z]+$/i.test(many) ? { count: n, one, many } : undefined;
};

/** Longer than this and a part is read in pieces, each under the same mark. */
const PIECE_CHARS = 6_000;
const piecesOf = (text: string): string[] => {
  if (text.length <= PIECE_CHARS * 1.4) return [text];
  const out: string[] = [];
  for (let at = 0; at < text.length; ) {
    let end = Math.min(text.length, at + PIECE_CHARS);
    if (end < text.length) {
      // Only this piece is searched: a long text may have none of these from its first letter to its last.
      const piece = text.slice(at, end + 2);
      const near = [piece.lastIndexOf('\n\n', PIECE_CHARS), piece.lastIndexOf('\n', PIECE_CHARS), piece.lastIndexOf('. ', PIECE_CHARS) + 1, piece.lastIndexOf(' ', PIECE_CHARS)].find((cut) => cut > PIECE_CHARS / 2);
      end = near ? at + near : end;
    }
    out.push(text.slice(at, end).trim());
    at = end;
  }
  return out.filter(Boolean);
};

const partsOf = (sections: readonly unknown[]): Pick<ChatFile, 'parts' | 'numbered'> => {
  const read = sections.flatMap((s): PackedSection[] =>
    Array.isArray(s) && typeof s[0] === 'string' && typeof s[1] === 'string' && typeof s[2] === 'string' && s[2].trim() ? [[word(s[0], 160) || 'Part', s[1].slice(0, 400), s[2]]] : []
  );
  const own = (mark: string) => (read.length > 0 && read.every(([, at]) => new RegExp(`^${mark}:\\d{1,7}(?::|$)`).test(at)) ? true : false);
  const numbered = own('p') ? 'page' : own('s') ? 'slide' : 'part';
  if (numbered !== 'part') return { numbered, parts: read.map(([label, at, text]) => ({ n: Number(/\d+/.exec(at)![0]), label, text })) };
  const parts: FilePart[] = [];
  for (const [label, , text] of read) for (const piece of piecesOf(text)) parts.push({ n: parts.length + 1, label, text: piece });
  return { numbered, parts };
};

const TOO_MUCH = `Up to ${MAX_CHAT_FILES} files of a chat can be read for one answer.`;
const TOO_LONG = 'The words of these files are too much for one answer. Take one of them off and send it again.';

const inputsOf = (raw: unknown): Partial<ChatFileInput>[] =>
  Array.isArray(raw) ? raw.filter((f): f is Partial<ChatFileInput> => Boolean(f) && typeof f === 'object') : [];

/** Why the files of a request cannot be taken, before anything is unpacked: a sentence for the person, or null. */
export const chatFilesRefusal = (raw: unknown): string | null => {
  if (!Array.isArray(raw)) return null;
  if (raw.length > MAX_CHAT_FILES) return TOO_MUCH;
  const sent = inputsOf(raw).map((f) => (typeof f.words === 'string' ? f.words.length : 0));
  return sent.some((n) => n > MAX_FILE_WORDS_CHARS) || sent.reduce((n, c) => n + c, 0) > MAX_ALL_FILE_WORDS_CHARS ? TOO_LONG : null;
};

/** One request at a time unpacks its files, so what that takes for a moment is never there twice. */
let turn: Promise<unknown> = Promise.resolve();

/** What `ChatRequest.files` holds, checked. Nothing in it is trusted: sizes are measured while the words unpack. */
export const readChatFiles = async (raw: unknown): Promise<ReadFiles> => {
  const refused = chatFilesRefusal(raw);
  if (refused) return { error: refused };
  if (!inputsOf(raw).some((f) => f.words)) return unpackFiles(raw);
  const mine = turn.then(() => unpackFiles(raw));
  turn = mine.catch(() => undefined);
  return mine;
};

const unpackFiles = async (raw: unknown): Promise<ReadFiles> => {
  const inputs = inputsOf(raw);

  const files: ChatFile[] = [];
  let room = MAX_ALL_FILE_WORDS_BYTES;
  for (const f of inputs) {
    if (typeof f.name !== 'string' || !f.name.trim()) continue;
    const name = freeFileName(plainFileName(f.name), (n) => files.some((other) => other.name === n));
    const steps = stepsOf(f.steps);
    const base: ChatFile = {
      name,
      label: word(f.label, 40).replace(/["\][]/g, '') || 'File',
      ...(steps ? { steps } : {}),
      state: STATES.includes(f.state as ChatFileState) ? (f.state as ChatFileState) : 'unread',
      ...(CHAT_FILE_TROUBLES.includes(f.why as ChatFileTrouble) ? { why: f.why } : {}),
      wordless: count(f.wordless),
      pictured: Array.isArray(f.pictured) ? f.pictured.map((n) => count(n)).filter(Boolean).slice(0, MAX_CHAT_FILES) : [],
      fresh: f.fresh === true,
      connected: f.connected === true,
      parts: [],
      numbered: 'part',
      cut: false
    };
    if (typeof f.words === 'string' && f.words) {
      try {
        const bytes = await unzip(Buffer.from(f.words, 'base64'), { maxOutputLength: Math.max(1, Math.min(MAX_FILE_WORDS_BYTES, room)) });
        room -= bytes.length;
        if (jsonParts(bytes, MOST_PARTS) > MOST_PARTS) return { error: TOO_LONG };
        const packed = JSON.parse(bytes.toString('utf8')) as { sections?: unknown; total?: unknown };
        const sections = Array.isArray(packed?.sections) ? packed.sections : [];
        Object.assign(base, partsOf(sections), { cut: count(packed?.total) > sections.length });
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === 'ERR_BUFFER_TOO_LARGE') return { error: TOO_LONG };
        // Not words this server can unpack: the file is named, and said to be unread.
      }
    }
    if (!base.parts.length && (base.state === 'read' || base.state === 'partly')) Object.assign(base, { state: 'unread', why: base.why ?? 'not-here' });
    files.push(base);
  }
  return { files };
};

/** "pages 1 to 12 and 40" */
export const spansText = (numbers: Iterable<number>, max = 8): string => {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const spans: [number, number][] = [];
  for (const n of sorted) {
    const last = spans[spans.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else spans.push([n, n]);
  }
  const said = spans.slice(0, max).map(([a, b]) => (a === b ? `${a}` : `${a} to ${b}`));
  const more = spans.length > max ? [`${spans.length - max} more places`] : [];
  const all = [...said, ...more];
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}` : (all[0] ?? '');
};

/** All its words as one text with their marks: /input/<name>.txt for a script. */
export const wordsAsText = (file: ChatFile): string => {
  let mark = '';
  return file.parts.map((p) => (p.label === mark ? p.text : `[${(mark = p.label)}]\n${p.text}`)).join('\n\n');
};
