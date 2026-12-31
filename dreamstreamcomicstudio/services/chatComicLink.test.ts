// dr-chatlink: the seed handoff. Chat's idea card fills in New comic through comicIdeaDraft's sessionStorage (never the
// URL), and the App answers the request; outside the app nothing handles it. Synthetic data only.
import { afterEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { CHAT_IDEA_LEAD, comicIdeaSeedText, requestComicFromChat, useChatComicRequests, type ChatComicRequest } from './chatComicLink';
import { clearOtherComicIdeaDrafts, seedComicIdeaDraft, useComicIdeaDraft } from '../components/comicstudio/comicIdeaDraft';

const idea = { title: 'The Lantern Fox', logline: 'A shy fox carries the last lantern across a frozen lake.', format: 'Storybook', pages: 8, look: 'Ink wash', cast: [{ name: 'Wren', role: 'the fox' }, { name: 'Moss' }] };

afterEach(() => {
  sessionStorage.clear();
  clearOtherComicIdeaDrafts(null);
});

describe('the idea text New comic is filled in with', () => {
  it('leads with the idea and labels the rest, so the Director reads it as the source', () => {
    expect(comicIdeaSeedText(idea)).toBe(`${CHAT_IDEA_LEAD} A shy fox carries the last lantern across a frozen lake.\n\nFormat: Storybook, 8 pages\nLook: Ink wash\nCast: Wren (the fox); Moss`);
    expect(comicIdeaSeedText({ title: 'x', logline: 'Just a line.' })).toBe(`${CHAT_IDEA_LEAD} Just a line.`);
    // What happens stays in the idea's own paragraph; the feel is one of the lines New comic reads.
    expect(comicIdeaSeedText({ title: 'x', logline: 'Just a line.', beats: ['It starts.', 'It ends.'], feel: 'Cozy' })).toBe(`${CHAT_IDEA_LEAD} Just a line.\nWhat happens:\n1. It starts.\n2. It ends.\n\nFeel: Cozy`);
  });
});

describe('seeding New comic', () => {
  it('writes the title and idea for this account only, with no creation id, and the form reads it', () => {
    clearOtherComicIdeaDrafts('acct-a');
    expect(seedComicIdeaDraft('acct-a', { name: idea.title, idea: comicIdeaSeedText(idea) })).toBe(true);
    const { result } = renderHook(() => useComicIdeaDraft('acct-a'));
    expect(result.current.name).toBe('The Lantern Fox');
    expect(result.current.idea.startsWith(CHAT_IDEA_LEAD)).toBe(true);
    expect(JSON.parse(sessionStorage.getItem('comicstudio.new-idea.acct-a') || '{}')).not.toHaveProperty('creationId');
    expect(window.location.search).toBe('');
  });

  it('never loses words the person already typed (their idea and their title), and replaces an earlier chat idea', () => {
    clearOtherComicIdeaDrafts('acct-c');
    sessionStorage.setItem('comicstudio.new-idea.acct-c', JSON.stringify({ name: 'Mine', idea: 'My own half-typed idea' }));
    seedComicIdeaDraft('acct-c', { name: 'Fox', idea: `${CHAT_IDEA_LEAD} A fox.` });
    expect(JSON.parse(sessionStorage.getItem('comicstudio.new-idea.acct-c')!)).toEqual({ name: 'Mine', idea: `${CHAT_IDEA_LEAD} A fox.\n\nMy own half-typed idea` });
    seedComicIdeaDraft('acct-c', { name: 'Owl', idea: `${CHAT_IDEA_LEAD} An owl.` });
    expect(JSON.parse(sessionStorage.getItem('comicstudio.new-idea.acct-c')!)).toEqual({ name: 'Mine', idea: `${CHAT_IDEA_LEAD} An owl.\n\nMy own half-typed idea` });
  });

  it('a title a chat idea filled in is replaced by the next chat idea, unless the person changed it', () => {
    clearOtherComicIdeaDrafts('acct-d');
    seedComicIdeaDraft('acct-d', { name: 'Fox', idea: `${CHAT_IDEA_LEAD} A fox.` });
    seedComicIdeaDraft('acct-d', { name: 'Owl', idea: `${CHAT_IDEA_LEAD} An owl.` });
    expect(JSON.parse(sessionStorage.getItem('comicstudio.new-idea.acct-d')!)).toMatchObject({ name: 'Owl', idea: `${CHAT_IDEA_LEAD} An owl.` });
    // The person renames it in New comic (the form flushes on leaving): their title stays from then on.
    const { result, unmount } = renderHook(() => useComicIdeaDraft('acct-d'));
    expect(result.current.name).toBe('Owl');
    act(() => result.current.setName('Night Flight'));
    unmount();
    seedComicIdeaDraft('acct-d', { name: 'Bat', idea: `${CHAT_IDEA_LEAD} A bat.` });
    expect(JSON.parse(sessionStorage.getItem('comicstudio.new-idea.acct-d')!)).toMatchObject({ name: 'Night Flight', idea: `${CHAT_IDEA_LEAD} A bat.` });
  });

  it('refuses while another account is active in this tab', () => {
    clearOtherComicIdeaDrafts('acct-b');
    expect(seedComicIdeaDraft('acct-a', { name: 'x', idea: 'y' })).toBe(false);
    expect(sessionStorage.getItem('comicstudio.new-idea.acct-a')).toBeNull();
  });
});

describe('the request to the App', () => {
  it('is handled only where the App listens and says yes', () => {
    expect(requestComicFromChat({ kind: 'open', id: 'c1' })).toBe(false);
    const seen: ChatComicRequest[] = [];
    const { unmount } = renderHook(() => useChatComicRequests((r) => (seen.push(r), r.kind === 'open')));
    expect(requestComicFromChat({ kind: 'open', id: 'c1' })).toBe(true);
    expect(requestComicFromChat({ kind: 'idea', name: 'n', idea: 'i' })).toBe(false);
    expect(seen).toHaveLength(2);
    unmount();
    expect(requestComicFromChat({ kind: 'open', id: 'c1' })).toBe(false);
  });
});
