import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setBoardSessionUser } from './board/owner';
import { keepPlace, listSavedStories, onStoriesChanged, removeSavedStory, savedStory, saveStory, storyItem } from './savedStories';

const url = 'https://port.test/ferry';
beforeEach(() => {
  window.localStorage.clear();
  setBoardSessionUser(null);
});

describe('stories kept for later', () => {
  it('are kept newest first, once each, and tell who is listening', () => {
    const heard = vi.fn();
    const stop = onStoriesChanged(heard);
    expect(saveStory({ url, title: 'The night ferry', source: 'Port Post', dek: 'x'.repeat(400) })).toBe(true);
    saveStory({ url: 'https://port.test/tram', title: 'The tram' });
    saveStory({ url, title: 'The night ferry returns' });
    expect(listSavedStories().map((s) => s.title)).toEqual(['The night ferry returns', 'The tram']);
    removeSavedStory(url);
    expect(savedStory(url)).toBeUndefined();
    expect(heard).toHaveBeenCalledTimes(4);
    stop();
  });

  it('remember how far they were read, without waking anyone, and only when saved', () => {
    keepPlace(url, 0.5);
    expect(listSavedStories()).toEqual([]);
    saveStory({ url, title: 'The night ferry', dek: 'It sails.' });
    const heard = vi.fn();
    const stop = onStoriesChanged(heard);
    keepPlace(url, 0.421);
    expect(savedStory(url)?.place).toBe(0.42);
    expect(heard).not.toHaveBeenCalled();
    stop();
    expect(storyItem(savedStory(url)!)).toEqual({ title: 'The night ferry', url, snippet: 'It sails.' });
  });

  it('are each account’s own on a shared device, and are back when it signs in again', () => {
    saveStory({ url: 'https://port.test/tide', title: 'Saved by nobody yet' });
    setBoardSessionUser('ada');
    saveStory({ url, title: 'The night ferry' });
    keepPlace(url, 0.5);
    const heard = vi.fn();
    const stop = onStoriesChanged(heard);
    setBoardSessionUser('bo');
    expect(heard).toHaveBeenCalled();
    expect(listSavedStories().map((s) => s.title)).toEqual(['Saved by nobody yet']);
    expect(savedStory(url)).toBeUndefined();
    keepPlace(url, 0.9);
    removeSavedStory(url);
    saveStory({ url, title: 'The night ferry' });
    expect(savedStory(url)?.place).toBeUndefined();
    setBoardSessionUser('ada');
    expect(savedStory(url)).toMatchObject({ title: 'The night ferry', place: 0.5 });
    expect(listSavedStories()).toHaveLength(2);
    // The browser was cleared, here or in another tab: that names no store.
    heard.mockClear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'ds.theme.v1' }));
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
  });

  it('survive storage that is full or holds something else', () => {
    window.localStorage.setItem('ds.savedStories.v1', '[{"url":"javascript:alert(1)","title":"x","savedAt":"y"},4,null]');
    expect(listSavedStories()).toEqual([]);
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    expect(saveStory({ url, title: 'The night ferry' })).toBe(false);
    full.mockRestore();
  });
});
