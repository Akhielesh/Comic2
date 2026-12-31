// Follow-up chips ("You might ask"), bought once per answer (code-chat-followups-rebought).
//
// The suggestions are a metered helper model call (/api/chat/followups, held against the person's
// allowance). They used to be fetched by FollowUpChips whenever a chat whose last turn was an answer
// came into view — again after every switch between chats, every reopen and every reload. Now
// AIChatPlatform's runGeneration asks ONCE, right after a fresh answer is finalized, and keeps the
// chips on that answer version (saved and synced with the chat). FollowUpChips only renders what is
// stored and never fetches; an older answer with no stored chips simply shows none.
//
// Kept free of React and the network so AIChatPlatform and FollowUpChips share it (and tests that
// mock either one still get the real rules).

import type { ChatRequest } from '../../apiTypes';
import { shownVariantIndex, type ChatSession, type ChatTurn } from '../../services/chatStorage';
import { withoutPages } from '../../shared/websitePage';
import { connectorMarkerFor } from './connectorPrivacy';

/** Chips shown under one answer at most. */
export const MAX_FOLLOW_UPS = 4;

/**
 * The conversation the helper sees (the last six turns). A notice turn is not part of it; an answer
 * connected-account content entered keeps its provenance marker, so the helper treats this chat as
 * connected (connectorPrivacy.ts).
 */
export const buildMessages = (session: Pick<ChatSession, 'turns'>): ChatRequest['messages'] =>
  session.turns
    .filter((t) => (t.role === 'user' || t.role === 'assistant') && !t.error && !t.notice && t.content.trim())
    .slice(-6)
    .map((t) => ({ role: t.role as 'user' | 'assistant', content: withoutPages(t.content.trim()).slice(0, 8000), ...connectorMarkerFor(t) }));

/** A real, completed answer: the only kind of turn follow-ups are asked for. */
export const isAnswerTurn = (turn: ChatTurn | undefined): turn is ChatTurn =>
  Boolean(turn) && turn!.role === 'assistant' && !turn!.error && !turn!.notice && Boolean(turn!.content.trim());

/** The server's suggestions, trimmed, de-duplicated and capped. */
export const cleanFollowUps = (list: unknown): string[] => {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const s = typeof item === 'string' ? item.trim() : '';
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length >= MAX_FOLLOW_UPS) break;
  }
  return out;
};

/**
 * The turn with `followUps` stored on answer version `version` — and shown on the turn only while
 * that version is the one on screen (flipping versions shows each version's own chips, applyVariant).
 * A regenerate in progress is not that version even though it keeps the index until it finishes: its
 * words are cleared and streaming, so chips that land meanwhile stay on their own version and never
 * show under the new (or a stopped) reply. An answer with no recorded versions keeps them on the turn.
 */
export const withFollowUps = (turn: ChatTurn, version: number, followUps: string[]): ChatTurn => {
  const variants = turn.variants?.length
    ? turn.variants.map((v, i) => (i === version ? { ...v, followUps } : v))
    : turn.variants;
  const shown =
    !turn.variants?.length || (shownVariantIndex(turn) === version && turn.content === turn.variants[version]?.content);
  return { ...turn, ...(variants ? { variants } : {}), ...(shown ? { followUps } : {}) };
};

/** The chips under the latest turn of a chat: only stored ones, only under a completed answer. */
export const storedFollowUps = (session: Pick<ChatSession, 'turns'>): string[] => {
  const last = session.turns[session.turns.length - 1];
  return isAnswerTurn(last) ? cleanFollowUps(last.followUps) : [];
};
