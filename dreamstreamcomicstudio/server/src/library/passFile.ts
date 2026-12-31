// One file from one https address, handed through to the person who pressed its link. Nothing is written down or kept:
// the first bytes are looked at to say what the file is, and from there it goes on as it comes. The same rules as for a
// file somebody puts in their library by hand (fetchFile.ts): public hosts only, checked again on every redirect; no
// cookie, sign-in or referrer; a site that says no is left alone.
import { detectFile, endingOf, isKnownEnding, type Detected } from '../../../packages/platform-read/src/detect.js';
import { fetchPublicUrl } from '../ai/tools/mcpClient.js';
import { LOCKED_STATUS } from './fetchFile.js';
import { LIBRARY_USER_AGENT } from './robots.js';

export const PASS_MAX_BYTES = 25 * 1024 * 1024;
/** Until the site answers, between two pieces of the file, and for all of it. */
const [ANSWER_MS, IDLE_MS, WHOLE_MS] = [20_000, 30_000, 5 * 60_000];
const HEAD_BYTES = 4096;

export type PassTrouble = 'address' | 'refused' | 'gone' | 'unreachable' | 'slow' | 'too-large' | 'page' | 'unsupported' | 'empty';
export class NotPassed extends Error {
  constructor(public readonly why: PassTrouble) {
    super(why);
  }
}

export interface PassedFile {
  name: string;
  type: Pick<Detected, 'kind' | 'mime' | 'exact'>;
  /** When the site said it. */
  bytes?: number;
  /** All of the file. Fails when it grows past the limit, stops arriving, or ends early. */
  body: AsyncIterable<Uint8Array>;
}

/** The address as it is asked for: https, with a public name and nobody's password in it. */
export const passAddress = (raw: unknown): string => {
  if (typeof raw !== 'string' || raw.length > 4000) throw new NotPassed('address');
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new NotPassed('address');
  }
  if (url.protocol === 'http:' && !url.port) url.protocol = 'https:';
  if (url.protocol !== 'https:' || url.username || url.password) throw new NotPassed('address');
  url.hash = '';
  return url.href;
};

const decoded = (words: string): string => {
  try {
    return decodeURIComponent(words);
  } catch {
    return words;
  }
};
/** What the site calls the file, else the end of its address. */
const nameOf = (address: string, disposition: string): string => {
  const wide = /filename\*\s*=\s*UTF-8'[^']*'([^;]+)/i.exec(disposition)?.[1];
  const plain = /filename\s*=\s*(?:"([^"]+)"|([^;]+))/i.exec(disposition);
  const last = new URL(address).pathname.split('/').filter(Boolean).pop() ?? '';
  const name = wide ? decoded(wide.trim()) : (plain?.[1] ?? plain?.[2]?.trim() ?? decoded(last));
  // No folders, no signs that steer a terminal or turn letters around.
  // eslint-disable-next-line no-control-regex
  return name.replace(/^.*[\\/]/, '').replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 180);
};

export const passFile = async (raw: unknown, signal: AbortSignal): Promise<PassedFile> => {
  const url = passAddress(raw);
  const stop = new AbortController();
  const all = AbortSignal.any([stop.signal, signal, AbortSignal.timeout(WHOLE_MS)]);
  let late = false;
  let timer = setTimeout(() => {
    late = true;
    stop.abort();
  }, ANSWER_MS);
  let from = url;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const drop = (why: PassTrouble): NotPassed => {
    clearTimeout(timer);
    stop.abort();
    void reader?.cancel().catch(() => undefined);
    return new NotPassed(why);
  };

  let res: Response;
  try {
    res = await fetchPublicUrl(url, { headers: { 'User-Agent': LIBRARY_USER_AGENT, Accept: 'application/pdf, application/epub+zip, */*;q=0.5', 'Accept-Encoding': 'identity' }, signal: all }, 3, (hop) => (from = hop));
  } catch (error) {
    if (late) throw drop('slow');
    throw drop((error as Error)?.name === 'UnsafeUrlError' && from === url ? 'address' : 'unreachable');
  }
  if (LOCKED_STATUS.has(res.status)) {
    void res.body?.cancel().catch(() => undefined);
    throw drop('refused');
  }
  if (res.status === 404 || res.status === 410) {
    void res.body?.cancel().catch(() => undefined);
    throw drop('gone');
  }
  if (!res.ok || !res.body) {
    void res.body?.cancel().catch(() => undefined);
    throw drop('unreachable');
  }
  const said = Number(res.headers.get('content-length')) || 0;
  const declared = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? '';
  reader = res.body.getReader();
  if (said > PASS_MAX_BYTES) throw drop('too-large');

  // The first bytes say what it is, whatever the site calls it.
  const first: Uint8Array[] = [];
  let got = 0;
  let ended = false;
  try {
    while (got < HEAD_BYTES && !ended) {
      const { done, value } = await reader.read();
      if (done) ended = true;
      else {
        first.push(value);
        got += value.length;
      }
    }
  } catch {
    throw drop(late ? 'slow' : 'unreachable');
  }
  if (!got) throw drop('empty');
  const head = Buffer.concat(first);
  let name = nameOf(from, res.headers.get('content-disposition') ?? '') || nameOf(url, '');
  const type = detectFile(head.subarray(0, HEAD_BYTES), name, declared);
  // A web page is read on its site. Words sent as a page are one too: a sign-in or a "please wait" often comes like that.
  if (type.exact === 'html' || (/^(?:text\/html|application\/xhtml)/.test(declared) && ['text', 'markdown', 'code', 'json', 'other'].includes(type.kind))) throw drop('page');
  if (type.kind === 'other') throw drop('unsupported');
  if (got > PASS_MAX_BYTES) throw drop('too-large');
  if (!isKnownEnding(endingOf(name))) name = `${name || 'File'}.${type.exact}`;

  const own = reader;
  const body = async function* (): AsyncGenerator<Uint8Array> {
    const wait = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(), IDLE_MS);
      timer.unref?.();
    };
    try {
      wait();
      yield head;
      while (!ended) {
        wait();
        const { done, value } = await own.read();
        if (done) break;
        got += value.length;
        if (got > PASS_MAX_BYTES) throw new NotPassed('too-large');
        yield value;
      }
      // Cut off on the way: half a file must not look like a whole one.
      if (said && got < said) throw new NotPassed('unreachable');
    } finally {
      clearTimeout(timer);
      stop.abort();
      void own.cancel().catch(() => undefined);
    }
  };
  return { name, type, ...(said ? { bytes: said } : {}), body: body() };
};
