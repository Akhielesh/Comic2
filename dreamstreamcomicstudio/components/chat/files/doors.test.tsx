// @vitest-environment jsdom
// Every door into the reader from a chat: what a press on a file asks the reader for, and what is said of where it is.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmailInboxArtifact } from '../../../apiTypes';
import type { ChatTurn } from '../../../services/chatStorage';
import { OPENING_FILE_EVENT, type FileOpening } from '../../../services/reader/openFile';
import type { OpenRequest } from '../../../services/reader/types';
import { ChatMessageView } from '../ChatMessageView';
import { ChatPanelContext } from '../panelContext';
import { SourceReader } from '../SourceLink';
import { DocumentCard } from '../artifacts/DocumentCard';
import { EmailTerminal } from '../artifacts/EmailTerminal';
import { FileRows } from '../artifacts/data/FileRows';
import { readBundle } from '../artifacts/data/bundleModel';
import { DensityProvider } from '../artifacts/kit';
import { TurnPlaceContext } from './turnFiles';

const print = vi.hoisted(() => ({ printMarkdown: vi.fn() }));
vi.mock('../../reader/marked/printMarkdown', () => print);
const mail = vi.hoisted(() => ({ fetchAttachment: vi.fn(), fetchEmails: vi.fn(), fetchEmailBody: vi.fn() }));
vi.mock('../../../services/emailApi', () => mail);
const said = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('../../ds/Toast', async (original) => ({ ...(await original<object>()), toast: said.toast }));

let asked: OpenRequest[] = [];
const reader = (e: Event) => {
  e.preventDefault();
  asked.push((e as CustomEvent<FileOpening>).detail.request);
};
beforeEach(() => {
  asked = [];
  window.addEventListener(OPENING_FILE_EVENT, reader);
  print.printMarkdown.mockReset().mockResolvedValue(undefined);
  mail.fetchAttachment.mockReset();
  said.toast.mockReset();
});
afterEach(() => {
  window.removeEventListener(OPENING_FILE_EVENT, reader);
  cleanup();
});

const base64 = (words: string): string => btoa(String.fromCharCode(...new TextEncoder().encode(words)));
const turn = (more: Partial<ChatTurn>): ChatTurn => ({ id: 't1', role: 'user', content: 'Look at these', createdAt: 1, ...more }) as ChatTurn;
const place = { chatId: 'c1', turnId: 't1' };

