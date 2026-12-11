// studio.return.spec.ts (RES-1, owner decision 25; docs/features/reliability.md §7): the reproduction of "the moment I
// switch tabs or close the app and come back it keeps doing resync and errors", in a real browser on every device
// project. The QA scene `coming-back` runs the real studio controller over a fake server: the comic opens with page 1
// drawing (one attach), a message is sent and its reply starts streaming, then the phone is put down (hidden, frozen,
// pagehide persisted) and the OS cuts both connections while the server finishes the work and falls asleep (its next
// two reads answer 503). Picking the phone up sends what a waking phone sends, all at once (resume, pageshow persisted,
// visible, focus, online). The record lists every read, stream and renewal the studio made and every error it showed.
//
// Before RES-1 (base 69e7be24, the same steps in components/comicstudio/live/comingBack.repro.test.tsx) the studio read
// while the phone was still locked, its one read on return met the waking backend and gave up, and two errors showed
// ("Connection lost — …", "Couldn't resync the comic. The studio server is starting up…") with the reply and the page
// never arriving. The assertions below are the fix.

import { test, expect } from './helpers/harness';

type Entry = { kind: 'read' | 'message' | 'attach' | 'action' | 'sign'; hidden: boolean; since?: number; answer?: 'ok' | 'unchanged' | '503' };
type ComingBack = { entries: Entry[]; errorsSeen: string[]; awayLine: string | null; reply: string | null; page1: string | null };

const record = (page: import('@playwright/test').Page) => page.evaluate(() => window.__qaComingBack!.record()) as Promise<ComingBack>;

test.describe('Coming back to the studio', () => {
  test('one quiet catch-up after the phone slept mid-turn: no read while away, no error, the reply and the page in place', async ({ qa, page }, testInfo) => {
    await qa.open({ surface: 'app', scene: 'coming-back' });
    const send = page.getByRole('button', { name: 'Send the sample message' });
    await expect(send).toBeEnabled({ timeout: 15_000 });
    await send.click();
    // The reply starts streaming.
    await expect(page.getByText('On it —', { exact: false }).first()).toBeVisible({ timeout: 10_000 });

    // Put the phone down: hidden, frozen, kept; both connections cut; the server finishes and falls asleep.
    await page.getByRole('button', { name: 'Put the phone down' }).click();
    // A while away (the scene's server has no clock of its own; the studio's own timers run meanwhile).
    await page.waitForTimeout(3_000);
    const atReturn = await record(page);

    await page.getByRole('button', { name: 'Pick it up again' }).click();
    // The catch-up: two quiet retries (1 s, then 2 s) while the server wakes, then the comic.
    await expect.poll(async () => (await record(page)).reply, { timeout: 20_000 }).toMatch(/heavier rain/);
    await expect.poll(async () => (await record(page)).awayLine, { timeout: 10_000 }).toMatch(/^While you were away: page 1 finished/);
    const r = await record(page);
    await testInfo.attach('coming-back-record.json', { body: JSON.stringify({ atReturn, after: r }, null, 2), contentType: 'application/json' });

    const reads = r.entries.filter((e) => e.kind === 'read');
    // Nothing read while the phone was down.
    expect(atReturn.entries.filter((e) => e.kind === 'read' && e.hidden)).toEqual([]);
    expect(reads.filter((e) => e.hidden)).toEqual([]);
    // One catch-up after the first load: two 503s retried quietly, then the comic (asked since the revision on screen).
    const after = reads.slice(1);
    expect(after.map((e) => e.answer)).toEqual(['503', '503', 'ok']);
    expect(after.every((e) => typeof e.since === 'number')).toBe(true);
    // Nothing runs any more: no second attach, no message sent again.
    expect(r.entries.filter((e) => e.kind === 'attach')).toHaveLength(1);
    expect(r.entries.filter((e) => e.kind === 'message')).toHaveLength(1);
    // No error, anywhere.
    expect(r.errorsSeen).toEqual([]);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByText(/Connection lost|Couldn't resync|didn't reach the Director/)).toHaveCount(0);
    // The reply and the finished page are there, and one calm line says so.
    expect(r.page1).toBe('ready');
    await expect(page.getByRole('status').filter({ hasText: 'While you were away' })).toBeVisible();
  });
});
