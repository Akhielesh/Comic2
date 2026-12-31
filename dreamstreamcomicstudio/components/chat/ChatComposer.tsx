import { MAX_IMAGE_ATTACHMENTS, MAX_INLINE_ATTACHMENT_CHARS } from '../../shared/attachmentLimits';
import { readAttachmentBatch } from '../../services/attachmentBatch';
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUp, BookText, FileText, LayoutGrid, Loader2, Mic, Paperclip, Plus, Server, Square, Undo2, Volume2, Wand2, X, type LucideIcon } from 'lucide-react';
import type { ChatReasoningLevel } from '../../apiTypes';
import { wasDeletedThisSession, type ChatAttachment } from '../../services/chatStorage';
import { DraftReference } from './library/ReferenceChip';
import { draftFile, forgetDraftFile, startReading, stillReading, withReadings } from '../../services/chatFiles/drafts';
import { bytesOfDataUrl } from '../../services/chatFiles/words';
import { DraftFileRef } from './FileRefChip';
import { ChipRow } from './files/ChipRow';
import { DraftFileChip } from './files/FileChip';
import { FileDrop } from './files/FileDrop';
import { FileLines } from './files/FileLines';
import { WaitingLine } from './files/WaitingLine';
import { HelpNow } from './HelpNow';
import { keepLargeFiles } from '../../services/chatFiles/keep';
import { enhancePrompt } from '../../services/chatApi';
import { REASONING_LEVELS, type ChatModelFeatures } from '../../services/chatFeatures';
import type { ChatConnector } from '../../services/chatConnectors';
import { CHAT_CONNECTORS } from '../../services/chatConnectors';
import { ComposerSlashMenu, SLASH_MENU_ID, filterSlashCommands, slashOptionId, type SlashCommand } from './ComposerSlashMenu';
import type { McpServerConfig } from '../../apiTypes';
import { DictationButton, type DictationControl } from './DictationButton';
import { voiceInputSupported } from '../../hooks/useDictation';
import { stopReadingAloud } from './ReadReplyAloud';
import { readAloudSupported } from '../../services/readAloud';
import { Button } from '../ds/Button';
import { IconButton } from '../ds/IconButton';
import {
  Menu, MenuCheckboxItem, MenuContent, MenuItem, MenuLabel, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger
} from '../ds/Menu';
import { enterAction, isImeComposing } from '../ds/enterKey';
import { useFormFactor } from '../comicstudio/mobile/useFormFactor';
import { CHAT_COLUMN } from './chatColumn';
import { useQueuedMessage } from './useQueuedMessage';
import { DraftOwnerContext, draftLostNotice, placedPrefill, useComposerDraft, withPrefill, type DraftCodec, type PlacedPrefill } from '../../services/composerDrafts';
import {
  CANVAS_BG, GLASS_STRONG, HAIRLINE, MUTED, INK, SHADOW_SOFT,
  RADIUS_PANEL, PILL, ACCENT_TEXT, DENSITY, FOCUS_RING, PRIMARY_BTN, RISE_IN
} from './studioDesign';

// Layout: the words get the whole width, and one row of controls sits under them (add, the model, the mic, Send). What a
// chat may use is behind the "+"; only what is switched on shows, as a chip above the words that turns it off. The DOM
// order is the visual order. On a coarse pointer every control is 44 px.

/** Something this chat may use that is switched on: tapping it turns it off. */
const SourceChip: React.FC<{ Icon: LucideIcon; name: string; title?: string; onOff: () => void }> = ({ Icon, name, title, onOff }) => (
  <Button
    type="button" variant="outline" size="sm" onClick={onOff} title={title} aria-label={`${name}. Turn off for this chat`}
    className="max-w-full shrink-0 gap-1.5 px-2.5 font-medium sm:shrink"
  >
    <Icon aria-hidden /> <span className="min-w-0 truncate">{name}</span> <X aria-hidden className="text-[var(--ds-muted)]" />
  </Button>
);

/** A row of the "+" menu: what it is, and a few words on what it does. */
const MenuWords: React.FC<{ label: string; hint?: string }> = ({ label, hint }) => (
  <span className="min-w-0">
    <span className="block truncate">{label}</span>
    {hint ? <span className={`block text-[length:var(--ds-text-sm)] leading-5 ${MUTED}`}>{hint}</span> : null}
  </span>
);

/** What a send from the box carries besides its words and files: the id the chat gives its user turn. */
export interface ChatSendOptions {
  turnId?: string;
}

/**
 * The chat accepted a send (`true`, or nothing for a caller that never refuses) or refused it (`false`: nothing reached
 * the chat, so the box gets its words and files back).
 */
export type ChatSendResult = void | boolean | Promise<void | boolean>;

interface ChatComposerProps {
  busy: boolean;
  /**
   * The chat this box writes for (its draft is kept per chat and account: services/composerDrafts.ts). Without it, or
   * without a draft owner above, the draft lives only as long as the box.
   */
  draftId?: string;
  /** Whether the chat holds a turn with this id (a send that went, whatever its promise says later). */
  hasTurn?: (turnId: string) => boolean;
  features: ChatModelFeatures;
  reasoningLevel: ChatReasoningLevel;
  dreamstreamAccess: boolean;
  enabledTools: string[];
  toolsSupported: boolean;
  mcpServers: McpServerConfig[];
  enabledMcpServers: string[];
  onReasoningChange: (level: ChatReasoningLevel) => void;
  onDreamstreamToggle: (on: boolean) => void;
  onToggleConnector: (connector: ChatConnector, on: boolean) => void;
  onToggleMcpServer: (id: string, on: boolean) => void;
  onSend: (text: string, attachments: ChatAttachment[], opts?: ChatSendOptions) => ChatSendResult;
  /** When set, prefill the composer with this text (e.g. a suggested follow-up). */
  seedText?: string;
  onSeedConsumed?: () => void;
  /** A file to attach once, as the composer opens (the Library's "Use in chat"); then `onSeedAttachmentConsumed`. */
  seedAttachment?: IncomingAttachment | null;
  onSeedAttachmentConsumed?: () => void;
  onStop: () => void;
  /** Whether the chat's latest answer arrived whole; asked when `busy` ends, for a message waiting on it. */
  answerLanded?: () => boolean;
  /** Who answers this chat (its model button), shown beside the "+". */
  modelControl?: React.ReactNode;
  /** Opens the list of models, for a file this one cannot look at. */
  onChooseModel?: () => void;
  /** A voice entry ("Talk by voice"): open on the "Tap to talk" sheet. `onVoiceEntryDone` when it closes. */
  voiceEntry?: boolean;
  onVoiceEntryDone?: () => void;
  /** "New chat" was pressed: the box takes the keyboard, except on touch, where it would spring open. */
  typeHere?: boolean;
  onTypeHereDone?: () => void;
  /** This chat reads its answers aloud (undefined: the chat never asked, so no switch is shown). */
  spokenReplies?: boolean;
  onSpokenRepliesChange?: (on: boolean) => void;
}

