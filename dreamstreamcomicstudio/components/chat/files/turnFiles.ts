// Files that stand on an answer (made by a script, a set to keep, a document) open in the reader. The answer says where
// it is, so a question about such a file, or a mark in it, finds the file again after the page was closed.
import { createContext, useCallback, useContext } from 'react';
import { openInReader } from '../../../services/reader/openFile';

export interface TurnPlace {
  chatId: string;
  turnId: string;
  /** The answer was made from a connected account: what is asked about its files never goes to a free model. */
  connected?: true;
}
export const TurnPlaceContext = createContext<TurnPlace | null>(null);

export interface FileToOpen {
  /** As the card has it, with its folders. */
  name: string;
  blob: Blob;
  mime?: string;
  /** The answer holds it only as a part of something else, so it cannot be found again by its name. */
  part?: boolean;
}

/** Opens a file of a card. False when there is no reader on the page. */
export const useOpenMadeFile = (): ((file: FileToOpen) => Promise<boolean>) => {
  const turn = useContext(TurnPlaceContext);
  return useCallback(
    ({ name, blob, mime, part = false }: FileToOpen) =>
      openInReader({
        name: name.split(/[\\/]/).filter(Boolean).pop() ?? name,
        source: turn && !part ? { from: 'made', chatId: turn.chatId, turnId: turn.turnId, name } : { from: 'bytes' },
        blob,
        ...(mime ? { mime } : {}),
        ...(turn ? { chatId: turn.chatId } : {}),
        ...(turn?.connected ? { connected: true as const } : {})
      }),
    [turn]
  );
};
