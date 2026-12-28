// A chat as a Markdown file the person keeps: the words of both sides, who answered, and the sources.

import { prettyModelLabel } from '../../services/modelCatalog';
import { downloadBlob } from '../../services/download';
import type { ChatSession, ChatTurn } from '../../services/chatStorage';

/** The words stop early. An earlier answer kept after a failed retry is whole (it has its response time). */
const isUnfinished = (turn: ChatTurn): boolean =>
  Boolean(turn.stopped || turn.partial || turn.finishReason || turn.interrupted?.partial || (turn.failure && turn.durationMs === undefined));

export const chatAsMarkdown = (session: ChatSession): string => {
  const parts = [`# ${session.title}`];
  for (const turn of session.turns) {
    const words = turn.content.trim();
    const files = (turn.attachments ?? []).map((a) => `Attached: ${a.name}`);
    if (!words && !files.length) continue;
    parts.push(turn.role === 'user' ? '## You' : `## ${turn.model ? prettyModelLabel(turn.model) : 'Answer'}`);
    if (words) parts.push(words);
    if (files.length) parts.push(files.join('  \n'));
    if (words && isUnfinished(turn)) parts.push('_This answer is unfinished._');
    if (turn.citations?.length) parts.push(`Sources:\n\n${turn.citations.map((c) => `- [${c.title || c.url}](${c.url})`).join('\n')}`);
  }
  return `${parts.join('\n\n')}\n`;
};

const fileNameOf = (title: string): string =>
  title.normalize('NFC').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'chat';

export const exportChat = (session: ChatSession): void =>
  downloadBlob(new Blob([chatAsMarkdown(session)], { type: 'text/markdown' }), `${fileNameOf(session.title)}.md`);
