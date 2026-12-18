// dr-chatlink: "From a chat" pulls a recent Chat in as script text. Answers that read connected accounts stay in Chat.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ChatSession, ChatTurn } from '../../../services/chatStorage';
import { chatScriptText, recentChats } from './fromChat';

const turn = (role: 'user' | 'assistant', content: string, extra: Partial<ChatTurn> = {}): ChatTurn => ({ id: `${role}-${content.slice(0, 6)}`, role, content, createdAt: 1, ...extra });
const session = (id: string, updatedAt: number, turns: ChatTurn[], title = `Chat ${id}`): ChatSession =>
  ({ id, title, updatedAt, createdAt: 1, turns, modelId: null, source: null, reasoningLevel: 'none', webSearch: false, dreamstreamAccess: false, tools: [] }) as unknown as ChatSession;

const sessions = [
  session('a', 10, [turn('user', 'A fox who steals the moon'), turn('assistant', 'Lovely: she hides it in a lake.'), turn('assistant', 'Your inbox says Tuesday', { connectorData: true }), turn('assistant', 'oops', { error: true })], 'Moon / fox: idea'),
  session('b', 30, [turn('assistant', 'Hello! How can I help?')]),
  session('c', 20, [turn('user', 'Pirates on the moon')])
];

vi.mock('../../../services/chatStorage', () => ({ listChatSessions: async () => sessions }));

afterEach(cleanup);

describe('the chat as script text', () => {
  it('keeps the words, leaves out connected answers and errors, and names the file safely', () => {
    const script = chatScriptText(sessions[0], 200_000)!;
    expect(script.text).toBe('From the chat “Moon / fox: idea”\n\nYou: A fox who steals the moon\n\nAssistant: Lovely: she hides it in a lake.');
    expect(script.text).not.toMatch(/inbox|oops/);
    expect(script.leftOut).toBe(1);
    expect(script.name).toBe('Moon fox idea.txt');
    expect(chatScriptText(sessions[0], 40)!.truncated).toBe(true);
  });

  it('leaves out an answer whose tool events read a connected account, even with no server mark (an older chat)', () => {
    const older = session('d', 5, [
      turn('user', 'What did Sam send me?'),
      turn('assistant', 'Sam wrote about the Tuesday launch.', { toolEvents: [{ tool: 'gmail_search' }] as ChatTurn['toolEvents'] }),
      turn('assistant', 'A comic about a launch could open on the countdown.')
    ]);
    const script = chatScriptText(older, 200_000)!;
    expect(script.text).not.toMatch(/Sam wrote|Tuesday/);
    expect(script.text).toContain('Assistant: A comic about a launch could open on the countdown.');
    expect(script.leftOut).toBe(1);
  });

  it('lists chats the person said something in, newest first', () => {
    expect(recentChats(sessions).map((s) => s.id)).toEqual(['c', 'a']);
  });
});

describe('the From a chat sheet', () => {
  it('hands the composer a .txt file of the picked chat, with a note about what stayed in Chat', async () => {
    const { FromChatSheet } = await import('./FromChatSheet');
    const onPick = vi.fn();
    render(<FromChatSheet maxChars={200_000} onPick={onPick} />);
    await waitFor(() => expect(screen.getByRole('button', { name: /Moon \/ fox: idea/ })).toBeTruthy());
    // A plain list of buttons, never a menu that would promise arrow keys.
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('list', { name: 'Recent chats' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Moon \/ fox: idea/ }));
    const [file, note] = onPick.mock.calls[0] as [File, string | null];
    expect(file.name).toBe('Moon fox idea.txt');
    expect(file.type).toBe('text/plain');
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(file);
    });
    expect(text).toContain('You: A fox who steals the moon');
    expect(note).toMatch(/connected accounts stayed in Chat/);
  });
});
