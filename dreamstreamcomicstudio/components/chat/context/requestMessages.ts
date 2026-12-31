// A stored turn as the message a request carries, and which turns belong to the conversation a model reads.

import type { ChatMessagePart, ChatRequestMessage } from '../../../apiTypes';
import type { ChatTurn } from '../../../services/chatStorage';
import { referenceBlock } from '../../../services/library/reference';
import { askBlock } from '../../../services/reader/askAbout';
import { cardsLine, hasFindings } from '../answerRun';
import { connectorMarkerFor } from '../connectorPrivacy';

// Decode a base64 data: URL back to its text (UTF-8 safe). Used to inline 'text'
// (pasted-block) attachments into the message so the model reads them.
const decodeTextAttachment = (dataUrl: string): string => {
  try {
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    return decodeURIComponent(escape(atob(b64)));
  } catch {
    return '';
  }
};

/** What was said in a turn, with its pasted long texts folded back in so the model sees every word. */
export const wordsOfTurn = (turn: Pick<ChatTurn, 'content' | 'attachments'>): string => {
  let text = turn.content || '';
  for (const a of turn.attachments || []) {
    // A file goes with the parts of it that were chosen for this message; the rest is beside the messages (services/chatFiles).
    if (a.kind === 'document' && a.file?.read?.passages) text += `${text ? '\n\n' : ''}${askBlock(a.file, a.file.read.passages)}`;
    if (a.kind !== 'text') continue;
    const body = decodeTextAttachment(a.dataUrl);
    if (body) text += `${text ? '\n\n' : ''}${a.library ? referenceBlock(a.library, body) : a.file ? askBlock(a.file, body) : `[Pasted text — ${a.name}]\n"""\n${body}\n"""`}`;
  }
  return text;
};

/**
 * One stored turn as a request message. An assistant turn that connected-account content entered
 * carries `connectorData: true` (the server's mark on its reply, or a connector tool among its tool
 * events), so the server refuses a free-model turn of this chat without a lookup
 * (components/chat/connectorPrivacy.ts).
 */
export const toRequestMessage = (turn: ChatTurn): ChatRequestMessage => {
  // An answer that is only cards still tells the model what was shown.
  const text = wordsOfTurn(turn) || (turn.role === 'assistant' ? cardsLine(turn) : '');
  // Only true images go to the model as image parts; a document's words and 'text' were just inlined above.
  const imageAtts = (turn.attachments || []).filter((a) => a.kind === 'image');
  if (imageAtts.length > 0) {
    const parts: ChatMessagePart[] = [];
    if (text) parts.push({ type: 'text', text });
    for (const att of imageAtts) parts.push({ type: 'image_url', image_url: { url: att.dataUrl } });
    return { role: turn.role, content: parts, ...connectorMarkerFor(turn) };
  }
  return { role: turn.role, content: text, ...connectorMarkerFor(turn) };
};

/**
 * A turn that is part of the conversation the model sees: not a failed attempt, not a notice, not one stopped before it brought
 * anything.
 */
export const isHistoryTurn = (turn: ChatTurn): boolean => !turn.error && !turn.notice && !(turn.stopped && !hasFindings(turn));
