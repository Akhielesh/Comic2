import { describe, expect, it, vi } from 'vitest';
import { commandActions, matchRank, type CommandContext } from './commandActions';

const ctx = (over: Partial<CommandContext> = {}): CommandContext => ({
  newChat: vi.fn(), chooseModel: vi.fn(), openView: vi.fn(), openSettings: vi.fn(), openBoard: vi.fn(), openComic: vi.fn(), setTheme: vi.fn(),
  theme: 'dark', boards: [{ id: 'b1', name: 'Morning money' }], comics: [{ id: 'c1', name: 'The Lantern Keeper' }], ...over
});

describe('commandActions', () => {
  it('lists each board and comic by its own name, and opens that one', () => {
    const c = ctx();
    const list = commandActions(c);
    list.find((a) => a.label === 'Morning money')!.run(c);
    list.find((a) => a.label === 'The Lantern Keeper')!.run(c);
    expect(c.openBoard).toHaveBeenCalledWith('b1');
    expect(c.openComic).toHaveBeenCalledWith('c1');
  });

  it('leaves out what does not apply: the theme in use, a chat with nothing to save, a browser that cannot listen', () => {
    const labels = commandActions(ctx()).map((a) => a.label);
    expect(labels).not.toContain('Dark theme');
    expect(labels).toContain('Light theme');
    expect(labels).not.toContain('Save this chat as a file');
    expect(labels).not.toContain('Talk by voice');
    expect(commandActions(ctx({ exportChat: vi.fn(), talk: vi.fn() })).map((a) => a.label)).toEqual(expect.arrayContaining(['Save this chat as a file', 'Talk by voice']));
  });

  it('opens the gallery under its own name, before anything is typed', () => {
    const c = ctx();
    const gallery = commandActions(c).find((a) => a.label === 'Gallery')!;
    expect(gallery.upFront).toBe(true);
    gallery.run(c);
    expect(c.openView).toHaveBeenCalledWith('gallery');
    expect(commandActions(c).find((a) => a.label === 'Library')!.keywords).not.toContain('gallery');
  });

  it('ranks a name that starts with the words above one that only mentions them', () => {
    expect(matchRank('dash', 'Dashboards')).toBeGreaterThan(matchRank('dash', 'My dashboard'));
    expect(matchRank('dash', 'My dashboard')).toBeGreaterThan(matchRank('dash', 'Morning money', 'board dashboard'));
    expect(matchRank('zzz', 'Morning money', 'board')).toBe(0);
  });
});
