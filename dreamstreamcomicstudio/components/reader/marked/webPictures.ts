// The pictures a file only points at, asked for when the person pressed for them: the site gets no cookie of ours and is
// not told which page asked. Their sizes are known before they are shown, so nothing on the page jumps.
import type { LoadedPictures, WebPicture } from '../../../services/reader/markdownFile';

const AT_ONCE = 6;
const WAIT_MS = 20_000;
/** A file with more than this is a list of pictures, not a text with some. */
export const MOST_PICTURES = 200;

const one = (url: string, signal: AbortSignal): Promise<{ width: number; height: number } | null> =>
  new Promise((done) => {
    const img = new Image();
    const end = (size: { width: number; height: number } | null): void => {
      clearTimeout(late);
      signal.removeEventListener('abort', stop);
      img.onload = img.onerror = null;
      done(size);
    };
    const stop = (): void => {
      img.src = '';
      end(null);
    };
    const late = setTimeout(stop, WAIT_MS);
    signal.addEventListener('abort', stop, { once: true });
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.onload = () => end({ width: img.naturalWidth || 300, height: img.naturalHeight || 150 });
    img.onerror = () => end(null);
    img.src = url;
  });

export const loadWebPictures = async (web: ReadonlyMap<string, WebPicture>, signal: AbortSignal, tell: (done: number) => void): Promise<LoadedPictures> => {
  const waiting = [...web].slice(0, MOST_PICTURES);
  const found = new Map<string, { width: number; height: number } | null>([...web.keys()].map((key) => [key, null]));
  let done = 0;
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, waiting.length) }, async () => {
      for (let next = waiting.shift(); next && !signal.aborted; next = waiting.shift()) {
        found.set(next[0], await one(next[1].url, signal));
        tell((done += 1));
      }
    })
  );
  signal.throwIfAborted();
  return found;
};

/** Whose pictures they are: "example.org", "example.org and 2 other sites". */
export const sitesOf = (web: ReadonlyMap<string, WebPicture>): string => {
  const sites = [...new Set([...web.values()].map((p) => new URL(p.url).hostname.replace(/^www\./, '')))];
  if (sites.length < 3) return sites.join(' and ');
  return `${sites[0]} and ${sites.length - 1} other sites`;
};
