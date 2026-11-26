// The History list renews its five-minute private thumbs while the person is here (fx-sleep; usePrivateUrlRenewal): one
// request per moment, for at most HISTORY_RENEW_ROWS moments per look, newest first, so one click on a long list never
// sends a burst; the rest are renewed at the next look. Nothing on a clock.

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { VersionRow } from '../../../shared/comic/history/types';
import { signedLegacyPreview } from '../legacyPreview.testkit';
import { HistoryApiProvider } from './historyApi';
import { HISTORY_RENEW_ROWS, useHistory, type HistoryStudio } from './useHistory';
import { historySetup } from './history.testkit';

const OWNER = '12345678-1234-4123-8123-123456789abc';
const PROJECT = 'abcdef12-3456-4789-8123-abcdef123456';
const thumbOf = (i: number) => `u/${OWNER}/p/${PROJECT}/img/moment_${i}.webp`;

afterEach(() => vi.useRealTimers());

describe('History renews private thumbs a few moments at a time, while the person is here', () => {
  it(`a press renews at most ${HISTORY_RENEW_ROWS} moments (newest first); the next look renews the rest; an idle panel asks nothing`, async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const m = historySetup();
    const template = m.fixture.versions[0].row;
    const count = HISTORY_RENEW_ROWS + 4;
    const rows: VersionRow[] = Array.from({ length: count }, (_, i) => ({
      ...template,
      id: `ver_${i}`,
      createdAt: template.createdAt - i * 60_000,
      thumbs: [{ ...(template.thumbs[0] ?? { key: 'page:1' }), path: thumbOf(i) }]
    }));
    const now = Date.now();
    m.api.list = vi.fn(async () => ({
      rows,
      next: null,
      urls: Object.fromEntries(rows.map((r, i) => [r.thumbs[0].path, signedLegacyPreview(thumbOf(i), 'comic-assets', now)])),
      line: null
    }));
    const asked: string[] = [];
    m.api.urls = vi.fn(async (_projectId: string, versionId: string, paths: string[]) => {
      asked.push(versionId);
      const i = Number(versionId.slice(4));
      return Object.fromEntries(paths.map((p) => [p, signedLegacyPreview(thumbOf(i), 'comic-assets', Date.now())]));
    });
    const wrapper = ({ children }: { children: React.ReactNode }) => <HistoryApiProvider api={m.api}>{children}</HistoryApiProvider>;
    const hook = renderHook(() => useHistory(m.studio as HistoryStudio, { open: true, filter: 'all' }), { wrapper });
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(hook.result.current.rows).toHaveLength(count);
    // Nearly three minutes with nobody pressing anything: nothing.
    await act(async () => { await vi.advanceTimersByTimeAsync(160_000); });
    expect(m.api.urls).not.toHaveBeenCalled();
    // A press with under 2.5 minutes left: the newest moments first, a few at a time.
    await act(async () => {
      window.dispatchEvent(new Event('pointerdown'));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(asked).toEqual(rows.slice(0, HISTORY_RENEW_ROWS).map((r) => r.id));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
      window.dispatchEvent(new Event('wheel'));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(asked).toEqual(rows.map((r) => r.id));
    hook.unmount();
  });
});
