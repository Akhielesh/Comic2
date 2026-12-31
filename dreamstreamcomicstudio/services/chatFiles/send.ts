// What a message carries of its files: for each one the facts, the contents and the parts that fit the question, the way
// the library does it for a book (services/library/compose.ts); and for a later question the parts of an earlier file it
// still needs. Nothing is sent anywhere here and nothing is waited for: the words are at hand already (hand.ts).
import { freeFileName, plainFileName, stepsText } from '../../shared/files/chatFiles';
import type { ChatAttachment, ChatTurn } from '../chatStorage';
import { chooseWords, furtherWords, guessedWords, leftWords, outlineWords, passageWords, toDataUrl } from '../library/compose';
import { passageKey } from '../library/passages';
import { attachedForSend } from '../library/reference';
import type { FileRef } from '../reader/askAbout';
import type { FileKey } from '../reader/types';
import { handOf, isChatFile, keyOf, type AtHand } from './hand';

/** One message may be 24,000 characters (shared/context/limits.ts); its files and books get what the question leaves. */
const MESSAGE_CHARS = 22_500;
const LEAST_CHARS = 3_000;
/** A file that goes whole may take all of that; the chosen parts of a longer one take this much. */
const PASSAGES_CHARS = 16_000;
const MORE_CHARS = 4_000;

type Turns = readonly (Pick<ChatTurn, 'role' | 'attachments'> & { id?: string })[];

export interface ChatFileOf {
  key: FileKey;
  /** As the model reads and cites it, the same through the whole chat. */
  name: string;
  attachment: ChatAttachment;
  /** The turn that attachment is on. */
  turnId?: string;
  /** The passages of it that are in the chat. */
  sent: Set<string>;
}

/** The files on the messages of a chat, each once, in the order they came. */
export const filesIn = (turns: Turns): ChatFileOf[] => {
  const files = new Map<FileKey, ChatFileOf>();
  for (const turn of turns) {
    if (turn.role !== 'user') continue;
    for (const a of turn.attachments ?? []) {
      if (isChatFile(a)) {
        const key = keyOf(a);
        const known = files.get(key);
        // The newest message with it is the one whose bytes are the likeliest to be here.
        if (known) {
          if (a.dataUrl || !known.attachment.dataUrl) Object.assign(known, { attachment: a, turnId: turn.id });
        } else files.set(key, { key, name: freeFileName(plainFileName(a.name), (n) => [...files.values()].some((f) => f.name === n)), attachment: a, turnId: turn.id, sent: new Set() });
      }
      if (a.file?.sent) a.file.sent.forEach((k) => files.get(a.file!.key)?.sent.add(k));
    }
  }
  return [...files.values()];
};

const sizeOf = (entry: AtHand): number => entry.index.chunks.reduce((n, c) => n + c.text.length, 0);

const factsOf = (name: string, entry: AtHand): string => {
  const { read, title, author, outline } = entry;
  return [
    `File: ${name}`,
    `Kind: ${read.label}${read.steps ? `, ${stepsText(read.steps)}` : ''}`,
    ...(read.guessed ? [guessedWords(read.guessed)] : []),
    ...(read.left?.length ? [leftWords(read.left)] : []),
    ...(title && title !== name ? [`Title: ${title.slice(0, 200)}`] : []),
    ...(author ? [`Author: ${author.slice(0, 200)}`] : []),
    ...(outline.length ? [`Contents:\n${outlineWords(outline)}`] : [])
  ].join('\n');
};

/** How many characters each may take: small files whole, the rest of the room for the long ones. */
const shares = (sizes: readonly number[], room: number): number[] => {
  const out = new Array<number>(sizes.length).fill(0);
  let left = room;
  const order = sizes.map((_, i) => i).sort((a, b) => sizes[a] - sizes[b]);
  order.forEach((i, done) => {
    const fair = Math.floor(left / (order.length - done));
    out[i] = sizes[i] <= fair ? sizes[i] : Math.min(fair, PASSAGES_CHARS);
    left -= out[i];
  });
  return out;
};

