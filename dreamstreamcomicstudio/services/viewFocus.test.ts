// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { focusShownView, resetViewFocusForTests } from './viewFocus';

let frames: FrameRequestCallback[] = [];
const frame = () => {
  const due = frames;
  frames = [];
  due.forEach((run) => run(0));
};
beforeEach(() => {
  resetViewFocusForTests();
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => void (frames = []));
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

it('a page load keeps the focus where the browser put it; the next page’s heading takes a lost one', () => {
  document.body.innerHTML = '<main><h1>My comics</h1></main>';
  focusShownView('dashboard');
  expect(document.activeElement).toBe(document.body);
  document.body.innerHTML = '<main><h1>Create an image</h1><textarea></textarea></main>';
  focusShownView('images');
  const heading = document.querySelector('h1')!;
  expect(document.activeElement).toBe(heading);
  // For that visit only: it is not a stop on the way through the page.
  document.querySelector('textarea')!.focus();
  expect(heading.hasAttribute('tabindex')).toBe(false);
  expect(heading.style.outline).toBe('');
});

it('waits for a heading that is on its way, and falls back to the page’s main region', () => {
  focusShownView('dashboard');
  document.body.innerHTML = '<main></main>';
  focusShownView('comicstudio');
  frame();
  document.querySelector('main')!.innerHTML = '<h1>Salt Road</h1>';
  frame();
  expect(document.activeElement).toBe(document.querySelector('h1'));

  document.body.innerHTML = '<main></main>';
  focusShownView('chat');
  for (let i = 0; i < 80; i += 1) frame();
  expect(document.activeElement).toBe(document.querySelector('main'));
  expect(frames).toHaveLength(0);
});

it('follows a page whose loading state is replaced by the real one', () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  try {
    focusShownView('dashboard');
    document.body.innerHTML = '<main>Opening…</main>';
    const stop = focusShownView('comicstudio');
    for (let i = 0; i < 70; i += 1) frame();
    expect(document.activeElement).toBe(document.querySelector('main'));
    document.body.innerHTML = '<main><p>Pages</p></main>';
    expect(document.activeElement).toBe(document.body);
    vi.advanceTimersByTime(250);
    expect(document.activeElement).toBe(document.querySelector('main'));
    // Somewhere else by the person's own hand: that is the end of it.
    document.body.insertAdjacentHTML('beforeend', '<button>Read</button>');
    document.querySelector('button')!.focus();
    document.querySelector('main')!.remove();
    vi.advanceTimersByTime(1_000);
    expect(document.activeElement).toBe(document.querySelector('button'));
    stop();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it('starts over when it was stopped before it found a place', () => {
  focusShownView('dashboard');
  document.body.innerHTML = '<main></main>';
  focusShownView('comicstudio')();
  focusShownView('comicstudio');
  document.querySelector('main')!.innerHTML = '<h1>Salt Road</h1>';
  frame();
  expect(document.activeElement).toBe(document.querySelector('h1'));
});

it('never takes the focus from the page itself, from a dialog, or for a screen kept out of sight', () => {
  focusShownView('dashboard');
  document.body.innerHTML = '<main><h1>Chat</h1><input /></main>';
  document.querySelector('input')!.focus();
  focusShownView('chat');
  expect(document.activeElement).toBe(document.querySelector('input'));

  document.body.innerHTML = '<div aria-modal="true"></div><main><h1>Images</h1></main>';
  focusShownView('images');
  expect(document.activeElement).toBe(document.body);

  document.body.innerHTML = '<div hidden><main><h1>Images</h1></main></div><main><h1>Settings</h1></main>';
  focusShownView('settings');
  expect(document.activeElement?.textContent).toBe('Settings');
});

it('a page that is kept but no longer shown does not hold on to the focus', () => {
  document.body.innerHTML = '<div id="kept"><button>Studio menu</button></div><main><h1>Library</h1></main>';
  focusShownView('images');
  document.querySelector('button')!.focus();
  document.querySelector('#kept')!.setAttribute('inert', '');
  focusShownView('gallery');
  expect(document.activeElement).toBe(document.querySelector('h1'));
});
