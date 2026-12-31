// The places an answer cites: a mark for one that is there, plain words for one that is not, the passage in its panel, and
// the reader opened at it.
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const opened = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock('../../../services/reader/openFile', () => ({ openInReader: async (request: Record<string, unknown>) => Boolean(opened.push(request)) }));

import { __dropAllAtHand, putAtHand } from '../../../services/chatFiles/hand';
import type { AttachedReading } from '../../../services/chatFiles/types';
import { packWords } from '../../../services/chatFiles/words';
import type { ChatAttachment, ChatTurn } from '../../../services/chatStorage';
import { ChatMarkdown } from '../ChatMarkdown';
import { FileCitesProvider } from './FileCites';

const read: AttachedReading = { state: 'read', label: 'PDF', size: 10, steps: { count: 24, one: 'page', many: 'pages' } };
const lease: ChatAttachment = { id: 'a1', name: 'Lease.pdf', mimeType: 'application/pdf', kind: 'document', dataUrl: 'data:application/pdf;base64,AAAA', file: { key: 'k1', name: 'Lease.pdf', kind: 'pdf', part: 'whole', read } };
const turns = (...attachments: ChatAttachment[]): ChatTurn[] => [{ id: 't1', role: 'user', content: 'What about notice?', createdAt: 0, attachments }];
const words = () => putAtHand('k1', { read, outline: [], words: { total: 24, sections: [{ label: 'Page 12', at: 'p:12', text: 'Pets are welcome here.\nEither side may end this lease with sixty days of written notice.' }] } });
const show = (text: string, given = turns(lease)) =>
  render(<FileCitesProvider chatId="chat-1" turns={given}><ChatMarkdown text={text} /></FileCitesProvider>);

beforeEach(() => {
  __dropAllAtHand();
  opened.length = 0;
});

describe('a picture from the web in an answer', () => {
  const told = 'Here it is: ![The plan](https://pictures.example/a.png?words=sixty%20days) and ![](https://www.pictures.example/b.png)';
  it('waits to be asked for in a chat with files, and says where it comes from', () => {
    const { container } = show(told);
    expect(container.querySelector('img')).toBeNull();
    expect(container.innerHTML).not.toContain('sixty');
    expect(screen.getByRole('button', { name: 'Show the picture from pictures.example' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show “The plan” from pictures.example' }));
    expect(screen.getByRole('img', { name: 'The plan' })).toHaveAttribute('src', 'https://pictures.example/a.png?words=sixty%20days');
    expect(container.querySelectorAll('img')).toHaveLength(1);
  });
  it('is shown as it was where the chat has no file', () => {
    const { container } = show(told, turns());
    expect(container.querySelectorAll('img')).toHaveLength(2);
  });
});

describe('a place in a file', () => {
  it('becomes a mark that opens the reader there, with the words shown', async () => {
    words();
    show('You can end the lease with sixty days of written notice [Lease.pdf, p. 12].');
    const mark = screen.getByRole('button', { name: 'Open Lease.pdf, Page 12' });
    expect(mark).toHaveTextContent('p. 12');
    expect(document.body.textContent).not.toContain('[Lease.pdf');
    fireEvent.click(mark);
    await waitFor(() => expect(opened).toHaveLength(1));
    expect(opened[0]).toMatchObject({ source: { from: 'attachment', chatId: 'chat-1', turnId: 't1', attachmentId: 'a1' }, at: 'p:12', show: 'Either side may end this lease with sixty days of written notice.', chatId: 'chat-1' });
  });
  it('shows the passage when the pointer rests on it', async () => {
    words();
    show('You can end the lease with sixty days of written notice [Lease.pdf, p. 12].');
    const mark = screen.getByRole('button', { name: 'Open Lease.pdf, Page 12' });
    fireEvent.pointerMove(mark, { pointerType: 'mouse', movementX: 2, clientX: 1, clientY: 1 });
    expect(await screen.findByText('Page 12 of 24')).toBeInTheDocument();
    expect(screen.getByText(/sixty days of written notice/, { selector: 'mark' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open here' }));
    await waitFor(() => expect(opened).toHaveLength(1));
  });
  it('stays plain words when there is no such page or file', () => {
    words();
    show('One [Lease.pdf, p. 40], two [Other.pdf, p. 2], three [a, b].');
    expect(screen.queryByRole('button')).toBeNull();
    expect(document.body.textContent).toContain('One [Lease.pdf, p. 40], two [Other.pdf, p. 2], three [a, b].');
  });
  it('does nothing in a chat without files, in code, or in a link', () => {
    show('See [Lease.pdf, p. 12] and `[Lease.pdf, p. 12]`.', turns());
    expect(screen.queryByRole('button')).toBeNull();
    words();
    show('`[Lease.pdf, p. 12]` and [Lease.pdf, p. 12](https://example.com).');
    expect(screen.queryByRole('button')).toBeNull();
  });
  it('is a mark too for a file sent before messages kept what was read of it, once its words are there', () => {
    const { file: _none, ...sentBefore } = lease;
    show('Sixty days of written notice [Lease.pdf, p. 12].', turns(sentBefore));
    expect(screen.queryByRole('button')).toBeNull();
    act(() => void putAtHand('old:a1', { read, outline: [], words: { total: 24, sections: [{ label: 'Page 1', at: 'p:1', text: 'A lease.' }, { label: 'Page 12', at: 'p:12', text: 'Sixty days of written notice.' }] } }));
    expect(screen.getByRole('button', { name: 'Open Lease.pdf, Page 12' })).toHaveTextContent('p. 12');
  });
  it('names the file when the chat has more than one', () => {
    words();
    show('Here [Lease.pdf, p. 12].', turns(lease, { ...lease, id: 'a2', name: 'Plan.pdf', file: { ...lease.file!, key: 'k2', name: 'Plan.pdf' } }));
    expect(screen.getByRole('button', { name: 'Open Lease.pdf, Page 12' })).toHaveTextContent('Lease, p. 12');
  });
  it('a heading becomes a mark when the words arrive', () => {
    const doc: ChatAttachment = { ...lease, name: 'Deed.docx', file: { key: 'k1', name: 'Deed.docx', kind: 'doc', part: 'whole', read: { ...read, steps: { count: 900, one: 'word', many: 'words' } } } };
    show('Sixty days [Deed.docx, Termination].', turns(doc));
    expect(screen.queryByRole('button')).toBeNull();
    act(() => void putAtHand('k1', { read, outline: [], words: { total: 1, sections: [{ label: 'Termination', at: 'b:h1', text: 'Sixty days.' }] } }));
    expect(screen.getByRole('button', { name: 'Open Deed.docx, Termination' })).toBeInTheDocument();
  });
  it('has the words of an older file brought back when an answer names one of its places', async () => {
    const sections: [{ label: string; at: string; text: string }] = [{ label: 'Costs, rows 1 to 9', at: 'x:Costs!A1:C9', text: 'What\tEuros\nEnding early\t450' }];
    // The test page's own Blob cannot be read as a stream.
    vi.stubGlobal('Blob', (await import('node:buffer')).Blob);
    const packed = await packWords({ total: 1, sections }, 10_000);
    const book: ChatAttachment = { ...lease, name: 'Costs.xlsx', dataUrl: '', file: { key: 'k3', name: 'Costs.xlsx', kind: 'sheet', part: 'whole', read: { state: 'read', label: 'Excel spreadsheet', size: 10, words: packed } } };
    show('Ending early is 450 euros [Costs.xlsx, Costs, B2].', turns(book));
    expect(await screen.findByRole('button', { name: 'Open Costs.xlsx, Costs, B2' })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
