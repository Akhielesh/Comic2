import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ImageResultsArtifact, MadeFilesArtifact } from '../../apiTypes';
import type { ChatTurn } from '../../services/chatStorage';
import { pictureId, pictureIdsIn, withPictures } from '../../shared/pagePictures';
import { IMAGE_RESULTS, safePictureSrc } from './artifacts/imageResults.model';
import { MADE_FILES } from './artifacts/madeFiles.model';

// The pictures of a chat, for the pages built in it (shared/pagePictures.ts). A page names a picture by a short address;
// here that address becomes the picture again. The chat gives one store to all its answers (ChatConversation.tsx), and
// the store looks at nothing until a page asks: a finished answer is never drawn again because a new one streams in.

const isPicture = (mimeType: unknown): boolean => /^image\//i.test(String(mimeType ?? ''));

/** Every picture of an answer: made, found, or drawn by a script. */
const picturesOfAnswer = ({ images, artifacts }: Pick<ChatTurn, 'images' | 'artifacts'>): (string | undefined)[] => [
  ...(images ?? []).map((i) => i?.url),
  ...(artifacts ?? []).flatMap((a) => {
    if (a?.type === IMAGE_RESULTS) return ((a.data as ImageResultsArtifact | null)?.images ?? []).map((i) => i?.url);
    if (a?.type === MADE_FILES) return ((a.data as MadeFilesArtifact | null)?.files ?? []).filter((f) => isPicture(f?.mimeType)).map((f) => f.dataUrl);
    return [];
  })
];

/** Every picture of a turn, in all its versions, and the ones the person attached. */
const picturesOfTurn = (turn: ChatTurn): (string | undefined)[] => [
  ...(turn.attachments ?? []).filter((a) => isPicture(a.mimeType)).map((a) => a.dataUrl),
  ...[turn, ...(turn.variants ?? [])].flatMap(picturesOfAnswer)
];

export interface PictureStore {
  /** The picture an address stands for, when the chat has it. */
  urlOf: (id: string) => string | undefined;
  subscribe: (heard: () => void) => () => void;
  /** The chat as it is now. */
  hold: (turns: readonly ChatTurn[]) => void;
  /** Tell the pages that asked. */
  tell: () => void;
}

export const createPictureStore = (): PictureStore => {
  const heard = new Set<() => void>();
  const known = new Set<string>();
  const byId = new Map<string, string>();
  let turns: readonly ChatTurn[] = [];
  let read: readonly ChatTurn[] | null = null;
  return {
    urlOf: (id) => {
      if (!byId.has(id) && read !== turns) {
        for (const url of turns.flatMap(picturesOfTurn)) {
          if (typeof url !== 'string' || known.has(url)) continue;
          known.add(url);
          const src = safePictureSrc(url);
          if (src) byId.set(pictureId(url), src);
        }
        read = turns;
      }
      return byId.get(id);
    },
    subscribe: (fn) => {
      heard.add(fn);
      return () => heard.delete(fn);
    },
    hold: (next) => { turns = next; },
    tell: () => heard.forEach((fn) => fn())
  };
};

const NO_PICTURES = createPictureStore();

/** The pictures of the chat a page stands in. Outside a chat there are none. */
export const ChatPictures = createContext<PictureStore>(NO_PICTURES);

/** The one store of a conversation. Its identity never changes, so holding a new turn draws nothing again. */
export const useChatPictures = (turns: readonly ChatTurn[]): PictureStore => {
  const [store] = useState(createPictureStore);
  store.hold(turns);
  useEffect(() => store.tell(), [store, turns]);
  return store;
};

/** Puts the chat's pictures into a page. `missing`: it names one the chat does not have (yet). */
export const usePagePictures = (html: string): { missing: boolean; fill: (page: string) => string } => {
  const { urlOf, subscribe } = useContext(ChatPictures);
  const ids = useMemo(() => pictureIdsIn(html), [html]);
  // An address stands for one picture for ever, so which ones are there says everything about what the page shows.
  const now = () => ids.filter(urlOf).join();
  const there = useSyncExternalStore(subscribe, now, now);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fill = useCallback((page: string) => (ids.length ? withPictures(page, urlOf) : page), [ids, urlOf, there]);
  return { missing: there !== ids.join(), fill };
};
