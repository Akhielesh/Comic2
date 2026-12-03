// @vitest-environment jsdom
// Handoffs into Chat (fx-chatmodels): "Ask the chat" is queued (never a timed event that a loading Chat misses), and
// "Talk by voice" (?voice=1) is read once and leaves the address bar. Synthetic text only.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHAT_SEED_QUEUED, onChatSeedQueued, queueChatSeed, takeChatSeeds } from './chatStorage';
import { hasVoiceEntry, takeVoiceEntry } from './voiceEntry';

afterEach(() => {
  takeChatSeeds();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('chat seed queue', () => {
  it('keeps every queued draft, oldest first, until Chat takes them once', () => {
    queueChatSeed('About this: one');
    queueChatSeed('  ');
    queueChatSeed('About this: two');
    expect(takeChatSeeds()).toEqual(['About this: one', 'About this: two']);
    expect(takeChatSeeds()).toEqual([]);
  });

  it('survives a reload on the way (sessionStorage) and tells an open Chat', () => {
    const heard = vi.fn();
    const off = onChatSeedQueued(heard);
    queueChatSeed('Add this to my calendar: lunch Friday');
    expect(heard).toHaveBeenCalledOnce();
    expect(JSON.parse(sessionStorage.getItem('dreamstream_chat_pending_seeds') || '[]')).toEqual(['Add this to my calendar: lunch Friday']);
    off();
    window.dispatchEvent(new CustomEvent(CHAT_SEED_QUEUED));
    expect(heard).toHaveBeenCalledOnce();
    expect(takeChatSeeds()).toEqual(['Add this to my calendar: lunch Friday']);
  });

  it('still works when storage is blocked (memory)', () => {
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    queueChatSeed('Explain this');
    expect(takeChatSeeds()).toEqual(['Explain this']);
    expect(takeChatSeeds()).toEqual([]);
    set.mockRestore();
    get.mockRestore();
  });
});

describe('voice entry', () => {
  it('is read once and removed from the address, keeping the rest of it and the history state', () => {
    window.history.replaceState({ studio: 1 }, '', '/?view=chat&voice=1#top');
    expect(hasVoiceEntry()).toBe(true);
    expect(window.location.search).toBe('?view=chat');
    expect(window.location.hash).toBe('#top');
    expect(window.history.state).toEqual({ studio: 1 });
    expect(hasVoiceEntry()).toBe(true); // still waiting to be taken
    expect(takeVoiceEntry()).toBe(true);
    expect(takeVoiceEntry()).toBe(false);
    expect(hasVoiceEntry()).toBe(false);
  });

  it('is nothing without the flag', () => {
    window.history.replaceState(null, '', '/?view=chat');
    expect(hasVoiceEntry()).toBe(false);
    expect(takeVoiceEntry()).toBe(false);
  });
});
