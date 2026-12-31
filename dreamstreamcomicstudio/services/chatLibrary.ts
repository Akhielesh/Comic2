// Library aggregation — a single, cross-session view of every file & image that has
// passed through Chat Studio. Three sources feed it:
//   • user uploads      — `turn.attachments` on user turns (images + documents), stored
//                          as base64 data URLs.
//   • made files        — the `files` card on assistant turns (what a script saved), as data URLs.
//   • generated content — `turn.images` on assistant turns (image generation / search
//                          results), referenced by URL. Variant (regenerate) history is
//                          included so nothing the model made is lost.
//
// Nothing new is persisted here: the Library is a derived, read-only index over the
// chat sessions that already live in IndexedDB. This keeps it always in sync and avoids
// a second copy of every asset.

import type { ChatToolImage, FilesArtifact, MadeFile } from '../apiTypes';
import { turnCarriesConnectorData } from '../components/chat/connectorPrivacy';
import type { ChatSession } from './chatStorage';
import type { FileSource } from './reader/types';
import { listChatSessions } from './chatStorage';

/** Coarse media class used by the All / Images / Files tabs. */
export type LibraryItemKind = 'image' | 'file';

/**
 * Where the asset came from — these are genuinely different things and must not be
 * conflated:
 *   • upload    — a file the user attached.
 *   • generated — an image a model *created* (image-generation tool; embedded as a
 *                 data URL, or tagged with a generation provider), or a file a script made.
 *   • sourced   — an image *found* on the web / returned by a tool or MCP (image
 *                 search etc.) — a pointer to someone else's image, not ours.
 */
export type LibraryItemOrigin = 'upload' | 'generated' | 'sourced';

// Providers that the image-generation tool stamps onto a generated image's `source`.
const GENERATED_SOURCES = new Set([
  'gemini', 'ideogram', 'flux', 'openai', 'xai', 'dall-e', 'dalle', 'imagen',
  'minimax', 'pixazo', 'stability', 'stable diffusion', 'tencent', 'zai'
]);

// A model-CREATED image embeds its result as a data URL (or carries a known generator
// in `source`); a SEARCHED/sourced image is a remote http(s) pointer with no generator.
export const isGeneratedImage = (img: ChatToolImage): boolean => {
  if (img.url.startsWith('data:')) return true;
  const s = (img.source || '').toLowerCase().trim();
  return s ? GENERATED_SOURCES.has(s) : false;
};

export interface LibraryItem {
  /** Stable, de-duplicating id (prefixed by source so uploads and URLs never collide). */
  id: string;
  kind: LibraryItemKind;
  origin: LibraryItemOrigin;
  /** Human file name / title. */
  name: string;
  /** Renderable source — a data URL (uploads) or a remote URL (generated/searched). */
  url: string;
  /** Smaller preview URL when the source provides one (image search results). */
  thumbnail?: string;
  mimeType?: string;
  /** Approx byte size when it can be derived from a data URL. */
  bytes?: number;
  /** When the asset entered the chat (the owning turn's timestamp). */
  createdAt: number;
  /** Originating conversation, so the user can jump back to its context. */
  sessionId: string;
  sessionTitle: string;
  /** It came out of a connected account, or was made from one: what is asked about it never goes to a free model. */
  connected?: true;
  /** Where the reader finds the file again (services/reader). Nothing for a picture that is only an address. */
  source?: FileSource;
}

// Approx decoded byte length of a `data:...;base64,...` URL's payload. Remote URLs
// (generated images) have no knowable size client-side and return undefined.
const dataUrlBytes = (url: string): number | undefined => {
  if (!url.startsWith('data:')) return undefined;
  const comma = url.indexOf(',');
  if (comma < 0) return undefined;
  const payload = url.slice(comma + 1);
  // Non-base64 data URLs (rare) aren't worth sizing.
  if (!url.slice(0, comma).includes('base64')) return undefined;
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((payload.length * 3) / 4) - padding);
};

/**
 * Flatten every session's turns into a newest-first list of library items.
 * Pure and synchronous so the view can `useMemo` it straight off the in-memory
 * session list (which already updates live as chats stream).
 */
