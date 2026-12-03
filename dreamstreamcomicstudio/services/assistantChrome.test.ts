import { describe, expect, it } from 'vitest';
import { assistantChrome, assistantSeesProject } from './assistantChrome';

describe('assistantChrome', () => {
  it('keeps the assistant mounted in the reader with its launcher hidden', () => {
    expect(assistantChrome('reader')).toEqual({ mounted: true, hideLauncher: true });
  });

  it('shows the launcher on every other view where the assistant is mounted', () => {
    for (const view of ['home', 'gallery', 'dashboard', 'editor', 'pagestudio', 'profile', 'auth']) {
      expect(assistantChrome(view)).toEqual({ mounted: true, hideLauncher: false });
    }
  });

  it('is not mounted on the chat product, the v4 studio, the shared viewer, the public share reader or the auth callback', () => {
    for (const view of ['chat', 'comicstudio', 'shared', 'publiccomic', 'auth-callback']) {
      expect(assistantChrome(view).mounted).toBe(false);
    }
  });

  it('treats a comic as the one in view only where one comic is on screen', () => {
    for (const view of ['editor', 'pagestudio', 'reader']) expect(assistantSeesProject(view)).toBe(true);
    for (const view of ['dashboard', 'gallery', 'home', 'settings', 'profile', 'learn', 'auth']) expect(assistantSeesProject(view)).toBe(false);
  });
});
