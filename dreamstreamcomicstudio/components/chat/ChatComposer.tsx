import { MAX_IMAGE_ATTACHMENTS, MAX_INLINE_ATTACHMENT_CHARS } from '../../shared/attachmentLimits';
import { readAttachmentBatch } from '../../services/attachmentBatch';
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { Send, Paperclip, X, Brain, Square, Loader2, LayoutGrid, FileText, Wand2, Undo2, Server, Mic, Volume2 } from 'lucide-react';
import type { ChatReasoningLevel } from '../../apiTypes';
import type { ChatAttachment } from '../../services/chatStorage';
import { enhancePrompt } from '../../services/chatApi';
import { REASONING_LEVELS, type ChatModelFeatures } from '../../services/chatFeatures';
import type { ChatConnector } from '../../services/chatConnectors';
import { CHAT_CONNECTORS } from '../../services/chatConnectors';
import { ComposerSlashMenu, filterSlashCommands, type SlashCommand } from './ComposerSlashMenu';
import type { McpServerConfig } from '../../apiTypes';
import { DictationButton, type DictationControl } from './DictationButton';
import { voiceInputSupported } from '../../hooks/useDictation';
import { stopReadingAloud } from './ReadReplyAloud';
import { readAloudSupported } from '../../services/readAloud';
import { IconButton } from '../ds/IconButton';
import { enterAction, isImeComposing } from '../ds/enterKey';
import { useFormFactor } from '../comicstudio/mobile/useFormFactor';
import { CHAT_COLUMN } from './chatColumn';
import { DraftOwnerContext, draftLostNotice, placedPrefill, useComposerDraft, withPrefill, type DraftCodec, type PlacedPrefill } from '../../services/composerDrafts';
import {
  CANVAS_BG, GLASS_STRONG, HAIRLINE, MUTED, INK, SHADOW_SOFT,
  RADIUS_PANEL, PILL, ACCENT_TEXT, ACCENT_SOFT_BG, DENSITY, FOCUS_RING, PRIMARY_BTN, RISE_IN
} from './studioDesign';

// Layout (contract §13.4, the StudioComposer pattern): the composer's own width decides, through a CSS container query
// on the box (not the viewport — the inline sidebar and the side panel narrow the pane on tablets and desktops). Under
// 40rem of content the message box is a full-width row and Attach, Improve, the mic and Send sit on a tool row under
// it; from 40rem they share one row and the box keeps at least 60 % of it (the row wraps rather than squeeze it).
// The DOM order is the visual order in both: box, tools, Send. On a coarse pointer every control is 44 px.

/** A toggle pill (DreamStream, an MCP server): 44 px tall on touch, the soft accent when on. */
const togglePill = (on: boolean) =>
  `flex shrink-0 items-center gap-1.5 text-[11px] font-medium ${PILL} px-2.5 py-1 ${DENSITY.coarse} coarse:px-3 coarse:text-[12px] ${FOCUS_RING} ${
    on ? `${ACCENT_SOFT_BG} ${ACCENT_TEXT} border-[color:color-mix(in_srgb,var(--ds-accent)_30%,transparent)]` : `${MUTED} hover:bg-[var(--ds-hover)]`
  }`;

/**
 * A toggle's visible on/off word. The state is `aria-pressed`'s to say, so the word is hidden from assistive tech and
 * the button's name stays the same whichever way it is set ("DreamStream, toggle button, pressed"), as the toggle-button
 * pattern asks; the name is still the start of the visible label, so a voice command for it works.
 */
const OnOffWord: React.FC<{ on: boolean }> = ({ on }) => <span aria-hidden="true">{on ? 'on' : 'off'}</span>;

/** Attach and Improve: quiet outlined squares, 36 px with a mouse and 44 px on touch. */
const TOOL_BTN = `${MUTED} hover:text-[var(--ds-ink)] disabled:opacity-40`;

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
  /** A voice entry ("Talk by voice"): open on the "Tap to talk" sheet. `onVoiceEntryDone` when it closes. */
  voiceEntry?: boolean;
  onVoiceEntryDone?: () => void;
  /** This chat reads its answers aloud (undefined: the chat never asked, so no switch is shown). */
  spokenReplies?: boolean;
  onSpokenRepliesChange?: (on: boolean) => void;
}

const MAX_ATTACHMENTS = MAX_IMAGE_ATTACHMENTS;

