/**
 * The mark's files: what a browser tab, a home screen, a notification and an e-mail load. All of them are drawn from
 * shared/brand/marks.ts by `npm run gen:icons` (scripts/gen-icons.mjs); docs/design/brand.md says which is for what.
 *
 * Their addresses never change (installed apps and e-mails already sent keep asking for them), but /icons/* is cached
 * for a day and more, so every place that names one adds MARK_REV. A new drawing is then a new address everywhere at
 * once, and nobody sees half an old set and half a new one. The script writes the value here and into the pages,
 * manifests and service worker that cannot import it; tests/config/brandMarks.test.ts checks them all.
 */
import type { MarkId } from './marks.js';

export const MARK_REV = 'ed6df90c';

const file = (path: string): string => `${path}?v=${MARK_REV}`;

/** The tab icon that follows the device's light or dark, and the picture on a dark tile for places that cannot. */
export const MARK_ICON: Readonly<Record<MarkId, { svg: string; png: string }>> = {
  main: { svg: file('/icons/dreamstream-mark.svg'), png: file('/icons/app-192.png') },
  chat: { svg: file('/icons/chat-mark.svg'), png: file('/icons/chat-192.png') },
  comic: { svg: file('/icons/comics-mark.svg'), png: file('/icons/comics-192.png') },
  stream: { svg: file('/stream-studio.svg'), png: file('/icons/stream-192.png') }
};

export const COMICS_APPLE_TOUCH_ICON = file('/icons/comics-apple-touch-180.png');

/** Stream Studio's glyph alone: a notification badge is only an outline, which the phone fills with its own colour. */
export const STREAM_BADGE = file('/icons/stream-badge-96.png');
