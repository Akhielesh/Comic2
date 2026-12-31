import { describe, expect, it } from 'vitest';
import { OFFICIAL_LINK_HOSTS, codespaceLink, exchangePageLink, isOfficialLink, mapsSearchLink, newRepoLink, quotePageLink, repoIn } from './officialLinks';

describe('a link the app may put on a card', () => {
  it('is https, on the list, with no name, password or port in it', () => {
    for (const host of OFFICIAL_LINK_HOSTS) expect(isOfficialLink(`https://${host}/a?b=c`), host).toBe(true);
    for (const url of [
      'http://github.com/new', 'https://github.com.example.org/new', 'https://notgithub.com', 'https://gist.github.com/x', 'https://github.com:8443/new',
      'https://me:pw@github.com/new', 'https://github.com@example.org/', 'javascript:alert(1)', '//github.com/new', '', null, 7, `https://github.com/${'a'.repeat(2_000)}`
    ]) expect(isOfficialLink(url), String(url).slice(0, 40)).toBe(false);
  });

  it('every builder makes one', () => {
    for (const link of [codespaceLink({ owner: 'octo-org', repo: 'demo.app' }), newRepoLink({ name: 'a & b' }), quotePageLink('^GSPC'), exchangePageLink('IBM'), mapsSearchLink('tea & cake')]) {
      expect(isOfficialLink(link?.url), link?.url).toBe(true);
      expect(new URL(link!.url).hostname).toBe(link!.host);
    }
  });
});

describe('a codespace', () => {
  it('opens for a repository, on a branch when one was named', () => {
    expect(codespaceLink({ owner: 'octo-org', repo: 'demo-app.git' })?.url).toBe('https://codespaces.new/octo-org/demo-app');
    expect(codespaceLink({ owner: 'octo-org', repo: 'demo-app' }, { branch: 'feature/one', resume: true })?.url).toBe('https://codespaces.new/octo-org/demo-app/tree/feature/one?quickstart=1');
  });

  it('is refused for a name GitHub could not have', () => {
    for (const [owner, repo] of [['-x', 'a'], ['a--b', 'a'], ['a', '..'], ['a/b', 'c'], ['a', 'b?c'], ['a'.repeat(40), 'b'], ['', 'b']]) expect(codespaceLink({ owner, repo }), `${owner}/${repo}`).toBeNull();
    for (const branch of ['../x', 'a..b', '/a', 'a/', 'a b', 'x.lock', '.hidden']) expect(codespaceLink({ owner: 'a', repo: 'b' }, { branch }), branch).toBeNull();
  });
});

describe('the new repository page', () => {
  it('takes a name, one line about it and who sees it, and leaves out what does not fit', () => {
    const q = new URL(newRepoLink({ name: 'Garden notes', description: ' Plants\nand seeds ', visibility: 'private' }).url).searchParams;
    expect(Object.fromEntries(q)).toEqual({ name: 'Garden-notes', description: 'Plants and seeds', visibility: 'private' });
    expect(newRepoLink({ name: 'a/b', visibility: 'secret' }).url).toBe('https://github.com/new');
  });
});

describe('the repository a person wrote', () => {
  it.each([
    ['Open a codespace for octo-org/demo-app', 'octo-org/demo-app'],
    ['https://github.com/octo-org/demo-app.git please', 'octo-org/demo-app'],
    ['my repo is octo-org/demo-app.', 'octo-org/demo-app'],
    ['octo-org/demo-app looks nice', null],
    ['open a codespace for my repo', null],
    ['which github repo and/or project?', null],
    ['github.com/features/codespaces', null],
    ['compare the repos octo-org/one and octo-org/two', null]
  ])('%s', (text, expected) => {
    const ref = repoIn(text);
    expect(ref ? `${ref.owner}/${ref.repo}` : null).toBe(expected);
  });
});

describe('market pages', () => {
  it('take a symbol and nothing else', () => {
    expect(quotePageLink('brk-b')?.url).toBe('https://finance.yahoo.com/quote/BRK-B');
    expect(quotePageLink('GC=F')?.url).toBe('https://finance.yahoo.com/quote/GC%3DF');
    for (const bad of ['', 'A B', '../x', 'A'.repeat(20)]) expect(quotePageLink(bad), bad).toBeNull();
    for (const bad of ['^GSPC', 'GC=F', '7203.T', 'BTC-USD']) expect(exchangePageLink(bad), bad).toBeNull();
  });
});
