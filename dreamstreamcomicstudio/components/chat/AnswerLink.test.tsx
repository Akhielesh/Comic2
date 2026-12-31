// Links and source numbers in an answer, through the real Markdown renderer: a link shows what its page says, a raw
// address reads as a page, a number opens the source it stands for, and nothing is asked of anyone on hover alone.
import React from 'react';
import { act, cleanup, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatCitation } from '../../apiTypes';

const unfurlLink = vi.hoisted(() => vi.fn());
vi.mock('../../services/chatApi', () => ({ unfurlLink, readArticle: vi.fn() }));
vi.mock('./CodeBlock', () => ({ CodeBlock: ({ code }: { code: string }) => <pre>{code}</pre> }));

import { AnswerLink } from './AnswerLink';
import { ChatMarkdown } from './ChatMarkdown';
import { SourcesProvider } from './sourcesContext';
import { HOVER_PANEL_OPEN_MS } from '../ds/HoverPanel';
import { PREVIEW_DWELL_MS } from './SourcePanel';

const PERURAIL: ChatCitation = {
  url: 'https://www.perurail.com/trains/',
  title: 'Trains to Machu Picchu',
  snippet: 'Trains run all year. The journey from Ollantaytambo takes 1 hour 30 minutes. Book early.',
  readAt: '2026-12-01T10:00:00Z',
  publishedAt: '2025-11-03',
  n: 1
};
const WIKI: ChatCitation = { url: 'https://en.wikipedia.org/wiki/Machu_Picchu', title: 'Machu Picchu', snippet: 'It is a 15th-century Inca citadel.', credit: 'Wikipedia, CC BY-SA 4.0', n: 2 };

const answer = (text: string, citations?: ChatCitation[], preview?: 'auto' | 'ask') =>
  render(<SourcesProvider citations={citations} answer={text} preview={preview}><ChatMarkdown text={text} /></SourcesProvider>);

const wait = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
const hover = async (el: Element) => {
  const event = createEvent.pointerMove(el, { bubbles: true });
  for (const [key, value] of Object.entries({ pointerType: 'mouse', movementX: 3, movementY: 0, buttons: 0 })) Object.defineProperty(event, key, { value });
  fireEvent(el, event);
  await wait(HOVER_PANEL_OPEN_MS);
  return screen.getByRole('dialog');
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(Date.now() + 60_000);
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  unfurlLink.mockReset().mockResolvedValue({ url: '', description: 'All about trains.' });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a link in an answer', () => {
  it.each([['two slashes', '//elsewhere.example/sign-in'], ['a slash and a backslash', '/\\elsewhere.example/sign-in']])(
    'an address that hides its site behind %s says which site it opens',
    async (_what, href) => {
      render(<SourcesProvider answer=""><AnswerLink href={href}>your account</AnswerLink></SourcesProvider>);
      const link = screen.getByRole('link', { name: /^your account ?\(opens in a new tab\)$/ });
      expect(link).toHaveAttribute('href', `${window.location.protocol}//elsewhere.example/sign-in`);
      expect(await hover(link)).toHaveTextContent('elsewhere.example');
    }
  );

  it('two slashes written in the answer itself', async () => {
    answer('See [your account](//elsewhere.example/sign-in) first.');
    expect(await hover(screen.getByRole('link', { name: /^your account/ }))).toHaveTextContent('elsewhere.example');
  });

  it('a page of this site stays a plain link to it', () => {
    answer('Open [Settings](/ai/settings).');
    expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/ai/settings');
  });

  it('shows the words of its page with the part the sentence says marked, and asks nobody', async () => {
    answer('Go early. The train takes [1 hour 30 minutes](https://perurail.com/trains?utm_source=x) from Ollantaytambo. Then a bus.', [PERURAIL]);
    const link = screen.getByRole('link', { name: /^1 hour 30 minutes ?\(opens in a new tab\)$/ });
    expect(link).toHaveAttribute('href', 'https://perurail.com/trains?utm_source=x');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    const panel = await hover(link);
    expect(panel).toHaveAccessibleName('What perurail.com says');
    expect(panel).toHaveTextContent('Trains to Machu Picchu');
    expect(panel.querySelector('mark')).toHaveTextContent('Ollantaytambo takes 1 hour 30 minutes');
    expect(panel).toHaveTextContent(/Published .*2025/);
    expect(panel).toHaveTextContent(/Checked /);
    expect(within(panel).getByRole('button', { name: 'Read here' })).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: /Open site/ })).toHaveAttribute('href', 'https://perurail.com/trains?utm_source=x');
    await wait(5_000);
    expect(unfurlLink).not.toHaveBeenCalled();
  });

  it('a page that is not a source is asked once, only after its panel has been open a moment', async () => {
    answer('See [the museum](https://a.example/museum).', [PERURAIL], 'auto');
    const panel = await hover(screen.getByRole('link', { name: /the museum/ }));
    await wait(PREVIEW_DWELL_MS - 20);
    expect(unfurlLink).not.toHaveBeenCalled();
    await wait(50);
    expect(unfurlLink).toHaveBeenCalledTimes(1);
    expect(unfurlLink).toHaveBeenCalledWith('https://a.example/museum');
    expect(panel).toHaveTextContent('“All about trains.”');
    expect(panel).toHaveTextContent('The page describes itself this way.');
  });

  it('where nothing vouches for the link, its page is asked only on a press', async () => {
    render(<ChatMarkdown text="See [the museum](https://a.example/museum?note=private)." />);
    const panel = await hover(screen.getByRole('link', { name: /the museum/ }));
    await wait(5_000);
    expect(unfurlLink).not.toHaveBeenCalled();
    expect(panel).toHaveTextContent('Nothing from this page has been read yet.');
    fireEvent.click(within(panel).getByRole('button', { name: 'Preview' }));
    await wait(10);
    expect(panel).toHaveTextContent('All about trains.');
  });

  it('a page that says nothing about itself is said plainly', async () => {
    unfurlLink.mockResolvedValue({ url: '', error: 'blocked' });
    answer('See [the museum](https://a.example/museum).', undefined, 'auto');
    const panel = await hover(screen.getByRole('link', { name: /the museum/ }));
    await wait(PREVIEW_DWELL_MS + 10);
    expect(panel).toHaveTextContent('This page gives no preview. Open it to see what it says.');
  });

  it('a raw address reads as the page, never as the address', () => {
    answer(
      'https://www.perurail.com/trains/ and https://a.example/guides/the-sacred-valley-by-bus?utm_source=chat&id=99281 and https://a.example/x/8f3a9c0d1e2f4a5b6c',
      [PERURAIL]
    );
    expect(screen.getAllByRole('link').map((a) => a.firstChild?.textContent)).toEqual(['Trains to Machu Picchu, perurail.com', 'a.example: the sacred valley by bus', 'a.example']);
    expect(document.body.textContent).not.toContain('https://');
  });

  it('mail and unsafe addresses do what they did', () => {
    answer('Write to [us](mailto:hello@a.example) or [not here](javascript:alert(1)).');
    expect(screen.getByRole('link', { name: 'us' })).toHaveAttribute('href', 'mailto:hello@a.example');
    expect(screen.queryByRole('link', { name: 'not here' })).toBeNull();
    expect(document.body).toHaveTextContent('or not here');
  });
});

