import { describe, it, expect, afterEach, vi } from 'vitest';
import { VIDEO_TOOLS, videoRenderEnabled } from './videoRender.js';

const tool = VIDEO_TOOLS[0];
const ORIGINAL = { ...process.env };
afterEach(() => { process.env = { ...ORIGINAL }; vi.unstubAllGlobals(); });

describe('render_video tool', () => {
  it('is disabled (with a clear notice) until STUDIO_VIDEO_RENDER_URL is set', async () => {
    delete process.env.STUDIO_VIDEO_RENDER_URL;
    expect(videoRenderEnabled()).toBe(false);
    const r = await tool.execute({ html: '<html></html>' });
    expect(r.notice?.message).toMatch(/not configured/i);
  });

  it('reports enabled when the worker URL is configured', () => {
    process.env.STUDIO_VIDEO_RENDER_URL = 'http://video-render:8400';
    expect(videoRenderEnabled()).toBe(true);
  });

  it.each([
    ['does not answer', async () => { throw new Error('fetch failed'); }],
    ['refuses', async () => new Response('busy', { status: 503 })],
    ['stops on an error', async () => new Response('{"error":"ffmpeg exited with 1"}')],
    ['returns no video', async () => new Response('{}')]
  ])('a worker that %s is a video that was not made, and the person is told', async (_what, reply) => {
    process.env.STUDIO_VIDEO_RENDER_URL = 'http://video-render:8400';
    vi.stubGlobal('fetch', vi.fn(reply));
    const r = await tool.execute({ html: '<html></html>' });
    expect(r.notice).toEqual({ level: 'warn', message: 'The video could not be made right now.' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"url":"https://videos.example/a.mp4"}')));
    expect(await tool.execute({ html: '<html></html>' })).toEqual({ content: 'Rendered MP4: https://videos.example/a.mp4' });
  });
});
