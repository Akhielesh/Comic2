import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';

import { bootStateOf, forgetBootEntry, noteBootEntry } from './bootEntry';

/** App loads on an entry that says `state`. */
const load = (state: unknown) => {
  window.history.replaceState(state, '');
  noteBootEntry();
};

describe('the history entry a page load began on', () => {
  beforeEach(() => window.history.replaceState(null, ''));

  it('tells a view its own part until the view is on screen, though the entry has gone since', () => {
    load({ idx: 0, libraryTopic: { kind: 'style', style: 'Manga' } });
    window.history.replaceState({ idx: 0 }, '');
    expect(bootStateOf('elsewhere')).toBeUndefined();
    // Twice: a render that React throws away asks too.
    for (let n = 0; n < 2; n += 1) expect(bootStateOf('libraryTopic')).toEqual({ kind: 'style', style: 'Manga' });
    forgetBootEntry();
    expect(bootStateOf('libraryTopic')).toBeUndefined();
  });

  it('has nothing to say on a first visit', () => {
    load(null);
    expect(bootStateOf('libraryTopic')).toBeUndefined();
  });

  it('is noted by App itself, as it loads (tests/e2e/library.responsive.spec.ts reloads the built app)', () => {
    expect(readFileSync('App.tsx', 'utf8')).toMatch(/^noteBootEntry\(\);$/m);
  });
});