const lengthOf = (a: ChatAttachment): number => (a.kind === 'text' ? Math.floor((a.dataUrl.length - a.dataUrl.indexOf(',')) * 0.75) : 0);

/** A later question about files that came before: the passages that answer it, when they are not in the chat yet. */
const moreFromFiles = (earlier: readonly ChatFileOf[], here: ReadonlySet<FileKey>, question: string, chatId?: string): ChatAttachment[] => {
  const out: ChatAttachment[] = [];
  let left = MORE_CHARS;
  for (const { key, name, attachment, turnId, sent } of [...earlier].reverse()) {
    const entry = handOf(key);
    if (!entry || here.has(key) || left < 500) continue;
    const passages = furtherWords(entry.index, question, left, sent);
    if (!passages.length) continue;
    left -= passages.reduce((n, p) => n + p.text.length, 0);
    const from = attachment.file;
    const file: FileRef = {
      key,
      name,
      kind: from?.kind ?? 'other',
      part: 'more',
      ...(chatId && turnId ? { source: { from: 'attachment', chatId, turnId, attachmentId: attachment.id } } : {}),
      at: passages[0].at,
      label: passages[0].label,
      sent: passages.map(passageKey),
      ...(from?.connected ? { connected: true as const } : {})
    };
    out.push({
      id: crypto.randomUUID(),
      name,
      mimeType: 'text/plain',
      kind: 'text',
      dataUrl: toDataUrl(`File: ${name}\n\nMore passages, chosen for this question:\n\n${passageWords(passages)}`),
      file
    });
  }
  return out;
};

/**
 * What a message is sent with: its files and its library items with the passages that fit it, and more from what the chat
 * already has. The one call a send makes.
 */
export const attachmentsForSend = (attachments: readonly ChatAttachment[], turns: Turns, question: string, chatId?: string): ChatAttachment[] => {
  const earlier = filesIn(turns);
  const mine = attachments.filter(isChatFile);
  const books = attachments.filter((a) => a.library?.part === 'whole');
  const taken = attachments.reduce((n, a) => n + (a.library?.part === 'whole' ? 0 : lengthOf(a)), question.length);
  const room = Math.max(LEAST_CHARS, MESSAGE_CHARS - taken);
  const forBooks = mine.length && books.length ? Math.floor((room * books.length) / (books.length + mine.length)) : undefined;
  const withBooks = attachedForSend(attachments, turns, question, forBooks) as ChatAttachment[];
  if (!mine.length) return [...withBooks, ...moreFromFiles(earlier, new Set(), question, chatId)];

  const names = new Map(earlier.map((f) => [f.key, f.name]));
  for (const a of mine) {
    const key = keyOf(a);
    if (!names.has(key)) names.set(key, freeFileName(plainFileName(a.name), (n) => [...names.values()].includes(n)));
  }
  const entries = mine.map((a) => handOf(keyOf(a)));
  const facts = mine.map((a, i) => (entries[i] ? factsOf(names.get(keyOf(a))!, entries[i]!) : ''));
  const roomForFiles = room - (forBooks ?? 0) - facts.reduce((n, f) => n + f.length + 60, 0);
  const each = shares(entries.map((e) => (e ? sizeOf(e) : 0)), Math.max(LEAST_CHARS, roomForFiles));

  const ready = new Map(
    mine.map((a, i): [string, ChatAttachment] => {
      const entry = entries[i];
      const name = names.get(keyOf(a))!;
      if (!entry || !a.file) return [a.id, { ...a, name }];
      const { words, sent } = chooseWords(entry.index, question || 'overview', each[i]);
      return [a.id, { ...a, name, file: { ...a.file, name, sent, read: { ...(a.file.read ?? entry.read), passages: `${facts[i]}\n\n${words}` } } }];
    })
  );
  return [...withBooks.map((a) => ready.get(a.id) ?? a), ...moreFromFiles(earlier, new Set(mine.map(keyOf)), question, chatId)];
};
