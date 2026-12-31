import { describe, it, expect } from 'vitest';
import { isEmbeddableVideo, playerUrl, startOf, toVideoEmbed, videoSite } from './videoEmbed';

describe('toVideoEmbed', () => {
  it('handles youtube watch URLs', () => {
    const e = toVideoEmbed('https://www.youtube.com/watch?v=CtK8QQjRZOs');
    expect(e?.provider).toBe('youtube');
    expect(e?.id).toBe('CtK8QQjRZOs');
    expect(e?.embedUrl).toContain('youtube-nocookie.com/embed/CtK8QQjRZOs');
    expect(e?.embedUrl).toContain('autoplay=1');
  });

  it('handles youtu.be short links', () => {
    expect(toVideoEmbed('https://youtu.be/PV7_a1jgtWs')?.id).toBe('PV7_a1jgtWs');
  });

  it('handles shorts and embed paths', () => {
    expect(toVideoEmbed('https://www.youtube.com/shorts/abc123def')?.id).toBe('abc123def');
    expect(toVideoEmbed('https://www.youtube.com/embed/abc123def')?.id).toBe('abc123def');
  });

  it('parses start offsets (t=1m30s and t=90)', () => {
    expect(toVideoEmbed('https://youtu.be/abc123def?t=1m30s')?.embedUrl).toContain('start=90');
    expect(toVideoEmbed('https://www.youtube.com/watch?v=abc123def&t=42')?.embedUrl).toContain('start=42');
  });

  it('handles vimeo', () => {
    const e = toVideoEmbed('https://vimeo.com/123456789');
    expect(e?.provider).toBe('vimeo');
    expect(e?.embedUrl).toContain('player.vimeo.com/video/123456789');
  });

  it('returns null for non-video and malformed URLs', () => {
    expect(toVideoEmbed('https://example.com/foo')).toBeNull();
    expect(toVideoEmbed('not a url')).toBeNull();
    expect(isEmbeddableVideo('https://example.com')).toBe(false);
    expect(isEmbeddableVideo('https://youtu.be/CtK8QQjRZOs')).toBe(true);
  });
});

describe('the player', () => {
  it('starts at a point, answers this page, and is the address without cookies', () => {
    const url = new URL(playerUrl(toVideoEmbed('https://youtu.be/CtK8QQjRZOs')!, 252.7, 'https://app.example'));
    expect(url.host).toBe('www.youtube-nocookie.com');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ start: '252', enablejsapi: '1', origin: 'https://app.example', playsinline: '1' });
    expect(playerUrl(toVideoEmbed('https://youtu.be/CtK8QQjRZOs')!)).not.toContain('start=');
  });

  it('asks Vimeo not to track', () => {
    const url = playerUrl(toVideoEmbed('https://vimeo.com/123456789')!, 30);
    expect(url).toContain('dnt=1');
    expect(url.endsWith('#t=30s')).toBe(true);
  });

  it('reads where a link starts and which site it is on', () => {
    expect([startOf('https://youtu.be/abc123def?t=1m30s'), startOf('https://youtu.be/abc123def'), startOf('nope')]).toEqual([90, 0, 0]);
    expect(['https://youtu.be/CtK8QQjRZOs', 'https://vimeo.com/1', 'https://www.dailymotion.com/video/x1'].map(videoSite)).toEqual(['YouTube', 'Vimeo', 'dailymotion.com']);
  });
});
