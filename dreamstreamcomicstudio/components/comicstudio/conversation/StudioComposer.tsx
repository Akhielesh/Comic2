// The studio composer: a calm glass box where the user talks to the Comic Director.
//
//  - Auto-growing textarea (capped at 240 px, or 30 % of the visible height on phones so the
//    keyboard never pushes the conversation away). Cmd/Ctrl+K focuses it.
//  - Enter rule (contract §13.4): on touch devices (coarse pointer — phones AND tablets) Enter is
//    a newline and the Send button sends, like mainstream mobile chat apps, so half-typed scripts
//    never go out by accident. On fine pointers Enter sends and Shift+Enter is a newline.
//    ⌘/Ctrl+Enter always sends. 16 px text on every coarse pointer (no iOS focus zoom).
//  - Attach (+), paste or drop: photos (JPG/PNG/WebP/GIF/AVIF, and HEIC where the browser can
//    read it) and scripts. On touch, + opens an action sheet: Photo library · Take a photo
//    (camera) · Script or document. Photos go through the ONE refs pipeline (refs/downscale:
//    quickReject → prepareImageFile, ≤ 40 MB originals shrunk to ≤ 2048 px, hashed) and upload to
//    the comic's inbox right away (`uploadRef(…, {kind:'inbox'})`, up to 3 at a time, with a
//    progress ring per photo); the message carries their `inboxPaths`, and Send waits until every
//    photo is in (the server only takes inbox paths that exist). An exact duplicate reuses the
//    earlier upload (free); a photo the content rules refuse, or one that doesn't fit, gets an
//    honest row (refs/UploadQueue) instead of a silent drop; an upload that keeps failing goes
//    inline with the message as before — never lost. Removing a photo deletes the inbox copy it
//    uploaded (a reused copy stays: it may belong to the other composer or to a failed message's
//    "Try again").
//    Up to ten photos per message (REF_LIMITS.perMessageImages).
//  - Quick-assign ("Who's this?"): tap a photo to say who it is — a cast member, a new
//    character, a place or the art style — or "Assign all…" for several; the message sends
//    those as `attachmentTargets` and the server files them for free before the director turn.
//    Script files are read IN THE
//    BROWSER to plain text before upload — .txt/.md as-is, and .docx (mammoth), .pdf
//    (pdf.js) and .fdx (Final Draft XML) via scriptImport, whose parsers load only when
//    such a file is attached. The server appends short scripts to the message and saves
//    long ones as the comic's source script. Long pasted text stays in the box (a script
//    is the message); past the server's message cap it is sent as a script file instead.
//  - Voice via DictationButton: the words heard so far show in its bar, and when the take ends they
//    land in the box at the cursor (replacing a selection), for the person to read and send. Nothing
//    sends by itself unless the person turned on "Send when I tap Done", and even then only a Done tap
//    with browser dictation in English sends (services/dictation/autoSend.ts): never a pause, the time
//    limit, a hidden tab or Esc, never the private voice model, never a message that asks to remove
//    something. That setting shows only while browser dictation is the chosen engine (the only one it acts
//    for), and then the mic's Done reads Send. The mic sits at the left of the toolbar under the text box,
//    so its boxes line up with its left edge and open above the whole composer box, keeping the text in view.
//  - Typing help (KID-5, voice-dictation.md § Typing help): after a 900 ms pause, small typos in the finished words
//    are fixed on the device (never the comic's cast or places), with "Fixed 3 words · Undo" under the box; the count
//    goes with the message as hint.fixed. The young and simple voices get the large mic (56 px), first among the tools.
//  - Gemini-style option chips (format · style · quality) open anchored panels above the
//    composer; changes there are instant doc patches. The young and simple voices get a calmer row (KID-3,
//    simple-creation.md § The right book): no Quality or Format chip, the mic first among the tools, and the book's
//    shape one row of + away ("Book shape", which opens the Format panel as Shape tiles; Quality joins it there from
//    1024 px, where the composer chip was its only home).
//  - Fit (composerFit.ts), by the COMPOSER's measured width, never the viewport's: under 420 px Research is a row of
//    the + menu and the chips take their own row under the box; wider, the chips share the toolbar row only when they
//    fit beside the tools and Send (measured), else they get their own row too. Stop / Queue / Send are one group that
//    never sits inside the chips' scroller, so it is always whole on screen (the phone ask sheet inherits all of this).
//    Chips that still overflow keep the edge fade; on a mouse, edge chevrons and the vertical wheel scroll them.
//  - While a director turn streams the send button becomes Stop ("Stop the director"). Once its
//    reply lands Send comes back while the pages it started keep drawing; their Stop is the
//    activity line's ("Stop drawing") above the docked composer, and beside Send in the phone
//    sheet, which has no activity line.
//  - Live queue (agent-editor plan §3 A1; the controller carries `queue` only while caps.liveAgent.queue is on): while
//    the turn is locked the box stays open and Send becomes "Queue" beside Stop; Enter queues the note into Up next.
//    The draft clears only once studio.send() says the message was sent or queued — a 'refused' outcome keeps it in
//    the box (the controller says why). The phone ask sheet shows Up next itself and stays open on a queued note.
//  - Never lose a draft (G20; services/composerDrafts.ts, docs/features/composer-drafts.md): the box's words and files
//    are this comic's draft, kept per account outside the box, so leaving the comic, a reload or the sheet closing
//    bring them back. A prefill (a card's "Change page 3: ", a starter idea) goes after the words, never over them;
//    Edit on a failed message puts its words, photos and files back through the handle's restore().
//  - A selection in the page editor shows as a focus chip ("Page 3 · 2 balloons ×"); the next
//    message is about it (`focus: 'selection'`) unless the chip is dismissed.

import React, { lazy, Suspense, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowUp, AudioLines, Camera, ChevronLeft, ChevronRight, Crosshair, FileText, Image as ImageIcon, Images as ImagesIcon, ListPlus, Lock, MessageSquare, Palette, Plus, Search, Sparkles, Square, Users, X } from 'lucide-react';
import { SHORT_PHONE_PX, actionGroupReserve, composerFit, contentWidthOf, wheelToHorizontal, type ComposerFit } from './composerFit';
import { composerIsQualityHome } from '../qualityHome';
import { TIER_PRESETS, getImageModel, resolveImageJob } from '../../../shared/comic/models';
import { deriveLock } from '../../../shared/comic/modelLock';
import { refInboxOf, type RefAsset } from '../../../shared/comic/doc';
import { canServeToOwner } from '../../../shared/comic/safety';
import type { AttachmentTarget } from '../../../shared/comic/events';
import { REF_LIMITS } from '../../../shared/comic/refs';
import { deleteInboxRef } from '../studioApi';
import { ACCEPT_ATTR, RASTER_ACCEPT_ATTR, isSvgFile, prepareImageFile, quickReject } from '../refs/downscale';
import { UploadQueue } from '../refs/UploadQueue';
import { HandmadeNudge } from '../handmade/HandmadeNudge';
import { StyleNudge } from '../style/StyleNudge';
import { SOURCE_COPY } from '../style/sourceModel';
import { SourceSheet } from '../style/SourceSheet';
import { styleSamplesOn } from '../../../shared/comic/capabilities';
import { BLOCKED_COPY, type UploadItem } from '../refs/useRefUpload';
import { AssignMenu, targetLabel } from './AssignMenu';
import { DictationButton, type DictationControl } from '../../chat/DictationButton';
import { useAppDictation } from '../../../hooks/appDictation';
import { loadDictationSettings, voiceInputSupported, webSpeechSupported, type DictationEngine, type FinalInfo } from '../../../hooks/useDictation';
import { isEnglish, voiceAutoSend } from '../../../services/dictation/autoSend';
import { stopSpeaking } from '../../../services/speech';
import { insertSpoken } from './insertSpoken';
import { CONTROL_BTN, FOCUS_RING, FOCUS_RING_FLUSH, GLASS_STRONG, HAIRLINE, MUTED, OVERLINE, PRESS, RADIUS_PANEL, SHADOW_SOFT, TONE_CHIP, TONE_CHIP_ON_ART, TRANSITION } from '../../chat/studioDesign';
import { cn } from '../../../lib/utils';
import { enterAction } from '../../ds/enterKey';
import { sendOutcomeOf } from '../messageQueue';
import { DraftOwnerContext, draftLostNotice, placedPrefill, useComposerDraft, withPrefill, type DraftCodec, type DraftLoss, type PlacedPrefill } from '../../../services/composerDrafts';
import { QueuedMessages } from './QueuedMessages';
import type { PendingAttachment, SendOptions } from '../types';
import type { ComicStudioController } from '../useStudio';
import { COMPOSE_EVENT, type ComposeRequest } from './composerBus';
import type { ComicResearchResult } from '../../../shared/comic/research';
import { AdaptiveSheet } from '../mobile/sheets/AdaptiveSheet';
import { isPhoneLayout } from '../mobile/formFactor';
import { useFormFactor } from '../mobile/useFormFactor';
import { FormatPanel } from './panels/FormatPanel';
import { StylePanel } from './panels/StylePanel';
import { QualityPanel } from './panels/QualityPanel';
import { AspectGlyph, cx } from './ui';
import { edgeFadeMask, useEdgeClip, useElementSize } from '../board/ui';
import { importScriptFile, scriptKindOf, ScriptImportError, SCRIPT_ACCEPT } from './scriptImport';
import { bookWords } from '../../../shared/comic/bookShape';
import { useVoice } from '../voice/useVoice';
import { useTypingHelp } from '../typing/useTypingHelp';
import { useTypingHelpOn } from '../typing/useTypingHelpOn';
import { protectedWordsOf } from '../typing/typingHelp';
import { TypingHelpRow } from '../typing/TypingHelpRow';
import { ackAppMedia, bridgeOffers, pickImagesFromApp, pickRefusedLine } from '../../../services/appBridge';
import { PendingMediaRow } from '../media/PendingMediaRow';

export const VOICE_AUTOSEND_KEY = 'comicstudio.voiceAutoSend';

/** The + button's name: everything its menu holds, so neither a screen reader nor a hover hides a moved control. */
export const plusName = (fit: Pick<ComposerFit, 'researchInMenu' | 'optionsInMenu'>, calm = false): string =>
  `${fit.researchInMenu ? 'Add images, a script or research' : 'Add images or a script'}${
    fit.optionsInMenu ? ', or change format and style' : calm ? ', or change the book shape' : ''
  }`;
/** Its tip when the menu holds more than attachments. */
export const plusTitle = (fit: Pick<ComposerFit, 'researchInMenu' | 'optionsInMenu'>, calm = false): string =>
  fit.optionsInMenu
    ? `Attach an image or script${fit.researchInMenu ? ', research your comic' : ''}, or change its format and style`
    : calm
      ? `Attach an image or script${fit.researchInMenu ? ', research your comic' : ''}, or change the book shape`
      : 'Attach an image or script, or research your comic';
/** The Format row's detail in +: the page shape and the length, as the chip shows them. */
const formatSummary = (format: { pageAspect?: string; pageCount?: number } | undefined): string => {
  const pages = format?.pageCount ?? 6;
  return `${format?.pageAspect || '2:3'} · ${pages} ${pages === 1 ? 'page' : 'pages'}`;
};
/** Largest upload body after the in-browser shrink (originals may be up to 40 MB). */
export const MAX_IMAGE_BYTES = REF_LIMITS.maxUploadBytes;
/** Files that travel INSIDE the message (scripts, and photos that couldn't upload) — server cap. */
export const MAX_ATTACHMENTS = 6;
/** Photos per message (server cap; they upload to the inbox first). */
export const MAX_IMAGES = REF_LIMITS.perMessageImages;
/** Photos uploading at the same time (preparing runs one at a time — phone memory). */
export const MAX_PARALLEL_UPLOADS = 3;
/** Characters the server keeps from one text file. */
export const MAX_TEXT_CHARS = 200_000;
/** Longest message text the server accepts; longer text is sent as a script file. */
export const MAX_MESSAGE_CHARS = 60_000;
/** The request body is capped at 10 MB of JSON; keep attachments safely under it. */
export const MAX_PAYLOAD_CHARS = 9_000_000;
const MAX_TEXTAREA_PX = 240;

const TEXT_TYPES = new Set(['text/plain', 'text/markdown', 'text/x-markdown']);
const TEXT_EXT = /\.(txt|md|markdown|text|fountain)$/i;
// .docx/.pdf/.fdx need in-browser extraction (mammoth/pdf.js/XML); the rest are plain text.
const RICH_SCRIPT_KINDS = new Set(['docx', 'pdf', 'fdx']);
// HEIC is deliberately not listed: the iOS picker then hands over JPEG (refs.md §7.4).
const IMAGE_ACCEPT = ACCEPT_ATTR;
const ACCEPT = `${IMAGE_ACCEPT},${SCRIPT_ACCEPT}`;
const ResearchPanel = lazy(() => import('./ResearchPanel').then((module) => ({ default: module.ResearchPanel })));
// dr-chatlink: "From a chat" loads Chat's local store only when the person opens it.
const FromChatSheet = lazy(() => import('./FromChatSheet').then((module) => ({ default: module.FromChatSheet })));

export type ComposerPanel = 'format' | 'style' | 'quality';

/** A photo's way into the comic's inbox. */
export type ComposerUploadState = 'preparing' | 'queued' | 'uploading' | 'done' | 'failed';

interface ComposerAttachment extends PendingAttachment {
  id: string;
  kind: 'image' | 'text';
  /** Characters in a text attachment (for the chip). */
  chars?: number;
  truncated?: boolean;
  /**
   * Photos: inbox upload state. 'done' carries `inboxPath`; 'failed' goes inline (its `dataUrl` is
   * filled when it fails); undefined = no uploader here, the photo always goes inline.
   */
  upload?: ComposerUploadState;
  inboxPath?: string;
  /** 0..1 while uploading. */
  progress?: number;
  /** Local preview (object URL or data URL). */
  previewUrl?: string;
  /** Why the upload failed (shown on its row). */
  error?: string;
  /** The server stored it but it looks like a photo already in the inbox. */
  near?: boolean;
  /**
   * This box stored that inbox copy itself (kept on the photo, so it still holds once the photo is back from a draft
   * and the upload pipeline that knew it has gone): taking the photo out deletes the copy. A reused copy never is.
   */
  owned?: boolean;
  /** Quick-assign: who/what this photo is (undefined = the director decides). */
  target?: AttachmentTarget;
  /** Its row (failed / looks-the-same) was dismissed; the photo stays in the message. */
  quiet?: boolean;
}

/** Photos still on their way in (Send waits for them). */
export const isUploadBusy = (state: ComposerUploadState | undefined): boolean => state === 'preparing' || state === 'queued' || state === 'uploading';