const MAX_ATTACHMENTS = MAX_IMAGE_ATTACHMENTS;
const LibraryPicker = React.lazy(() => import('./library/LibraryPicker').then((m) => ({ default: m.LibraryPicker })));

/** A file handed to the composer from elsewhere (the Library's "Use in chat", a `dreamstream:attach` event). */
export interface IncomingAttachment {
  name?: string;
  mimeType?: string;
  dataUrl?: string;
  kind?: 'image' | 'document' | 'text';
  /** A book or document from the library (services/library/reference.ts). */
  library?: ChatAttachment['library'];
  /** It came out of a connected account (a mail's attachment): what is asked about it never goes to a free model. */
  connected?: true;
}

/** Shown when /api/chat/enhance answers `skipped: 'usage'`: nothing was spent and the draft is unchanged. */
export const ENHANCE_PAUSED_NOTE = 'Improving is paused while your usage is used up. Your words are unchanged, and you can still send them.';
/** Shown when the enhance request failed (network, server): calm, no raw error. */
export const ENHANCE_FAILED_NOTE = 'Could not improve it right now. Your words are unchanged.';

/** Pictures a model takes as they are. */
const PICTURE = /^image\/(?:jpeg|png|webp|gif|avif)$/;
const PICTURE_NAME = /\.(?:jpe?g|png|webp|gif|avif|heic|heif|bmp|tiff?|svg|ico)$/i;
const isPicture = (file: File): boolean => file.type.startsWith('image/') || (!file.type && PICTURE_NAME.test(file.name));
/** A picture in a format models do not take (a phone's HEIC, a BMP) as a JPEG, when this browser can read it. */
const asJpeg = async (file: File): Promise<File | null> => {
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = 'white';
    context.fillRect(0, 0, bitmap.width, bitmap.height);
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    return blob && new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return null;
  }
};

/** A document before its bytes are on it; one too large for a message stays like this. */
const documentAttachment = (file: File): ChatAttachment => ({ id: crypto.randomUUID(), name: file.name, mimeType: file.type || 'application/octet-stream', kind: 'document', dataUrl: '' });

const fileToAttachment = (file: File): Promise<ChatAttachment> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () =>
      resolve({
        id: crypto.randomUUID(),
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        kind: PICTURE.test(file.type) ? 'image' : 'document',
        dataUrl: reader.result as string
      });
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

/** The chip's name for a long paste (and how a reload names one that wasn't kept). */
const PASTED_TEXT_LABEL = 'Pasted text';

/**
 * A chat attachment in storage is its id and name only: its bytes stay on this page, so a reload names it instead, by
 * the name its chip showed (a pasted text is "Pasted text", never its internal file name).
 */
const CHAT_DRAFT_CODEC: DraftCodec<ChatAttachment> = {
  toRef: (a) => ({ id: a.id, name: a.kind === 'text' && !a.library ? PASTED_TEXT_LABEL : a.name }),
  fromRef: () => null
};

// Pasting a wall of text shouldn't bury the composer (and degrades quality). Past this
// many characters we stash it as a "Pasted text" chip instead; it's inlined back into
// the message at send time so the model still reads all of it.
const PASTE_TO_FILE_THRESHOLD = 1200;

// UTF-8-safe base64 of arbitrary text (btoa alone breaks on non-Latin1 chars).
const encodeText = (text: string): string => {
  try { return btoa(unescape(encodeURIComponent(text))); } catch { return btoa(text); }
};
const decodeTextLen = (dataUrl: string): number => {
  try {
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    return decodeURIComponent(escape(atob(b64))).length;
  } catch { return 0; }
};
const pastedChars = (dataUrl: string): string => {
  const n = decodeTextLen(dataUrl);
  return n >= 1000 ? `${Math.round(n / 100) / 10}k chars` : `${n} chars`;
};
const textAttachment = (text: string): ChatAttachment => ({
  id: crypto.randomUUID(),
  name: `pasted-text-${Date.now()}.txt`,
  mimeType: 'text/plain',
  kind: 'text',
  dataUrl: `data:text/plain;base64,${encodeText(text)}`
});

