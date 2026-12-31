// A file too large to travel with its message: its words go, and the file itself stays, on this device and in the person's
// library while there is plenty of room, so it opens again from the message.
import type { ChatAttachment } from '../chatStorage';
import { AUTO_ROOM_SHARE, autoSaveOn } from '../library/autoSave';
import { library, type LibraryState } from '../library/store';
import { isChatFile } from './hand';

/** Whether the library takes a file of this size by itself. */
export const libraryHasRoom = (size: number, { where, owner, usage }: Pick<LibraryState, 'where' | 'owner' | 'usage'> = library.state()): boolean =>
  where === 'account' && autoSaveOn(owner) && size <= usage.maxFileBytes && usage.usedBytes + usage.heldBytes + size <= usage.limitBytes * AUTO_ROOM_SHARE;

/** Called as the message goes. What cannot be kept is simply not kept: the words are on the message. */
export const keepLargeFiles = async (attachments: readonly ChatAttachment[], fileOf: (id: string) => File | undefined): Promise<void> => {
  for (const a of attachments) {
    const file = isChatFile(a) && !a.dataUrl ? fileOf(a.id) : undefined;
    if (!file || !a.file) continue;
    const { fileStore } = await import('../reader/fileStore');
    await fileStore.keep(a.file.key, file, { name: a.name });
    // What came out of a connected account is only ever kept by hand.
    if (!a.file.connected && libraryHasRoom(file.size)) await library.addFile(file, { name: a.name, addedBy: 'upload', ...(a.file.read?.steps?.one === 'page' ? { pageCount: a.file.read.steps.count } : {}) }).catch(() => undefined);
  }
};
