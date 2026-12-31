import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addSlot, DOCK_SLOT, getHolder, getPlayer, movePlayer, playPause, playVideo, seekTo, setSpeed, stopVideo, takeOver } from './playerStore';

const video = { url: 'https://www.youtube.com/watch?v=aaaaaaaaaa1', title: 'Sharpen a knife', seconds: 754 };
const cleanups: (() => void)[] = [];
const slot = (id: string): HTMLElement => {
  const el = document.createElement('div');
  document.body.append(el);
  cleanups.push(addSlot(id, el));
  return el;
};
const frame = (): HTMLIFrameElement => document.querySelector('iframe')!;
/** What the player's own page would say. */
const says = (message: object, from: { origin?: string; source?: MessageEventSource | null } = {}) =>
  window.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message), origin: from.origin ?? 'https://www.youtube-nocookie.com', source: 'source' in from ? from.source : frame().contentWindow }));
const playing = (time = 10) => says({ event: 'initialDelivery', info: { currentTime: time, duration: 754, playerState: 1, playbackRate: 1, availablePlaybackRates: [0.5, 1, 1.5, 2], muted: false } });

const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
const matches = HTMLElement.prototype.matches;
beforeEach(() => {
  proto.showPopover = function (this: HTMLElement) { this.dataset.lifted = ''; };
  proto.hidePopover = function (this: HTMLElement) { delete this.dataset.lifted; };
  HTMLElement.prototype.matches = function (this: HTMLElement, s: string) { return s === ':popover-open' ? 'lifted' in this.dataset : matches.call(this, s); };
});
afterEach(() => {
  stopVideo();
  cleanups.splice(0).forEach((off) => off());
  document.body.innerHTML = '';
  delete proto.showPopover;
  delete proto.hidePopover;
  HTMLElement.prototype.matches = matches;
  vi.restoreAllMocks();
});

describe('the one player', () => {
  it('loads nothing until a video is played, then the site that sets no cookies, from the second asked for', () => {
    const el = slot('a');
    expect(document.querySelector('iframe')).toBeNull();
    expect(playVideo('a', video, 252)).toBe(true);
    const src = new URL(frame().src);
    expect(src.origin).toBe('https://www.youtube-nocookie.com');
    expect(src.searchParams.get('start')).toBe('252');
    expect(frame().referrerPolicy).toBe('strict-origin-when-cross-origin');
    expect(el.contains(frame())).toBe(true);
    expect(getPlayer()).toMatchObject({ phase: 'loading', slot: 'a', answers: false });
  });

  it('listens only to its own frame on its own site', () => {
    slot('a');
    playVideo('a', video);
    says({ event: 'infoDelivery', info: { currentTime: 99 } }, { origin: 'https://example.com' });
    says({ event: 'infoDelivery', info: { currentTime: 99 } }, { source: window });
    expect(getPlayer().answers).toBe(false);
    playing(12);
    expect(getPlayer()).toMatchObject({ answers: true, phase: 'playing', time: 12, length: 754 });
  });

  it('pauses, jumps and changes speed by message, and never to a speed the player does not have', () => {
    slot('a');
    playVideo('a', video);
    const post = vi.spyOn(frame().contentWindow!, 'postMessage').mockImplementation(() => undefined);
    playPause();
    expect(post).not.toHaveBeenCalled();
    playing();
    post.mockClear();
    playPause();
    seekTo(252);
    setSpeed(1.5);
    setSpeed(3);
    expect(post.mock.calls.map(([m]) => JSON.parse(m as string).func)).toEqual(['pauseVideo', 'seekTo', 'playVideo', 'setPlaybackRate']);
    expect(getPlayer()).toMatchObject({ time: 252, speed: 1.5, phase: 'playing' });
  });

  it('jumps by opening the video again where the player does not answer', () => {
    slot('a');
    playVideo('a', video);
    seekTo(80);
    expect(new URL(frame().src).searchParams.get('start')).toBe('80');
  });

  it('says why a video did not play, and takes its frame away', () => {
    slot('a');
    for (const [code, problem] of [[100, 'gone'], [150, 'elsewhere'], [5, 'other']] as const) {
      playVideo('a', video);
      says({ event: 'onError', info: code });
      expect(getPlayer()).toMatchObject({ phase: 'problem', problem });
      expect(document.querySelector('iframe')).toBeNull();
    }
  });

  it('goes to the corner and back without another load', () => {
    slot('a');
    playVideo('a', video);
    playing();
    const first = frame();
    movePlayer('mini');
    expect(getHolder()?.dataset).toMatchObject({ place: 'mini', lifted: '' });
    movePlayer('wide');
    movePlayer('page');
    expect(getHolder()?.dataset.lifted).toBeUndefined();
    expect(frame()).toBe(first);
  });

  it('goes on in the corner of the app when its place goes away, at the same second', () => {
    const dock = slot(DOCK_SLOT);
    const el = document.createElement('div');
    document.body.append(el);
    const leave = addSlot('a', el);
    playVideo('a', video);
    playing(300);
    leave();
    expect(getPlayer()).toMatchObject({ slot: DOCK_SLOT, place: 'mini' });
    expect(dock.contains(frame())).toBe(true);
    expect(new URL(frame().src).searchParams.get('start')).toBe('300');
  });

  it('stops with its place when it was paused, and goes back to the card a larger copy took it from', () => {
    slot(DOCK_SLOT);
    const small = slot('small');
    const el = document.createElement('div');
    document.body.append(el);
    const close = addSlot('large', el);
    playVideo('small', video);
    playing();
    takeOver('large');
    expect(el.contains(frame())).toBe(true);
    playing();
    close();
    expect(getPlayer().slot).toBe('small');
    expect(small.contains(frame())).toBe(true);
    playing();
    playPause(false);
    cleanups.splice(1, 1)[0]();
    expect(getPlayer().video).toBeNull();
  });

  it('plays one video at a time, and nothing it cannot read', () => {
    slot('a');
    slot('b');
    playVideo('a', video);
    playVideo('b', { url: 'https://vimeo.com/123456', title: 'Other' });
    expect(document.querySelectorAll('iframe')).toHaveLength(1);
    expect(frame().src).toContain('player.vimeo.com/video/123456');
    expect(playVideo('a', { url: 'https://example.com/video', title: 'No' })).toBe(false);
  });
});
