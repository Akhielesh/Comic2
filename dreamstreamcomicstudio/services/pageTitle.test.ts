// The tab names the view (services/pageTitle.ts; WCAG 2.4.2 for in-app navigation). Synthetic names only.
import { afterEach, describe, expect, it } from 'vitest';
import { BRAND } from '../comics-edge/src/brand';
import { __resetTabBadgeForTests, setTabBadge } from './alerts/tabBadge';
import { readFileSync } from 'node:fs';
import { MARK_ICON } from '../shared/brand/icons';
import { COMICS_HOME_TITLE, SUITE_HOME_TITLE, applyViewTitle, nameTab, viewTitle } from './pageTitle';

const comics = { comicsHost: true } as const;
const main = { comicsHost: false } as const;

describe('viewTitle', () => {
  it('names the comics host’s views after Comic Studio, as the edge’s first paint does', () => {
    expect(viewTitle('home', comics)).toBe(COMICS_HOME_TITLE);
    expect(COMICS_HOME_TITLE).toBe(BRAND.title);
    expect(viewTitle('gallery', comics)).toBe('Library · Comic Studio');
    expect(viewTitle('auth', comics)).toBe('Sign in · Comic Studio');
    expect(viewTitle('auth', { ...comics, authMode: 'signup' })).toBe('Create your account · Comic Studio');
    expect(viewTitle('auth', { ...comics, authMode: 'forgot' })).toBe('Reset your password · Comic Studio');
    expect(viewTitle('dashboard', comics)).toBe('My comics · Comic Studio');
    expect(viewTitle('images', comics)).toBe('Images · Comic Studio');
  });

  it('My comics showing its New comic form names the form, as the frame’s header does', () => {
    expect(viewTitle('dashboard', { ...comics, newComic: true })).toBe('New comic · Comic Studio');
    expect(viewTitle('dashboard', { ...main, newComic: true })).toBe('New comic · DreamStream');
    expect(viewTitle('dashboard', { ...comics, newComic: false })).toBe('My comics · Comic Studio');
    // Only My comics has the form.
    expect(viewTitle('images', { ...comics, newComic: true })).toBe('Images · Comic Studio');
  });

  it('the main site’s product views say DreamStream, and its front page keeps index.html’s title', () => {
    expect(viewTitle('home', main)).toBe(SUITE_HOME_TITLE);
    expect(viewTitle('gallery', main)).toBe('Library · DreamStream');
    expect(viewTitle('auth', main)).toBe('Sign in · DreamStream');
    expect(viewTitle('dashboard', main)).toBe('My comics · DreamStream');
  });

  it('account, legal and suite views are DreamStream’s on every host', () => {
    for (const ctx of [comics, main]) {
      expect(viewTitle('privacy', ctx)).toBe('Privacy · DreamStream');
      expect(viewTitle('terms', ctx)).toBe('Terms · DreamStream');
      expect(viewTitle('settings', ctx)).toBe('Settings · DreamStream');
      expect(viewTitle('chat', ctx)).toBe('Chat Studio · DreamStream');
      expect(viewTitle('learn', ctx)).toBe('Learn · DreamStream');
    }
  });

  it('a classic comic names the editor, Page Studio and the classic reader; whitespace is tidied', () => {
    expect(viewTitle('editor', { ...comics, comicTitle: '  Salt   Road ' })).toBe('Salt Road · Comic Studio');
    expect(viewTitle('pagestudio', { ...main, comicTitle: 'Salt Road' })).toBe('Salt Road · DreamStream');
    expect(viewTitle('editor', { ...comics, comicTitle: '' })).toBe('Classic editor · Comic Studio');
    expect(viewTitle('reader', { ...comics, comicTitle: 'Salt Road' })).toBe('Salt Road · Comic Studio');
    expect(viewTitle('reader', comics)).toBe('Comic · Comic Studio');
    expect(viewTitle('profile', { ...comics, profileName: 'ada_example' })).toBe('ada_example · DreamStream');
    expect(viewTitle('profile', comics)).toBe('Profile · DreamStream');
  });

  it('leaves the tab to the views that name it themselves (an open comic, the share reader, a v4 comic’s reader)', () => {
    expect(viewTitle('comicstudio', comics)).toBeNull();
    expect(viewTitle('publiccomic', comics)).toBeNull();
    expect(viewTitle('reader', { ...comics, comicTitle: 'Salt Road', studioReader: true })).toBeNull();
    expect(viewTitle('no-such-view', comics)).toBeNull();
  });
});

describe('applyViewTitle', () => {
  afterEach(() => {
    __resetTabBadgeForTests();
    document.title = '';
  });

  it('sets the title, and leaves a null one alone', () => {
    document.title = 'Old';
    applyViewTitle('Library · Comic Studio');
    expect(document.title).toBe('Library · Comic Studio');
    applyViewTitle(null);
    expect(document.title).toBe('Library · Comic Studio');
  });

  it('keeps the alert count on the tab: the same title under its prefix is not rewritten, a new one gets it back', async () => {
    document.title = 'My comics · Comic Studio';
    setTabBadge(2);
    expect(document.title).toBe('(2) My comics · Comic Studio');
    applyViewTitle('My comics · Comic Studio');
    expect(document.title).toBe('(2) My comics · Comic Studio');
    applyViewTitle('Library · Comic Studio');
    // The badge's observer puts its prefix back on the new title.
    await new Promise((r) => setTimeout(r, 0));
    expect(document.title).toBe('(2) Library · Comic Studio');
  });
});

describe('the tab’s icon', () => {
  const icons = () => [...document.head.querySelectorAll('link[rel="icon"]')].map((l) => l.getAttribute('href'));
  afterEach(() => document.head.querySelectorAll('link[rel="icon"]').forEach((l) => l.remove()));

  it('is the mark of the studio on screen, on the page’s own two links', () => {
    document.head.insertAdjacentHTML('beforeend', readFileSync('index.html', 'utf8').match(/<link rel="icon"[^>]*>/g)!.join(''));
    expect(icons()).toEqual([MARK_ICON.main.png, MARK_ICON.main.svg]);
    for (const [view, ctx, mark] of [['chat', main, 'chat'], ['chat', comics, 'chat'], ['dashboard', main, 'comic'], ['comicstudio', main, 'comic'], ['settings', comics, 'comic'], ['home', main, 'main'], ['gallery', main, 'main'],
      // A studio the account does not have: the page that says so wears the address's mark (StaticSiteHeader), and so does the tab.
      ['dashboard', { ...main, gated: true }, 'main'], ['chat', { ...main, gated: true }, 'main'], ['chat', { ...comics, gated: true }, 'comic']] as const) {
      nameTab(view, ctx);
      expect(icons(), `${view} ${JSON.stringify(ctx)}`).toEqual([MARK_ICON[mark].png, MARK_ICON[mark].svg]);
    }
  });
});
