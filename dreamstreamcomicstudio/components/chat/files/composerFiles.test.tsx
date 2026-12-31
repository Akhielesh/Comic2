// Files in the message box: every way in, what the chip says, sending before the words are out, and files too large to
// travel. Taking the words out itself is tested in services/chatFiles.
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({ reads: [] as { name: string; done: (out: unknown) => void; progress: (share: number) => void }[], opened: [] as unknown[], kept: [] as string[], room: false }));
vi.mock('../../../services/chatApi', () => ({ enhancePrompt: vi.fn() }));
vi.mock('../DictationButton', () => ({ DictationButton: () => null }));
vi.mock('../../usage/useUsageAllowance', () => ({ useUsageAllowance: () => null }));
vi.mock('../../../services/chatFiles/read', () => ({
  readAttached: (_blob: Blob, name: string, _signal: AbortSignal, progress: (share: number) => void) => new Promise((done) => world.reads.push({ name, done, progress }))
}));
vi.mock('../../../services/chatFiles/pages', () => ({ drawPages: async () => [] }));
vi.mock('../../../services/chatFiles/keep', () => ({ libraryHasRoom: () => world.room, keepLargeFiles: async (files: { name: string; dataUrl: string }[]) => void world.kept.push(...files.filter((f) => !f.dataUrl).map((f) => f.name)) }));
vi.mock('../../../services/reader/openFile', () => ({ openInReader: async (request: unknown) => Boolean(world.opened.push(request)) }));

import { MAX_INLINE_ATTACHMENT_CHARS } from '../../../shared/attachmentLimits';
import { deriveModelFeatures } from '../../../services/chatFeatures';
import type { ChatAttachment } from '../../../services/chatStorage';
import { ChatComposer, type ChatSendResult } from '../ChatComposer';
import { DROP_AREA } from './FileDrop';

const words = (text = 'The words.') => ({ sections: [{ label: 'Page 1', at: 'p:1', text }], total: 1 });
const readOf = (steps: number, more: Record<string, unknown> = {}) => ({ key: `k${steps}`, kind: 'pdf', mime: 'application/pdf', outline: [], words: words(), read: { state: 'read', label: 'PDF', size: 10, steps: { count: steps, one: 'page', many: 'pages' }, ...more } });
const finish = async (name: string, out: unknown = readOf(24)) => {
  await waitFor(() => expect(world.reads.some((r) => r.name === name)).toBe(true));
  await act(async () => {
    world.reads.find((r) => r.name === name)!.done(out);
    await new Promise((r) => setTimeout(r, 20));
  });
};

const Box: React.FC<{ onSend: (t: string, a: ChatAttachment[]) => ChatSendResult; vision?: boolean; busy?: boolean; onChooseModel?: () => void }> = ({ onSend, vision = false, busy = false, onChooseModel }) => (
  <div {...{ [DROP_AREA]: '' }} data-testid="chat" className="relative">
    <p>Older messages</p>
    <ChatComposer
      busy={busy} features={{ ...deriveModelFeatures(null), vision }} reasoningLevel="none" dreamstreamAccess={false} toolsSupported mcpServers={[]} enabledMcpServers={[]} enabledTools={[]}
      onReasoningChange={() => {}} onDreamstreamToggle={() => {}} onToggleConnector={() => {}} onToggleMcpServer={() => {}} onStop={() => {}} onSend={onSend} onChooseModel={onChooseModel}
    />
  </div>
);
const open = (props: Partial<React.ComponentProps<typeof Box>> = {}) => {
  const onSend = vi.fn((..._: [string, ChatAttachment[], unknown?]): ChatSendResult => true);
  const view = render(<Box onSend={onSend} {...props} />);
  const box = screen.getByRole('textbox', { name: 'Message the model' }) as HTMLTextAreaElement;
  const pick = (...files: File[]) => fireEvent.change(document.querySelector('input[type=file]')!, { target: { files } });
  const type = (text: string) => fireEvent.change(box, { target: { value: text } });
  const enter = () => fireEvent.keyDown(box, { key: 'Enter' });
  return { onSend, view, box, pick, type, enter };
};
const pdf = (name = 'Lease.pdf') => new File(['%PDF-1.4'], name, { type: 'application/pdf' });
const attachments = () => screen.findByRole('group', { name: 'Attachments' });

beforeEach(() => {
  world.reads.length = 0;
  world.opened.length = 0;
  world.kept.length = 0;
  world.room = false;
});

