// The answer to a question that was asked from the reader, taken from the chat it was asked in while it is written.
import { useSyncExternalStore } from 'react';
import type { AskPlace } from '../../services/reader/askAbout';
import type { ChatTurn } from '../../services/chatStorage';
import { pictureRuleOf, type PictureRule } from '../chat/files/pictureRule';
import { getChatStreamsVersion, getHotSession, isStreaming, subscribeChatStreams } from '../../services/chatStreams';

export interface AnswerNow {
  question: ChatTurn | null;
  answer: ChatTurn | null;
  /** Still being written, or not begun. */
  working: boolean;
  /** Whether a picture from the web that the answer names waits for a press, as in the chat. */
  pictures: PictureRule;
}

export const answerAt = (place: Pick<AskPlace, 'chatId' | 'turnId'>): AnswerNow => {
  const turns = getHotSession(place.chatId)?.turns ?? [];
  const i = turns.findIndex((t) => t.id === place.turnId);
  if (i < 0) return { question: null, answer: null, working: true, pictures: pictureRuleOf(turns) };
  const next = turns[i + 1];
  const answer = next?.role === 'assistant' ? next : null;
  return { question: turns[i], answer, working: isStreaming(place.chatId) && (!answer || i + 2 === turns.length), pictures: pictureRuleOf(turns.slice(0, i + 2)) };
};

export const useAnswer = (place: Pick<AskPlace, 'chatId' | 'turnId'>): AnswerNow => {
  useSyncExternalStore(subscribeChatStreams, getChatStreamsVersion, getChatStreamsVersion);
  return answerAt(place);
};
