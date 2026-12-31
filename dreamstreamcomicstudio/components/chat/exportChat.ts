// A chat as a Markdown file the person keeps: the words of both sides, who answered, and the sources. Cards, pictures
// and made files cannot be written down as words, so the file says they are there.

import type { FilesArtifact } from '../../apiTypes';
import { downloadBlob } from '../../services/download';
import type { ChatSession, ChatTurn } from '../../services/chatStorage';
import { answeredBy } from './turnStage';

/** The words stop early. An earlier answer kept after a failed retry is whole (it has its response time). */
const isUnfinished = (turn: ChatTurn): boolean =>
  Boolean(turn.stopped || turn.partial || turn.finishReason || turn.interrupted?.partial || (turn.failure && turn.durationMs === undefined));

const count = (n: number, one: string): string[] => (n ? [`${n} ${one}${n === 1 ? '' : 's'}`] : []);

/** What the answer showed besides its words. */
const shownIn = (turn: ChatTurn): string[] => {
  const cards = turn.artifacts ?? [];
  const made = cards.flatMap((c) => (c.type === 'files' ? ((c.data as FilesArtifact | undefined)?.files ?? []).map((f) => f.name) : []));
  const only = [...count(cards.filter((c) => c.type !== 'files').length, 'card'), ...count(turn.images?.length ?? 0, 'picture')];
  return [...(made.length ? [`Files made: ${made.join(', ')}`] : []), ...(only.length ? [`_Only in the app: ${only.join(' and ')}._`] : [])];
};

export const chatAsMarkdown = (session: ChatSession): string => {
  const parts = [`# ${session.title}`];
  for (const turn of session.turns) {
    const words = turn.content.trim();
    const files = (turn.attachments ?? []).map((a) => `Attached: ${a.name}`);
    const shown = shownIn(turn);
    if (!words && !files.length && !shown.length) continue;
    parts.push(turn.role === 'user' ? '## You' : `## ${answeredBy(turn) || 'Answer'}`);
    if (words) parts.push(words);
    if (files.length) parts.push(files.join('  \n'));
    parts.push(...shown);
    if (words && isUnfinished(turn)) parts.push('_This answer is unfinished._');
    if (turn.citations?.length) parts.push(`Sources:\n\n${turn.citations.map((c) => `- [${c.title || c.url}](${c.url})`).join('\n')}`);
  }
  return `${parts.join('\n\n')}\n`;
};

const fileNameOf = (title: string): string =>
  title.normalize('NFC').replace(/[^\p{L}\p{N} _-]+/gu, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'chat';

export const exportChat = (session: ChatSession): void =>
  downloadBlob(new Blob([chatAsMarkdown(session)], { type: 'text/markdown' }), `${fileNameOf(session.title)}.md`);
