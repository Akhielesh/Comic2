// "Use in my next message" for a picture in the chat. A picture this page holds (made here, or carried in the answer) is
// attached to the message box. One that lives on another site may not be read by this page, so its link goes in the box
// instead, and the assistant can look at it from there.

import { composeInChat } from './artifacts/liveWords';

export interface UsablePicture {
  src: string;
  title?: string;
  pageUrl?: string;
}

const isHere = (src: string): boolean => /^(?:data:image\/|blob:|\/(?!\/))/i.test(src);

const asDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('The picture could not be read.'));
    reader.readAsDataURL(blob);
  });

/** Whether the picture itself went into the message box, or its link. */
export const putPictureInMessage = async ({ src, title, pageUrl }: UsablePicture): Promise<'attached' | 'linked'> => {
  if (isHere(src)) {
    try {
      const dataUrl = src.startsWith('data:') ? src : await asDataUrl(await (await fetch(src)).blob());
      const mimeType = /^data:(image\/[\w.+-]+)/i.exec(dataUrl)?.[1];
      if (mimeType) {
        window.dispatchEvent(new CustomEvent('dreamstream:attach', { detail: { name: title || 'Picture', mimeType, kind: 'image', dataUrl } }));
        return 'attached';
      }
    } catch {
      /* It is no longer there to be read: its link is. */
    }
  }
  const link = pageUrl || (isHere(src) ? '' : src);
  composeInChat(`About the picture${title ? ` “${title}”` : ''}${link ? ` (${link})` : ''}: `);
  return 'linked';
};