describe('every kind of file goes in', () => {
  it('nothing in the box picker keeps a kind out', () => {
    open();
    expect(document.querySelector<HTMLInputElement>('input[type=file]')!.accept).toBe('');
  });
  it('Word, Excel, slides, books and Markdown are attached', async () => {
    const { pick } = open();
    pick(new File(['PK'], 'Agreement.docx'), new File(['PK'], 'Costs.xlsx'), new File(['PK'], 'Plan.pptx'), new File(['PK'], 'Book.epub'), new File(['# Hi'], 'notes.md'));
    const group = await attachments();
    for (const name of ['Agreement.docx', 'Costs.xlsx', 'Plan.pptx', 'Book.epub', 'notes.md']) expect(within(group).getByRole('button', { name: `Open ${name}. Reading` })).toHaveAttribute('aria-busy', 'true');
  });
  it('dropped anywhere on the chat, with a sign while they are held over it', async () => {
    open();
    const chat = screen.getByTestId('chat');
    const dataTransfer = { types: ['Files'], files: [pdf()], items: [], dropEffect: '' };
    fireEvent.dragEnter(screen.getByText('Older messages'), { dataTransfer });
    expect(chat.querySelector('[data-drop-sign]')).toHaveTextContent('Drop to attach');
    fireEvent.drop(screen.getByText('Older messages'), { dataTransfer });
    expect(chat.querySelector('[data-drop-sign]')).toBeNull();
    expect(await screen.findByRole('button', { name: /Open Lease\.pdf/ })).toBeInTheDocument();
  });
  it('words dragged over the chat are not files', () => {
    open();
    fireEvent.dragEnter(screen.getByTestId('chat'), { dataTransfer: { types: ['text/plain'], files: [] } });
    expect(document.querySelector('[data-drop-sign]')).toBeNull();
  });
  it('a folder is not taken, and the person is told', async () => {
    open();
    const items = [{ kind: 'file', webkitGetAsEntry: () => ({ isDirectory: true }), getAsFile: () => null }];
    fireEvent.drop(screen.getByTestId('chat'), { dataTransfer: { types: ['Files'], files: [new File([], 'Papers')], items } });
    expect(await screen.findByText('A folder cannot be attached. Open it and choose the files inside.')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Attachments' })).toBeNull();
  });
  it('pasted, and cells copied from a sheet stay words and not their picture', async () => {
    const { box } = open({ vision: true });
    fireEvent.paste(box, { clipboardData: { files: [pdf()], types: ['Files'], getData: () => '' } });
    expect(await screen.findByRole('button', { name: /Open Lease\.pdf/ })).toBeInTheDocument();
    const prevented = !fireEvent.paste(box, { clipboardData: { files: [new File(['x'], 'image.png', { type: 'image/png' })], types: ['text/plain', 'text/html', 'Files'], getData: () => 'a\tb' } });
    expect(prevented).toBe(false);
    expect(screen.queryByRole('img', { name: 'image.png' })).toBeNull();
  });
});

describe('the chip', () => {
  it('says how much there is, and opens the file', async () => {
    const { pick } = open();
    const file = pdf();
    pick(file);
    await finish('Lease.pdf');
    const chip = screen.getByRole('button', { name: 'Open Lease.pdf. 24 pages' });
    expect(chip).not.toHaveAttribute('aria-busy');
    fireEvent.click(chip);
    await waitFor(() => expect(world.opened).toHaveLength(1));
    expect(world.opened[0]).toMatchObject({ name: 'Lease.pdf', source: { from: 'bytes' }, blob: file });
  });
  it('a long file says how far it is, on the chip and on a message that waits for it', async () => {
    const { pick, type, enter } = open();
    pick(pdf('Atlas.pdf'));
    await waitFor(() => expect(world.reads).toHaveLength(1));
    const later = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5_000);
    act(() => world.reads[0].progress(0.37));
    expect(screen.getByRole('button', { name: 'Open Atlas.pdf. Reading, 35%' })).toBeInTheDocument();
    type('What is it about?');
    enter();
    expect(screen.getByText('35%')).toBeInTheDocument();
    later.mockRestore();
  });
  it('a file that cannot be read says why and what to do, and still goes', async () => {
    const { pick, onSend, type, enter } = open();
    pick(pdf('Secret.pdf'));
    await finish('Secret.pdf', { ...readOf(1), words: null, read: { state: 'unread', why: 'password', label: 'PDF', size: 10 } });
    expect(screen.getByText('Secret.pdf is locked with a password, so it cannot be read. Save a copy without the password and attach that.')).toBeInTheDocument();
    type('What is in it?');
    enter();
    expect(onSend.mock.calls[0][1][0].file?.read).toMatchObject({ state: 'unread', why: 'password' });
  });
  it('a scan offers a model that can look at it, unless this one can', async () => {
    const scan = { ...readOf(3), words: null, read: { state: 'wordless', label: 'PDF', size: 10, steps: { count: 3, one: 'page', many: 'pages' }, scanned: [1, 2, 3], wordless: 3 } };
    const onChooseModel = vi.fn();
    const { pick, view } = open({ onChooseModel });
    pick(pdf('Scan.pdf'));
    await finish('Scan.pdf', scan);
    expect(screen.getByText(/Scan\.pdf is a scan, and this model cannot look at pictures/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose one that can' }));
    expect(onChooseModel).toHaveBeenCalled();
    view.rerender(<Box onSend={() => true} vision />);
    expect(screen.queryByText(/this model cannot look at pictures/)).toBeNull();
  });
});

describe('sending', () => {
  it('sent early it waits for the words, says so, and goes by itself', async () => {
    const { pick, onSend, type, enter, box } = open();
    pick(pdf());
    await attachments();
    type('What does it say?');
    enter();
    expect(onSend).not.toHaveBeenCalled();
    expect(box.value).toBe('');
    expect(screen.getByText('Sends when the file is read')).toBeInTheDocument();
    // They go on writing meanwhile, and that stays.
    type('and another thing');
    await finish('Lease.pdf');
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend.mock.calls[0][0]).toBe('What does it say?');
    expect(onSend.mock.calls[0][1][0]).toMatchObject({ name: 'Lease.pdf', kind: 'document', file: { kind: 'pdf', part: 'whole', read: { state: 'read', steps: { count: 24 } } } });
    expect(box.value).toBe('and another thing');
    expect(screen.queryByText('Sends when the file is read')).toBeNull();
  });
  it('or goes without it: the file comes back to the box', async () => {
    const { pick, onSend, type, enter } = open();
    pick(pdf());
    await attachments();
    type('Never mind the file');
    enter();
    fireEvent.click(screen.getByRole('button', { name: 'Send without it' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(onSend.mock.calls[0].slice(0, 2)).toEqual(['Never mind the file', []]);
    expect(within(await attachments()).getByRole('button', { name: /Open Lease\.pdf/ })).toBeInTheDocument();
  });
  it('a file with nothing written waits too, and there is nothing to send without it', async () => {
    const { pick, onSend, enter } = open();
    pick(pdf());
    await attachments();
    enter();
    expect(screen.queryByRole('button', { name: 'Send without it' })).toBeNull();
    await finish('Lease.pdf');
    expect(onSend).toHaveBeenCalledTimes(1);
  });
  it('a refused send keeps the file and what was read of it', async () => {
    const { pick, onSend, type, enter } = open();
    onSend.mockReturnValue(false);
    pick(pdf());
    await attachments();
    await finish('Lease.pdf');
    type('Hello there');
    enter();
    expect(await screen.findByRole('button', { name: 'Open Lease.pdf. 24 pages' })).toBeInTheDocument();
  });
});

describe('a file too large for a message', () => {
  const large = () => {
    const file = pdf('Atlas.pdf');
    Object.defineProperty(file, 'size', { value: MAX_INLINE_ATTACHMENT_CHARS });
    return file;
  };
  it('goes with its words, stays here, and one line says so', async () => {
    const { pick, onSend, type, enter } = open();
    pick(large());
    await attachments();
    await finish('Atlas.pdf', readOf(900));
    expect(screen.getByText('Atlas.pdf is 8 MB, too large for a message. Its words go with the message, and the file stays on this device.')).toBeInTheDocument();
    type('Where is the river?');
    enter();
    expect(onSend.mock.calls[0][1][0]).toMatchObject({ dataUrl: '', file: { read: { steps: { count: 900 } } } });
    expect(world.kept).toEqual(['Atlas.pdf']);
  });
  it('or in the library, when there is room', async () => {
    world.room = true;
    const { pick } = open();
    pick(large());
    await attachments();
    await finish('Atlas.pdf', readOf(900));
    expect(screen.getByText(/the file stays in your library/)).toBeInTheDocument();
  });
  it('a picture that large is still refused', async () => {
    const { pick } = open({ vision: true });
    const picture = new File(['x'], 'big.png', { type: 'image/png' });
    Object.defineProperty(picture, 'size', { value: MAX_INLINE_ATTACHMENT_CHARS });
    pick(picture);
    expect(await screen.findByText(/big\.png exceeds the remaining attachment space/)).toBeInTheDocument();
  });
});