/** A data: URL as a Blob (the downscaled photo is what goes to the inbox, not the 12 MB original). */
export const dataUrlToBlob = (dataUrl: string): Blob | null => {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
  if (!m) return null;
  try {
    const type = m[1] || 'application/octet-stream';
    if (!m[2]) return new Blob([decodeURIComponent(m[3])], { type });
    const bin = atob(m[3]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type });
  } catch {
    return null;
  }
};

/** The focus chip's words for a selection ("Page 3 · 2 balloons"). */
export const selectionLabel = (
  doc: { pages: { id: string; n: number }[] } | null | undefined,
  sel: { pageId: string; lineIds: string[]; panelN?: number } | null | undefined
): string | null => {
  if (!doc || !sel?.pageId) return null;
  const page = doc.pages.find((p) => p.id === sel.pageId);
  if (!page) return null;
  const n = sel.lineIds?.length || 0;
  const detail = n ? ` · ${n} ${n === 1 ? 'balloon' : 'balloons'}` : typeof sel.panelN === 'number' ? ` · panel ${sel.panelN}` : '';
  return `Page ${page.n}${detail}`;
};

/** A message that didn't go, handed back to the box ("Edit" on a failed message): its words, files and photos. */
export interface ComposerRestore {
  text: string;
  /** What travelled inside the message: scripts, and photos that couldn't upload. */
  attachments?: PendingAttachment[];
  /** Photos already in the comic's inbox. */
  inboxPaths?: string[];
  /** Who each photo was (aligned with the photos as sent: inline ones first, then inbox ones). */
  attachmentTargets?: AttachmentTarget[];
}

export interface StudioComposerHandle {
  readDraft?(): string;
  focus(): void;
  addFiles(files: FileList | File[]): void;
  openPanel(panel: ComposerPanel | null): void;
  /** Put a message back in the box, after any draft already there (never over it). */
  restore?(message: ComposerRestore): void;
  /**
   * Start a take in this box's own mic, as a tap on the mic does (the phone's Director Dock: press, hold, let go). Call
   * it inside the person's gesture. False when it cannot: no voice input here, no comic yet, or the box takes no words
   * right now. The words land in the box; only Send, or Done with "Send when I tap Done" on, sends them.
   */
  dictate?(): boolean;
}

/** A text attachment's length in characters (for its chip), from its data: URL. */
const textCharsOf = (dataUrl: string): number | undefined => {
  const blob = /^data:[^,]*;base64,(.*)$/s.exec(dataUrl);
  try {
    if (!blob) return undefined;
    const bin = atob(blob[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes).length;
  } catch {
    return undefined;
  }
};

/**
 * What a photo keeps once its box has gone (the box's upload pipeline and its blob: previews go with it): a photo
 * still on its way in can't finish, so it leaves the draft and is named; the rest drop a preview that no longer
 * loads (the chip shows the inbox copy, or the photo's own data).
 */
export const settleLeftAttachments = <T extends { kind: string; name: string; upload?: ComposerUploadState; previewUrl?: string }>(
  list: readonly T[]
): { kept: T[]; lost: DraftLoss[] } => {
  const kept: T[] = [];
  const lost: DraftLoss[] = [];
  for (const a of list) {
    if (a.kind === 'image' && isUploadBusy(a.upload)) {
      lost.push({ name: a.name, why: 'upload' });
      continue;
    }
    kept.push(a.previewUrl?.startsWith('blob:') ? { ...a, previewUrl: undefined } : a);
  }
  return { kept, lost };
};

/**
 * "Send when I tap Done": off unless the person turned it on. Only the toggle writes `'true'`, so a stored
 * `'true'` is always their choice and is kept; nothing stored, `'false'` or unreadable storage all mean off.
 */
export const readVoiceAutoSend = (): boolean => {
  try {
    return window.localStorage.getItem(VOICE_AUTOSEND_KEY) === 'true';
  } catch {
    return false;
  }
};

// Spoken words go in where the person left the cursor (insertSpoken.ts: New comic's Simple start uses it too).
export { insertSpoken };

const writeVoiceAutoSend = (on: boolean) => {
  try {
    window.localStorage.setItem(VOICE_AUTOSEND_KEY, on ? 'true' : 'false');
  } catch {
    /* preference just won't persist */
  }
};

const readAs = (file: File, mode: 'dataUrl' | 'text'): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    if (mode === 'dataUrl') reader.readAsDataURL(file);
    else reader.readAsText(file);
  });

/** Anything that claims to be a picture goes to the photo pipeline (which refuses SVG and friends honestly). */
const isImageFile = (f: File) => isSvgFile(f) || f.type.toLowerCase().startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|heic|heif)$/i.test(f.name || '');
const isTextFile = (f: File) => TEXT_TYPES.has(f.type.toLowerCase()) || TEXT_EXT.test(f.name);

const charCount = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10}k chars` : `${n} chars`);

let attachSeq = 0;
const attachId = () => `att_${Date.now().toString(36)}_${(attachSeq += 1)}`;

/** UTF-8 text as a base64 data: URL (btoa alone breaks on non-Latin-1 characters). */
export const textToDataUrl = (text: string, mimeType = 'text/plain'): string => {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${mimeType};base64,${btoa(binary)}`;
};

/**
 * What actually goes to the director: the typed text plus every attachment. Text over
 * the server's message cap becomes a script file (the server saves it as the source)
 * instead of failing the send.
 */
export const buildOutgoing = (text: string, list: PendingAttachment[]): { text: string; attachments: PendingAttachment[] } => {
  let message = text.trim();
  const attachments = list.map(({ name, mimeType, dataUrl }) => ({ name, mimeType, dataUrl }));
  if (message.length > MAX_MESSAGE_CHARS && attachments.filter(a => !a.mimeType.startsWith('image/')).length < MAX_ATTACHMENTS) {
    attachments.push({ name: 'pasted-script.txt', mimeType: 'text/plain', dataUrl: textToDataUrl(message.slice(0, MAX_TEXT_CHARS)) });
    message = '';
  }
  return { text: message, attachments };
};

/**
 * What goes to `studio.send`: the legacy array form unless inbox uploads, photo assignments or a
 * focus ride along. `attachmentTargets` (aligned with the IMAGE attachments in send order: inline
 * photos first, then inbox photos — useStudio.send and the server keep that order) is only sent
 * when at least one photo is assigned.
 */
export const sendArgs = (
  outgoing: { text: string; attachments: PendingAttachment[] },
  inboxPaths: string[],
  focusSelection: boolean,
  attachmentTargets?: AttachmentTarget[],
  input?: 'voice',
  fixed?: number
): [string, SendOptions | PendingAttachment[]] => {
  const targets = attachmentTargets && attachmentTargets.some(Boolean) ? attachmentTargets : undefined;
  const fixes = typeof fixed === 'number' && fixed > 0 ? Math.floor(fixed) : 0;
  if (!inboxPaths.length && !focusSelection && !targets && !input && !fixes) return [outgoing.text, outgoing.attachments];
  return [
    outgoing.text,
    {
      attachments: outgoing.attachments,
      ...(inboxPaths.length ? { inboxPaths } : {}),
      ...(targets ? { attachmentTargets: targets } : {}),
      ...(focusSelection ? { focus: 'selection' as const } : {}),
      ...(input ? { input } : {}),
      ...(fixes ? { fixed: fixes } : {})
    }
  ];
};

/**
 * Whether a message's words came from dictation: the box still holds exactly what the last take left there (an edit
 * after it makes them typed words). The Director then reads them back first (simple-creation.md § The hint).
 */
export const saidAloud = (rawText: string, lastSpoken: string | null): boolean =>
  lastSpoken !== null && !!rawText.trim() && rawText.trim() === lastSpoken.trim();

/** A blob as a data: URL (inline fallback and previews where object URLs don't exist). */
const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsDataURL(blob);
  });

const objectUrlFor = (blob: Blob): string | undefined => {
  try {
    return typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : undefined;
  } catch {
    return undefined;
  }
};
const revokeUrl = (url?: string) => {
  try {
    if (url && url.startsWith('blob:') && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
  } catch {
    /* ignore */
  }
};

const NETWORK_COPY = 'Couldn’t upload yet — it will go with your message instead.';

/** An edge chevron over the chips' faded edge (mouse only; the chips are the controls, so it is hidden from AT). */
const CHEVRON = `absolute top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full ${HAIRLINE} bg-[var(--ds-surface-strong)] text-[var(--ds-muted)] ${SHADOW_SOFT} ${TRANSITION} hover:text-[var(--ds-ink)]`;

/** An upload error the user can't fix by trying again right now. */
const errorInfo = (err: unknown): { kind: string; code: string; message: string; retryable: boolean; aborted: boolean } => {
  const e = (err && typeof err === 'object' ? err : {}) as { kind?: unknown; code?: unknown; message?: unknown; retryable?: unknown; name?: unknown };
  const kind = typeof e.kind === 'string' ? e.kind : '';
  return {
    kind,
    code: typeof e.code === 'string' ? e.code : '',
    message: typeof e.message === 'string' ? e.message : '',
    retryable: e.retryable === true || kind === 'network' || kind === 'server' || kind === 'rate_limit' || kind === 'connection_lost',
    aborted: e.name === 'AbortError' || kind === 'aborted'
  };
};

/** The progress ring over a photo chip: preparing / waiting (spinning), uploading (real %), checking. */
const UploadRing: React.FC<{ name: string; state?: ComposerUploadState; progress?: number }> = ({ name, state, progress }) => {
  const pct = Math.round(Math.max(0, Math.min(1, progress || 0)) * 100);
  const determinate = state === 'uploading';
  const checking = determinate && pct >= 95;
  const label =
    state === 'preparing' ? `Preparing ${name}` : state === 'queued' ? `Waiting to upload ${name}` : checking ? `Checking ${name}` : `Uploading ${name}`;
  const r = 19;
  const c = 2 * Math.PI * r;
  const spin = !determinate || checking;
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      {...(determinate ? { 'aria-valuenow': pct } : {})}
      className="absolute inset-0 grid place-items-center bg-black/25"
    >
      <svg viewBox="0 0 48 48" className={cx('h-9 w-9', spin && 'animate-spin motion-reduce:animate-none')} aria-hidden focusable="false">
        <circle cx="24" cy="24" r={r} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="4" />
        <circle
          cx="24"
          cy="24"
          r={r}
          fill="none"
          stroke="#fff"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={spin ? c * 0.72 : c * (1 - Math.max(0.06, pct / 100))}
          transform="rotate(-90 24 24)"
          className="transition-[stroke-dashoffset] duration-200 motion-reduce:transition-none"
        />
      </svg>
    </span>
  );
};

export interface StudioComposerProps {
  studio: ComicStudioController;
  apiRef?: React.Ref<StudioComposerHandle>;
  className?: string;
  /**
   * 'docked' (default): the conversation's composer — listens to the composer bus and ⌘/Ctrl+K.
   * 'sheet': a second composer inside the phone Board's "Ask the Director…" sheet — no global
   * listeners (the docked one owns them), panels always open as bottom sheets.
   */
  variant?: 'docked' | 'sheet';
  /** A message went out (the phone sheet closes itself). */
  onSent?: () => void;
  /** Placeholder override (the sheet: "Ask the director about this board…"). */
  placeholder?: string;
  /** An App-owned, project-scoped first draft. This prefills only; sending remains explicit. */
  initialIdea?: ComposerSeed;
  onInitialIdeaConsumed?: (id: string) => void;
}

/**
 * A project-scoped first draft for the message box: a new comic's first idea, or the notes the assistant saved for this
 * comic's Director (services/assistantStory.ts). `hint` is the box's prompt (its placeholder once the words are cleared);
 * `keepUntilSent` holds the consume call back until a message goes from this box, so a comic opened and left without
 * Send gets the draft again.
 */
export interface ComposerSeed {
  id: string;
  text: string;
  hint?: string;
  keepUntilSent?: boolean;
  /**
   * A seed made of parts (the assistant's notes, one per reply, the last one's id the seed's): a draft that already
   * holds some of them gets only the new ones, after its words.
   */
  parts?: ReadonlyArray<{ id: string; text: string }>;
  /**
   * New comic's Make my comic (KID-4, simple-creation.md § Make my comic): the seed goes out as the comic's first message
   * once the comic is open, with no second tap: `start` marks it a Simple start (the hint), `inboxPaths` are the drawings
   * New comic already uploaded, `dropped` how many could not come along (said once). Refused (rare: the comic is new and
   * nothing waits), the words and the drawings come back into the box to send by hand. `fixed`: how many words typing
   * help fixed in New comic's box (KID-5), sent as hint.fixed.
   */
  send?: { start?: 'simple'; inboxPaths?: readonly string[]; dropped?: number; fixed?: number };
}

