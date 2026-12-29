import { describe, it, expect, beforeEach } from 'vitest';
import { appStatus, __resetAppStatus, installAppStatusCapture } from './appStatus';

beforeEach(() => __resetAppStatus());

describe('appStatus store', () => {
  it('records events newest-first and exposes a stable snapshot between changes', () => {
    appStatus.report('info', 'first');
    const snap1 = appStatus.getSnapshot();
    appStatus.report('error', 'second');
    const snap2 = appStatus.getSnapshot();

    expect(snap2.events.map((e) => e.message)).toEqual(['second', 'first']);
    expect(snap2).not.toBe(snap1); // new reference on change
    expect(appStatus.getSnapshot()).toBe(snap2); // stable until next change
  });

  it('coalesces identical consecutive events into a single counted entry', () => {
    appStatus.report('warn', 'flaky load');
    appStatus.report('warn', 'flaky load');
    appStatus.report('warn', 'flaky load');
    const { events } = appStatus.getSnapshot();
    expect(events).toHaveLength(1);
    expect(events[0].count).toBe(3);
  });

  it('tracks unseen warn/error count + worst level, and clears it on markSeen', () => {
    appStatus.report('info', 'fyi'); // info never counts as unseen
    appStatus.report('warn', 'heads up');
    appStatus.report('error', 'boom');
    let snap = appStatus.getSnapshot();
    expect(snap.unseen).toBe(2);
    expect(snap.worstUnseen).toBe('error');

    appStatus.markSeen();
    snap = appStatus.getSnapshot();
    expect(snap.unseen).toBe(0);
    expect(snap.worstUnseen).toBeNull();
  });

  it('tracks in-flight activities and the most recent label', () => {
    const a = appStatus.begin('Connecting Gmail…');
    const b = appStatus.begin('Syncing Drive…');
    let snap = appStatus.getSnapshot();
    expect(snap.activeCount).toBe(2);
    expect(snap.activeLabel).toBe('Syncing Drive…');

    appStatus.end(b);
    snap = appStatus.getSnapshot();
    expect(snap.activeCount).toBe(1);
    expect(snap.activeLabel).toBe('Connecting Gmail…');

    appStatus.end(a);
    expect(appStatus.getSnapshot().activeCount).toBe(0);
  });

  it('notifies subscribers and clear() empties the log', () => {
    let hits = 0;
    const unsub = appStatus.subscribe(() => hits++);
    appStatus.report('error', 'x');
    expect(hits).toBeGreaterThan(0);
    appStatus.clear();
    expect(appStatus.getSnapshot().events).toHaveLength(0);
    unsub();
  });

  it('ignores empty messages and caps the log length', () => {
    appStatus.report('info', '   ');
    expect(appStatus.getSnapshot().events).toHaveLength(0);
    for (let i = 0; i < 80; i++) appStatus.report('info', `event ${i}`);
    expect(appStatus.getSnapshot().events.length).toBeLessThanOrEqual(60);
  });

  it('keeps browser internals out of what people see, and counts them only for the people who run the app', () => {
    appStatus.report('warn', 'Failed to load img', { detail: 'https://example.test/a.png', source: 'resource' });
    appStatus.report('error', 'x is not a function', { source: 'window' });
    appStatus.report('error', 'rejected', { source: 'promise' });
    let snap = appStatus.getSnapshot();
    expect(snap.unseen).toBe(3);
    expect(snap.person).toEqual({ events: [], unseen: 0, worstUnseen: null });

    appStatus.report('error', "Couldn't reach the server", { detail: 'Failed to fetch · https://api.example.test/api/x', source: 'network' });
    appStatus.report('error', "Couldn't connect Drive", { detail: 'Sign in again', source: 'connectors' });
    snap = appStatus.getSnapshot();
    expect(snap.person.unseen).toBe(2);
    expect(snap.person.worstUnseen).toBe('error');
    expect(snap.person.events.map((e) => [e.message, e.detail])).toEqual([
      ["Couldn't connect Drive", 'Sign in again'],
      ["Couldn't reach the server", undefined]
    ]);
    // The full record stays for useOnline and for the people who run the app.
    expect(snap.events[1].detail).toContain('api.example.test');

    appStatus.markSeen();
    expect(appStatus.getSnapshot().person.unseen).toBe(0);
  });
});

describe('files the page could not load', () => {
  const fail = (tag: 'link' | 'img', url: string) => {
    const el = document.createElement(tag);
    if (el instanceof HTMLLinkElement) el.href = url;
    else (el as HTMLImageElement).src = url;
    document.body.append(el);
    el.dispatchEvent(new Event('error'));
    el.remove();
  };

  it("reports a picture, never a page's code fetched ahead of its press", () => {
    installAppStatusCapture();
    fail('link', '/assets/ComicStudio-abc12345.js');
    expect(appStatus.getSnapshot().events).toHaveLength(0);
    fail('img', '/pictures/one.webp');
    expect(appStatus.getSnapshot().events).toHaveLength(1);
  });
});
