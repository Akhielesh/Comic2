// Pictures inside a page the chat builds. A picture the AI drew, one a script made or one the person attached is a
// data address of a megabyte or more: far too long for a model to write, and for a chat to send back every turn. So the
// page names it by a short address, picture:1a2b3c4d, made from the picture itself. The server tells the model that
// address; the preview and the downloaded file put the picture in (components/chat/chatPictures.ts).
//
// The same picture always has the same address, on the server and in the browser, so nothing extra is stored.

const SAMPLES = 4096;

/** Eight hex digits that stand for one picture: an FNV-1a sum over its length and a sample of its characters. */
export const pictureId = (url: string): string => {
  let h = 0x811c9dc5;
  const mix = (n: number): void => {
    h = Math.imul(h ^ (n & 0xffff), 0x01000193) >>> 0;
  };
  mix(url.length);
  mix(url.length >>> 16);
  const step = Math.max(1, Math.floor(url.length / SAMPLES));
  for (let i = 0; i < url.length; i += step) mix(url.charCodeAt(i));
  return h.toString(16).padStart(8, '0');
};

/** What a page writes where the picture goes: src="picture:1a2b3c4d", url(picture:1a2b3c4d), image.src = 'picture:…'. */
export const pictureAddress = (url: string): string => `picture:${pictureId(url)}`;

const ADDRESS = /\bpicture:([0-9a-f]{8})\b/g;

/** The pictures a page names, each once. */
export const pictureIdsIn = (html: string): string[] => [...new Set([...(html || '').matchAll(ADDRESS)].map((m) => m[1]))];

/** Stands where a picture is no longer in the chat: a quiet tint of the size the page gives it. */
export const MISSING_PICTURE =
  "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 4 3%22%3E%3Crect width=%224%22 height=%223%22 fill=%22%23888%22 fill-opacity=%22.18%22/%3E%3C/svg%3E";

/** The page with every named picture put in. */
export const withPictures = (html: string, urlOf: (id: string) => string | undefined): string =>
  (html || '').replace(ADDRESS, (_, id: string) => urlOf(id) ?? MISSING_PICTURE);