export const StudioComposer: React.FC<StudioComposerProps> = ({ studio, apiRef, className, variant = 'docked', onSent, placeholder: placeholderProp, initialIdea, onInitialIdeaConsumed }) => {
  const { doc, messageBusy, cancelling } = studio;
  const ff = useFormFactor();
  const coarse = ff.coarse;
  const phone = isPhoneLayout(ff.layout);
  const inSheet = variant === 'sheet';
  // Never lose a draft (G20; services/composerDrafts.ts): the words and files in this box are the comic's draft for
  // this account, kept outside the box. Leaving the comic, a reload or the phone sheet closing bring them back; the
  // docked box and the phone Ask sheet keep one each (each has its own upload pipeline). A photo already in the
  // comic's inbox comes back after a reload by its path, if the inbox still has it.
  const draftOwner = React.useContext(DraftOwnerContext);
  const draftScope = React.useMemo(
    () => (draftOwner && doc?.id ? { owner: draftOwner, surface: inSheet ? ('director-ask' as const) : ('director' as const), id: doc.id } : null),
    [draftOwner, doc?.id, inSheet]
  );
  // The comic on screen, for a reload's first read of the draft (which photos the inbox still has). The store keeps this
  // codec after the box goes (a late save still needs its inbox paths), so the box lets go of the comic when it
  // unmounts: a session that opens many comics never holds on to each one's last doc.
  const draftDocRef = useRef<typeof doc | null>(doc);
  draftDocRef.current = doc;
  const draftCodec = React.useMemo<DraftCodec<ComposerAttachment>>(
    () => ({
      toRef: (a) => ({
        id: a.id,
        name: a.name,
        ...(a.kind === 'image' && a.upload === 'done' && a.inboxPath ? { inboxPath: a.inboxPath, ...(a.owned ? { owned: true as const } : {}) } : {})
      }),
      fromRef: (ref) => {
        // Only a box on screen reads a reload's draft, with its comic loaded (the draft is keyed by the comic's id).
        const d = draftDocRef.current;
        if (!ref.inboxPath || !d) return null;
        const photo = refInboxOf(d).find((r) => r.path === ref.inboxPath);
        if (!photo) return null;
        return {
          id: ref.id,
          kind: 'image',
          name: photo.name || ref.name,
          mimeType: 'image/webp',
          dataUrl: '',
          inboxPath: ref.inboxPath,
          upload: 'done',
          ...(ref.owned ? { owned: true } : {})
        };
      }
    }),
    []
  );
  const boxDraft = useComposerDraft<ComposerAttachment>(draftScope, draftCodec);
  const text = boxDraft.draft.text;
  const setText = boxDraft.setText;
  const boxDraftRef = useRef(boxDraft);
  boxDraftRef.current = boxDraft;
  /** The last prefill and the box's text right after it: a new prefill takes its place while nobody has typed. */
  const lastPrefill = useRef<PlacedPrefill | null>(null);
  // The box as the last dictation take left it (saidAloud): a message sent unchanged from it came in by voice.
  const lastSpoken = useRef<string | null>(null);
  const consumedIdeas = useRef(new Set<string>());
  const optionsHeadingId = useId();
  /** A keepUntilSent seed now in the box: consumed once a message from this box is sent or queued. */
  const seedInBox = useRef<string | null>(null);
  const onSeedConsumed = useRef(onInitialIdeaConsumed);
  onSeedConsumed.current = onInitialIdeaConsumed;
  const attachments = boxDraft.draft.attachments;
  const setAttachments = boxDraft.setAttachments;
  const [panel, setPanel] = useState<ComposerPanel | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [savedPhotosOpen, setSavedPhotosOpen] = useState(false);
  // "From my comics and images" (STY-4): the "Use a look from…" sheet, where the drawings flag is on.
  const [sourceOpen, setSourceOpen] = useState(false);
  const [researchOpen, setResearchOpen] = useState(false);
  const [fromChatOpen, setFromChatOpen] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [autoSend, setAutoSend] = useState<boolean>(() => (typeof window === 'undefined' ? false : readVoiceAutoSend()));
  // Inside the iOS app that takes dictation itself (bridge v2), the mic is the app's ('app'), or the app says it cannot
  // now ('keyboard', the mic then says so in one line): the browser's own dictation choice never shows there.
  const appDictation = useAppDictation();
  const appOwnsVoice = appDictation === 'app' || appDictation === 'keyboard';
  const [pageVoiceOk] = useState<boolean>(() => {
    try {
      return voiceInputSupported();
    } catch {
      return false;
    }
  });
  const voiceOk = pageVoiceOk || appOwnsVoice;

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /** The composer box (text area and toolbar): the mic's boxes open above it, never over the words. */
  const composerBoxRef = useRef<HTMLDivElement>(null);
  /** The box's own mic, so the phone's Director Dock can start a take inside its own gesture (handle.dictate). */
  const dictationRef = useRef<DictationControl | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const scriptInputRef = useRef<HTMLInputElement>(null);
  const plusRef = useRef<HTMLButtonElement>(null);
  const researchRef = useRef<HTMLButtonElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  /** The toolbar row, its tools (+, Research, mic, voice toggle) and its action group (Stop, Queue, Send). */
  const toolbarRef = useRef<HTMLDivElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  const dragDepth = useRef(0);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Measured on the COMPOSER, not the window: a 290 px chat pane on a tablet is as tight as a phone (composerFit.ts).
  // Not roomy: shorter placeholder; the quality chip lives in the header / ⋯ menu. Narrow: Research moves into +, and
  // the chips get their own row; wider, they share the toolbar row only when their natural width fits there.
  const [rootSizeRef, rootSize] = useElementSize<HTMLDivElement>();
  // Short windows (phones in landscape, `single-rail`): the box and the controls share one row.
  const inlineRow = ff.layout === 'single-rail';
  // A phone in portrait under SHORT_PHONE_PX tall (the iPhone SE, most phones in a browser): the docked composer never
  // gives Format and Style a row of their own; they are rows of + instead, so the message list keeps its 45 %. The
  // height is the keyboard-less one (useFormFactor), so the layout never flips while you type.
  const shortPhone = !inSheet && phone && !inlineRow && ff.height > 0 && ff.height < SHORT_PHONE_PX;
  const [natural, setNatural] = useState<{ row: number; tools: number; chips: number }>({ row: 0, tools: 0, chips: 0 });
  const fit = composerFit({ width: rootSize.width, phone, inlineRow, shortPhone, ...natural });
  // While the chips live in + their strip is hidden and measures 0: their last width is kept (else they would read as
  // fitting, come back, and leave again on the next measure).
  const optionsInMenuRef = useRef(fit.optionsInMenu);
  optionsInMenuRef.current = fit.optionsInMenu;
  const roomy = fit.roomy;
  // From 1024 px the header has no quality chip: this composer's chip is quality's one on-screen home (DC-1 #3, D10),
  // so it never hides, even in a composer narrower than ROOMY_PX (a compact "{Tier}" + lock there).
  const qualityHome = !inSheet && composerIsQualityHome(phone, ff.width);
  // The young and simple voices (KID-3): no Quality or Format chip, the mic first, "Book shape" in +.
  const { voice } = useVoice({ caps: studio.caps, doc });
  const calm = !!doc && (voice === 'young' || voice === 'simple');
  // Typing help (KID-5, voice-dictation.md § Typing help): small typos fixed on the device after a pause, never the
  // comic's own cast and place names; "Fix my typing" in Preferences turns it off. How many fixes a message carries
  // goes with it as hint.fixed (a count only: it shapes the Director's voice, nothing else).
  const typingOn = useTypingHelpOn();
  const typingProtect = useMemo(
    () => protectedWordsOf([...(doc?.cast ?? []).map((c) => c.name), ...(doc?.places ?? []).map((p) => p.name)]),
    [doc?.cast, doc?.places]
  );
  const typing = useTypingHelp({ ref: textareaRef, enabled: typingOn && !!doc, protect: typingProtect, lang: doc?.format.language, value: text });
  const typingRef = useRef(typing);
  typingRef.current = typing;
  // On touch, under ROOMY_PX (400: the voice toggle lives in it), under STACK_PX (420: Research lives in it) or with
  // saved photos to offer, + opens the attach sheet; a mouse on a wider composer gets the file dialog directly.
  const savedPhotos = doc ? refInboxOf(doc).filter((photo) => canServeToOwner(photo)) : [];
  const attachSheet = coarse || calm || fit.researchInMenu || fit.optionsInMenu || !roomy || savedPhotos.length > 0;
  // The chip row scrolls sideways when even its own row is too narrow — fade the clipped edge so it reads as "more"
  // (the board's edge-clip hook and fade: one implementation for every sideways strip).
  const { clip: chipsClipped, measure: measureClip } = useEdgeClip(chipsRef, []);
  // The action group at its widest in this mode (Stop + Queue while a turn runs with the queue on): the chips decide
  // their row against it, so they do not jump to their own row on every send and back at the end of every turn.
  const actionsReserve = actionGroupReserve({ queueMode: Array.isArray(studio.queue), coarse, roomy });
  // The natural widths composerFit compares. Each is the same whichever row the chips sit on (the chips and the
  // controls never shrink), and the action group counts at its widest, so the decision cannot flip back and forth.
  const measureFit = useCallback(() => {
    const row = toolbarRef.current;
    const tools = toolsRef.current;
    const actions = actionsRef.current;
    if (!row || !tools || !actions) return;
    const hidden = optionsInMenuRef.current;
    const measured = {
      row: row.clientWidth,
      tools: tools.getBoundingClientRect().width + Math.max(actions.getBoundingClientRect().width, actionsReserve),
      chips: hidden ? null : contentWidthOf(chipsRef.current)
    };
    setNatural((prev) => {
      const next = { ...measured, chips: measured.chips ?? prev.chips };
      return Math.abs(prev.row - next.row) < 0.5 && Math.abs(prev.tools - next.tools) < 0.5 && Math.abs(prev.chips - next.chips) < 0.5 ? prev : next;
    });
  }, [actionsReserve]);
  const measureLayout = useCallback(() => {
    measureClip();
    measureFit();
  }, [measureClip, measureFit]);
  // Before the first paint (no flash of a clipped Send), then whenever the row, the tools or a chip changes size
  // (a split drag, a rotation, a longer style name, a web font arriving).
  useLayoutEffect(() => {
    measureLayout();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measureLayout());
    const strip = chipsRef.current;
    for (const el of [strip, toolbarRef.current, toolsRef.current, actionsRef.current, ...(strip ? Array.from(strip.children) : [])]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [measureLayout]);
  // Chip labels change width (style name, page count, tier) and the row moves when the chips stack or unstack.
  useLayoutEffect(measureLayout, [measureLayout, roomy, calm, fit.stackChips, fit.researchInMenu, fit.optionsInMenu, doc?.style.name, doc?.style.status, doc?.settings.quality, doc?.format.pageAspect, doc?.format.pageCount]);
  // A mouse wheel turned over the chips scrolls them sideways while they overflow (a trackpad swipe and Shift+wheel
  // already do); at either end the wheel goes back to the page, and Ctrl/⌘ + wheel or a pinch still zooms it.
  // Non-passive, so the page does not scroll as well.
  useEffect(() => {
    const el = chipsRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const dx = wheelToHorizontal(e, el);
      if (!dx) return;
      e.preventDefault();
      el.scrollLeft += dx;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);
  /** An edge chevron (mouse only): about a strip's width at a time, smoothly unless motion is reduced. */
  const scrollChips = (dir: -1 | 1) => {
    const el = chipsRef.current;
    if (!el) return;
    const left = dir * Math.max(80, Math.round(el.clientWidth * 0.7));
    if (typeof el.scrollBy === 'function') el.scrollBy({ left, behavior: ff.reducedMotion ? 'auto' : 'smooth' });
    else el.scrollLeft += left;
  };

  const ready = !!doc;
  const hasContent = text.trim().length > 0 || attachments.length > 0;
  // Photos still uploading hold Send (the server only takes inbox paths that exist).
  const uploadsBusy = attachments.some((a) => a.kind === 'image' && isUploadBusy(a.upload));
  // Live queue (plan §3 A1): the controller exposes `queue` only while the queue is on. Then a locked turn (the director
  // working, or a plan_pages run) takes notes into Up next instead of refusing them.
  const queueMode = Array.isArray(studio.queue);
  const locked = queueMode ? (studio.turnLocked ?? messageBusy) : messageBusy;
  const queueing = queueMode && locked;
  // The box never locks while the Director works (ag-queue: the queue is on for every creator), so canSend reads no lock:
  // a locked turn queues the note. Only with the queue switched off (the kill switch) does sendNow's one guard refuse.
  const canSend = ready && hasContent && !uploadsBusy;
  // The phone sheet has no activity line: renders still drawing after the reply get their Stop here.
  const stopDrawing = inSheet && ready && !messageBusy && studio.renderingTotal > 0;

  // The page-editor selection rides along as the message's focus ("Page 3 · 2 balloons") until the
  // user dismisses the chip; a new selection brings the chip back.
  const selection = studio.selection ?? null;
  const focusText = selectionLabel(doc, selection);
  const selectionKey = selection ? `${selection.pageId}|${(selection.lineIds || []).join(',')}|${selection.panelN ?? ''}` : '';
  const [dismissedFocus, setDismissedFocus] = useState<string | null>(null);
  const focusActive = !!focusText && dismissedFocus !== selectionKey;

  const autoGrow = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    let cap = MAX_TEXTAREA_PX;
    try {
      const mh = parseFloat(getComputedStyle(el).maxHeight);
      if (Number.isFinite(mh) && mh > 0) cap = Math.min(cap, mh);
    } catch {
      /* jsdom */
    }
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, cap)}px`;
  }, []);

  // Re-measure when the composer's width changes (split drag, rotation) — visualqa P1-2.
  const lastWidth = useRef(0);
  useEffect(() => {
    if (Math.abs(rootSize.width - lastWidth.current) < 0.5) return;
    lastWidth.current = rootSize.width;
    autoGrow();
  }, [rootSize.width, autoGrow]);

  const focusEnd = useCallback(() => {
    const place = (el: HTMLTextAreaElement) => {
      autoGrow();
      const end = el.value.length;
      try {
        el.setSelectionRange(end, end);
      } catch {
        /* some input types don't support selection */
      }
    };
    // Focus synchronously when we can: iOS only raises the keyboard for a focus() inside the tap.
    const now = textareaRef.current;
    if (now && !now.disabled) {
      try {
        now.focus({ preventScroll: true });
      } catch {
        now.focus();
      }
    }
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      if (document.activeElement !== el) el.focus();
      place(el);
    });
  }, [autoGrow]);

  useEffect(() => {
    // A seed that sends itself (Make my comic) is the effect below's.
    if (!doc || !initialIdea || initialIdea.send || inSheet) return;
    const key = `${doc.id}:${initialIdea.id}`;
    if (consumedIdeas.current.has(key)) return;
    consumedIdeas.current.add(key);
    // A person may have started typing while the project loaded, or come back to a draft: keep it, and put a seed in
    // a draft only once (the notes the assistant saved stay until a message goes, so a draft that already holds them,
    // even edited or cleared by hand, never gets them again). Notes saved since the draft took the earlier ones go in
    // on their own, after the words: never the heading or an earlier note a second time.
    const seedId = initialIdea.id;
    const seedText = initialIdea.text;
    const parts = initialIdea.parts ?? [];
    boxDraftRef.current.update((d) => {
      if (d.seeds.includes(seedId)) return d;
      const fresh = parts.filter((p) => !d.seeds.includes(p.id));
      if (parts.length && !fresh.length) return { ...d, seeds: [...d.seeds, seedId] };
      const add = fresh.length < parts.length ? fresh.map((p) => p.text).join('\n\n') : seedText;
      const ids = [seedId, ...fresh.map((p) => p.id).filter((id) => id !== seedId)];
      return { ...d, text: withPrefill(d.text, add), seeds: [...d.seeds, ...ids] };
    });
    lastPrefill.current = null;
    setHint(initialIdea.hint ?? 'Your idea is ready. Review it, then Send to the Director.');
    if (initialIdea.keepUntilSent) seedInBox.current = initialIdea.id;
    else onInitialIdeaConsumed?.(initialIdea.id);
    focusEnd();
  }, [doc?.id, initialIdea, inSheet, onInitialIdeaConsumed, focusEnd]);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 7000);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    []
  );

  // Files that could not come back with the draft (the page reloaded, or a photo was still uploading when the box
  // closed) are named once, so nothing goes missing without a word.
  const lostFiles = boxDraft.draft.lost;
  useEffect(() => {
    const words = draftLostNotice(lostFiles);
    if (!words) return;
    showNotice(words);
    boxDraftRef.current.clearLost();
  }, [lostFiles, showNotice]);

  // ── Files ──────────────────────────────────────────────────────────────────

  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const docRef = useRef(doc);
  docRef.current = doc;
  const studioRef = useRef(studio);
  studioRef.current = studio;
  const showNoticeRef = useRef(showNotice);
  showNoticeRef.current = showNotice;

  /**
   * Per-photo runtime (not render state): the picked file, the prepared upload body, its hash,
   * the inbox path once stored, and the abort handle. A photo is "alive" while it has an entry.
   */
  const runtime = useRef(
    new Map<
      string,
      {
        file: File;
        name: string;
        blob?: Blob;
        hash?: string;
        inboxPath?: string;
        /**
         * This composer stored that inbox copy itself. A REUSED copy (already waiting in the inbox, or
         * the server's `duplicateOf`) may belong to the other composer or to a failed message's
         * "Try again", so taking the photo out of this message must not delete it.
         */
        owned?: boolean;
        ctrl?: AbortController;
        attempts: number;
        preview?: string;
      }
    >()
  );
  const prepQueue = useRef<string[]>([]);
  const preparingNow = useRef(false);
  const uploadQueue = useRef<string[]>([]);
  const uploadingNow = useRef(0);
  /** Rows for photos that never became attachments (refused, didn't fit, couldn't be read). */
  const [rows, setRows] = useState<UploadItem[]>([]);
  const mountedRef = useRef(true);

  const patchAtt = useCallback((id: string, p: Partial<ComposerAttachment>) => {
    if (!mountedRef.current) return;
    setAttachments((prev) => prev.map((a) => (a.id === id ? { ...a, ...p } : a)));
  }, []);

  const addRow = useCallback((row: Omit<UploadItem, 'owner' | 'progress' | 'attempts'>) => {
    if (!mountedRef.current) return;
    const item: UploadItem = { owner: { kind: 'inbox' }, progress: 0, attempts: 0, ...row };
    setRows((prev) => [...prev.filter((r) => r.id !== row.id), item].slice(-MAX_IMAGES));
  }, []);

  /** Drop the comic's inbox copy of a photo the user took out (the inbox also prunes itself after 24 h). */
  const dropInboxCopy = useCallback((path: string | undefined) => {
    const projectId = docRef.current?.id;
    if (!path || !projectId) return;
    // Another photo of this message may still use the same stored copy (a re-added duplicate).
    for (const rt of runtime.current.values()) if (rt.inboxPath === path) return;
    void deleteInboxRef(projectId, path).catch(() => undefined);
  }, []);

  /** Take a photo out of the message (and out of the pipeline). */
  const forget = useCallback((id: string) => {
    const rt = runtime.current.get(id);
    runtime.current.delete(id);
    rt?.ctrl?.abort();
    revokeUrl(rt?.preview);
    prepQueue.current = prepQueue.current.filter((x) => x !== id);
    uploadQueue.current = uploadQueue.current.filter((x) => x !== id);
    if (mountedRef.current) setAttachments((prev) => prev.filter((a) => a.id !== id));
    return rt;
  }, []);

  // Abort in-flight uploads and free previews when the composer goes away. The draft stays (G20): what it can keep
  // without this box's pipeline stays in it, and a photo that was still on its way in is named for next time.
  useEffect(() => {
    mountedRef.current = true;
    draftDocRef.current = docRef.current;
    const map = runtime.current;
    return () => {
      mountedRef.current = false;
      map.forEach((rt) => {
        rt.ctrl?.abort();
        revokeUrl(rt.preview);
      });
      map.clear();
      boxDraftRef.current.update((d) => {
        const { kept, lost } = settleLeftAttachments(d.attachments);
        if (!lost.length && kept.every((a, i) => a === d.attachments[i])) return d;
        return { ...d, attachments: kept, lost: lost.length ? [...d.lost, ...lost] : d.lost };
      });
      // The store keeps this box's codec for a late save; it must not keep the comic too.
      draftDocRef.current = null;
    };
  }, []);

  /** Another photo of this message already uses that inbox path. */
  const pathTaken = (path: string, exceptId: string) => {
    if (attachmentsRef.current.some((a) => a.id !== exceptId && a.inboxPath === path)) return true;
    for (const [id, rt] of runtime.current) if (id !== exceptId && rt.inboxPath === path) return true;
    return false;
  };

  /** A failed upload keeps the photo: it travels inline with the message (as before). */
  const failToInline = useCallback(
    async (id: string, message: string) => {
      const rt = runtime.current.get(id);
      if (!rt) return;
      let dataUrl = '';
      try {
        dataUrl = await blobToDataUrl(rt.blob || rt.file);
      } catch {
        /* unreadable: the row says so and the photo can be removed */
      }
      if (!runtime.current.has(id)) return;
      patchAtt(id, { upload: 'failed', error: dataUrl ? message : 'Couldn’t read this photo — remove it and add it again.', dataUrl, mimeType: (rt.blob || rt.file).type || 'image/jpeg', progress: 0 });
    },
    [patchAtt]
  );

  const pumpUploads = useCallback(() => {
    while (uploadingNow.current < MAX_PARALLEL_UPLOADS && uploadQueue.current.length) {
      const id = uploadQueue.current.shift()!;
      const rt = runtime.current.get(id);
      if (!rt?.blob) continue;
      uploadingNow.current += 1;
      // eslint-disable-next-line @typescript-eslint/no-use-before-define
      void uploadOne(id).finally(() => {
        uploadingNow.current -= 1;
        pumpUploads();
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const uploadOne = useCallback(
    async (id: string): Promise<void> => {
      const rt = runtime.current.get(id);
      const upload = studioRef.current.uploadRef;
      if (!rt?.blob || typeof upload !== 'function') return;
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
      rt.ctrl = ctrl;
      rt.attempts += 1;
      patchAtt(id, { upload: 'uploading', progress: 0, error: undefined });
      try {
        const res = await upload(rt.blob, { kind: 'inbox' }, {
          name: rt.name,
          ...(rt.hash ? { hash: rt.hash } : {}),
          ...(ctrl ? { signal: ctrl.signal } : {}),
          onProgress: (f) => {
            if (runtime.current.has(id)) patchAtt(id, { progress: Math.max(0, Math.min(1, f)) });
          }
        });
        const stored = res?.ref?.path;
        // An exact duplicate of a photo already in the inbox: use that copy (free, no second upload).
        const path = stored || res?.duplicateOf;
        if (!runtime.current.has(id)) {
          // Removed while it was uploading: don't leave the new copy behind.
          if (stored && !res?.duplicateOf) dropInboxCopy(stored);
          return;
        }
        if (!path) {
          await failToInline(id, 'Couldn’t add that photo to the comic — it will go with your message instead.');
          return;
        }
        if (pathTaken(path, id)) {
          // Stored all the same (the message already holds that copy).
          ackAppMedia(rt.file);
          forget(id);
          showNoticeRef.current(`${rt.name} is already in this message.`);
          return;
        }
        rt.inboxPath = path;
        rt.owned = !!stored && !res?.duplicateOf;
        patchAtt(id, { upload: 'done', inboxPath: path, progress: 1, near: !!stored && res?.notice?.kind === 'near_duplicate', owned: rt.owned });
        // Stored: a photo the iOS app handed over can go from its temporary copies (bridge v2 `media.ack`).
        ackAppMedia(rt.file);
      } catch (err) {
        if (!runtime.current.has(id)) return;
        const e = errorInfo(err);
        if (e.aborted) return;
        // Refused by the content rules: out of the message, with an honest row (never re-sent inline to fail later).
        if (e.kind === 'content_policy' || e.code === 'CONTENT_POLICY' || e.code === 'SAFETY_BLOCKED') {
          // It would be refused again: the iOS app need not keep its copy to offer it back (bridge v2 `media.ack`).
          ackAppMedia(rt.file);
          forget(id);
          addRow({ id, name: rt.name, state: 'rejected', message: e.message ? `Not added — ${e.message.replace(/^./, (c) => c.toLowerCase())}` : BLOCKED_COPY });
          return;
        }
        // The inbox (or the comic) is full: say so; nothing was stored.
        if (e.kind === 'limit' || e.code === 'LIMIT') {
          forget(id);
          addRow({ id, name: rt.name, state: 'over_cap', message: e.message || 'This comic can’t take more photos right now — send or remove some first.' });
          return;
        }
        // One calm automatic retry for a network blip or a busy server; then the photo goes inline.
        if (e.retryable && rt.attempts < 2) {
          patchAtt(id, { upload: 'queued', progress: 0 });
          await new Promise<void>((resolve) => setTimeout(resolve, 1500));
          if (!runtime.current.has(id)) return;
          uploadQueue.current.push(id);
          return;
        }
        await failToInline(id, e.kind === 'network' || e.kind === 'connection_lost' || !e.message ? NETWORK_COPY : `${e.message} It will go with your message instead.`);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [patchAtt, failToInline, forget, addRow, dropInboxCopy]
  );

  const pumpPrepare = useCallback(async () => {
    if (preparingNow.current) return;
    preparingNow.current = true;
    try {
      while (prepQueue.current.length) {
        const id = prepQueue.current.shift()!;
        const rt = runtime.current.get(id);
        if (!rt) continue;
        try {
          const img = await prepareImageFile(rt.file);
          if (!runtime.current.has(id)) continue;
          // The same picture twice in one message: keep the first (the iOS app's second copy is not needed).
          if (img.hash && [...runtime.current].some(([other, r]) => other !== id && r.hash === img.hash)) {
            ackAppMedia(rt.file);
            forget(id);
            showNoticeRef.current(`${rt.name} is already in this message.`);
            continue;
          }
          rt.blob = img.blob;
          rt.hash = img.hash;
          const preview = objectUrlFor(img.blob) || (await blobToDataUrl(img.blob).catch(() => ''));
          if (!runtime.current.has(id)) {
            revokeUrl(preview);
            continue;
          }
          rt.preview = preview;
          // Already in this comic's inbox (added earlier, not sent yet): reuse that copy — free.
          const inboxDoc = docRef.current;
          const known = img.hash && inboxDoc ? refInboxOf(inboxDoc).find((r) => r.hash === img.hash) : undefined;
          if (known && !pathTaken(known.path, id)) {
            rt.inboxPath = known.path;
            patchAtt(id, { upload: 'done', inboxPath: known.path, progress: 1, previewUrl: preview, mimeType: img.mimeType });
            // Already stored in this comic: the app's copy can go.
            ackAppMedia(rt.file);
            continue;
          }
          if (typeof studioRef.current.uploadRef !== 'function') {
            // No uploader (an older controller): the photo travels inline, already shrunk.
            const dataUrl = await blobToDataUrl(img.blob).catch(() => '');
            if (runtime.current.has(id)) patchAtt(id, { upload: undefined, dataUrl, previewUrl: preview, mimeType: img.mimeType });
            continue;
          }
          patchAtt(id, { upload: 'queued', previewUrl: preview, mimeType: img.mimeType, progress: 0 });
          uploadQueue.current.push(id);
          pumpUploads();
        } catch (err) {
          if (!runtime.current.has(id)) continue;
          forget(id);
          addRow({ id, name: rt.name, state: 'failed', retryable: false, message: err instanceof Error && err.message ? err.message : 'That file couldn’t be opened as an image.' });
        }
      }
    } finally {
      preparingNow.current = false;
    }
  }, [patchAtt, pumpUploads, forget, addRow]);

  const stageFiles = useCallback(
    async (input: FileList | File[]) => {
      const files = Array.from(input || []);
      if (!files.length) return;
      const problems: string[] = [];
      const added: ComposerAttachment[] = [];
      let images = attachmentsRef.current.filter((a) => a.kind === 'image').length;
      let texts = attachmentsRef.current.filter((a) => a.kind === 'text').length;
      let payload = attachmentsRef.current.filter((a) => a.kind === 'text').reduce((n, a) => n + a.dataUrl.length, 0);
      const fits = (dataUrl: string, name: string) => {
        if (payload + dataUrl.length > MAX_PAYLOAD_CHARS) {
          problems.push(`${name} doesn't fit — one message can carry about 9 MB of text files. Send it in the next message`);
          return false;
        }
        return true;
      };
      for (const file of files) {
        if (isImageFile(file)) {
          if (images >= MAX_IMAGES) {
            if (!problems.some((p) => p.startsWith('Up to'))) problems.push(`Up to ${MAX_IMAGES} photos per message — send these, then add more`);
            continue;
          }
          const name = file.name || 'photo.jpg';
          // Cheap checks first (type, the 40 MB original limit) — the honest reason, before any work.
          const refused = await quickReject(file);
          if (refused) {
            addRow({ id: attachId(), name, state: 'failed', retryable: false, message: refused });
            continue;
          }
          const att: ComposerAttachment = { id: attachId(), kind: 'image', name, mimeType: file.type || 'image/jpeg', dataUrl: '', upload: 'preparing', progress: 0 };
          runtime.current.set(att.id, { file, name, attempts: 0 });
          prepQueue.current.push(att.id);
          added.push(att);
          images += 1;
        } else if (isTextFile(file)) {
          if (texts >= MAX_ATTACHMENTS) {
            problems.push(`Up to ${MAX_ATTACHMENTS} files per message`);
            continue;
          }
          try {
            const content = (await readAs(file, 'text')).replace(/\r\n?/g, '\n');
            if (!content.trim()) {
              problems.push(`${file.name} is empty`);
              continue;
            }
            const truncated = content.length > MAX_TEXT_CHARS;
            const kept = truncated ? content.slice(0, MAX_TEXT_CHARS) : content;
            const mimeType = /\.(md|markdown)$/i.test(file.name) ? 'text/markdown' : 'text/plain';
            const dataUrl = textToDataUrl(kept, mimeType);
            if (!fits(dataUrl, file.name || 'That file')) continue;
            added.push({ id: attachId(), kind: 'text', name: file.name || 'script.txt', mimeType, dataUrl, chars: kept.length, truncated });
            payload += dataUrl.length;
            texts += 1;
            if (truncated) problems.push(`${file.name} was trimmed to the first ${charCount(MAX_TEXT_CHARS)}`);
          } catch {
            problems.push(`Couldn't read ${file.name}`);
          }
        } else if (RICH_SCRIPT_KINDS.has(scriptKindOf(file.name, file.type) || '')) {
          if (texts >= MAX_ATTACHMENTS) {
            problems.push(`Up to ${MAX_ATTACHMENTS} files per message`);
            continue;
          }
          // .docx / .pdf / .fdx — extract to plain text in the browser, then upload the text.
          try {
            const imported = await importScriptFile(file);
            const dataUrl = textToDataUrl(imported.text, 'text/plain');
            if (!fits(dataUrl, file.name || 'That script')) continue;
            added.push({ id: attachId(), kind: 'text', name: `${imported.name}.txt`, mimeType: 'text/plain', dataUrl, chars: imported.text.length, truncated: imported.truncated });
            payload += dataUrl.length;
            texts += 1;
            if (imported.truncated) problems.push(`${file.name} was trimmed to the first ${charCount(MAX_TEXT_CHARS)}`);
          } catch (err) {
            problems.push(err instanceof ScriptImportError ? err.message : `Couldn't read ${file.name}`);
          }
        } else {
          problems.push(`${file.name || 'That file'} isn't supported — use JPG, PNG, WebP, GIF or AVIF photos, or .txt/.md/.docx/.pdf/.fdx/.fountain scripts`);
        }
      }
      if (added.length) {
        if (!mountedRef.current) return;
        attachmentsRef.current = [...attachmentsRef.current, ...added];
        setAttachments((prev) => [...prev, ...added]);
        void pumpPrepare();
      }
      if (problems.length) {
        showNotice(`${problems[0]}${problems.length > 1 ? ` (+${problems.length - 1} more)` : ''}.`);
      }
      for (const input of [fileInputRef, photoInputRef, cameraInputRef, scriptInputRef]) if (input.current) input.current.value = '';
      // Phones: don't pop the keyboard over the photo the user just picked.
      if (added.length && !coarse) focusEnd();
    },
    [focusEnd, showNotice, pumpPrepare, addRow, coarse]
  );

  const stagedBatches = useRef(Promise.resolve());
  const addFiles = useCallback((input: FileList | File[]) => {
    const files = Array.from(input);
    const run = stagedBatches.current.then(() => mountedRef.current && stageFiles(files));
    stagedBatches.current = run.then(() => undefined, () => undefined);
    return run;
  }, [stageFiles]);

  const removeAttachment = (id: string) => {
    const att = attachmentsRef.current.find((a) => a.id === id);
    const rt = forget(id);
    // Taken out on purpose: the iOS app need not keep its copy to offer it back after a reload (bridge v2 `media.ack`).
    ackAppMedia(rt?.file);
    // Only the copy this composer uploaded: a reused inbox copy is someone else's to keep. A photo back from a draft
    // (the pipeline that uploaded it went with the old box) carries that on itself, unless another photo of this
    // message still uses the same copy.
    if (rt) {
      if (rt.owned) dropInboxCopy(rt.inboxPath);
    } else if (att?.owned && att.inboxPath && !attachmentsRef.current.some((a) => a.id !== id && a.inboxPath === att.inboxPath)) {
      dropInboxCopy(att.inboxPath);
    }
    // Its "Who's this?" menu (or "Assign all" over fewer than two photos) has nothing left to point at.
    setAssigning((cur) => (cur === id || (cur === 'all' && attachmentsRef.current.filter((a) => a.kind === 'image' && a.id !== id).length < 2) ? null : cur));
  };

  const attachSavedPhoto = (photo: RefAsset, index: number) => {
    const id = attachId();
    const name = photo.name || `Saved image ${index + 1}`;
    const previewUrl = studio.urlFor(photo, { width: 96 });
    setAttachments((prev) => {
      if (prev.some((item) => item.inboxPath === photo.path) || prev.filter((item) => item.kind === 'image').length >= MAX_IMAGES) return prev;
      return [...prev, { id, name, kind: 'image', mimeType: 'image/webp', dataUrl: '', inboxPath: photo.path, upload: 'done', previewUrl }];
    });
    setSavedPhotosOpen(false);
  };

  /** Retry a photo whose upload failed (it was going to go inline). */
  const retryAttachment = (id: string) => {
    const rt = runtime.current.get(id);
    if (!rt?.blob) return;
    rt.attempts = 0;
    patchAtt(id, { upload: 'queued', error: undefined, progress: 0, quiet: false });
    uploadQueue.current.push(id);
    pumpUploads();
  };

  // ── Quick-assign ("Who's this?") ──────────────────────────────────────────

  /** Which photo's menu is open ('all' = Assign all…). */
  const [assigning, setAssigning] = useState<string | 'all' | null>(null);
  const assignAnchorRef = useRef<HTMLElement | null>(null);
  const assignAllRef = useRef<HTMLButtonElement>(null);
  const imageAttachments = attachments.filter((a) => a.kind === 'image');
  const assignTo = (target: AttachmentTarget) => {
    const ids = assigning === 'all' ? imageAttachments.map((a) => a.id) : assigning ? [assigning] : [];
    // `null` (let the director decide) clears the choice.
    setAttachments((prev) => prev.map((a) => (ids.includes(a.id) ? { ...a, target: target || undefined } : a)));
    setAssigning(null);
  };

  /** Rows under the photos: refused / didn't fit / couldn't read, plus failed or look-alike photos. */
  const queueItems: UploadItem[] = [
    ...rows,
    ...attachments
      .filter((a) => a.kind === 'image' && !a.quiet && (a.upload === 'failed' || a.near))
      .map(
        (a): UploadItem => ({
          id: a.id,
          name: a.name,
          owner: { kind: 'inbox' },
          progress: 0,
          attempts: 0,
          state: a.upload === 'failed' ? 'failed' : 'near_duplicate',
          message: a.upload === 'failed' ? a.error || NETWORK_COPY : 'Looks the same as a photo you added earlier',
          retryable: a.upload === 'failed' && !!runtime.current.get(a.id)?.blob && typeof studio.uploadRef === 'function',
          ...(a.previewUrl ? { previewUrl: a.previewUrl } : {})
        })
      )
  ];

  /** The ✕ on a chip. The corner position lives on a wrapper: on touch, index.css's
   *  `.tap-target { position: relative }` (unlayered, after the utilities) would override `absolute`
   *  on the button itself and drop the ✕ into the flow under the thumbnail. */
  const removeButton = (a: ComposerAttachment) => (
    <span className="absolute -right-1.5 -top-1.5 flex" data-attachment-remove>
      <button
        type="button"
        onClick={() => removeAttachment(a.id)}
        aria-label={`Remove ${a.name}`}
        className={`tap-target grid h-5 w-5 place-items-center rounded-full bg-[var(--ds-ink)] text-[var(--ds-canvas)] ${SHADOW_SOFT} ${TRANSITION} hover:scale-105 coarse:h-6 coarse:w-6`}
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );

  // ── Send ───────────────────────────────────────────────────────────────────

  const busyCount = attachments.filter((a) => a.kind === 'image' && isUploadBusy(a.upload)).length;

  const sendNow = useCallback(
    (rawText: string, list: ComposerAttachment[]) => {
      if (!ready || (locked && !queueMode)) return false;
      // Photos still on their way in: the server only takes inbox paths that exist — wait.
      if (list.some((a) => a.kind === 'image' && isUploadBusy(a.upload))) return false;
      // Photos in the comic's inbox travel by path; the rest (no uploader, failed) go inline.
      const uploaded = list.filter((a) => a.kind === 'image' && a.upload === 'done' && a.inboxPath);
      const inline = list.filter((a) => !uploaded.includes(a) && (a.kind === 'text' || !!a.dataUrl));
      if (inline.filter(a => a.kind === 'text').length > MAX_ATTACHMENTS || inline.reduce((n, a) => n + a.dataUrl.length, 0) > MAX_PAYLOAD_CHARS) {
        showNotice('That’s too much to carry inside one message — retry the photos that didn’t upload, or remove some.');
        return false;
      }
      const inboxPaths = uploaded.map((a) => a.inboxPath as string);
      const outgoing = buildOutgoing(rawText, inline);
      if (!outgoing.text && !outgoing.attachments.length && !inboxPaths.length) return false;
      // Aligned with the IMAGE attachments as sent: inline photos first, then inbox photos.
      const targets: AttachmentTarget[] = [...inline.filter((a) => a.kind === 'image'), ...uploaded].map((a) => a.target ?? null);
      const said = saidAloud(rawText, lastSpoken.current);
      // The fixes still in place go with the words that carry them (the count starts again once they have gone).
      const fixed = typingRef.current.peekFixed();
      const [sendText, opts] = sendArgs(outgoing, inboxPaths, focusActive, targets, said ? 'voice' : undefined, fixed);
      lastSpoken.current = null;
      // Never lose a draft (plan §3 A1, G20). A free turn: the message goes now, so the box clears at once (and the
      // phone sheet closes); were it refused after all, every word and photo comes back. A locked turn: the note goes
      // to Up next, and the box clears only once send() says it was queued — 'refused' leaves it all where it was
      // (the controller says why).
      const sentNow = !queueing;
      // The words and photos that went leave the draft, also when the answer comes after this box closed (a note
      // queued from a comic the person then left): the draft is the one copy, so the next box never shows them again.
      const clearSent = () => {
        setText((prev) => (prev === rawText ? '' : prev));
        setAttachments((prev) => prev.filter((a) => !list.some((x) => x.id === a.id)));
        lastPrefill.current = null;
        if (!mountedRef.current) return;
        setRows([]);
        setHint(null);
        setPanel(null);
        setAttachOpen(false);
        setAssigning(null);
        requestAnimationFrame(() => {
          if (textareaRef.current) textareaRef.current.style.height = 'auto';
        });
      };
      if (sentNow) {
        typingRef.current.takeFixed();
        clearSent();
        onSent?.();
      }
      void Promise.resolve(studio.send(sendText, opts))
        .then(sendOutcomeOf, () => 'refused' as const)
        .then((outcome) => {
          if (outcome !== 'refused' && seedInBox.current) {
            // The box's draft went out (both send paths send the whole box): its seed has done its job.
            const seed = seedInBox.current;
            seedInBox.current = null;
            onSeedConsumed.current?.(seed);
          }
          if (outcome !== 'refused') {
            // Sent photos leave the pipeline (their inbox copies now belong to the message).
            for (const a of list) {
              const rt = runtime.current.get(a.id);
              runtime.current.delete(a.id);
              revokeUrl(rt?.preview);
            }
          }
          if (outcome === 'refused') {
            // Every word and photo comes back into the draft, even if this box has gone meanwhile (the next one shows
            // them; a photo keeps its inbox copy or its own data, not this box's preview).
            if (sentNow) {
              // The draft store runs the update at once: `back` says whether the words came back into an empty box.
              let back = false;
              setText((prev) => {
                if (prev.trim()) return prev;
                back = true;
                return rawText;
              });
              setAttachments((prev) => (prev.length ? prev : mountedRef.current ? list : settleLeftAttachments(list).kept));
              // Their fixes are still in them: the count comes back too, for the send that carries them.
              if (back && mountedRef.current) typingRef.current.giveBack(fixed);
            }
            return;
          }
          if (sentNow) return;
          clearSent();
          if (!mountedRef.current) return;
          // The phone ask sheet stays open on a queued note, so its Up next shows where it went.
          if (outcome === 'sent' || !inSheet) onSent?.();
        });
      return true;
    },
    [locked, queueMode, queueing, ready, studio, focusActive, onSent, showNotice, inSheet, setText, setAttachments]
  );

  const submit = () => {
    if (!canSend) return;
    sendNow(text, attachments);
  };

  // What Enter does is the one rule every composer shares (components/ds/enterKey.ts, contract §13.4): coarse pointers
  // insert a newline (the Send button sends), fine pointers send and Shift+Enter is a newline, ⌘/Ctrl+Enter always
  // sends, and an IME composition keeps its Enter (Safari's candidate Enter is keyCode 229 with isComposing false).
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const action = enterAction(e, coarse);
    if (action !== 'send') return; // a newline (or any other key) is the textarea's own default
    e.preventDefault();
    submit();
  };

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.clipboardData?.files || []);
    const usable = files.filter((f) => isImageFile(f) || isTextFile(f));
    if (!usable.length) return; // plain text (even a long script) pastes normally
    e.preventDefault();
    void addFiles(usable);
  };

  // ── Voice ──────────────────────────────────────────────────────────────────

  const voiceLang = typeof navigator === 'undefined' ? 'en-US' : navigator.language || 'en-US';
  // "Send when I tap Done" can only ever act for browser dictation in English, so it shows only where it can:
  // the browser has dictation, the language is English, and browser dictation is the engine the person chose
  // (the mic tells us when they change it in its settings).
  const [voiceSendPossible] = useState<boolean>(() => {
    try {
      return webSpeechSupported() && isEnglish(voiceLang);
    } catch {
      return false;
    }
  });
  const [voiceEngine, setVoiceEngine] = useState<DictationEngine>(() => {
    try {
      return loadDictationSettings().engine;
    } catch {
      return 'whisper';
    }
  });
  // Never with the app's dictation: its takes wait in the box (voiceAutoSend sends browser dictation only).
  const voiceSendOk = voiceSendPossible && voiceEngine === 'webspeech' && !appOwnsVoice;

  const onDictationFinal = (spoken: string, info: FinalInfo) => {
    const said = (spoken || '').trim();
    if (!said) return;
    // The words go in the box first, at the cursor (or over the selection), and leave it only once the message
    // is sent or queued. The box keeps its caret while the mic has focus, so read the live value and selection.
    const ta = textareaRef.current;
    const draft = ta ? ta.value : text;
    const sel = ta && typeof ta.selectionStart === 'number' ? { start: ta.selectionStart, end: ta.selectionEnd ?? ta.selectionStart } : null;
    const { text: next, caret } = insertSpoken(draft, said, sel);
    setText(next);
    lastSpoken.current = next;
    const verdict = voiceAutoSend({ chosen: autoSend, info, text: next, lang: voiceLang });
    if (verdict === 'send' && ready && (!locked || queueMode) && sendNow(next, attachmentsRef.current)) return;
    if (verdict === 'hold-removal') showNotice('This asks to remove something, so it waits for you. Check it, then tap Send.');
    else if (verdict === 'send' && attachmentsRef.current.some((a) => a.kind === 'image' && isUploadBusy(a.upload))) {
      showNotice('Your photos are still uploading — tap Send when they’re in.');
    }
    // Only a Done tap moves focus into the box (a pause, the limit or a hidden tab never pulls it).
    const placeCaret = () => {
      const el = textareaRef.current;
      if (!el) return;
      autoGrow();
      try {
        el.setSelectionRange(caret, caret);
      } catch {
        /* some inputs have no selection */
      }
    };
    if (info.end === 'user') {
      try {
        ta?.focus({ preventScroll: true });
      } catch {
        ta?.focus();
      }
    }
    requestAnimationFrame(placeCaret);
  };

  const toggleAutoSend = () => {
    setAutoSend((on) => {
      writeVoiceAutoSend(!on);
      return !on;
    });
  };

  // ── External requests (empty state, cards, board, shortcuts) ──────────────

  const addResearch = useCallback((result: ComicResearchResult, file?: File) => {
    const credit = [result.credit, result.license].filter(Boolean).join(' · ');
    const context = `${file ? 'Visual reference' : 'Research source'}: ${result.title}${credit ? ` (${credit})` : ''}\n${result.source}${result.description ? `\n${result.description}` : ''}`;
    setText((previous) => previous.trim() ? `${previous.trimEnd()}\n\n${context}` : context);
    if (file) void addFiles([file]);
    setResearchOpen(false);
  }, [addFiles]);

  /**
   * A message that didn't go comes back to the box (Edit on a failed message): its words after any draft, and its
   * photos and files as chips again — inbox photos by path, the rest with their own data — with who each photo was.
   * The box's caps still hold; what doesn't fit is named.
   */
  const restoreMessage = useCallback(
    (message: ComposerRestore) => {
      const words = (message.text || '').trim();
      if (words) setText((prev) => withPrefill(prev, words));
      lastPrefill.current = null;
      const targets = message.attachmentTargets ?? [];
      const inbox = doc ? refInboxOf(doc) : [];
      const back: ComposerAttachment[] = [];
      let photo = 0;
      for (const a of message.attachments ?? []) {
        if (!a || typeof a.dataUrl !== 'string' || !a.dataUrl) continue;
        if ((a.mimeType || '').startsWith('image/')) {
          const target = targets[photo];
          photo += 1;
          back.push({ id: attachId(), kind: 'image', name: a.name || 'photo.jpg', mimeType: a.mimeType, dataUrl: a.dataUrl, ...(target ? { target } : {}) });
        } else {
          const chars = textCharsOf(a.dataUrl);
          back.push({ id: attachId(), kind: 'text', name: a.name || 'script.txt', mimeType: a.mimeType || 'text/plain', dataUrl: a.dataUrl, ...(chars !== undefined ? { chars } : {}) });
        }
      }
      for (const path of message.inboxPaths ?? []) {
        if (typeof path !== 'string' || !path) continue;
        const target = targets[photo];
        photo += 1;
        const known = inbox.find((r) => r.path === path);
        back.push({ id: attachId(), kind: 'image', name: known?.name || `Photo ${photo}`, mimeType: 'image/webp', dataUrl: '', inboxPath: path, upload: 'done', ...(target ? { target } : {}) });
      }
      if (back.length) {
        let dropped = 0;
        setAttachments((prev) => {
          let images = prev.filter((a) => a.kind === 'image').length;
          let texts = prev.filter((a) => a.kind === 'text').length;
          const next = [...prev];
          for (const a of back) {
            if (a.inboxPath && next.some((x) => x.inboxPath === a.inboxPath)) continue;
            if (a.kind === 'image' ? images >= MAX_IMAGES : texts >= MAX_ATTACHMENTS) {
              dropped += 1;
              continue;
            }
            if (a.kind === 'image') images += 1;
            else texts += 1;
            next.push(a);
          }
          return next;
        });
        if (dropped) showNotice(`${dropped === 1 ? 'One file' : `${dropped} files`} from that message didn’t fit — a message carries up to ${MAX_IMAGES} photos and ${MAX_ATTACHMENTS} files.`);
      }
      focusEnd();
    },
    [doc, setText, setAttachments, showNotice, focusEnd]
  );

  // Make my comic (KID-4): the seed is the comic's first message, sent once as soon as the comic is open (the person
  // already tapped Make my comic; a second Send would be one tap too many). It goes as Send sends a box: a story longer
  // than one message carries is the comic's script file (buildOutgoing), never refused for its length. Refused, the
  // words and the drawings wait in the box (restoreMessage), so nothing the creator made is lost.
  const autoSent = useRef(new Set<string>());
  useEffect(() => {
    const how = initialIdea?.send;
    if (!doc || !initialIdea || !how || inSheet) return;
    const key = `${doc.id}:${initialIdea.id}`;
    if (autoSent.current.has(key)) return;
    autoSent.current.add(key);
    const seed = initialIdea;
    onInitialIdeaConsumed?.(seed.id);
    const dropped = Math.max(0, Math.floor(how.dropped ?? 0));
    if (dropped) showNotice(dropped === 1 ? 'One drawing couldn’t come along. Add it again with +.' : `${dropped} drawings couldn’t come along. Add them again with +.`);
    const inboxPaths = (how.inboxPaths ?? []).filter((p) => typeof p === 'string' && p);
    const outgoing = buildOutgoing(seed.text, []);
    const fixed = Math.max(0, Math.floor(how.fixed ?? 0));
    const opts: SendOptions = {
      ...(how.start === 'simple' ? { start: 'simple' as const } : {}),
      ...(fixed ? { fixed } : {}),
      ...(inboxPaths.length ? { inboxPaths } : {}),
      ...(outgoing.attachments.length ? { attachments: outgoing.attachments } : {})
    };
    void Promise.resolve(studio.send(outgoing.text, opts))
      .then(sendOutcomeOf, () => 'refused' as const)
      .then((outcome) => {
        if (outcome !== 'refused' || !mountedRef.current) return;
        restoreMessage({ text: seed.text, inboxPaths });
        setHint('Your story is ready. Send it to the Director.');
      });
  }, [doc?.id, initialIdea, inSheet, onInitialIdeaConsumed, showNotice, studio, restoreMessage]);

  useImperativeHandle(
    apiRef,
    () => ({
      focus: focusEnd,
      readDraft: () => textareaRef.current?.value ?? '',
      addFiles: (files) => void addFiles(files),
      openPanel: (p) => setPanel(p),
      restore: restoreMessage,
      // The mic is disabled exactly when this is false (the DictationButton below): no comic, or a locked turn with the
      // queue off. Its own start() refuses then too.
      dictate: () => (voiceOk && ready && (!locked || queueMode) ? !!dictationRef.current?.start() : false)
    }),
    [addFiles, focusEnd, restoreMessage, voiceOk, ready, locked, queueMode]
  );

  useEffect(() => {
    if (inSheet) return; // the docked composer is the bus's one listener
    const onCompose = (e: Event) => {
      const req = ((e as CustomEvent<ComposeRequest>).detail || {}) as ComposeRequest;
      if (req.research) {
        // A download finishing after a comic switch must not attach to the new comic.
        if (req.research.projectId !== doc?.id) return;
        addResearch(req.research.result, req.research.file);
      }
      // Never over a draft (G20): a prefill goes after the person's words on a new line, and takes the place only of an
      // earlier prefill nobody has touched; words of theirs coming back (`append`) always go after, and stay.
      if (typeof req.text === 'string' && req.text) {
        const add = req.text;
        const last = req.append ? null : lastPrefill.current;
        let placed = '';
        setText((prev) => (placed = withPrefill(prev, add, last)));
        lastPrefill.current = req.append ? null : placedPrefill(placed, add);
      }
      if (req.hint !== undefined) setHint(req.hint || null);
      if (req.openPanel === 'format' || req.openPanel === 'style' || req.openPanel === 'quality') setPanel(req.openPanel);
      if (req.pickFiles) fileInputRef.current?.click();
      else if (req.focus !== false && !req.openPanel) focusEnd();
    };
    window.addEventListener(COMPOSE_EVENT, onCompose);
    return () => window.removeEventListener(COMPOSE_EVENT, onCompose);
  }, [focusEnd, inSheet, doc?.id, addResearch]);

  useEffect(() => {
    if (inSheet) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        focusEnd();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusEnd, inSheet]);

  // ── Drag & drop ────────────────────────────────────────────────────────────

  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files');
  const dropHandlers = {
    onDragEnter: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current += 1;
      setDragOver(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (!dragDepth.current) setDragOver(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragOver(false);
      void addFiles(e.dataTransfer.files);
    }
  };


  // ── Render ─────────────────────────────────────────────────────────────────

  const format = doc?.format;
  const styleName = doc?.style.status !== 'empty' ? doc?.style.name : undefined;
  const tier = doc?.settings.quality || 'standard';
  const tierLabel = TIER_PRESETS[tier]?.label || 'Standard';
  // models.md §4.1 L0 (DC-1 wave note 3, lead D10): from 1024 the header has no quality chip, so this chip is quality's
  // on-screen home. When roomy it reads "{Tier} · {Model}", with the lock glyph once the comic is locked: the same
  // words as the header chip below 1024 and the ⋯ Quality row (ComicStudio). A tier and a model, never a price; no spark.
  const lock = doc ? deriveLock(doc) : undefined;
  const chipModel = !doc
    ? undefined
    : lock
      ? (getImageModel(lock.modelId)?.nickname ?? lock.modelId)
      : resolveImageJob('page', tier, doc.settings.imageModelOverride).spec.nickname;
  // Short windows put the box beside its controls: a placeholder that fits one line there.
  const placeholder =
    hint ||
    (queueing ? (roomy ? 'Add a note — it goes when the director finishes this step…' : 'Add a note for Up next…') : null) ||
    placeholderProp ||
    (ff.layout === 'single-rail'
      ? 'Message the director…'
      : doc?.conversation.length
        ? 'Reply, or describe a change…'
        : roomy
          ? 'Describe your comic, paste a script, or drop in character photos…'
          : 'Describe your comic or paste a script…');
  // The calm voices open the Format panel from "Book shape", and it says so.
  const panelLabel = panel === 'format' ? (calm ? 'Book shape' : 'Format') : panel === 'style' ? 'Style' : 'Quality';
  // Phones: the box never grows past 30 % of the visible height, so the keyboard can't push the
  // conversation away (mobile.md §3.8); elsewhere the 240 px cap of today.
  const textareaMaxHeight = phone ? `min(${MAX_TEXTAREA_PX}px, calc(var(--app-h, 100dvh) * 0.3))` : `${MAX_TEXTAREA_PX}px`;
  const showVoiceToggleInline = voiceOk && roomy;
  const iconBtn = 'grid h-8 w-8 shrink-0 place-items-center rounded-full coarse:h-11 coarse:w-11';

  // The chip's accessible name is its visible text with a spoken prefix ("Format: 2:3 · 6p"), so
  // voice-control users can say what they see; the title keeps the longer description.
  // `action`: the chip's data-action id when it is one home of an action with a control elsewhere (declutter C2).
  const chip = (id: ComposerPanel, label: React.ReactNode, title: string, extra?: string, spoken?: string, action?: string) => (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={panel === id}
      title={title}
      data-action={action}
      disabled={!ready}
      onClick={() => setPanel((p) => (p === id ? null : id))}
      className={cx(
        // Flush focus: the chips scroll inside a 2 px padded strip, which would clip an outline set 2 px off.
        `inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium ${TRANSITION} disabled:opacity-40 ${FOCUS_RING_FLUSH} coarse:h-11 coarse:px-3.5 coarse:text-[13px]`,
        panel === id
          ? 'border-ds-accent/45 bg-[var(--ds-accent-soft)] text-[var(--ds-ink)]'
          : 'border-[var(--ds-hairline)] bg-[var(--ds-surface-soft)] text-[var(--ds-muted)] hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]',
        extra
      )}
    >
      {spoken && <span className="sr-only">{spoken}: </span>}
      {label}
    </button>
  );

  /** A row of the attach sheet (44 px, 48 on touch); picking it opens the native picker in the same tap. */
  // Photos: inside the iOS app, its own photo picker or camera when it offers one (Studio bridge `media.pick`), else the
  // file picker exactly as before. Cancelling there adds nothing; a photo the Studio cannot take is named in the notice
  // line, as a refused file is here; an app that cannot hands over to the file picker.
  const pickPhotos = (source: 'library' | 'camera') => {
    const input = source === 'camera' ? cameraInputRef : photoInputRef;
    if (!bridgeOffers('media.pick')) {
      input.current?.click();
      return;
    }
    void pickImagesFromApp({ source, max: MAX_IMAGES, place: 'message' }).then((picked) => {
      if (picked.status === 'fallback') {
        input.current?.click();
        return;
      }
      if (picked.status !== 'picked') return;
      const refused = pickRefusedLine(picked.refused);
      if (refused) showNotice(refused);
      if (picked.files.length) void addFiles(picked.files);
    });
  };

  const attachRow = (key: string, icon: React.ReactNode, label: string, detail: string, onPick: () => void) => (
    <button
      key={key}
      type="button"
      role="menuitem"
      onClick={() => {
        onPick();
        setAttachOpen(false);
      }}
      className={`press flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-1.5 text-left ${TRANSITION} hover:bg-[var(--ds-hover)] focus-visible:bg-[var(--ds-hover)] focus-visible:outline-none coarse:min-h-[48px]`}
    >
      <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--ds-surface-soft)] text-[var(--ds-muted)]">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] text-[var(--ds-ink)]">{label}</span>
        <span className={`block truncate text-[11.5px] ${MUTED}`}>{detail}</span>
      </span>
    </button>
  );

  // The mic and its Send-when-Done setting. The calm voices get it first among the tools (talking is how many of them
  // start); everyone else after + and Research, as before. Moved in the DOM, never by CSS order: Tab follows what you see.
  const micTools = voiceOk ? (
    <>
      {/* The shared dictation control keeps its desktop look; on touch the mic and its settings caret are real 44 px targets.
          The calm voices get the large mic (56 px on every pointer, KID-5): the wrapper leaves its size alone. */}
      <span className={calm ? 'contents' : 'contents coarse:[&_button]:min-h-[44px] coarse:[&_button]:min-w-[44px]'}>
        <DictationButton
          size={calm ? 'large' : 'default'}
          disabled={!ready || (locked && !queueMode)}
          align="start"
          showHeard
          // The mic must not hear a reply, a page or a set of choices being read aloud (services/speech.ts).
          onStart={stopSpeaking}
          onFinal={onDictationFinal}
          onTypeInstead={focusEnd}
          stackAboveRef={composerBoxRef}
          onEngineChange={setVoiceEngine}
          controlRef={dictationRef}
          // Done reads Send exactly when a Done take will send (the mic also checks it is browser dictation).
          sendsOnDone={autoSend && voiceSendOk && ready && (!locked || queueMode)}
        />
      </span>
      {showVoiceToggleInline && voiceSendOk && (
        <button
          type="button"
          onClick={toggleAutoSend}
          aria-pressed={autoSend}
          aria-label="Send when I tap Done"
          title={
            autoSend
              ? 'On: browser dictation in English sends when you tap Done. The private voice model, and messages that ask to remove something, always wait for you. Click so your words always wait.'
              : 'Off: your words wait in the box for you to read and send. Click to send browser dictation when you tap Done.'
          }
          className={cx(
            // A quiet setting beside the mic, not a call to action: icon only, accent ink when on.
            `relative ${iconBtn} ${TRANSITION} hover:bg-[var(--ds-hover)] ${FOCUS_RING}`,
            autoSend ? 'text-[var(--ds-accent)]' : 'text-[var(--ds-muted)] hover:text-[var(--ds-ink)]'
          )}
        >
          <AudioLines className="h-4 w-4" aria-hidden />
          {autoSend && <span className="absolute bottom-1 right-1 h-1.5 w-1.5 rounded-full bg-[var(--ds-accent)] ring-2 ring-[var(--ds-surface)]" aria-hidden />}
        </button>
      )}
    </>
  ) : null;

  return (
    <div ref={rootSizeRef} className={cx('relative min-w-0', className)} data-composer={variant} {...dropHandlers}>
      {doc && (
        <AdaptiveSheet
          open={panel !== null}
          onClose={() => setPanel(null)}
          label={panelLabel}
          title={panelLabel}
          // Format and Style in + (a short phone), or Book shape and Quality in + (the calm voices): their sheet opens
          // from + and gives focus back to it.
          anchorRef={fit.optionsInMenu || (calm && panel !== 'style') ? plusRef : chipsRef}
          // Inside the phone sheet the panels stack as their own bottom sheet; elsewhere they pop above
          // the composer as before (popover), or become a bottom sheet on phones / with the keyboard up.
          presentation={inSheet ? 'bottom' : 'auto'}
          strategy="absolute"
        >
          {panel === 'format' && <FormatPanel doc={doc} patch={studio.patch} byok={studio.byok} caps={studio.caps} />}
          {panel === 'style' && (
            <StylePanel
              doc={doc}
              studio={studio}
              patch={studio.patch}
              act={studio.act}
              byok={studio.byok}
              caps={studio.caps}
              onDone={() => setPanel(null)}
              onDescribeOwn={() => {
                setText((prev) => (prev.trim() ? prev : 'Art style: '));
                setHint('Describe the look — medium, line, color, mood, artists you love…');
                focusEnd();
              }}
            />
          )}
          {panel === 'quality' && <QualityPanel doc={doc} patch={studio.patch} byok={studio.byok} caps={studio.caps} onDone={() => setPanel(null)} />}
        </AdaptiveSheet>
      )}

      <AdaptiveSheet
        open={attachOpen}
        onClose={() => setAttachOpen(false)}
        label="Add to your message"
        title="Add to your message"
        anchorRef={plusRef}
        placement="above"
        align="start"
        presentation={inSheet ? 'bottom' : 'auto'}
        className="w-72 py-1"
      >
        <div role="menu" aria-label="Add to your message" className="flex flex-col p-1.5">
          {attachRow('photos', <ImageIcon className="h-4 w-4" />, 'Photo library', 'Character photos or style references', () => pickPhotos('library'))}
          {savedPhotos.length > 0 && attachRow('saved', <ImageIcon className="h-4 w-4" />, 'Saved images', 'Reuse an image from this comic’s inbox', () => setSavedPhotosOpen(true))}
          {doc && styleSamplesOn(studio.caps) && attachRow('mine', <ImagesIcon className="h-4 w-4" />, SOURCE_COPY.composerRow, SOURCE_COPY.composerDetail, () => setSourceOpen(true))}
          {coarse && attachRow('camera', <Camera className="h-4 w-4" />, 'Take a photo', 'Use the camera — a person, a sketch, a place', () => pickPhotos('camera'))}
          {attachRow('script', <FileText className="h-4 w-4" />, 'Script or document', '.txt · .md · .docx · .pdf · .fdx · .fountain', () => scriptInputRef.current?.click())}
          {attachRow('chat', <MessageSquare className="h-4 w-4" />, 'From a chat', 'Bring a recent Chat conversation in as a script', () => setFromChatOpen(true))}
          {/* A narrow composer keeps Send whole: Research lives here instead of beside the mic. */}
          {fit.researchInMenu && doc && attachRow('research', <Search className="h-4 w-4" />, 'Research for your comic', 'Wikipedia and Wikimedia Commons', () => setResearchOpen(true))}
          {/* A short phone keeps the toolbar to one row: the option chips are rows here, under the same name. The calm
              voices keep their hidden Format chip here as "Book shape" (and Quality, where its chip was its only home). */}
          {(fit.optionsInMenu || calm) && doc && (
            <div role="group" aria-labelledby={optionsHeadingId} className="mt-1 border-t border-[var(--ds-hairline-soft)] pt-1" data-composer-options-menu>
              <p id={optionsHeadingId} className={`px-3 pb-0.5 pt-1.5 ${OVERLINE}`}>
                Comic options
              </p>
              {calm
                ? attachRow('format', <AspectGlyph aspect={format?.pageAspect || '2:3'} size={14} />, 'Book shape', format ? bookWords(format.kind, format.pageCount) : formatSummary(format), () => setPanel('format'))
                : attachRow('format', <AspectGlyph aspect={format?.pageAspect || '2:3'} size={14} />, 'Format', formatSummary(format), () => setPanel('format'))}
              {fit.optionsInMenu && attachRow('style', <Palette className="h-4 w-4" />, 'Art style', styleName || 'Not chosen yet', () => setPanel('style'))}
              {calm && qualityHome && attachRow('quality', <Sparkles className="h-4 w-4" />, 'Quality', tierLabel, () => setPanel('quality'))}
            </div>
          )}
          {voiceOk && voiceSendOk && !showVoiceToggleInline && (
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={autoSend}
              onClick={toggleAutoSend}
              className={`press mt-1 flex min-h-[44px] w-full items-center gap-3 rounded-xl border-t border-[var(--ds-hairline-soft)] px-3 py-1.5 text-left ${TRANSITION} hover:bg-[var(--ds-hover)] focus-visible:bg-[var(--ds-hover)] focus-visible:outline-none coarse:min-h-[48px]`}
            >
              <AudioLines className={cx('h-4 w-4 shrink-0', autoSend ? 'text-[var(--ds-accent)]' : MUTED)} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] text-[var(--ds-ink)]">Send when I tap Done</span>
                <span className={`block truncate text-[11.5px] ${MUTED}`}>{autoSend ? 'On · browser dictation sends when you tap Done' : 'Off · your words wait in the box for you'}</span>
              </span>
            </button>
          )}
        </div>
      </AdaptiveSheet>

      {doc && styleSamplesOn(studio.caps) && (
        <SourceSheet open={sourceOpen} onClose={() => setSourceOpen(false)} studio={studio} anchorRef={plusRef} onPickFiles={() => pickPhotos('library')} />
      )}

      {fromChatOpen && (
        <AdaptiveSheet
          open
          onClose={() => setFromChatOpen(false)}
          label="From a chat"
          title="From a chat"
          anchorRef={plusRef}
          placement="above"
          align="start"
          presentation={inSheet ? 'bottom' : 'auto'}
          className="w-[min(24rem,calc(100vw-1.5rem))]"
        >
          <Suspense fallback={<p role="status" className="p-2 text-[13px]">Opening your chats…</p>}>
            <FromChatSheet
              maxChars={MAX_TEXT_CHARS}
              onPick={(file, note) => {
                setFromChatOpen(false);
                void addFiles([file]);
                if (note) showNotice(note);
              }}
            />
          </Suspense>
        </AdaptiveSheet>
      )}

      {doc && researchOpen && (
        <AdaptiveSheet
          open
          onClose={() => setResearchOpen(false)}
          label="Research for your comic"
          title="Research for your comic"
          anchorRef={fit.researchInMenu ? plusRef : researchRef}
          placement="above"
          presentation={inSheet ? 'bottom' : 'auto'}
          className="w-[min(28rem,calc(100vw-1.5rem))]"
        >
          <Suspense fallback={<p role="status" className="p-2 text-[13px]">Opening research…</p>}>
            <ResearchPanel key={doc.id} projectId={doc.id} onAdd={addResearch} />
          </Suspense>
        </AdaptiveSheet>
      )}

      <AdaptiveSheet
        open={savedPhotosOpen}
        onClose={() => setSavedPhotosOpen(false)}
        label="Saved images"
        title="Saved images"
        anchorRef={plusRef}
        placement="above"
        align="start"
        presentation={inSheet ? 'bottom' : 'auto'}
        className="w-72 p-1.5"
      >
        {savedPhotos.map((photo, index) => {
          const attached = attachments.some((item) => item.inboxPath === photo.path);
          const name = photo.name || `Saved image ${index + 1}`;
          const url = studio.urlFor(photo, { width: 96 });
          return (
            <button
              key={photo.path}
              type="button"
              disabled={attached || imageAttachments.length >= MAX_IMAGES}
              onClick={() => attachSavedPhoto(photo, index)}
              className={cx('flex min-h-[44px] w-full min-w-0 items-center gap-2 px-2 py-1.5 text-left text-[13px] hover:bg-[var(--ds-hover)] disabled:opacity-60', RADIUS_PANEL, FOCUS_RING)}
            >
              <span aria-hidden className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-[var(--ds-well)]">
                {url ? <img src={url} alt="" loading="lazy" className="size-full object-cover" /> : <ImageIcon className="size-4" />}
              </span>
              <span className="min-w-0 [overflow-wrap:anywhere]">{name}{attached && ' · Added'}</span>
            </button>
          );
        })}
        {imageAttachments.length >= MAX_IMAGES && <p className="px-2 py-1 text-[12px] text-[var(--ds-muted)]">This message already has {MAX_IMAGES} images.</p>}
      </AdaptiveSheet>

      {doc && (
        <AdaptiveSheet
          open={assigning !== null}
          onClose={() => setAssigning(null)}
          label={assigning === 'all' ? 'Who’s in these photos?' : 'Who’s in this photo?'}
          title={assigning === 'all' ? 'Who’s in these photos?' : 'Who’s in this photo?'}
          anchorRef={assigning === 'all' ? assignAllRef : assignAnchorRef}
          placement="above"
          align="start"
          presentation={inSheet ? 'bottom' : 'auto'}
          className="w-[min(18rem,calc(100vw-24px))] py-1"
        >
          {assigning !== null && (
            <AssignMenu
              doc={doc}
              count={assigning === 'all' ? imageAttachments.length : 1}
              value={
                assigning === 'all'
                  ? imageAttachments.every((a) => JSON.stringify(a.target ?? null) === JSON.stringify(imageAttachments[0]?.target ?? null))
                    ? imageAttachments[0]?.target
                    : undefined
                  : attachments.find((a) => a.id === assigning)?.target
              }
              onPick={assignTo}
              allowClear
            />
          )}
        </AdaptiveSheet>
      )}

      <div
        ref={composerBoxRef}
        data-composer-box
        className={cx(
          `${GLASS_STRONG} ${HAIRLINE} ${inSheet ? '' : SHADOW_SOFT} ${RADIUS_PANEL} px-3 transition-shadow duration-[var(--ds-motion-slow)] focus-within:border-[var(--ds-focus)] focus-within:shadow-[shadow:var(--ds-shadow-panel)]`,
          // Two rows of controls (the chips stacked), or a short phone: a little less padding above the box and below
          // the tools, so the composer gives the message list all it can (P1-QA phone-content, 45 %).
          fit.stackChips || fit.optionsInMenu ? 'pb-1.5 pt-1.5' : 'pb-2.5 pt-2',
          dragOver && 'border-ds-accent/60 ring-2 ring-ds-accent/30'
        )}
      >
        {dragOver && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center rounded-2xl bg-[var(--ds-surface-strong)] text-[13px] font-medium text-[var(--ds-ink)]">
            Drop images or a script to attach
          </div>
        )}

        {focusActive && (
          <div className="mb-1.5 flex min-w-0 pt-0.5">
            <span
              data-focus-chip
              className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-ds-accent/35 bg-[var(--ds-accent-soft)] py-0.5 pl-2.5 pr-0.5 text-[12px] font-medium text-[var(--ds-ink)]"
            >
              <Crosshair className="h-3.5 w-3.5 shrink-0 text-[var(--ds-accent)]" aria-hidden />
              <span className="min-w-0 truncate" title={`Your next message is about ${focusText}`}>
                About {focusText}
              </span>
              <button
                type="button"
                onClick={() => setDismissedFocus(selectionKey)}
                aria-label={`Don’t tie the next message to ${focusText}`}
                title="Not about this selection"
                className={`tap-target grid h-6 w-6 shrink-0 place-items-center rounded-full ${MUTED} ${TRANSITION} hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]`}
              >
                <X className="h-3 w-3" aria-hidden />
              </button>
            </span>
          </div>
        )}

        {inSheet && queueMode && <QueuedMessages studio={studio} variant="inline" className="mb-2" />}

        {!inSheet && (
          <HandmadeNudge
            studio={studio}
            className="mb-2"
            photos={attachments.filter((a) => a.kind === 'image').map((a) => ({ path: a.inboxPath, previewUrl: a.previewUrl }))}
            onTaken={(paths) => setAttachments((list) => list.filter((a) => !a.inboxPath || !paths.includes(a.inboxPath)))}
          />
        )}
        {!inSheet && (
          <StyleNudge
            studio={studio}
            className="mb-2"
            photos={attachments.filter((a) => a.kind === 'image').map((a) => ({ path: a.inboxPath, previewUrl: a.previewUrl }))}
            onTaken={(paths) => setAttachments((list) => list.filter((a) => !a.inboxPath || !paths.includes(a.inboxPath)))}
          />
        )}

        {queueItems.length > 0 && (
          <UploadQueue
            className="mb-2"
            items={queueItems}
            onCancel={(id) => removeAttachment(id)}
            onRetry={(id) => retryAttachment(id)}
            onDismiss={(id) => {
              // A row of a photo that is still in the message only hides (the photo stays);
              // a row of a photo that never made it in simply goes.
              if (runtime.current.has(id)) patchAtt(id, { near: false, error: undefined, quiet: true });
              else setRows((prev) => prev.filter((r) => r.id !== id));
            }}
            onRemoveNew={(item) => removeAttachment(item.id)}
          />
        )}

        {/* Photos the iPhone app still holds after a quiet reload (bridge v2 pendingMedia): Add brings them here. */}
        <PendingMediaRow
          place="message"
          words={voice === 'young' ? 'young' : 'photos'}
          returnFocusRef={textareaRef}
          room={MAX_IMAGES - imageAttachments.length}
          disabled={!ready}
          onNotice={showNotice}
          onPicked={(picked) => {
            const refused = pickRefusedLine(picked.refused);
            if (refused) showNotice(refused);
            if (picked.files.length) void addFiles(picked.files);
          }}
          className="mb-2"
        />

        {attachments.length > 0 && (
          <div className="mb-2 min-w-0 pt-1">
            <ul className="flex flex-wrap gap-2" aria-label="Attachments">
              {attachments.map((a) => {
                if (a.kind !== 'image') {
                  return (
                    <li key={a.id} className="relative">
                      <div className={`flex h-14 max-w-[200px] items-center gap-2 rounded-xl ${HAIRLINE} bg-[var(--ds-surface-soft)] pl-2.5 pr-3`}>
                        <FileText className="h-5 w-5 shrink-0 text-[var(--ds-accent)]" aria-hidden />
                        <span className="min-w-0">
                          <span className="block truncate text-[11px] font-medium text-[var(--ds-ink)]">{a.name}</span>
                          <span className={`block text-[10px] ${MUTED}`}>
                            {charCount(a.chars || 0)}
                            {a.truncated ? ' · trimmed' : ''}
                          </span>
                        </span>
                      </div>
                      {removeButton(a)}
                    </li>
                  );
                }
                const busy = isUploadBusy(a.upload);
                const who = doc ? targetLabel(doc, a.target) : null;
                // A photo back from a draft (or a failed message) has no local preview: it shows the inbox copy.
                const src = a.previewUrl || a.dataUrl || (a.inboxPath ? studio.urlFor(a.inboxPath, { width: 96 }) : undefined);
                return (
                  <li key={a.id} className="relative w-14" data-upload={a.upload || 'inline'}>
                    {/* Tapping the photo asks who it is (quick-assign, free). */}
                    <button
                      type="button"
                      onClick={(e) => {
                        assignAnchorRef.current = e.currentTarget;
                        setAssigning((cur) => (cur === a.id ? null : a.id));
                      }}
                      disabled={!doc}
                      aria-haspopup="menu"
                      aria-expanded={assigning === a.id}
                      aria-label={who ? `${a.name}: ${who}. Change who this is` : `${a.name}: who's this?`}
                      title={who ? `${who} — tap to change` : 'Who’s this? Tap to say'}
                      className={cx(
                        `relative block h-14 w-14 overflow-hidden rounded-xl ${HAIRLINE} bg-[var(--ds-well)] ${FOCUS_RING}`,
                        who && 'ring-2 ring-ds-accent/45'
                      )}
                    >
                      {src ? (
                        <img src={src} alt={a.name} className={cx('h-full w-full object-cover', busy && 'opacity-75')} draggable={false} />
                      ) : (
                        <span className="studio-shimmer block h-full w-full" aria-hidden />
                      )}
                      {busy && <UploadRing name={a.name} state={a.upload} progress={a.progress} />}
                      {a.upload === 'failed' && (
                        <span className={`absolute bottom-1 left-1 grid h-5 w-5 place-items-center rounded-full border shadow ${TONE_CHIP_ON_ART.warning}`} title={a.error} aria-hidden>
                          <AlertTriangle className="h-3 w-3" />
                        </span>
                      )}
                    </button>
                    <span
                      className={cx('mt-0.5 block w-14 truncate text-center text-[10px] leading-tight', who ? 'font-semibold text-[var(--ds-ink)]' : MUTED)}
                      aria-hidden
                    >
                      {who || 'Who’s this?'}
                    </span>
                    {removeButton(a)}
                  </li>
                );
              })}
            </ul>
            {(busyCount > 0 || imageAttachments.length >= 2) && (
              <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                {busyCount > 0 && (
                  <span role="status" aria-live="polite" className={`min-w-0 text-[11.5px] ${MUTED}`}>
                    {busyCount === 1 ? 'Uploading 1 photo' : `Uploading ${busyCount} photos`} — Send waits until {busyCount === 1 ? 'it’s' : 'they’re'} in.
                  </span>
                )}
                {imageAttachments.length >= 2 && doc && (
                  <button
                    ref={assignAllRef}
                    type="button"
                    onClick={() => setAssigning((cur) => (cur === 'all' ? null : 'all'))}
                    aria-haspopup="menu"
                    aria-expanded={assigning === 'all'}
                    className={`inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-full px-2 text-[11.5px] font-medium text-[var(--ds-accent)] ${TRANSITION} hover:bg-[var(--ds-hover)] ${FOCUS_RING} coarse:min-h-[44px] coarse:px-3`}
                  >
                    <Users className="h-3.5 w-3.5" aria-hidden /> Assign all {imageAttachments.length} to…
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Short windows (phones in landscape): the box and its controls share ONE row, so the
            conversation keeps ≥ 45 % of the height (P1-QA phone-content). Notes stay full-width above
            it; the row wraps the controls under the box when the column is too narrow for both. */}
        <div className={inlineRow ? 'flex min-w-0 flex-wrap items-end gap-x-1.5' : 'contents'} data-composer-row={inlineRow ? 'inline' : undefined}>
          <textarea
            ref={textareaRef}
            value={text}
            rows={1}
            disabled={!ready}
            aria-label="Message the Comic Director"
            placeholder={placeholder}
            // Touch: Enter is a newline (the Send button sends) — the keyboard key says so.
            enterKeyHint={coarse ? 'enter' : 'send'}
            onChange={(e) => {
              setText(e.target.value);
              autoGrow();
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            style={{ maxHeight: textareaMaxHeight }}
            className={cx(
              'block min-h-[44px] resize-none bg-transparent px-1.5 py-2 leading-relaxed text-[var(--ds-ink)] outline-none placeholder:text-[var(--ds-muted)] disabled:opacity-60',
              // 16 px on every touch device (iOS never zooms into the field); 14 px with a mouse on wide screens.
              coarse ? 'text-base' : 'text-base sm:text-[14px]',
              inlineRow ? 'min-w-0 flex-1 basis-[10rem]' : 'w-full'
            )}
          />

          {/* "Fixed 3 words · Undo" right under the words it is about, before the toolbar in Tab order. */}
          <TypingHelpRow help={typing} className="basis-full px-1.5 pb-1" />

          {text.trim().length > MAX_MESSAGE_CHARS && (
            <p className="order-first mb-1.5 basis-full px-1.5 text-[11.5px] text-[var(--ds-muted)]">
              That's a long one ({charCount(text.trim().length)}) — it will be sent as your script file and saved as the comic's source.
            </p>
          )}

          {notice && (
            <div role="status" className={cx('order-first mb-1.5 flex basis-full items-start gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px]', TONE_CHIP.warning)}>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{notice}</span>
              <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="tap-target shrink-0 opacity-70 hover:opacity-100">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* One toolbar row, in reading order: the option chips, the tools, then Stop / Queue / Send, and the screen
              shows them in that same order (Tab follows what you see). Stacked (composerFit), the chips take the whole
              first line under the box; inline, they lead the row and the tools sit beside the action group. Nothing
              reorders or remounts between the two, so an open Format or Style panel keeps its anchor and its focus
              return. flex-wrap is the last safety net: the action group wraps whole, never clipped. Stacked, the rows
              sit 4 px apart (the strip keeps 2 px round the chips for their focus ring), so the two rows cost the
              message list as little height as they can on a phone. */}
          <div
            ref={toolbarRef}
            data-composer-toolbar
            className={cx('flex min-w-0 flex-wrap items-center gap-x-1.5', fit.stackChips ? 'gap-y-1' : 'gap-y-1.5', inlineRow && 'max-w-[62%]')}
          >
            <input ref={fileInputRef} type="file" accept={ACCEPT} multiple hidden onChange={(e) => e.target.files && void addFiles(e.target.files)} data-testid="composer-file-input" />
            <input ref={photoInputRef} type="file" accept={IMAGE_ACCEPT} multiple hidden onChange={(e) => e.target.files && void addFiles(e.target.files)} data-testid="composer-photo-input" />
            <input
              ref={cameraInputRef}
              type="file"
              accept={RASTER_ACCEPT_ATTR}
              capture="environment"
              hidden
              onChange={(e) => e.target.files && void addFiles(e.target.files)}
              data-testid="composer-camera-input"
            />
            <input ref={scriptInputRef} type="file" accept={SCRIPT_ACCEPT} hidden onChange={(e) => e.target.files && void addFiles(e.target.files)} data-testid="composer-script-input" />
            <div
              data-composer-chips={fit.optionsInMenu ? 'menu' : fit.stackChips ? 'stacked' : 'inline'}
              // In + (a short phone): hidden, not unmounted, so the wheel and size observers stay attached.
              className={cx('relative min-w-0', fit.optionsInMenu ? 'hidden' : fit.stackChips ? 'basis-full' : 'flex-1 basis-0')}
            >
              <div
                ref={chipsRef}
                onScroll={measureClip}
                className={cx(
                  // `relative`: the chips' screen-reader words (sr-only, absolutely placed) scroll and clip with the strip
                  // instead of escaping it and widening the page (a phone in landscape scrolled sideways by 54 px).
                  'relative flex w-full min-w-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden items-center gap-1.5 overflow-x-auto px-0.5 py-0.5',
                  edgeFadeMask(chipsClipped)
                )}
                role="toolbar"
                aria-label="Comic options"
              >
                {!calm && chip(
                  'quality',
                  <>
                    <Sparkles className="h-3.5 w-3.5" aria-hidden />
                    {/* The lock leads the words, so a narrow chip never cuts it off (DC-1 #3). */}
                    {lock && <Lock className="h-3 w-3 shrink-0" aria-hidden data-testid="composer-quality-lock" />}
                    <span className="whitespace-nowrap">{roomy && chipModel ? `${tierLabel} · ${chipModel}` : tierLabel}</span>
                    {lock && <span className="sr-only">, locked for this comic</span>}
                  </>,
                  // Not roomy: the model name lives in the title and the sheet (a tier and a model, never a price).
                  roomy || !chipModel ? 'Quality and price per page' : `Quality and price per page · ${tierLabel} · ${chipModel}${lock ? ', locked for this comic' : ''}`,
                  roomy || qualityHome || panel === 'quality' ? undefined : 'hidden',
                  'Quality',
                  'quality'
                )}
                {!calm && chip(
                  'format',
                  <>
                    <AspectGlyph aspect={format?.pageAspect || '2:3'} size={13} />
                    <span className="tabular-nums">
                      {/* Narrow: the glyph already shows the page shape. */}
                      {roomy && <span>{format?.pageAspect || '2:3'} · </span>}
                      {format?.pageCount ?? 6}p
                    </span>
                  </>,
                  'Format: page shape, pages, panels, lettering',
                  undefined,
                  'Format'
                )}
                {chip(
                  'style',
                  <>
                    <Palette className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span className={cx('truncate', roomy ? 'max-w-[9rem]' : 'max-w-[5.5rem]')}>{styleName || 'Style'}</span>
                  </>,
                  'Art style',
                  undefined,
                  'Art style'
                )}
              </div>
              {/* Mouse only (Tab already reaches every chip, and touch swipes): a chevron on each clipped edge. */}
              {!coarse && chipsClipped.start && (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-hidden
                  data-chips-chevron="start"
                  title="Earlier options"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => scrollChips(-1)}
                  className={cn(CHEVRON, 'left-0')}
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
              {!coarse && chipsClipped.end && (
                <button
                  type="button"
                  tabIndex={-1}
                  aria-hidden
                  data-chips-chevron="end"
                  title="More options"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => scrollChips(1)}
                  className={cn(CHEVRON, 'right-0')}
                >
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                </button>
              )}
            </div>
            <div ref={toolsRef} data-composer-tools className="flex shrink-0 items-center gap-1.5">
              {calm && micTools}
              <button
                ref={plusRef}
                type="button"
                onClick={() => (attachSheet ? setAttachOpen((o) => !o) : fileInputRef.current?.click())}
                disabled={!ready}
                // Research lives in this menu on a narrow composer, Format and Style on a short phone: the name says so,
                // or nothing on the toolbar would.
                aria-label={plusName(fit, calm)}
                aria-haspopup={attachSheet ? 'menu' : undefined}
                aria-expanded={attachSheet ? attachOpen : undefined}
                title={
                  fit.researchInMenu || fit.optionsInMenu || calm
                    ? plusTitle(fit, calm)
                    : attachSheet
                      ? 'Attach an image or script'
                      : 'Add character photos, style references or a script (.txt, .md)'
                }
                className={`${iconBtn} ${CONTROL_BTN} ${MUTED} hover:text-[var(--ds-ink)] disabled:opacity-40`}
              >
                <Plus className="h-4 w-4" />
              </button>
              {!fit.researchInMenu && (
                <button
                  ref={researchRef}
                  type="button"
                  disabled={!ready}
                  aria-label="Research for your comic"
                  aria-expanded={researchOpen}
                  title="Find sources and images for your comic"
                  onClick={() => setResearchOpen((open) => !open)}
                  className={`${iconBtn} ${CONTROL_BTN} ${MUTED} hover:text-[var(--ds-ink)] disabled:opacity-40`}
                >
                  <Search className="h-4 w-4" aria-hidden />
                </button>
              )}
              {!calm && micTools}
            </div>
            {/* Stop / Queue / Send: one group that never shrinks and never sits inside the chips' scroller, so it is
                always whole on screen (it wraps under the tools before anything would clip it). */}
            <div ref={actionsRef} data-composer-actions className="ml-auto flex shrink-0 items-center gap-1.5">
              {stopDrawing && (
                <button
                  type="button"
                  onClick={() => void studio.cancel()}
                  disabled={cancelling}
                  aria-label={cancelling ? 'Stopping' : 'Stop drawing'}
                  title={cancelling ? 'Stopping…' : 'Stop drawing (images already drawing finish and are kept)'}
                  className={cx(
                    `inline-flex h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[var(--ds-hairline)] text-[12px] font-medium text-[var(--ds-ink)] ${TRANSITION} hover:bg-[var(--ds-hover)] disabled:opacity-50 coarse:h-11 coarse:min-w-11`,
                    roomy ? 'px-3' : 'px-0'
                  )}
                >
                  <Square className="h-3 w-3 shrink-0 fill-current" aria-hidden />
                  {roomy && <span className="whitespace-nowrap">{cancelling ? 'Stopping…' : 'Stop drawing'}</span>}
                </button>
              )}
              {queueing ? (
                <>
                  {messageBusy && (
                    <button
                      type="button"
                      onClick={() => void studio.cancel()}
                      disabled={cancelling}
                      aria-label={cancelling ? 'Stopping' : 'Stop'}
                      title={cancelling ? 'Stopping…' : 'Stop the director (your queued notes wait)'}
                      className={cn(
                        'grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[var(--ds-control-border)] text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] disabled:opacity-50 coarse:h-11 coarse:w-11',
                        TRANSITION,
                        FOCUS_RING
                      )}
                    >
                      <Square className="h-3 w-3 fill-current" aria-hidden />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={submit}
                    disabled={!canSend}
                    aria-label="Queue"
                    title={uploadsBusy ? 'Waiting for your photos to finish uploading' : 'Adds to Up next. The director reads it when it finishes this step'}
                    className={cn(
                      'inline-flex h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--ds-ink)] text-[13px] font-medium text-[var(--ds-canvas)] hover:opacity-85 disabled:bg-[var(--ds-well-strong)] disabled:text-[var(--ds-muted)] coarse:h-11 coarse:min-w-11',
                      roomy ? 'px-3.5' : 'px-0',
                      TRANSITION,
                      FOCUS_RING,
                      PRESS
                    )}
                  >
                    <ListPlus className="h-4 w-4 shrink-0" aria-hidden />
                    {roomy && <span className="whitespace-nowrap">Queue</span>}
                  </button>
                </>
              ) : messageBusy ? (
                <button
                  type="button"
                  onClick={() => void studio.cancel()}
                  disabled={cancelling}
                  aria-label={cancelling ? 'Stopping' : 'Stop'}
                  title={cancelling ? 'Stopping…' : 'Stop the director'}
                  className={`grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--ds-ink)] text-[var(--ds-canvas)] ${TRANSITION} hover:opacity-85 disabled:opacity-50 coarse:h-11 coarse:w-11`}
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={submit}
                  disabled={!canSend}
                  aria-label="Send"
                  title={uploadsBusy ? 'Waiting for your photos to finish uploading' : coarse ? 'Send' : 'Send (Enter)'}
                  className={`press grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--ds-accent-fill)] text-[var(--ds-on-accent)] ${TRANSITION} hover:bg-[var(--ds-accent-fill-hover)] disabled:bg-[var(--ds-well-strong)] disabled:text-[var(--ds-muted)] coarse:h-11 coarse:w-11`}
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
