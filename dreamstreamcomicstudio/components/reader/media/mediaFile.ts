// A sound or a film as the reader holds it. The browser plays it from an address of its own; what it cannot play is said
// before anything is shown. Captions are found beside it when it came out of a zip, and can be added by hand.
import { readerCaps } from '../../../services/reader/device';
import { readerClient } from '../../../services/reader/readerClient';
import { ReaderError, type OpenFile, type ReaderLoad } from '../../../services/reader/types';
import { decodeWords } from '../../../packages/platform-read/src/decode';
import { captionsBeside, readCues, type Cue } from './captions';

export interface Captions {
  name: string;
  cues: Cue[];
}
export interface MediaFile {
  url: string;
  video: boolean;
  seconds: number;
  /** A film this browser can only give the sound of. */
  soundOnly: boolean;
  captions: Captions[];
  end(): void;
}

const WAIT_MS = 15_000;
const CAPTION_BYTES = 8 * 1024 * 1024;

const cannotPlay = (file: OpenFile, video: boolean): ReaderError =>
  new ReaderError('unsupported', `This browser cannot play ${file.label ? `${/^[AEIOFLMS][A-Z\d]/.test(file.label) ? 'an' : 'a'} ${file.label}` : video ? 'this video' : 'this sound'}. Download it and open it in an app that plays it.`);

/** Some recordings do not say how long they are: the browser finds out by going to their end. */
const lengthOf = (el: HTMLMediaElement): Promise<number> => {
  if (Number.isFinite(el.duration)) return Promise.resolve(el.duration);
  return new Promise((done) => {
    const say = (): void => {
      if (!Number.isFinite(el.duration)) return;
      clearTimeout(timer);
      el.removeEventListener('durationchange', say);
      done(el.duration);
    };
    const timer = setTimeout(() => {
      el.removeEventListener('durationchange', say);
      done(0);
    }, 3_000);
    el.addEventListener('durationchange', say);
    el.currentTime = 1e8;
  });
};

const besideIt = async (file: OpenFile, signal: AbortSignal): Promise<Captions[]> => {
  const { source } = file;
  if (source.from !== 'zip') return [];
  const { openNow } = await import('../../../services/reader/source');
  const zip = openNow(source.parent)?.blob;
  if (!zip) return [];
  const client = readerClient(zip, readerCaps());
  try {
    const { files } = await client.run('zip-list', {}, { signal });
    const open = new Map(files.filter((f) => !f.locked && f.size <= CAPTION_BYTES).map((f) => [f.path, f]));
    const found: Captions[] = [];
    for (const { path, name } of captionsBeside(source.path, [...open.keys()]).slice(0, 8)) {
      const cues = readCues(decodeWords(await client.run('zip-file', { path }, { signal })).text);
      if (cues.length) found.push({ name, cues });
    }
    return found;
  } catch {
    // It plays without them too.
    return [];
  } finally {
    client.end();
  }
};

/** Captions somebody chose from their device. Null when there are none in it. */
export const captionsFrom = async (blob: Blob, name: string): Promise<Captions | null> => {
  if (blob.size > CAPTION_BYTES) return null;
  const cues = readCues(decodeWords(new Uint8Array(await blob.arrayBuffer())).text);
  return cues.length ? { name: name.replace(/\.[^.]+$/, ''), cues } : null;
};

export const openMedia = async (file: OpenFile, io: ReaderLoad): Promise<MediaFile> => {
  const video = file.kind === 'video';
  const url = URL.createObjectURL(file.blob);
  const probe = document.createElement(video ? 'video' : 'audio');
  const clear = (): void => {
    probe.removeAttribute('src');
    probe.load();
  };
  try {
    probe.preload = 'metadata';
    probe.muted = true;
    await new Promise<void>((done, fail) => {
      const timer = setTimeout(() => fail(new ReaderError('slow')), WAIT_MS);
      const settle = (then: () => void) => () => {
        clearTimeout(timer);
        then();
      };
      probe.addEventListener('loadedmetadata', settle(done), { once: true });
      probe.addEventListener('error', settle(() => fail(probe.error?.code === 4 || !probe.error ? cannotPlay(file, video) : new ReaderError('damaged'))), { once: true });
      io.signal.addEventListener('abort', settle(() => fail(io.signal.reason)), { once: true });
      probe.src = url;
    });
    const [seconds, captions] = await Promise.all([lengthOf(probe), besideIt(file, io.signal)]);
    io.signal.throwIfAborted();
    const soundOnly = video && !(probe as HTMLVideoElement).videoWidth;
    clear();
    return { url, video: video && !soundOnly, seconds, soundOnly, captions, end: () => URL.revokeObjectURL(url) };
  } catch (error) {
    clear();
    URL.revokeObjectURL(url);
    throw error;
  }
};
