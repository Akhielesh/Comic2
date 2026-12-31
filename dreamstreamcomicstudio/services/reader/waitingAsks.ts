// Questions asked in the reader while the chat is still writing an answer. They go one after the other when it is done
// (components/chat/useReaderDesk.ts); until then the chat shows each of them with a way to take it back
// (components/chat/files/WaitingAsks.tsx). One that does not go after all (taken back, refused, the page left or loaded
// again) is put in the message box of its chat with its words from the file, so a question is never simply gone.
import type { ChatAttachment } from '../chatStorage';
import { changeComposerDraft, withPrefill } from '../composerDrafts';
import { IDENTITY_RECORDS, onForgetOtherIdentities } from '../sessionIdentity';
import type { ReaderAsk } from './askAbout';

export interface WaitingAsk {
  chatId: string;
  /** The turn it will be. */
  turnId: string;
  ask: ReaderAsk;
}

let owner = '';
let list: readonly WaitingAsk[] = [];
/** Turns that never came to be, with the words of their question, which is in the message box now. */
const back = new Map<string, string>();
const watchers = new Set<() => void>();
const recordOf = (who: string): string => IDENTITY_RECORDS.readerAsks + who;

const session = (): Storage | null => {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};
/** For a reload of this tab. Pictures that do not fit are left out, and named when the question is put back. */
const save = (): void => {
  const store = session();
  if (!owner || !store) return;
  store.removeItem(recordOf(owner));
  if (!list.length) return;
  const light = list.map((w) => ({ ...w, ask: { ...w.ask, attachments: w.ask.attachments.map((a) => (a.kind === 'image' ? { ...a, dataUrl: '' } : a)) } }));
  for (const what of [list, light]) {
    try {
      return store.setItem(recordOf(owner), JSON.stringify(what));
    } catch {
      /* no room for all of it */
    }
  }
};
const set = (next: readonly WaitingAsk[]): void => {
  list = next;
  save();
  watchers.forEach((w) => w());
};

const kept = (who: string): WaitingAsk[] => {
  try {
    const raw = JSON.parse(session()?.getItem(recordOf(who)) ?? '[]') as WaitingAsk[];
    return Array.isArray(raw) ? raw.filter((w) => typeof w?.chatId === 'string' && typeof w.turnId === 'string' && typeof w.ask?.text === 'string' && Array.isArray(w.ask.attachments)) : [];
  } catch {
    return [];
  }
};

export const attachmentsOf = (ask: ReaderAsk): ChatAttachment[] => ask.attachments.map((a) => ({ ...a, id: crypto.randomUUID() }));

/** Into the message box of its chat, in front of what is written there: it was asked first. */
const putBack = (who: string, { chatId, turnId, ask }: WaitingAsk): void => {
  const all = attachmentsOf(ask);
  const here = all.filter((a) => a.dataUrl);
  changeComposerDraft<ChatAttachment>({ owner: who, surface: 'chat', id: chatId }, (d) => ({
    ...d,
    text: d.text.trim() ? withPrefill(ask.text, d.text) : ask.text,
    attachments: [...here, ...d.attachments],
    lost: [...d.lost, ...all.filter((a) => !a.dataUrl).map((a) => ({ name: a.name, why: 'reload' as const }))]
  }));
  back.set(turnId, ask.text);
};

export const waitingAsks = {
  now: (): readonly WaitingAsk[] => list,
  subscribe: (watcher: () => void): (() => void) => {
    watchers.add(watcher);
    return () => void watchers.delete(watcher);
  },
  /** The chat of this person is on the page. What a reload cut off is in the message boxes from now on. */
  begin(who: string): void {
    const cut = kept(who);
    owner = who;
    if (cut.length) [...cut].reverse().forEach((w) => putBack(who, w));
    set([]);
  },
  /** The chat leaves the page: nothing is sent from a chat nobody is looking at. */
  end(): void {
    const left = list;
    [...left].reverse().forEach((w) => putBack(owner, w));
    if (left.length) set([]);
  },
  add: (ask: WaitingAsk): void => set([...list, ask]),
  /** It goes now. */
  take: (turnId: string): void => set(list.filter((w) => w.turnId !== turnId)),
  /** It does not go: into the message box. */
  giveBack(ask: WaitingAsk): void {
    putBack(owner, ask);
    set(list.filter((w) => w.turnId !== ask.turnId));
  },
  /** This question was put in the message box instead of being sent. */
  isBack: (turnId: string): boolean => back.has(turnId),
  /** The words of a question that waits, or that went back; '' for one that was sent. */
  wordsOf: (turnId: string): string => list.find((w) => w.turnId === turnId)?.ask.text ?? back.get(turnId) ?? ''
};

onForgetOtherIdentities((keep) => {
  if (owner === keep) return;
  owner = '';
  list = [];
  // What was asked is not for the next person; that it did not go still holds.
  for (const turnId of back.keys()) back.set(turnId, '');
  watchers.forEach((w) => w());
});