export const collectLibraryItems = (sessions: ChatSession[]): LibraryItem[] => {
  const items: LibraryItem[] = [];
  const seen = new Set<string>();

  const push = (item: LibraryItem) => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    items.push(item);
  };

  for (const session of sessions) {
    for (const turn of session.turns) {
      // 1) Files the user attached (images + documents).
      if (turn.attachments) {
        for (const att of turn.attachments) {
          // A kept book or document stands in the library itself (services/library), and words quoted from a file are not
          // one. A file too large for its message is not on it (services/chatFiles/keep.ts).
          if (att.library || (att.file && att.file.part !== 'whole') || !att.dataUrl) continue;
          const isFile = att.kind === 'document' || att.kind === 'text';
          push({
            id: `att:${att.id}`,
            // A long paste travels as a text file ('text'): a file too, never a picture that cannot load.
            kind: isFile ? 'file' : 'image',
            origin: 'upload',
            name: att.kind === 'text' ? 'Pasted text' : att.name || (isFile ? 'Document' : 'Image'),
            url: att.dataUrl,
            mimeType: att.mimeType,
            bytes: dataUrlBytes(att.dataUrl),
            createdAt: turn.createdAt,
            sessionId: session.id,
            sessionTitle: session.title,
            source: { from: 'attachment', chatId: session.id, turnId: turn.id, attachmentId: att.id },
            ...(att.file?.connected ? { connected: true } : {})
          });
        }
      }

      const fromAccount = turnCarriesConnectorData(turn) || (turn.variants || []).some((v) => v.connectorData === true) ? { connected: true as const } : {};

      // 2) Files a script made (the `files` card, server/src/ai/tools/runPython.ts), in every version of the answer, each
      //    once. One from a script that stopped early may not be whole: it stays in its chat, where the card says so.
      const versions: MadeFile[] = [];
      for (const cards of [...(turn.variants || []).map((v) => v.artifacts), turn.artifacts]) {
        for (const file of (cards ?? []).flatMap((c) => (c.type === 'files' ? (c.data as FilesArtifact | undefined)?.files ?? [] : []))) {
          if (file.partial || !file.dataUri || versions.some((f) => f.name === file.name && f.dataUri === file.dataUri)) continue;
          versions.push(file);
          const n = versions.filter((f) => f.name === file.name).length;
          push({
            id: `made:${turn.id}:${file.name}${n > 1 ? `:${n}` : ''}`,
            kind: file.mimeType.startsWith('image/') ? 'image' : 'file',
            origin: 'generated',
            name: file.name.split('/').pop() || file.name,
            url: file.dataUri,
            mimeType: file.mimeType,
            bytes: file.bytes,
            createdAt: turn.createdAt,
            sessionId: session.id,
            sessionTitle: session.title,
            // An older version under the same name is only here, in its bytes.
            source: n > 1 ? { from: 'bytes' } : { from: 'made', chatId: session.id, turnId: turn.id, name: file.name },
            ...fromAccount
          });
        }
      }

      // 3) Images on assistant turns — current answer plus regenerate history. These
      //    split into model-CREATED ('generated') vs web/tool-SOURCED ('sourced').
      const imageLists = [turn.images, ...((turn.variants || []).map((v) => v.images))];
      for (const list of imageLists) {
        if (!list) continue;
        for (const img of list) {
          if (!img.url) continue;
          const generated = isGeneratedImage(img);
          push({
            id: `img:${img.url}`,
            kind: 'image',
            origin: generated ? 'generated' : 'sourced',
            name: img.title || (generated ? 'Generated image' : 'Web image'),
            url: img.url,
            thumbnail: img.thumbnail,
            mimeType: 'image/*',
            bytes: dataUrlBytes(img.url),
            createdAt: turn.createdAt,
            sessionId: session.id,
            sessionTitle: session.title,
            ...fromAccount
          });
        }
      }
    }
  }

  return items.sort((a, b) => b.createdAt - a.createdAt);
};

/** Convenience async loader for callers that don't already hold the session list. */
export const loadLibraryItems = async (): Promise<LibraryItem[]> =>
  collectLibraryItems(await listChatSessions());

/** Compact, human file size for the Size column. */
export const formatBytes = (bytes?: number): string => {
  if (bytes === undefined) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const DAY_MS = 86_400_000;

/** Relative "Modified" label — Today / Yesterday / weekday / date, matching the recents feel. */
export const formatModified = (ts: number): string => {
  if (!ts) return '—';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= startOfToday) return 'Today';
  if (ts >= startOfToday - DAY_MS) return 'Yesterday';
  if (ts >= startOfToday - 6 * DAY_MS) return new Date(ts).toLocaleDateString(undefined, { weekday: 'long' });
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};