describe('source numbers in an answer', () => {
  it('a number after a sentence opens the source it stands for', async () => {
    answer('Go early. The train from Ollantaytambo takes 1 hour 30 minutes [1].', [PERURAIL, WIKI]);
    const mark = screen.getByRole('link', { name: 'Source 1: perurail.com (opens in a new tab)' });
    expect(mark).toHaveTextContent(/^1$/);
    expect(mark).toHaveAttribute('href', PERURAIL.url);
    const panel = await hover(mark);
    expect(panel.querySelector('mark')).toHaveTextContent('Ollantaytambo takes 1 hour 30 minutes');
  });

  it('several at once are one mark that lists each source with its words', async () => {
    answer('It is a 15th-century Inca citadel [1][2].', [PERURAIL, WIKI]);
    const mark = screen.getByRole('button', { name: 'Sources 1: perurail.com, 2: Wikipedia' });
    expect(mark).toHaveTextContent('1, 2');
    fireEvent.click(mark, { detail: 1 });
    await wait(0);
    const panel = screen.getByRole('dialog', { name: 'What 2 sources say' });
    expect(within(panel).getAllByRole('listitem')).toHaveLength(2);
    expect(panel).toHaveTextContent('Wikipedia, CC BY-SA 4.0');
    expect(panel.querySelectorAll('mark')).toHaveLength(1);
  });

  it('a number no source answers to stays the text it was; code and the answer’s own list are left alone', () => {
    const { container } = answer('Go early [7]. Use `a[1]`.\n\nSources\n\n[1] Trains, https://perurail.com/trains', [PERURAIL]);
    expect(container).toHaveTextContent('Go early [7]. Use a[1].');
    expect(container).toHaveTextContent('[1] Trains');
    expect(screen.queryByRole('link', { name: /Source 1/ })).toBeNull();
    expect(container.querySelector('code')).toHaveTextContent('a[1]');
  });

  it('an older saved answer is understood from its own list of sources', () => {
    const { n: _n, snippet: _s, ...old } = PERURAIL;
    answer('Go early [2].\n\n**Sources**\n\n- [1] Other https://a.example\n- [2] Trains https://perurail.com/trains', [old]);
    expect(screen.getByRole('link', { name: 'Source 2: perurail.com (opens in a new tab)' })).toHaveAttribute('href', PERURAIL.url);
  });

  it('a footnote goes to its own answer’s note and back', () => {
    render(<><ChatMarkdown text={'First.[^1]\n\n[^1]: Note A.'} /><ChatMarkdown text={'Second.[^1]\n\n[^1]: Note B.'} /></>);
    Element.prototype.scrollIntoView = vi.fn();
    const second = document.querySelectorAll('.message-body')[1];
    fireEvent.click(within(second as HTMLElement).getByRole('link', { name: '1' }));
    expect(document.activeElement).toHaveTextContent('Note B.');
  });
});
