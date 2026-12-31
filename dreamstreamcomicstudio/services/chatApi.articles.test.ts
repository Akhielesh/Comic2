import { beforeEach, describe, expect, it, vi } from 'vitest';

const get = vi.hoisted(() => vi.fn());
vi.mock('./apiClient', () => ({ get, post: vi.fn(), postStream: vi.fn() }));

import { findOpenCoverage, glanceArticle, keepArticle, keepOpenCoverage, peekArticle, readArticle } from './chatApi';

beforeEach(() => get.mockReset());

describe('articles this device asks for', () => {
  it('asks once for a page that was read, and has it at once the next time', async () => {
    const page = { url: 'https://a.test/1', host: 'a.test', blocks: [], ok: true };
    get.mockResolvedValue(page);
    await Promise.all([readArticle(page.url), readArticle(page.url)]);
    expect(get).toHaveBeenCalledExactlyOnceWith('/api/chat/read-url?url=https%3A%2F%2Fa.test%2F1');
    expect(peekArticle(page.url)).toEqual(page);
  });

  it('keeps that a page is for subscribers, but asks again when the site did not answer', async () => {
    get.mockResolvedValueOnce({ url: 'https://a.test/2', host: '', blocks: [], ok: false, access: 'subscribers' });
    await readArticle('https://a.test/2');
    await readArticle('https://a.test/2');
    expect(get).toHaveBeenCalledTimes(1);
    get.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ url: 'https://a.test/3', host: 'a.test', blocks: [], ok: true });
    expect(await readArticle('https://a.test/3')).toMatchObject({ ok: false, access: 'unreachable' });
    expect(peekArticle('https://a.test/3')).toBeUndefined();
    expect(await readArticle('https://a.test/3')).toMatchObject({ ok: true });
  });

  it('looks for open versions with what is known of the story, and not again once some were found', async () => {
    const others = [{ title: 'Open', url: 'https://b.test/1', source: 'B', sourceDomain: 'b.test', ready: true }];
    get.mockResolvedValueOnce({ others: [] }).mockResolvedValueOnce({ others });
    const story = { url: 'https://a.test/4', title: 'The night ferry', source: 'Port Post' };
    expect(await findOpenCoverage(story)).toEqual([]);
    expect(await findOpenCoverage(story)).toEqual(others);
    expect(await findOpenCoverage(story)).toEqual(others);
    expect(get).toHaveBeenCalledTimes(2);
    expect(new URLSearchParams(String(get.mock.calls[0][0]).split('?')[1]).toString()).toBe(new URLSearchParams({ url: story.url, want: 'coverage', title: story.title, source: story.source }).toString());
  });

  it('a card asks for a glance only, keeps the page when it was read, and leaves a miss to the person who opens it', async () => {
    get.mockResolvedValueOnce({ url: 'https://a.test/6', host: '', blocks: [], ok: false, access: 'unreachable' }).mockResolvedValue({ url: 'https://a.test/6', host: 'a.test', blocks: [], ok: true });
    await glanceArticle('https://a.test/6');
    expect(get).toHaveBeenLastCalledWith('/api/chat/read-url?url=https%3A%2F%2Fa.test%2F6&want=glance');
    await readArticle('https://a.test/6');
    expect(get).toHaveBeenLastCalledWith('/api/chat/read-url?url=https%3A%2F%2Fa.test%2F6');
    await glanceArticle('https://a.test/7');
    expect(peekArticle('https://a.test/7')).toMatchObject({ ok: true });
    await readArticle('https://a.test/7');
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('what was put in hand asks nobody', async () => {
    keepArticle('https://a.test/5', { url: 'https://a.test/5', host: 'a.test', blocks: [], ok: true });
    keepOpenCoverage('https://a.test/5', []);
    await readArticle('https://a.test/5');
    await findOpenCoverage({ url: 'https://a.test/5' });
    expect(get).not.toHaveBeenCalled();
  });
});
