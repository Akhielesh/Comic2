// @vitest-environment node
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { scanStores } from './scanStores';
import { CACHES, DATABASES, KEPT, STORES } from './stores';

/** Writers whose key the scan cannot follow, and the names they write. Anything else it cannot follow fails the test. */
const BY_HAND: Record<string, readonly string[]> = {
  'components/chat/artifacts/DashboardCard.tsx': ['ds_dashboard_*'],
  'components/comicstudio/timeline/useBookPanelSize.ts': ['comicstudio.timeline.thumb-height.phone', 'comicstudio.timeline.thumb-height.wide'],
  'components/ds/SplitPane.tsx': ['ds.split.*'],
  'components/ds/useScrollRestore.ts': ['ds.scroll.*'],
  // Its key is a prop nobody passes today: only its arithmetic is used.
  'components/studio/kit/ResizableSplit.tsx': [],
  'live/monitor/trackerSync.ts': ['ds-track-queue-*'],
  // It only writes back, shorter, what stores.ts names.
  'services/deviceData/erase.ts': [],
  'services/deviceData/personal.ts': ['ds.own.v1:*'],
  'services/dictation/whisperEngine.ts': ['transformers-cache'],
  'services/identityStore.ts': ['ds.assistant.thread.v1.*', 'ds.assistant.director-notes.v1.*'],
  'services/supabase.ts': ['dreamstream_auth_token']
};
/** Written by earlier versions, or by erase.ts itself: nothing in the code writes these names out any more. */
const EARLIER = ['ds.game.snake.best', 'ds.game.2048.best', 'ds.game.memory.best.*', 'dreamstream_projects', 'dreamstream_openrouter_key', 'dreamstream_flux_key'];

const listed = [...Object.values(STORES).flat(), ...Object.values(KEPT).flat()] as string[];

describe('every store this app keeps in a browser is on the list', () => {
  const { found, unread } = scanStores(path.resolve(__dirname, '../..'));
  const names = (kind: 'web' | 'database' | 'cache') => new Map(found.filter((f) => f.kind === kind).map((f) => [f.key, f.at]));
  const byHand = Object.values(BY_HAND).flat();

  it('the code was read', () => {
    expect(names('web').size).toBeGreaterThan(150);
    expect(unread.filter((file) => !(file in BY_HAND)), 'The scan cannot tell which name these write. Add the name to BY_HAND, and to stores.ts.').toEqual([]);
    expect(Object.keys(BY_HAND).filter((file) => !unread.includes(file)), 'The scan can follow these now.').toEqual([]);
  });
  it('localStorage and sessionStorage', () => {
    const known = new Set(listed);
    const missing = [...names('web')].filter(([key]) => !known.has(key)).map(([key, at]) => `${key} (${at})`);
    expect(missing, 'New in the browser: say in services/deviceData/stores.ts what becomes of it when the account is deleted.').toEqual([]);
    const written = new Set([...names('web').keys(), ...byHand, ...EARLIER]);
    expect(listed.filter((key) => !written.has(key)), 'Nothing writes these any more.').toEqual([]);
    expect(listed.filter((key, i) => listed.indexOf(key) !== i), 'Listed twice.').toEqual([]);
  });
  it('databases and downloads', () => {
    expect([...names('database').keys()].sort()).toEqual(Object.keys(DATABASES).sort());
    expect([...new Set([...names('cache').keys(), 'transformers-cache'])].sort()).toEqual([...CACHES].sort());
  });
});
