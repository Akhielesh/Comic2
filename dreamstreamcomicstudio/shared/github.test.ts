import { describe, expect, it } from 'vitest';
import {
  GITHUB_TOKEN_FORM_URL,
  cleanRepoPath,
  githubLinks,
  isAutomationPath,
  isBranchName,
  isGithubLink,
  newRepoName,
  parseRepoName,
  workBranchFor
} from './github';

describe('repository names', () => {
  it('reads owner/name and every shape of a github.com link', () => {
    for (const text of [
      'octo/hello',
      ' octo/hello ',
      'https://github.com/octo/hello',
      'github.com/octo/hello.git',
      'https://www.github.com/octo/hello/tree/main/src?tab=readme#top',
      'git@github.com:octo/hello.git'
    ]) {
      expect(parseRepoName(text)?.full, text).toBe('octo/hello');
    }
    expect(parseRepoName('mona-cat_octo/hello')?.owner).toBe('mona-cat_octo');
  });

  it('refuses what is not a repository', () => {
    for (const text of ['', 'hello', 'octo/', '/hello', 'octo/..', '-octo/hello', 'octo/he llo', 'https://evil.example/octo/hello', null, 7]) {
      expect(parseRepoName(text), String(text)).toBeNull();
    }
  });

  it('shows the name a new repository will really get', () => {
    expect(newRepoName('My Todo App!')).toBe('My-Todo-App');
    expect(newRepoName('  ..secret..  ')).toBe('secret');
    expect(newRepoName('???')).toBe('');
  });
});

describe('branches', () => {
  it('always lands under dreamstream/', () => {
    expect(workBranchFor('Fix the login')).toBe('dreamstream/fix-the-login');
    expect(workBranchFor('dreamstream/fix-login')).toBe('dreamstream/fix-login');
    expect(workBranchFor('main')).toBe('dreamstream/main');
    expect(workBranchFor('dreamstream/../main')).toBe('dreamstream/main');
    expect(workBranchFor(undefined)).toBe('dreamstream/work');
    expect(isBranchName(workBranchFor('x'.repeat(300)))).toBe(true);
  });

  it('follows git on what a branch may be called', () => {
    for (const ok of ['main', 'release/1.2', 'feature/#12-thing']) expect(isBranchName(ok), ok).toBe(true);
    for (const bad of ['', '-x', '/x', 'x/', 'a..b', 'a//b', 'a/.b', 'x.lock', 'a b', 'a~b', 'a:b', 'x.']) {
      expect(isBranchName(bad), bad).toBe(false);
    }
  });
});

describe('paths', () => {
  it('keeps to the repository', () => {
    expect(cleanRepoPath('./src/app.ts')).toBe('src/app.ts');
    expect(cleanRepoPath('/src/app.ts')).toBe('src/app.ts');
    for (const bad of ['', '..', 'a/../b', 'a//b', '.git/config', 'a/.GIT/hooks', 'a\\b', 'a\nb', './../x']) {
      expect(cleanRepoPath(bad), bad).toBeNull();
    }
  });

  it('knows the files GitHub runs by itself', () => {
    expect(isAutomationPath('.github/workflows/ci.yml')).toBe(true);
    expect(isAutomationPath('.GitHub/Workflows/ci.yml')).toBe(true);
    expect(isAutomationPath('.github/actions/setup/action.yml')).toBe(true);
    expect(isAutomationPath('.github/ISSUE_TEMPLATE.md')).toBe(false);
    expect(isAutomationPath('docs/.github/workflows/ci.yml')).toBe(false);
  });
});

describe('links', () => {
  it('opens GitHub pages only', () => {
    for (const url of Object.values(githubLinks('octo/hello', 'dreamstream/fix #1'))) {
      expect(isGithubLink(url), url).toBe(true);
      expect(url).toContain('dreamstream/fix%20%231');
    }
    for (const bad of ['http://github.com/a/b', 'https://github.com.evil.example/', 'https://a@github.com/x', 'javascript:alert(1)', '', null]) {
      expect(isGithubLink(bad), String(bad)).toBe(false);
    }
  });

  it('fills in GitHub’s token form with what the tools use, and never asks to delete', () => {
    const params = new URL(GITHUB_TOKEN_FORM_URL).searchParams;
    expect(params.get('name')!.length).toBeLessThanOrEqual(40);
    expect(params.get('administration')).toBe('write');
    expect(params.get('contents')).toBe('write');
    expect(GITHUB_TOKEN_FORM_URL).not.toContain('delete');
  });
});
