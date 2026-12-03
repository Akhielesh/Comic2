import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '../types';
import {
  DIRECTOR_NOTES_HEADING,
  DIRECTOR_NOTES_HINT,
  DIRECTOR_NOTES_MAX_CHARS,
  DIRECTOR_NOTES_PREFIX,
  addDirectorNote,
  consumeDirectorSeed,
  directorNotesFor,
  directorSeedOf,
  resetDirectorNotesForTests,
  saveReplyToStory,
  storyTargetOf,
  useConsumeDirectorSeed,
  useDirectorSeed
} from './assistantStory';
import { forgetOtherIdentities } from './sessionIdentity';

afterEach(() => {
  window.sessionStorage.clear();
  resetDirectorNotesForTests();
});

const classic = { id: 'classic-1', name: 'Harbour', state: { creativeDirection: 'Warm light.', panels: [] } } as unknown as Project;
const studio = { id: 'studio-1', name: 'Lanterns', state: { studioVersion: 4 } } as unknown as Project;

describe('storyTargetOf', () => {
  it('a classic comic keeps its story, a Comic Studio comic gets a note for its Director, nothing else saves', () => {
    expect(storyTargetOf(classic)).toBe('story');
    expect(storyTargetOf(studio)).toBe('director');
    expect(storyTargetOf(undefined)).toBeNull();
  });
});

describe('saveReplyToStory', () => {
  it('classic: appends to that comic’s creative direction', () => {
    const updateProject = vi.fn();
    expect(saveReplyToStory({ project: classic, accountId: 'acct', updateProject }, 'The dog is called Biscuit.')).toBe('saved');
    expect(updateProject).toHaveBeenCalledTimes(1);
    const [id, updater] = updateProject.mock.calls[0];
    expect(id).toBe('classic-1');
    expect(updater(classic).state.creativeDirection).toBe('Warm light.\n\nThe dog is called Biscuit.');
  });

  it('Comic Studio: a note waits for the Director, and the comic’s listing is never written', () => {
    const updateProject = vi.fn();
    expect(saveReplyToStory({ project: studio, accountId: 'acct', updateProject }, 'Make the lanterns red.')).toBe('saved');
    expect(updateProject).not.toHaveBeenCalled();
    expect(directorNotesFor('acct', 'studio-1').map((n) => n.text)).toEqual(['Make the lanterns red.']);
  });

  it('no comic, or no account for a studio note: nothing saves', () => {
    const updateProject = vi.fn();
    expect(saveReplyToStory({ project: undefined, accountId: 'acct', updateProject }, 'x')).toBe('missing');
    expect(saveReplyToStory({ project: studio, accountId: null, updateProject }, 'x')).toBe('missing');
    expect(updateProject).not.toHaveBeenCalled();
  });
});

describe('director notes', () => {
  it('join into one message-box seed with a heading; consuming forgets them, a newer note stays', () => {
    addDirectorNote('acct', 'studio-1', 'First idea.');
    addDirectorNote('acct', 'studio-1', 'Second idea.');
    const seed = directorSeedOf(directorNotesFor('acct', 'studio-1'))!;
    expect(seed.text).toBe(`${DIRECTOR_NOTES_HEADING}\n\nFirst idea.\n\nSecond idea.`);
    // Each note on its own too (a draft that already holds the first gets only the second), the last one's id the seed's.
    expect(seed.parts.map((p) => p.text)).toEqual(['First idea.', 'Second idea.']);
    expect(seed.parts[1].id).toBe(seed.id);
    expect(new Set(seed.parts.map((p) => p.id)).size).toBe(2);
    addDirectorNote('acct', 'studio-1', 'Third idea.');
    consumeDirectorSeed('acct', 'studio-1', seed.id);
    expect(directorNotesFor('acct', 'studio-1').map((n) => n.text)).toEqual(['Third idea.']);
    // An id that is not a notes seed (the new-comic first idea) changes nothing.
    consumeDirectorSeed('acct', 'studio-1', 'studio-1');
    expect(directorNotesFor('acct', 'studio-1')).toHaveLength(1);
  });

  it('stays well under the pasted-script threshold: past the cap a save says full', () => {
    expect(addDirectorNote('acct', 'studio-1', 'a'.repeat(DIRECTOR_NOTES_MAX_CHARS - 10))).toBe('saved');
    expect(addDirectorNote('acct', 'studio-1', 'b'.repeat(20))).toBe('full');
    expect(directorNotesFor('acct', 'studio-1')).toHaveLength(1);
    expect(DIRECTOR_NOTES_MAX_CHARS + DIRECTOR_NOTES_HEADING.length).toBeLessThan(6000);
  });

  it('one reply past the cap on its own is too long, not "a lot waiting" (nothing waits)', () => {
    expect(addDirectorNote('acct', 'studio-1', 'c'.repeat(4_500))).toBe('too-long');
    expect(addDirectorNote('acct', 'studio-1', 'c'.repeat(DIRECTOR_NOTES_MAX_CHARS + 1))).toBe('too-long');
    expect(directorNotesFor('acct', 'studio-1')).toEqual([]);
    expect(saveReplyToStory({ project: studio, accountId: 'acct', updateProject: vi.fn() }, 'd'.repeat(4_500))).toBe('too-long');
    // Exactly at the cap still fits an empty box.
    expect(addDirectorNote('acct', 'studio-1', 'e'.repeat(DIRECTOR_NOTES_MAX_CHARS))).toBe('saved');
  });

  it('the seed carries its own hint and waits for Send (the studio forgets it only once a message goes)', () => {
    addDirectorNote('acct', 'studio-1', 'A note.');
    const seed = directorSeedOf(directorNotesFor('acct', 'studio-1'))!;
    expect(seed.hint).toBe(DIRECTOR_NOTES_HINT);
    expect(seed.keepUntilSent).toBe(true);
  });

  it('a reload reads them back; another account never sees them', () => {
    addDirectorNote('acct', 'studio-1', 'Keep this.');
    resetDirectorNotesForTests();
    expect(directorNotesFor('acct', 'studio-1').map((n) => n.text)).toEqual(['Keep this.']);
    expect(directorNotesFor('other', 'studio-1')).toEqual([]);
    forgetOtherIdentities('other');
    expect(window.sessionStorage.getItem(DIRECTOR_NOTES_PREFIX + 'acct')).toBeNull();
    expect(directorNotesFor('acct', 'studio-1')).toEqual([]);
  });
});

describe('useDirectorSeed: what the studio’s message box opens with', () => {
  it('follows the notes for the comic being opened, keeps one object while they are unchanged, and empties once consumed', () => {
    const { result, rerender } = renderHook(({ projectId }) => ({ seed: useDirectorSeed('acct', projectId), consume: useConsumeDirectorSeed('acct', projectId) }), {
      initialProps: { projectId: 'studio-1' as string | null }
    });
    expect(result.current.seed).toBeUndefined();
    act(() => {
      addDirectorNote('acct', 'studio-1', 'A note for the Director.');
    });
    const seed = result.current.seed!;
    expect(seed.text).toBe(`${DIRECTOR_NOTES_HEADING}\n\nA note for the Director.`);
    rerender({ projectId: 'studio-1' });
    expect(result.current.seed).toBe(seed);
    // Another comic opens: its own (no) notes.
    rerender({ projectId: 'studio-2' });
    expect(result.current.seed).toBeUndefined();
    rerender({ projectId: 'studio-1' });
    act(() => result.current.consume(seed.id));
    expect(result.current.seed).toBeUndefined();
    expect(directorNotesFor('acct', 'studio-1')).toEqual([]);
  });
});