/** A file handed to the composer from elsewhere (the Library's "Use in chat", a `dreamstream:attach` event). */
export interface IncomingAttachment {
  name?: string;
  mimeType?: string;
  dataUrl?: string;
  kind?: 'image' | 'document';
}

/** Shown when /api/chat/enhance answers `skipped: 'usage'`: nothing was spent and the draft is unchanged. */
export const ENHANCE_PAUSED_NOTE = 'Prompt polish is paused while your usage is used up — your draft is unchanged, and you can still send it.';
/** Shown when the enhance request failed (network, server): calm, no raw error. */
export const ENHANCE_FAILED_NOTE = 'Couldn’t polish the prompt right now — your draft is unchanged.';

const fileToAttachment = (file: File): Promise<ChatAttachment> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () =>
      resolve({
        id: crypto.randomUUID(),
        name: file.name,
        mimeType: file.type,
        kind: file.type.startsWith('image/') ? 'image' : 'document',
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
  toRef: (a) => ({ id: a.id, name: a.kind === 'text' ? PASTED_TEXT_LABEL : a.name }),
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
  voiceEntry = false,
  onVoiceEntryDone,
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
  const [slashIndex, setSlashIndex] = useState(0);
  const [fileNote, setFileNote] = useState('');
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
      const text = (e as CustomEvent<{ text?: string }>).detail?.text;
      if (!text || !text.trim() || busy) return;
      onSend(text.trim(), []);
    };
    window.addEventListener('dreamstream:send', onSendEvent);
    return () => window.removeEventListener('dreamstream:send', onSendEvent);
  }, [busy, onSend]);

  // Attach a file handed in from elsewhere (e.g. the Library's "Use in chat"): drop it
  // into the draft as an attachment and focus the box so the user can ask about it.
  const attachIncoming = (d: IncomingAttachment | undefined) => {
    if (!d?.dataUrl) return;
    if (readLock.current) { setFileNote('Wait for the selected files to finish attaching.'); return; }
    if ((d.kind === 'image' || d.mimeType?.startsWith('image/')) && !features.vision) { setFileNote('Choose an image-capable model before attaching pictures.'); return; }
    setAttachments((prev) => {
      if (prev.length >= MAX_ATTACHMENTS || prev.reduce((n, a) => n + a.dataUrl.length, d.dataUrl!.length) > MAX_INLINE_ATTACHMENT_CHARS) {
        setFileNote('This attachment exceeds the ten-file or 6 MB total limit.'); return prev;
      }
      return [
        ...prev,
        {
          id: crypto.randomUUID(),
          name: d.name || 'attachment',
          mimeType: d.mimeType || 'application/octet-stream',
          kind: d.kind || (d.mimeType?.startsWith('image/') ? 'image' : 'document'),
          dataUrl: d.dataUrl as string
        }
      ];
    });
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

  const canSend = !readingFiles && (text.trim().length > 0 || attachments.length > 0) && !busy;
  const canEnhance = text.trim().length > 2 && !busy && !enhancing;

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

  /**
   * Send from the box. What goes leaves the draft at once (the message is in the chat now), by the box's text and the
   * files' ids, so a box that mounts again, here or after a switch, can never offer it a second time. If the chat
   * refuses the send, it comes back (after anything typed since), unless the chat already holds the turn this send
   * made: a late answer about a send that went never brings its words or files back.
   */
  const sendFromBox = (message: string, files: ChatAttachment[], boxText: string, keepOnRefusal: string) => {
    const turnId = crypto.randomUUID();
    const sentIds = new Set(files.map((f) => f.id));
    const { update } = chatDraft;
    update((d) => {
      const textLeft = d.text === boxText ? '' : d.text;
      const left = d.attachments.filter((a) => !sentIds.has(a.id));
      return textLeft === d.text && left.length === d.attachments.length ? d : { ...d, text: textLeft, attachments: left };
    });
    lastPrefill.current = null;
    resetInput();
    const putBack = () => {
      if (hasTurn?.(turnId)) return;
      update((d) => ({
        ...d,
        text: keepOnRefusal ? withPrefill(d.text, keepOnRefusal) : d.text,
        attachments: [...d.attachments, ...files.filter((f) => !d.attachments.some((a) => a.id === f.id))].slice(0, MAX_ATTACHMENTS)
      }));
    };
    let result: ChatSendResult;
    try {
      result = onSend(message, files, { turnId });
    } catch {
      putBack();
      return;
    }
    void Promise.resolve(result).then((accepted) => {
      if (accepted === false) putBack();
    }, putBack);
  };

  const submit = () => {
    if (busy) return;
    if (!canSend || readLock.current) return;
    if (!features.vision && attachments.some(a => a.kind === 'image')) { setFileNote('Choose an image-capable model or remove the pictures.'); return; }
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

  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    // Images need a vision model; PDFs are always accepted (viewer-only); CSV/JSON/text
    // data files are accepted so tools like run_python can read/convert/process them.
    const DATA_TYPES = ['text/csv', 'application/json', 'text/plain'];
    const DATA_EXTS = /\.(csv|tsv|json|txt)$/i;
    const isDataFile = (f: File) => DATA_TYPES.includes(f.type) || DATA_EXTS.test(f.name);
    if (readLock.current) { setFileNote('Wait for the selected files to finish attaching.'); return; }
    readLock.current = true;
    setReadingFiles(true);
    try {
      const { added, notice } = await readAttachmentBatch(Array.from(files), attachments.length, attachments.reduce((n, a) => n + a.dataUrl.length, 0), async file => {
        if (!file.size) throw new Error(`${file.name} is empty.`);
        if (file.type.startsWith('image/') && !features.vision) throw new Error('Choose an image-capable model before attaching pictures.');
        if (!((features.vision && /^image\/(jpeg|png|webp|gif|avif)$/.test(file.type)) || file.type === 'application/pdf' || isDataFile(file))) {
          throw new Error(`${file.name} is an unsupported file type.`);
        }
        return fileToAttachment(file);
      }, a => a.dataUrl);
      setAttachments(prev => [...prev, ...added].slice(0, MAX_ATTACHMENTS));
      setFileNote(notice);
    } finally {
      readLock.current = false;
      setReadingFiles(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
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
    if (dt.files && dt.files.length > 0) {
      e.preventDefault();
      void handleFiles(dt.files);
      return;
    }
    const pasted = dt.getData('text/plain');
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

  return (
    <div className={`${CANVAS_BG} px-3 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))]`}>
      <div
        ref={boxRef}
        data-chat-composer=""
        className={`${CHAT_COLUMN} [container-type:inline-size] ${GLASS_STRONG} ${HAIRLINE} ${SHADOW_SOFT} ${RADIUS_PANEL} p-3 transition-[border-color,box-shadow] duration-[var(--ds-motion-medium)] ease-[var(--ds-ease)] motion-reduce:transition-none focus-within:border-[var(--ds-focus)] focus-within:ring-2 focus-within:ring-[var(--ds-focus)] focus-within:ring-offset-2 focus-within:ring-offset-[color:var(--ds-canvas)]`}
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

      {/* Feature toggles: what this chat may use. Each is a real toggle (aria-pressed) and 44 px on touch. On a phone
          they are one row that scrolls sideways (44 px pills would otherwise stack three rows deep and leave the thread
          a sliver above the keyboard); from 40rem, or with a mouse, they wrap. */}
      <div className="flex flex-wrap items-center gap-2 mb-2 coarse:[@container(max-width:39.99rem)]:-mx-1 coarse:[@container(max-width:39.99rem)]:flex-nowrap coarse:[@container(max-width:39.99rem)]:overflow-x-auto coarse:[@container(max-width:39.99rem)]:px-1 coarse:[@container(max-width:39.99rem)]:py-1 coarse:[@container(max-width:39.99rem)]:[scrollbar-width:none]" data-composer-toggles="">
        {features.reasoning && (
          <label className={`flex shrink-0 items-center gap-1.5 text-[11px] font-medium ${PILL} pl-2.5 pr-1.5 ${DENSITY.coarse} coarse:pl-3 coarse:text-[12px] ${MUTED} focus-within:ring-2 focus-within:ring-[var(--ds-focus)]`}>
            <Brain className="w-3.5 h-3.5" aria-hidden /> Reasoning
            <select
              value={reasoningLevel}
              onChange={(e) => onReasoningChange(e.target.value as ChatReasoningLevel)}
              aria-label="Reasoning"
              // The select fills the pill's height (24 px with a mouse, 44 on touch), so the whole pill is its target.
              className={`self-stretch min-h-6 bg-transparent outline-none font-medium cursor-pointer ${DENSITY.coarse}`}
            >
              {REASONING_LEVELS.map((lvl) => (
                <option key={lvl.value} value={lvl.value}>{lvl.label}</option>
              ))}
            </select>
          </label>
        )}
        {/* No Web toggle, and no Web props: live web grounding is the server's own default for OpenRouter turns
            (server/src/routes/chat.ts never reads a client webSearch flag), so a switch here would not change what the
            model does. A real switch needs that server and cost change first (docs/features/chat-composer.md). */}
        <button
          type="button"
          onClick={() => onDreamstreamToggle(!dreamstreamAccess)}
          aria-pressed={dreamstreamAccess}
          className={togglePill(dreamstreamAccess)}
          title="DreamStream connector: let this chat see your own projects, account and usage (read-only, sanitized). Off by default."
        >
          <LayoutGrid className="w-3.5 h-3.5" aria-hidden /> DreamStream <OnOffWord on={dreamstreamAccess} />
        </button>
        {/* A chat opened by voice reads its answers aloud; this is its switch (other chats never asked, so none). */}
        {spokenReplies !== undefined && speaks && onSpokenRepliesChange && (
          <button
            type="button"
            onClick={() => {
              if (spokenReplies) stopReadingAloud();
              onSpokenRepliesChange(!spokenReplies);
            }}
            aria-pressed={spokenReplies}
            className={togglePill(spokenReplies)}
            title="Read each new answer in this chat aloud, with a voice on this device."
          >
            <Volume2 className="w-3.5 h-3.5" aria-hidden /> Speak replies <OnOffWord on={spokenReplies} />
          </button>
        )}

        {toolsSupported &&
          mcpServers.map((server) => {
            const on = enabledMcpServers.includes(server.id);
            return (
              <button
                type="button"
                key={server.id}
                onClick={() => onToggleMcpServer(server.id, !on)}
                aria-pressed={on}
                className={`${togglePill(on)} min-w-0 max-w-full`}
                title={`Custom MCP server: ${server.url}`}
              >
                <Server className="w-3.5 h-3.5 shrink-0" aria-hidden /> <span className="min-w-0 truncate">{server.name}</span> <OnOffWord on={on} />
              </button>
            );
          })}
      </div>

      {fileNote && <p role="status" className={`mb-2 text-xs ${MUTED}`}>{fileNote}</p>}
      {/* Attachment previews. On touch each ✕ is a 44 px target centred near its corner, so the chips space out
          (and the row clears the pills above) far enough that no ✕ reaches a neighbour. */}
      {attachments.length > 0 && (
        <div role="group" aria-label="Attachments" className="flex flex-wrap gap-2 mb-2 coarse:gap-5 coarse:pt-2.5">
          {attachments.map((att) => (
            <div key={att.id} className="relative">
              {att.kind === 'text' ? (
                <div className={`h-14 max-w-[180px] rounded-xl ${HAIRLINE} bg-[var(--ds-surface-soft)] flex items-center gap-2 pl-2.5 pr-3`}>
                  <FileText className={`w-5 h-5 shrink-0 ${ACCENT_TEXT}`} />
                  <span className="min-w-0">
                    <span className={`block text-[11px] font-medium ${INK} truncate`}>{PASTED_TEXT_LABEL}</span>
                    <span className={`block text-[10px] ${MUTED}`}>{pastedChars(att.dataUrl)}</span>
                  </span>
                </div>
              ) : att.kind === 'document' ? (
                <div className={`w-14 h-14 rounded-xl ${HAIRLINE} bg-[var(--ds-surface-soft)] flex flex-col items-center justify-center p-1`}>
                  <FileText className={`w-5 h-5 ${ACCENT_TEXT}`} />
                  <span className={`text-[8px] font-medium ${MUTED} truncate w-full text-center mt-0.5`}>{att.name}</span>
                </div>
              ) : (
                <img src={att.dataUrl} alt={att.name} className={`w-14 h-14 object-cover rounded-xl ${HAIRLINE}`} />
              )}
              {/* The visible ✕ stays a small ink dot; the button around it is the target (28 px, 44 on touch). */}
              <span className="absolute -right-2.5 -top-2.5 flex coarse:-right-[18px] coarse:-top-[18px]">
                <IconButton
                  label={`Remove ${att.name}`}
                  size="sm"
                  onClick={() => setAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                  className="rounded-full hover:bg-transparent"
                >
                  <span className={`grid size-5 place-items-center rounded-full bg-[var(--ds-ink)] text-[var(--ds-canvas)] ${SHADOW_SOFT}`}>
                    <X className="size-3" />
                  </span>
                </IconButton>
              </span>
            </div>
          ))}
        </div>
      )}

      {enhanceNote !== null && (
        <div role="status" className={`flex min-w-0 items-start gap-1.5 mb-1.5 text-[11px] ${MUTED}`}>
          <Wand2 className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden />
          {/* Clears itself on the next keystroke, send or polish. */}
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{enhanceNote}</span>
        </div>
      )}

      {beforeEnhance !== null && (
        <div className={`flex flex-wrap items-center gap-x-1.5 mb-1.5 text-[11px] ${ACCENT_TEXT}`}>
          <Wand2 className="w-3.5 h-3.5" aria-hidden />
          <span className="font-semibold">Prompt enhanced.</span>
          <span className={MUTED}>Review it, then send — or</span>
          <button type="button" onClick={undoEnhance} className={`flex items-center gap-0.5 font-semibold hover:text-[var(--ds-ink)] underline ${DENSITY.coarse} ${FOCUS_RING}`}>
            <Undo2 className="w-3 h-3" aria-hidden /> undo
          </button>
        </div>
      )}

      {/* The box, then its tools, then Send — stacked under 40rem of composer, one row from 40rem. */}
      <div className="relative flex flex-wrap items-end gap-2" data-composer-row="">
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
          // Touch: Enter is a newline (the Send button sends), and the keyboard's key says so.
          enterKeyHint={coarse ? 'enter' : 'send'}
          placeholder={coarse ? 'Message the model…' : 'Message the model…  (Enter to send)'}
          // 16 px on every touch device (iOS never zooms into the field); 14 px with a mouse from sm.
          className={`min-w-0 basis-full [@container(min-width:40rem)]:min-w-[60%] [@container(min-width:40rem)]:flex-1 [@container(min-width:40rem)]:basis-0 resize-none bg-transparent rounded-xl px-3 py-2.5 text-base sm:text-sm coarse:text-base ${DENSITY.coarse} text-[var(--ds-ink)] placeholder:text-[var(--ds-muted)] outline-none max-h-[200px]`}
        />

        <div className="flex shrink-0 items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept={`${features.vision ? 'image/*,' : ''}application/pdf,text/csv,application/json,text/plain,.csv,.tsv,.json,.txt`}
            multiple
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
          <IconButton
            label="Attach files"
            title={features.vision ? 'Attach up to 10 images or files (6 MB total)' : 'Attach a PDF or a data file (CSV, JSON, text)'}
            variant="outline"
            size="lg"
            onClick={() => fileInputRef.current?.click()}
            disabled={readingFiles || attachments.length >= MAX_ATTACHMENTS}
            className={TOOL_BTN}
          >
            <Paperclip className="size-4" />
          </IconButton>
          <IconButton
            label="Improve my prompt"
            title="Improve my prompt (keeps your intent — review before sending)"
            variant="outline"
            size="lg"
            onClick={handleEnhance}
            disabled={!canEnhance}
            className={`hidden sm:inline-flex ${TOOL_BTN}`}
          >
            {enhancing ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />}
          </IconButton>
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
        </div>

        {/* Send sits at the end of the tool row (stacked) or of the one row (wide). */}
        <div className="ml-auto flex shrink-0 items-center">
          {busy ? (
            <IconButton label="Stop" variant="destructive" size="lg" onClick={onStop} className="rounded-full">
              <Square className="size-4" />
            </IconButton>
          ) : (
            // The one primary action, so the one filled control on the row (the ink primary under the skin, as in
            // StudioComposer); with nothing to send it sinks into the well like StudioComposer's.
            <IconButton
              ref={sendRef}
              label="Send"
              title={coarse ? 'Send' : 'Send (Enter)'}
              variant="default"
              size="lg"
              onClick={submit}
              disabled={!canSend}
              className="rounded-full disabled:bg-[var(--ds-well-strong)] disabled:text-[var(--ds-muted)] disabled:opacity-100 disabled:shadow-none motion-safe:hover:-translate-y-px"
            >
              <Send className="size-4" />
            </IconButton>
          )}
        </div>
      </div>
      </div>
    </div>
  );
};

export const ChatComposer = React.memo(ChatComposerView);
ChatComposer.displayName = 'ChatComposer';
