import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { NotPassed, passFile, type PassTrouble } from '../library/passFile.js';
import { createRateLimit, resolveRequesterKey } from '../middleware/rateLimit.js';

// POST /api/files/open { url } gives back the bytes of one file at an https address, for the reader in the app
// (services/reader/source.ts). A person pressed that link; a browser cannot ask another site for the file by itself.
//
// - Signed in only, like the chat it belongs to (mounted after the global requireAuth): without an account anybody could
//   have our server fetch files for them, from an address that is ours. The limits count by person.
// - The file passes through: nothing is stored or held, and the answer may not be kept on the way (no-store).
// - The answer can only be read as a file: its type comes from its bytes, a web page is refused, and the headers keep a
//   browser from ever showing it as a page of ours.
// - No timer and no call without a press.

export const FILE_OPEN_LIMITS = [
  { scope: 'file_open', windowMs: 60_000, maxRequests: 20 },
  { scope: 'file_open_hour', windowMs: 60 * 60_000, maxRequests: 150 },
  { scope: 'file_open_day', windowMs: 24 * 60 * 60_000, maxRequests: 300 }
] as const;
/** Files on their way through this server at one moment: for one person, and for everybody. */
export const FILES_AT_ONCE = { person: 3, all: 24 } as const;

const SAY: Record<PassTrouble, readonly [status: number, code: string, message: string]> = {
  address: [400, 'BAD_ADDRESS', 'Only a file at a public https address can be opened here. Open the link in a new tab instead.'],
  refused: [403, 'SITE_REFUSED', 'This site does not give the file to other apps. It may ask you to sign in or to pay. Open it on the site instead.'],
  gone: [404, 'FILE_GONE', 'There is no file at this address any more. Look for it on the site.'],
  unreachable: [502, 'SITE_UNREACHABLE', 'The site did not send the file. Try again in a moment, or open the link in a new tab.'],
  slow: [504, 'SITE_SLOW', 'The site took too long to answer. Try again in a moment, or open the link in a new tab.'],
  'too-large': [413, 'FILE_TOO_LARGE', 'This file is larger than 25 MB, which is as much as can be fetched for you here. Download it on the site, then open it from your device.'],
  page: [415, 'IS_A_PAGE', 'This link leads to a web page and not to a file. Open it on the site instead.'],
  unsupported: [415, 'UNSUPPORTED_FILE', 'This kind of file cannot be shown here. Download it on the site and open it in the app it belongs to.'],
  empty: [422, 'EMPTY_FILE', 'The site sent an empty file. Open the link in a new tab to see what is there.']
};

const onTheWay = new Map<string, number>();
let passing = 0;
/** Holds a place until the file has arrived or the person has closed it. */
const oneOfAFew = (req: Request, res: Response, next: NextFunction): void => {
  const who = resolveRequesterKey(req);
  const own = onTheWay.get(who) ?? 0;
  if (own >= FILES_AT_ONCE.person || passing >= FILES_AT_ONCE.all) {
    const [status, code, message]: (typeof SAY)[PassTrouble] =
      own >= FILES_AT_ONCE.person
        ? [429, 'FILES_ON_THE_WAY', 'Several files are still on their way to you. Wait until one has arrived, then try again.']
        : [503, 'BUSY', 'Many files are being opened at this moment. Try again in a moment, or open the link in a new tab.'];
    res.set({ 'Cache-Control': 'no-store', 'Retry-After': '10' }).status(status).json({ error: { code, message, requestId: req.requestId } });
    return;
  }
  onTheWay.set(who, own + 1);
  passing += 1;
  res.once('close', () => {
    passing -= 1;
    const left = (onTheWay.get(who) ?? 1) - 1;
    if (left) onTheWay.set(who, left);
    else onTheWay.delete(who);
  });
  next();
};

export const filesRouter = Router();

filesRouter.post('/open', oneOfAFew, ...FILE_OPEN_LIMITS.map((limit) => createRateLimit(limit)), async (req: Request, res: Response) => {
  const left = new AbortController();
  res.on('close', () => left.abort());
  try {
    const { name, type, bytes, body } = await passFile((req.body as { url?: unknown } | undefined)?.url, left.signal);
    res.status(200).set({
      'Content-Type': type.mime,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store, no-transform',
      ...(bytes ? { 'Content-Length': String(bytes) } : {})
    });
    await pipeline(Readable.from(body, { objectMode: false }), res);
  } catch (error) {
    // Once it is on its way a sentence cannot be sent any more: the connection ends, and the reader knows it was cut off.
    if (res.headersSent || left.signal.aborted) return void res.destroy();
    const [status, code, message] = SAY[error instanceof NotPassed ? error.why : 'unreachable'];
    res.set('Cache-Control', 'no-store').status(status).json({ error: { code, message, requestId: req.requestId } });
  }
});