describe('a message', () => {
  const sent = (attachment: object) => {
    const openPanel = vi.fn();
    render(<ChatPanelContext.Provider value={openPanel}><ChatMessageView turn={turn({ attachments: [attachment] as never })} sessionId="c1" /></ChatPanelContext.Provider>);
    return openPanel;
  };

  it.each([
    ['budget.csv', 'text/csv'],
    ['answers.json', 'application/json']
  ])('opens %s in the reader, never as a PDF', (name, mimeType) => {
    const openPanel = sent({ id: 'a1', name, mimeType, kind: 'document', dataUrl: `data:${mimeType};base64,${base64('a,b')}` });
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^Open ${name}`) }));
    expect(asked).toEqual([{ name, mime: mimeType, chatId: 'c1', source: { from: 'attachment', ...place, attachmentId: 'a1' } }]);
    expect(openPanel).not.toHaveBeenCalled();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('shows pasted words as a file to open, not as a picture that cannot load', () => {
    sent({ id: 'a2', name: 'pasted-text-17.txt', mimeType: 'text/plain', kind: 'text', dataUrl: `data:text/plain;base64,${base64('one\nżwei\nthree\n')}` });
    expect(document.querySelector('img')).toBeNull();
    const chip = screen.getByRole('button', { name: 'Open Pasted text. 3 lines' });
    fireEvent.click(chip);
    expect(asked[0]).toMatchObject({ name: 'Pasted text.txt', mime: 'text/plain', source: { attachmentId: 'a2' } });
  });

  it('opens a picture in the reader too', () => {
    const openPanel = sent({ id: 'a3', name: 'sketch.png', mimeType: 'image/png', kind: 'image', dataUrl: 'data:image/png;base64,iVBORw0KGgo=' });
    fireEvent.click(screen.getByRole('button', { name: 'Open sketch.png' }));
    expect(asked[0]).toMatchObject({ name: 'sketch.png', mime: 'image/png', source: { attachmentId: 'a3' } });
    expect(openPanel).not.toHaveBeenCalled();
  });
});

describe('a file on a card', () => {
  const bundle = readBundle({ title: 'Kit', files: [{ name: 'notes/plan.md', content: '# Plan' }] } as never);

  it('is found again through its answer, and is marked when the answer read a connected account', async () => {
    render(<TurnPlaceContext.Provider value={{ ...place, connected: true }}><FileRows files={bundle} own /></TurnPlaceContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: 'Open notes/plan.md' }));
    expect(asked[0]).toMatchObject({ name: 'plan.md', mime: 'text/markdown', chatId: 'c1', connected: true, source: { from: 'made', ...place, name: 'notes/plan.md' } });
    expect(asked[0].blob?.size).toBe(6);
  });

  it('is only its bytes when the card is made of something else', () => {
    render(<TurnPlaceContext.Provider value={place}><FileRows files={bundle} /></TurnPlaceContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: 'Open notes/plan.md' }));
    expect(asked[0].source).toEqual({ from: 'bytes' });
  });
});

describe('a document', () => {
  const doc = { title: 'Launch: day one', content: '## Before\n\nPrint the list.' };

  it('opens as the Markdown file it is', () => {
    render(<TurnPlaceContext.Provider value={place}><DocumentCard data={doc} /></TurnPlaceContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(asked[0]).toMatchObject({ name: 'Launch day one.md', mime: 'text/markdown', source: { from: 'made', ...place, name: 'Launch day one.md' } });
  });

  it('opens from its glance', () => {
    render(<DensityProvider value="compact"><DocumentCard data={doc} /></DensityProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Read Launch: day one' }));
    expect(asked[0]).toMatchObject({ name: 'Launch day one.md', source: { from: 'bytes' } });
  });

  it('prints from its PDF button without a window of its own, and says so when it cannot', async () => {
    const openWindow = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<DocumentCard data={doc} />);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'PDF' })));
    await waitFor(() => expect(print.printMarkdown).toHaveBeenCalledWith('# Launch: day one\n\n## Before\n\nPrint the list.', 'Launch day one.md'));
    expect(openWindow).not.toHaveBeenCalled();
    expect(said.toast).not.toHaveBeenCalled();
    print.printMarkdown.mockRejectedValueOnce(new Error('no printer'));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'PDF' })));
    await waitFor(() => expect(said.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'This did not print', tone: 'error' })));
    openWindow.mockRestore();
  });
});

describe('a file on a mail', () => {
  const inbox = {
    title: 'Inbox', connectionId: 'k1', box: 'inbox',
    emails: [{
      id: 'm1', subject: 'Board pack', from: { name: 'Mira', email: 'mira@example.org' }, url: 'https://mail.example.org/m1', html: null, text: 'Attached.', body: 'Attached.',
      attachments: [{ attachmentId: 'f1', filename: 'pack.pdf', mimeType: 'application/pdf', size: 2_400_000 }]
    }]
  } as unknown as EmailInboxArtifact;

  it('opens in the reader as something from a connected account, and is kept with its own button', async () => {
    mail.fetchEmails.mockResolvedValue({ emails: inbox.emails });
    mail.fetchEmailBody.mockResolvedValue(inbox.emails[0]);
    mail.fetchAttachment.mockRejectedValue(new Error('offline'));
    render(<TurnPlaceContext.Provider value={place}><EmailTerminal data={inbox} /></TurnPlaceContext.Provider>);
    if (!screen.queryByRole('button', { name: 'Open pack.pdf' })) fireEvent.click(screen.getAllByRole('option')[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Open pack.pdf' }));
    expect(asked).toEqual([{ name: 'pack.pdf', mime: 'application/pdf', chatId: 'c1', connected: true, source: { from: 'email', connectionId: 'k1', messageId: 'm1', attachmentId: 'f1' } }]);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Download pack.pdf' })));
    expect(said.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'pack.pdf was not downloaded' }));
  });
});

describe('a link to a file', () => {
  const read = (url: string, title?: string) => {
    const onClose = vi.fn();
    render(<SourceReader source={{ url, ...(title ? { title } : {}) }} onClose={onClose} />);
    return onClose;
  };

  it('opens the file in the reader', () => {
    const closed = read('https://tides.example/files/Tide%20tables.pdf', 'Tide tables 2027');
    expect(asked).toEqual([{ name: 'Tide tables.pdf', source: { from: 'link', url: 'https://tides.example/files/Tide%20tables.pdf' }, about: { title: 'Tide tables 2027', pageUrl: 'https://tides.example/files/Tide%20tables.pdf' } }]);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('opens the paper itself from its page, with why it may be kept', () => {
    read('https://arxiv.org/abs/2401.01234v2', 'On tides');
    expect(asked[0]).toMatchObject({ name: '2401.01234v2.pdf', source: { from: 'link', url: 'https://arxiv.org/pdf/2401.01234v2' }, about: { title: 'On tides', pageUrl: 'https://arxiv.org/abs/2401.01234v2', licence: { source: 'arXiv' } } });
  });
});
