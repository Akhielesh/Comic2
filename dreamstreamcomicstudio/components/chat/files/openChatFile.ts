// Open a file of a chat in the reader: from its chip, or from a place the answer cites.
import { bytesOf } from '../../../services/chatFiles/hand';
import type { ChatAttachment } from '../../../services/chatStorage';
import { openInReader } from '../../../services/reader/openFile';
import type { OpenRequest } from '../../../services/reader/types';
import { toast } from '../../ds/Toast';

export interface OpenAt {
  /** `ReadingPlace.at`. */
  at?: string;
  /** Words to find and show there. */
  show?: string;
}

/**
 * True when the reader took it. A file on a sent message is found again by the reader itself; one that was too large for
 * the message is looked for on this device first, so that when it is not here the person is told what to do.
 */
export const openChatFile = async (attachment: ChatAttachment, where: { chatId?: string; turnId?: string; file?: Blob } & OpenAt = {}): Promise<boolean> => {
  const { chatId, turnId, at, show } = where;
  const sent = chatId && turnId;
  const blob = where.file ?? (sent && attachment.dataUrl ? undefined : await bytesOf(attachment).catch(() => null));
  if (blob === null) {
    toast({ title: 'This file is not on this device', message: `Attach ${attachment.name} again to open it here.`, tone: 'attention' });
    return true;
  }
  const request: OpenRequest = {
    name: attachment.name,
    source: sent ? { from: 'attachment', chatId, turnId, attachmentId: attachment.id } : { from: 'bytes' },
    ...(blob ? { blob } : {}),
    ...(attachment.mimeType ? { mime: attachment.mimeType } : {}),
    ...(at ? { at } : {}),
    ...(show ? { show } : {}),
    ...(chatId ? { chatId } : {}),
    ...(attachment.file?.connected ? { connected: true as const } : {})
  };
  return openInReader(request);
};
