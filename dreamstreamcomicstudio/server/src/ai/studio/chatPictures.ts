// The pictures of a chat that a page or a deck can show. What the person attached travels in the messages; what the AI
// drew stays in the browser, which sends only its address and title (shared/pagePictures.ts). The app puts the picture
// in when it shows the page, so a logo drawn earlier can go on the website that is asked for now.

import type { ChatRequestMessage } from '../../../../apiTypes.js';
import { pictureAddress } from '../../../../shared/pagePictures.js';

export interface ChatPicture {
  /** What the page writes: picture:1a2b3c4d. */
  address: string;
  what: string;
}

/** The newest pictures are the ones a person means. */
const MAX_PICTURES = 12;

const oneLine = (text: unknown): string => (typeof text === 'string' ? text.replace(/\s+/g, ' ').trim().slice(0, 100) : '');

export const chatPictures = (messages: readonly ChatRequestMessage[], attachments: readonly { name: string; dataUri: string }[] = []): ChatPicture[] => {
  const nameOf = new Map(attachments.map((a) => [a.dataUri, oneLine(a.name)]));
  const found = new Map<string, ChatPicture>();
  const add = (address: string, what: string): void => {
    found.delete(address);
    found.set(address, { address, what });
  };
  for (const message of messages) {
    if (!message || typeof message !== 'object') continue;
    if (message.role === 'user' && Array.isArray(message.content)) {
      for (const part of message.content) {
        const url = part?.type === 'image_url' ? part.image_url?.url : undefined;
        if (typeof url !== 'string' || !/^data:image\//i.test(url)) continue;
        const name = nameOf.get(url);
        add(pictureAddress(url), `attached by the user${name ? `, ${name}` : ''}`);
      }
    }
    if (message.role === 'assistant' && Array.isArray(message.pictures)) {
      for (const picture of message.pictures) {
        if (typeof picture?.id !== 'string' || !/^[0-9a-f]{8}$/.test(picture.id)) continue;
        add(`picture:${picture.id}`, `made earlier in this chat${oneLine(picture.title) ? `: ${oneLine(picture.title)}` : ''}`);
      }
    }
  }
  return [...found.values()].slice(-MAX_PICTURES);
};