// Memoized below: an answer streaming in must not redraw the box someone is typing in.
const ChatComposerView: React.FC<ChatComposerProps> = ({
  busy,
  draftId,
  hasTurn,
  features,
  reasoningLevel,
  dreamstreamAccess,
  enabledTools,
  toolsSupported,
  mcpServers,
  enabledMcpServers,
  onReasoningChange,
  onDreamstreamToggle,
  onToggleConnector,
  onToggleMcpServer,
  onSend,
  seedText,
  onSeedConsumed,
  seedAttachment,
  onSeedAttachmentConsumed,
  onStop,
  answerLanded,
  modelControl,
  onChooseModel,
  voiceEntry = false,
  onVoiceEntryDone,
  typeHere = false,
  onTypeHereDone,
  spokenReplies,
  onSpokenRepliesChange
}) => {
  // Never lose a draft (G20; services/composerDrafts.ts): the words and files in the box are this chat's draft for this
  // account, kept outside the box. Switching chats, a visit to another page or a reload bring each chat's own draft
  // back (the files' bytes stay on this page: after a reload they are named, not restored). A seed (a suggested
  // follow-up, a handoff) goes after any draft, so the box and Send render filled from the first frame.
  const draftOwner = React.useContext(DraftOwnerContext);
  const draftScope = React.useMemo(() => (draftOwner && draftId ? { owner: draftOwner, surface: 'chat' as const, id: draftId } : null), [draftOwner, draftId]);
  const chatDraft = useComposerDraft<ChatAttachment>(draftScope, CHAT_DRAFT_CODEC, { initialText: seedText });
  const text = chatDraft.draft.text;
  const setText = chatDraft.setText;
  const attachments = chatDraft.draft.attachments;
  const setAttachments = chatDraft.setAttachments;
  // The box closes after its chat was deleted: what waited in it is not written back then. Undo holds it (AIChatPlatform).
  const chatDeleted = () => Boolean(draftId && wasDeletedThisSession(draftId));
  const waiting = useQueuedMessage({
    busy,
    landed: () => answerLanded?.() ?? true,
    send: (m) => post(m.text, m.files, m.text),
    // Before anything typed since: it was written first.
    giveBack: (m) => chatDraft.update((d) => (chatDeleted() ? d : {
      ...d,
      text: d.text.trim() && m.text ? withPrefill(m.text, d.text) : m.text || d.text,
      attachments: withFiles(m.files, d.attachments)
    })),
    keep: (m) => chatDraft.update((d) => {
      if (chatDeleted()) return d;
      const { waiting: _before, ...rest } = d;
      return m ? { ...rest, waiting: { text: m.text, attachments: m.files } } : rest;
    })
  });
  const [slashIndex, setSlashIndex] = useState(0);
  const [fileNote, setFileNote] = useState('');
  const [pickingBook, setPickingBook] = useState(false);
  const [readingFiles, setReadingFiles] = useState(false);
  const readLock = useRef(false);
  const [enhancing, setEnhancing] = useState(false);
  // Holds the pre-enhancement draft so the user can undo a suggestion they dislike.
  const [beforeEnhance, setBeforeEnhance] = useState<string | null>(null);
  // A calm one-line note when "Improve my prompt" couldn't change the draft (never silent, never a raw error).
  const [enhanceNote, setEnhanceNote] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // The whole box: the voice boxes open above it, so the words being dictated stay in view.
  const boxRef = useRef<HTMLDivElement>(null);
  // Touch (phones AND tablets): Enter is a newline and the Send button sends (contract §13.4).
  const coarse = useFormFactor().coarse;
  // Draft snapshot taken when a dictation take starts, so streamed partials replace
  // only the dictated segment instead of clobbering typed text.
  const dictationBaseRef = useRef('');
  // Whether this box is still on screen (a polish that answers after a chat switch leaves the chat it was for alone).
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  // The words autoGrow last measured. Words that arrive any other way than a keystroke (a draft back from the store
  // when the chat opens or the page reloads, a refused send put back, a prefill) are measured before the frame paints,
  // so a restored draft never opens as one line with a scrollbar.
  const grownFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el || grownFor.current === el.value) return;
    // An empty box is its one natural line (a send, the slash menu's Escape): no measured height to keep.
    if (!el.value) {
      grownFor.current = '';
      el.style.height = 'auto';
      return;
    }
    // Nothing to measure while the box is not laid out (it would read 0 and collapse).
    if (!el.scrollHeight) return;
    autoGrow(el);
  }, [text]);
  // The composer's own mic, so the "Tap to talk" sheet can start its take inside the sheet's tap.
  const dictation = useRef<DictationControl | null>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  const talkRef = useRef<HTMLButtonElement>(null);
  const voiceSheetId = useId();
  // The voice entry's sheet shows only where the browser can listen (the mic is hidden elsewhere too).
  const voiceSheet = voiceEntry && voiceInputSupported();
  const speaks = readAloudSupported();
  useEffect(() => {
    if (voiceSheet) talkRef.current?.focus();
  }, [voiceSheet]);
  const tapToTalk = () => {
    // In this tap: the browser opens the microphone only from a gesture.
    dictation.current?.start();
    onVoiceEntryDone?.();
  };
  const typeInstead = () => {
    onVoiceEntryDone?.();
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  useEffect(() => {
    if (!typeHere) return;
    // The next frame: a menu or the palette that was pressed gives the keyboard back first.
    if (!coarse) requestAnimationFrame(() => textareaRef.current?.focus());
    onTypeHereDone?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeHere]);

  /** Stop leaves the row with the answer, so the keyboard goes to the box and not to the top of the page. */
  const stop = () => {
    onStop();
    if (!coarse) textareaRef.current?.focus();
  };

  const applyDictation = (spoken: string) => {
    if (!spoken) return;
    const base = dictationBaseRef.current;
    const joined = base ? `${base.replace(/\s+$/, '')} ${spoken}` : spoken;
    setText(joined);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        autoGrow(el);
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  };

  // Prefill from a suggested follow-up, then focus the box. A layout effect: the box (and Send) appear already filled,
  // never empty for a frame first.
  const firstSeed = useRef(seedText);
  useLayoutEffect(() => {
    if (!seedText) return;
    // The first seed went into the draft with the box's first frame (useComposerDraft's initialText); a later one goes
    // after the words in the box, never over them.
    if (firstSeed.current === seedText) firstSeed.current = undefined;
    else setText((prev) => withPrefill(prev, seedText));
    onSeedConsumed?.();
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        autoGrow(el);
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedText]);

  // Widgets deep in the artifact tree (learning steps, follow-up actions) and Chat home's starters can hand the
  // composer a ready-to-send draft without prop drilling: they dispatch `dreamstream:compose` with { detail: { text } }
  // and the box fills + focuses. Never over a draft (G20): the words go after what is in the box, on a new line, and
  // take the place only of an earlier prefill nobody has touched since; `append` (a handoff) always goes after, and
  // stays.
  const lastPrefill = useRef<PlacedPrefill | null>(null);
  useEffect(() => {
    const onCompose = (e: Event) => {
      const detail = (e as CustomEvent<{ text?: string; append?: boolean }>).detail;
      const draft = detail?.text;
      if (!draft) return;
      const last = detail?.append ? null : lastPrefill.current;
      let placed = '';
      setText((prev) => (placed = withPrefill(prev, draft, last)));
      lastPrefill.current = detail?.append ? null : placedPrefill(placed, draft);
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          autoGrow(el);
          el.setSelectionRange(el.value.length, el.value.length);
        }
      });
    };
    window.addEventListener('dreamstream:compose', onCompose);
    return () => window.removeEventListener('dreamstream:compose', onCompose);
  }, []);

  // Auto-send path: a widget (e.g. the clarifying-questions card) can dispatch
  // `dreamstream:send` with { detail: { text } } to post a message immediately, without
  // routing through the textarea — used when the user has already "answered" by clicking.
  useEffect(() => {
    const onSendEvent = (e: Event) => {
      const text = (e as CustomEvent<{ text?: string }>).detail?.text?.trim();
      if (!text) return;
      // Taken: a board or a page that asks knows the words are on their way (components/chat/trip/askChat.ts).
      e.preventDefault();
      if (busy) waiting.add({ text, files: [] });
      else onSend(text, []);
    };
    window.addEventListener('dreamstream:send', onSendEvent);
    return () => window.removeEventListener('dreamstream:send', onSendEvent);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busy, onSend]);

  // Attach a file handed in from elsewhere (e.g. the Library's "Use in chat"): drop it
  // into the draft as an attachment and focus the box so the user can ask about it.
  const attachIncoming = (d: IncomingAttachment | undefined) => {
    if (!d?.dataUrl) return;
    if (readLock.current) { setFileNote('Wait for the selected files to finish attaching.'); return; }
    if ((d.kind === 'image' || d.mimeType?.startsWith('image/')) && !features.vision) { setFileNote('Choose an image-capable model before attaching pictures.'); return; }
    const item: ChatAttachment = {
      id: crypto.randomUUID(),
      name: d.name || 'attachment',
      mimeType: d.mimeType || 'application/octet-stream',
      kind: d.kind || (d.mimeType?.startsWith('image/') ? 'image' : 'document'),
      dataUrl: d.dataUrl,
      ...(d.library ? { library: d.library } : {}),
      ...(d.connected && !d.library ? { file: { key: '', name: d.name || 'attachment', kind: 'other' as const, part: 'whole' as const, connected: true as const } } : {})
    };
    let added = false;
    setAttachments((prev) => {
      if (prev.length >= MAX_ATTACHMENTS || prev.reduce((n, a) => n + a.dataUrl.length, item.dataUrl.length) > MAX_INLINE_ATTACHMENT_CHARS) {
        setFileNote('This attachment exceeds the ten-file or 6 MB total limit.'); return prev;
      }
      added = true;
      return [...prev, item];
    });
    const bytes = added && item.kind === 'document' && !item.library ? bytesOfDataUrl(item.dataUrl) : null;
    if (bytes) startReading(item, new File([bytes], item.name, { type: item.mimeType }));
    requestAnimationFrame(() => textareaRef.current?.focus());
  };
  useEffect(() => {
    const onAttach = (e: Event) => attachIncoming((e as CustomEvent<IncomingAttachment>).detail);
    window.addEventListener('dreamstream:attach', onAttach);
    return () => window.removeEventListener('dreamstream:attach', onAttach);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [features.vision]);
  // The Library's "Use in chat": the file arrives with the chat it opened, so it can never miss the composer.
  useEffect(() => {
    if (!seedAttachment) return;
    attachIncoming(seedAttachment);
    onSeedAttachmentConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedAttachment]);

  // While an answer is coming, a send waits for it (useQueuedMessage) instead of being refused.
  const canSend = !readingFiles && (text.trim().length > 0 || attachments.length > 0);
  const canEnhance = text.trim().length > 2 && !enhancing;

  // Improve the draft prompt in place (intent preserved); keeps the original for undo.
  const handleEnhance = async () => {
    if (!canEnhance) return;
    const prev = text;
    setEnhancing(true);
    setEnhanceNote(null);
    try {
      // The server answers `skipped: 'usage'` (draft echoed back, nothing spent) once the included usage is used up.
      const { enhanced, skipped } = (await enhancePrompt(prev)) as { enhanced: string; skipped?: string };
      if (skipped === 'usage') {
        setEnhanceNote(ENHANCE_PAUSED_NOTE);
      } else if (enhanced && enhanced.trim() && enhanced.trim() !== prev.trim() && mountedRef.current) {
        // Only over the words it polished: a draft that moved on while it worked (more typing, a send) keeps its own,
        // and so does a chat the person left meanwhile (its box, and the Undo for this polish, went with the switch:
        // the draft is theirs as they wrote it).
        let applied = false;
        setText((current) => {
          if (current !== prev) return current;
          applied = true;
          return enhanced.trim();
        });
        if (applied) {
          setBeforeEnhance(prev);
          requestAnimationFrame(() => textareaRef.current && autoGrow(textareaRef.current));
        }
      }
    } catch {
      // The draft is left untouched; say so calmly instead of failing silently.
      setEnhanceNote(ENHANCE_FAILED_NOTE);
    } finally {
      setEnhancing(false);
    }
  };

  const undoEnhance = () => {
    if (beforeEnhance === null) return;
    setText(beforeEnhance);
    setBeforeEnhance(null);
    requestAnimationFrame(() => textareaRef.current && autoGrow(textareaRef.current));
  };

  const resetInput = () => {
    setFileNote('');
    setBeforeEnhance(null);
    setEnhanceNote(null);
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
  };

  /** What goes leaves the box at once, by its text and the files' ids, so a box that mounts again never offers it twice. */
  const takeFromBox = (files: ChatAttachment[], boxText: string) => {
    const goneIds = new Set(files.map((f) => f.id));
    chatDraft.update((d) => {
      const textLeft = d.text === boxText ? '' : d.text;
      const left = d.attachments.filter((a) => !goneIds.has(a.id));
      return textLeft === d.text && left.length === d.attachments.length ? d : { ...d, text: textLeft, attachments: left };
    });
    lastPrefill.current = null;
    resetInput();
  };

  const withFiles = (have: ChatAttachment[], files: ChatAttachment[]) =>
    [...have, ...files.filter((f) => !have.some((a) => a.id === f.id))].slice(0, MAX_ATTACHMENTS);

  /**
   * Hand a message to the chat. If the chat refuses it, its words and files come back (after anything typed since),
   * unless the chat already holds the turn this send made: a late answer about a send that went brings nothing back.
   */
  const post = (message: string, files: ChatAttachment[], keepOnRefusal: string) => {
    const turnId = crypto.randomUUID();
    const { update } = chatDraft;
    const putBack = () => {
      if (hasTurn?.(turnId)) return;
      update((d) => ({
        ...d,
        text: keepOnRefusal ? withPrefill(d.text, keepOnRefusal) : d.text,
        attachments: withFiles(d.attachments, files)
      }));
    };
    // What was read of each file goes with it. One too large for the message is kept here before this page can go away.
    files = withReadings(files);
    void keepLargeFiles(files, (id) => draftFile(id)?.file);
    let result: ChatSendResult;
    try {
      result = onSend(message, files, { turnId });
    } catch {
      putBack();
      return;
    }
    void Promise.resolve(result).then((accepted) => {
      if (accepted === false) putBack();
      else files.forEach((f) => forgetDraftFile(f.id));
    }, putBack);
  };

  const sendFromBox = (message: string, files: ChatAttachment[], boxText: string, keepOnRefusal: string) => {
    takeFromBox(files, boxText);
    post(message, files, keepOnRefusal);
  };

  const submit = () => {
    if (!canSend || readLock.current) return;
    if (!features.vision && attachments.some(a => a.kind === 'image')) { setFileNote('Choose an image-capable model or remove the pictures.'); return; }
    // A file that is still being read holds the message, not the person: it goes by itself when the words are out.
    if (busy || stillReading(attachments).length) {
      if (attachments.length + (waiting.queued?.files.length ?? 0) > MAX_ATTACHMENTS) {
        setFileNote(`The waiting message already has files. Up to ${MAX_ATTACHMENTS} can go together.`);
        return;
      }
      takeFromBox(attachments, text);
      waiting.add({ text: text.trim(), files: attachments });
      return;
    }
    sendFromBox(text.trim(), attachments, text, text);
  };

  // Files that could not come back with the draft (their bytes stay on the page they were added on) are named once.
  const lostFiles = chatDraft.draft.lost;
  useEffect(() => {
    const words = draftLostNotice(lostFiles);
    if (!words) return;
    setFileNote(words);
    chatDraft.clearLost();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lostFiles]);

  // "/" launcher: when the whole draft is "/word" (no space yet), offer connector/tool
  // commands. Picking one either runs a ready prompt or seeds the box, and enables the
  // matching tool group so the model can act on it. Natural language still works on its own.
  const slashMatch = /^\/(\S*)$/.exec(text);
  const slashItems = slashMatch ? filterSlashCommands(slashMatch[1]) : [];
  const slashOpen = slashMatch !== null && slashItems.length > 0;

  // Keep the highlight in range as the query narrows the list.
  useEffect(() => {
    setSlashIndex(0);
  }, [text]);

  const pickSlash = (cmd?: SlashCommand) => {
    if (!cmd) return;
    if (cmd.toolCategory && toolsSupported) {
      const conn = CHAT_CONNECTORS.find((c) => c.category === cmd.toolCategory);
      if (conn) onToggleConnector(conn, true);
    }
    if (cmd.send && !busy) {
      // The "/word" leaves the box; a refused ready prompt is the launcher's, not the person's words, so none come back.
      sendFromBox(cmd.prompt, [], text, '');
      return;
    }
    setText(cmd.prompt);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        autoGrow(el);
        el.setSelectionRange(el.value.length, el.value.length);
      }
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // An open IME composition (Japanese, Chinese, Korean…) owns every key: its Enter picks a candidate, its
    // arrows move through them and Escape cancels it — never a send, a slash pick or a cleared draft.
    if (isImeComposing(e)) return;
    if (slashOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSlashIndex((i) => Math.min(slashItems.length - 1, i + 1));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSlashIndex((i) => Math.max(0, i - 1));
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pickSlash(slashItems[slashIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setText('');
        return;
      }
    }
    // A newline is the textarea's own default; only a send is ours.
    if (enterAction(e, coarse) !== 'send') return;
    e.preventDefault();
    submit();
  };

  // Pictures need a model that sees; any other file goes, and its words are taken out while the person writes. One that is
  // too large for the message goes without its bytes: its words travel, and it stays on this device.
  const handleFiles = async (files: FileList | readonly File[] | null) => {
    if (!files) return;
    if (readLock.current) { setFileNote('Wait for the selected files to finish attaching.'); return; }
    readLock.current = true;
    setReadingFiles(true);
    const documents = new Map<string, File>();
    const asDocument = (item: ChatAttachment, file: File): ChatAttachment => {
      documents.set(item.id, file);
      return { ...item, kind: 'document' };
    };
    try {
      const { added, notice } = await readAttachmentBatch(Array.from(files), attachments.length, attachments.reduce((n, a) => n + a.dataUrl.length, 0), async file => {
        if (!file.size) throw new Error(`${file.name} is empty.`);
        if (isPicture(file)) {
          if (!features.vision) throw new Error('Choose an image-capable model before attaching pictures.');
          const picture = PICTURE.test(file.type) ? file : await asJpeg(file);
          if (picture) return fileToAttachment(picture);
        }
        return asDocument(await fileToAttachment(file), file);
      }, a => a.dataUrl, MAX_INLINE_ATTACHMENT_CHARS, file => (isPicture(file) ? null : asDocument(documentAttachment(file), file)));
      setAttachments(prev => [...prev, ...added].slice(0, MAX_ATTACHMENTS));
      for (const item of added) if (documents.has(item.id)) startReading(item, documents.get(item.id)!);
      setFileNote(notice);
    } finally {
      readLock.current = false;
      setReadingFiles(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };
  const handleDrop = (files: File[], folders: number) => {
    void handleFiles(files).then(() => {
      if (folders) setFileNote('A folder cannot be attached. Open it and choose the files inside.');
      textareaRef.current?.focus();
    });
  };

  const autoGrow = (el: HTMLTextAreaElement) => {
    grownFor.current = el.value;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  };

  // Smart paste: dropped/pasted images become attachments, and a very long text paste
  // is stashed as a compact "Pasted text" chip instead of flooding the box.
  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const dt = e.clipboardData;
    if (!dt) return;
    const pasted = dt.getData('text/plain');
    // Cells or words copied from an office program come with a picture of themselves: the words are what was meant.
    const pictureOfWords = Boolean(pasted?.trim()) && Array.from(dt.files ?? []).every((f) => f.type.startsWith('image/')) && Array.from(dt.types ?? []).includes('text/html');
    if (dt.files && dt.files.length > 0 && !pictureOfWords) {
      e.preventDefault();
      void handleFiles(dt.files);
      return;
    }
    if (pasted && pasted.length >= PASTE_TO_FILE_THRESHOLD && attachments.length < MAX_ATTACHMENTS) {
      e.preventDefault();
      const item = textAttachment(pasted);
      if (readLock.current || attachments.reduce((n, a) => n + a.dataUrl.length, item.dataUrl.length) > MAX_INLINE_ATTACHMENT_CHARS) {
        setFileNote('This paste exceeds the remaining attachment space. Paste a smaller section after the current files finish.');
        return;
      }
      setAttachments((prev) => [...prev, item].slice(0, MAX_ATTACHMENTS));
    }
    // Otherwise let the textarea insert the text normally.
  };

  const canSpeak = spokenReplies !== undefined && speaks && Boolean(onSpokenRepliesChange);
  const readsAloud = canSpeak && spokenReplies === true;
  const speakReplies = (on: boolean) => {
    if (!on) stopReadingAloud();
    onSpokenRepliesChange?.(on);
  };
  const serversOn = toolsSupported ? mcpServers.filter((server) => enabledMcpServers.includes(server.id)) : [];
  const sourcesOn = dreamstreamAccess || readsAloud || serversOn.length > 0;

  return (
    <div className={`${CANVAS_BG} px-3 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] compact-h:pb-[max(0.375rem,env(safe-area-inset-bottom))]`}>
      <div
        ref={boxRef}
        data-chat-composer=""
        className={`${CHAT_COLUMN} ${GLASS_STRONG} ${HAIRLINE} ${SHADOW_SOFT} ${RADIUS_PANEL} p-2 transition-[border-color,box-shadow] duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)] motion-reduce:transition-none focus-within:border-[var(--ds-focus)] focus-within:ring-2 focus-within:ring-[var(--ds-focus)] focus-within:ring-offset-2 focus-within:ring-offset-[color:var(--ds-canvas)]`}
      >
      {/* "Talk by voice": one big, obvious way to start talking (the browser opens the mic only from a tap). On a short
          screen (under 600 px tall: a 320×568 phone, any phone on its side) the 96 px mic, its help and "Type instead"
          stacked would take most of the height, or more than the screen below the header on its side, so the sheet is
          one row there: a 44 px mic with "Tap to talk", and "Type instead". The help stays the mic's description. */}
      {voiceSheet && (
        <section
          aria-label="Talk by voice"
          data-voice-entry=""
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            typeInstead();
          }}
          className={`${RISE_IN} mb-3 flex flex-col items-center gap-2 px-2 pb-1 pt-3 text-center [@media(max-height:599px)]:mb-2 [@media(max-height:599px)]:flex-row [@media(max-height:599px)]:flex-wrap [@media(max-height:599px)]:justify-center [@media(max-height:599px)]:gap-x-3 [@media(max-height:599px)]:p-0`}
        >
          <button
            ref={talkRef}
            type="button"
            onClick={tapToTalk}
            disabled={busy}
            aria-describedby={voiceSheetId}
            className={`group flex flex-col items-center gap-2 ${RADIUS_PANEL} p-1 [@media(max-height:599px)]:flex-row [@media(max-height:599px)]:p-0 [@media(max-height:599px)]:pr-2 ${FOCUS_RING} disabled:opacity-40`}
          >
            <span className={`grid size-24 place-items-center rounded-full ${PRIMARY_BTN} ${SHADOW_SOFT} motion-safe:group-active:scale-95 [@media(max-height:599px)]:size-11`}>
              <Mic className="size-9 [@media(max-height:599px)]:size-5" aria-hidden />
            </span>
            <span className={`text-base font-semibold ${INK}`}>Tap to talk</span>
          </button>
          <p id={voiceSheetId} className={`max-w-xs text-xs ${MUTED} [@media(max-height:599px)]:hidden`}>
            Say your message, then tap Done. Your words go in the box for you to send.
            {speaks && spokenReplies ? ' Answers in this chat are read aloud.' : ''}
          </p>
          <button type="button" onClick={typeInstead} className={`${PILL} px-3 py-1 text-xs font-medium ${MUTED} hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)] ${DENSITY.coarse} ${FOCUS_RING}`}>
            Type instead
          </button>
        </section>
      )}

      {sourcesOn && (
        <div role="group" aria-label="On for this chat" data-composer-sources="" className="ds-fade-edge-x mb-1 flex items-center gap-1.5 overflow-x-auto overscroll-x-contain px-1 pt-1 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible sm:[animation:none] sm:[mask-image:none] [&::-webkit-scrollbar]:hidden">
          {dreamstreamAccess && (
            <SourceChip Icon={LayoutGrid} name="DreamStream" title="This chat can see your projects, account and usage. It cannot change them." onOff={() => onDreamstreamToggle(false)} />
          )}
          {serversOn.map((server) => (
            <SourceChip key={server.id} Icon={Server} name={server.name} title={server.url} onOff={() => onToggleMcpServer(server.id, false)} />
          ))}
          {readsAloud && <SourceChip Icon={Volume2} name="Reads answers aloud" onOff={() => speakReplies(false)} />}
        </div>
      )}

      {/* It is not sent yet, and the numbers to call do not wait for that. */}
      {waiting.queued ? <HelpNow text={waiting.queued.text} className="mb-1" /> : null}
      {waiting.queued && (
        <WaitingLine
          text={waiting.queued.text || `${waiting.queued.files.length} ${waiting.queued.files.length === 1 ? 'file' : 'files'}`}
          until={busy || !waiting.reading.length ? 'Sends when this finishes' : waiting.reading.length === 1 ? 'Sends when the file is read' : 'Sends when the files are read'}
          reading={busy ? [] : waiting.reading}
          {...(waiting.reading.length > 0 && (waiting.queued.text || waiting.queued.files.length > waiting.reading.length)
            ? { without: { label: waiting.reading.length === 1 ? 'Send without it' : 'Send without them', go: waiting.goWithout } }
            : {})}
          onTakeBack={() => { waiting.takeBack(); requestAnimationFrame(() => textareaRef.current?.focus()); }}
        />
      )}

      {fileNote && <p role="status" className={`mb-1 px-2 pt-1 text-[length:var(--ds-text-sm)] leading-5 ${MUTED}`}>{fileNote}</p>}
      {attachments.length > 0 && (
        <ChipRow count={attachments.length}>
          {attachments.map((att) => (
            <div key={att.id} className="relative shrink-0 sm:min-w-0 sm:shrink">
              {att.library ? (
                <DraftReference item={att.library} />
              ) : att.kind === 'text' && att.file ? (
                <DraftFileRef item={att.file} />
              ) : att.kind === 'text' ? (
                <div className={`h-14 max-w-[180px] rounded-xl ${HAIRLINE} bg-[var(--ds-surface-soft)] flex items-center gap-2 pl-2.5 pr-3`}>
                  <FileText className={`w-5 h-5 shrink-0 ${ACCENT_TEXT}`} />
                  <span className="min-w-0">
                    <span className={`block text-[11px] font-medium ${INK} truncate`}>{PASTED_TEXT_LABEL}</span>
                    <span className={`block text-[10px] ${MUTED}`}>{pastedChars(att.dataUrl)}</span>
                  </span>
                </div>
              ) : att.kind === 'document' ? (
                <DraftFileChip item={att} />
              ) : (
                <img src={att.dataUrl} alt={att.name} className={`w-14 h-14 object-cover rounded-xl ${HAIRLINE}`} />
              )}
              {/* The visible ✕ stays a small ink dot; the button around it is the target (28 px, 44 on touch). */}
              <span className="absolute -right-2.5 -top-2.5 flex coarse:-right-[18px] coarse:-top-[18px]">
                <IconButton
                  label={`Remove ${att.name}`}
                  size="sm"
                  onClick={() => {
                    forgetDraftFile(att.id);
                    setAttachments((prev) => prev.filter((a) => a.id !== att.id));
                  }}
                  className="rounded-full hover:bg-transparent"
                >
                  <span className={`grid size-5 place-items-center rounded-full bg-[var(--ds-ink)] text-[var(--ds-canvas)] ${SHADOW_SOFT}`}>
                    <X className="size-3" />
                  </span>
                </IconButton>
              </span>
            </div>
          ))}
        </ChipRow>
      )}
      <FileLines attachments={attachments} seesPictures={features.vision} onChooseModel={onChooseModel} />

      {enhanceNote !== null && (
        <div role="status" className={`mb-1 flex min-w-0 items-start gap-1.5 px-2 pt-1 text-[length:var(--ds-text-sm)] leading-5 ${MUTED}`}>
          <Wand2 className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden />
          {/* Clears itself on the next keystroke, send or polish. */}
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{enhanceNote}</span>
        </div>
      )}

      {enhancing && (
        <p role="status" className={`mb-1 flex items-center gap-1.5 px-2 pt-1 text-[length:var(--ds-text-sm)] leading-5 ${MUTED}`}>
          <Loader2 aria-hidden className="size-3.5 animate-spin motion-reduce:animate-none" /> Improving your message
        </p>
      )}
      {beforeEnhance !== null && (
        <div className={`mb-1 flex flex-wrap items-center gap-x-2 px-2 pt-1 text-[length:var(--ds-text-sm)] ${MUTED}`}>
          <Wand2 className="size-3.5" aria-hidden />
          <span>Improved. Read it before you send it.</span>
          <Button type="button" variant="link" size="sm" onClick={undoEnhance} className="px-0"><Undo2 aria-hidden /> Undo</Button>
        </div>
      )}

      <div className="relative" data-composer-row="">
        {slashOpen && (
          <ComposerSlashMenu items={slashItems} activeIndex={slashIndex} onPick={pickSlash} onHover={setSlashIndex} />
        )}

        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => {
            const v = e.target.value;
            setText(v);
            if (beforeEnhance !== null) setBeforeEnhance(null);
            if (enhanceNote !== null) setEnhanceNote(null);
            autoGrow(e.target);
          }}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          rows={1}
          aria-label="Message the model"
          aria-controls={slashOpen ? SLASH_MENU_ID : undefined}
          aria-activedescendant={slashOpen && slashItems[slashIndex] ? slashOptionId(slashItems[slashIndex]) : undefined}
          // Touch: Enter is a newline (the Send button sends), and the keyboard's key says so.
          enterKeyHint={coarse ? 'enter' : 'send'}
          placeholder="Ask anything"
          // 16 px on every touch device (iOS never zooms into the field); the reading size with a mouse from sm.
          className={`block w-full min-w-0 resize-none bg-transparent px-2 py-2 text-base sm:text-[length:var(--ds-text-md)] coarse:text-base ${DENSITY.coarse} text-[var(--ds-ink)] placeholder:text-[var(--ds-muted)] outline-none max-h-[200px]`}
        />

        {/* With text at twice its size on a phone the row breaks into two, so the model keeps its name and Send stays in the box. */}
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-1" data-composer-tools="">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
          <Menu>
            <MenuTrigger asChild>
              <IconButton label="Add files, sources and more" size="lg" className={`rounded-full ${MUTED} hover:text-[var(--ds-ink)]`}>
                <Plus className="size-5" />
              </IconButton>
            </MenuTrigger>
            <MenuContent side="top" align="start" className="w-72" onCloseAutoFocus={(e) => {
              // Back to the words, not to the "+": what was chosen is about the message.
              e.preventDefault();
              if (!coarse) textareaRef.current?.focus();
            }}>
              <MenuItem onSelect={() => fileInputRef.current?.click()} disabled={readingFiles || attachments.length >= MAX_ATTACHMENTS}>
                <Paperclip aria-hidden />
                <MenuWords label="Attach files" hint={features.vision ? 'Documents, books, sheets and pictures, up to 10' : 'Documents, books and sheets. This model cannot see pictures.'} />
              </MenuItem>
              <MenuItem onSelect={() => setPickingBook(true)} disabled={readingFiles || attachments.length >= MAX_ATTACHMENTS}>
                <BookText aria-hidden />
                <MenuWords label="From your library" hint="Ask about a book or a document you keep" />
              </MenuItem>
              <MenuItem onSelect={handleEnhance} disabled={!canEnhance}>
                <Wand2 aria-hidden />
                <MenuWords label="Improve my message" hint={text.trim().length > 2 ? 'Rewrites it for you to check' : 'Write a few words first'} />
              </MenuItem>
              <MenuSeparator />
              <MenuLabel>This chat can use</MenuLabel>
              <MenuCheckboxItem checked={dreamstreamAccess} onCheckedChange={(on) => onDreamstreamToggle(on === true)}>
                <MenuWords label="DreamStream" hint="Your projects, account and usage. Read only." />
              </MenuCheckboxItem>
              {toolsSupported && mcpServers.map((server) => (
                <MenuCheckboxItem key={server.id} checked={enabledMcpServers.includes(server.id)} onCheckedChange={(on) => onToggleMcpServer(server.id, on === true)}>
                  <MenuWords label={server.name} hint="Your own server" />
                </MenuCheckboxItem>
              ))}
              {canSpeak && (
                <MenuCheckboxItem checked={spokenReplies === true} onCheckedChange={(on) => speakReplies(on === true)}>
                  <MenuWords label="Read answers aloud" />
                </MenuCheckboxItem>
              )}
              {features.reasoning && (
                <>
                  <MenuSeparator />
                  <MenuLabel>Thinking before it answers</MenuLabel>
                  <MenuRadioGroup value={reasoningLevel} onValueChange={(level) => onReasoningChange(level as ChatReasoningLevel)}>
                    {REASONING_LEVELS.map((level) => <MenuRadioItem key={level.value} value={level.value}>{level.label}</MenuRadioItem>)}
                  </MenuRadioGroup>
                </>
              )}
            </MenuContent>
          </Menu>
          {/* What it holds goes by the room it has here: beside an open file the message box is narrow on a wide screen too. */}
          {modelControl ? <div className="flex min-w-0 flex-[1_1_4.5rem] [container-type:inline-size]">{modelControl}</div> : <span className="flex-1" />}
          <DictationButton
            controlRef={dictation}
            disabled={busy}
            stackAboveRef={boxRef}
            onStart={() => {
              dictationBaseRef.current = text;
              // The mic must not hear an answer being read aloud.
              stopReadingAloud();
            }}
            onPartial={applyDictation}
            onFinal={(spoken) => {
              applyDictation(spoken);
              // A chat by voice moves on to Send (no phone keyboard springs up); otherwise back to the box to edit.
              if (spokenReplies && spoken.trim()) requestAnimationFrame(() => sendRef.current?.focus());
              else textareaRef.current?.focus();
            }}
          />
          {busy && (
            <IconButton label="Stop" variant="outline" size="lg" onClick={stop} className="rounded-full">
              <Square className="size-3.5 fill-current" />
            </IconButton>
          )}
          {(!busy || canSend) && (
            // The one primary action, so the one filled control on the row; with nothing to send it sinks into the well.
            <IconButton
              ref={sendRef}
              label={busy ? 'Send when this finishes' : 'Send'}
              title={busy ? undefined : coarse ? 'Send' : 'Send (Enter)'}
              variant="default"
              size="lg"
              onClick={submit}
              disabled={!canSend}
              className="rounded-full disabled:bg-[var(--ds-well-strong)] disabled:text-[var(--ds-muted)] disabled:opacity-100 disabled:shadow-none"
            >
              <ArrowUp className="size-5" />
            </IconButton>
          )}
        </div>
      </div>
      </div>
      <FileDrop inside={boxRef} hint={features.vision ? 'Documents, books, sheets and pictures, up to 10' : 'Documents, books and sheets, up to 10'} onDrop={handleDrop} />
      {pickingBook ? <React.Suspense fallback={null}><LibraryPicker onPick={attachIncoming} onClose={() => setPickingBook(false)} /></React.Suspense> : null}
    </div>
  );
};

export const ChatComposer = React.memo(ChatComposerView);
ChatComposer.displayName = 'ChatComposer';
