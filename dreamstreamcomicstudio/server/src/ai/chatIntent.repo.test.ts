// @vitest-environment node
// Which messages are work in a repository: precise enough that an ordinary question about code, or anything else with
// the word "run" or "create" in it, never offers to connect GitHub.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isRepoWork, recentRepoWork, repoIntent, repoNamesIn } from './chatIntent.js';

describe('repoIntent', () => {
  it.each([
    'create a repo',
    'Create a new GitHub repository called habit-tracker for a small React app',
    'can you make me a private repo for this?',
    'Build me a todo app and put it on GitHub',
    'push this to github',
    'Push it to my repo please',
    'commit this',
    'commit the changes and open a pull request',
    'open a pull request',
    'open a PR for that',
    'merge the PR',
    'fix the bug in my repo',
    'what is in my habit-tracker repo?',
    'How do I run my repo locally?',
    'look at my github and tell me what I was working on',
    'connect my GitHub',
    'connect GitHub',
    'file an issue in the repo about the crash',
    'I need a new repository for the school project',
    'add a login page to octo-org/shop and fix the header bug'
  ])('asks for work: %s', (text) => {
    expect(repoIntent(text)).toBe('work');
  });

  it.each([
    'What does https://github.com/facebook/react/blob/main/README.md say?',
    'run the tests',
    'run all the unit tests again',
    'why did the build fail? the tests are failing',
    'fix the failing tests',
    'what does this repo do',
    'create a new branch',
    'review the pull request',
    'do the tests pass?'
  ])('names a repository or its tests: %s', (text) => {
    expect(repoIntent(text)).toBe('mention');
  });

  it.each([
    'explain this python code',
    'run a 5k plan',
    'make me a plan to run a 5k in 8 weeks',
    'run this python script on the attached file',
    'search github for a rust http library',
    'find a library on GitHub for parsing dates',
    'how many github stars does react have?',
    'How do I create a repo on GitHub?',
    'how do i open a pull request?',
    'Explain the repository pattern in C#',
    'write a UserRepository class using the repository pattern',
    'What is a pull request?',
    'how does the repo rate affect mortgages?',
    'add a github link to my website footer',
    'does my build order in this strategy game make sense?',
    'commit this to memory: my dog is called Rex',
    'create an app that tracks my habits',
    'what is the difference between git merge and rebase',
    'should I walk and/or run today',
    'is the input/output of this code right?',
    'my blood test results are back',
    'open an account at a bank',
    'press release (PR) ideas for my bakery',
    'write a python function that adds two numbers',
    'hi',
    ''
  ])('is something else: %s', (text) => {
    expect(repoIntent(text)).toBeNull();
  });

  it('knows a repository the person allowed by its short name', () => {
    expect(repoIntent('add dark mode to habit-tracker')).toBeNull();
    expect(repoIntent('add dark mode to habit-tracker', ['octo/habit-tracker'])).toBe('mention');
    expect(repoIntent('habit-trackers are overrated', ['octo/habit-tracker'])).toBeNull();
  });

  it('tells an owner/name pair from words joined by a slash and from paths', () => {
    expect(repoNamesIn('work in octo-org/shop, and/or src/app.ts, 24/7, "acme/site.js".')).toEqual(['octo-org/shop', 'acme/site.js']);
    expect(repoNamesIn('see dreamstream/fix-login')).toEqual([]);
  });
});

describe('isRepoWork', () => {
  const asked = { role: 'user', content: 'Create a repo called habit-tracker and build it' };
  const carded = { role: 'assistant', content: 'Press the button to create it.' };

  it('a clear request counts for anyone, a mention only with GitHub linked', () => {
    for (const linked of [true, false]) expect(isRepoWork({ text: 'push this to github', linked })).toBe(true);
    expect(isRepoWork({ text: 'run the tests', linked: true })).toBe(true);
    expect(isRepoWork({ text: 'run the tests', linked: false })).toBe(false);
    expect(isRepoWork({ text: 'what does https://github.com/facebook/react do?', linked: false })).toBe(false);
  });

  it('the words a card sends after its button was pressed carry the work on', () => {
    // The wording is the card's (components/chat/artifacts/GithubActionCard.tsx). Change it there and here.
    const card = readFileSync('components/chat/artifacts/GithubActionCard.tsx', 'utf8');
    const filled = [...card.matchAll(/[`']([^`'\n]* Go ahead\.)[`']/g)].map((m) =>
      m[1].replace('${request.branch}', 'dreamstream/ci').replace('${repo}', 'octo/habit-tracker')
    );
    expect(filled.length).toBeGreaterThanOrEqual(4);
    for (const text of [...filled, 'I created habit-tracker on GitHub. Go ahead.']) {
      expect(text).not.toContain('${');
      expect(isRepoWork({ text, linked: true }), text).toBe(true);
    }
  });

  it('a short "go on" carries on with it; a thank you does not', () => {
    const history = [asked, carded];
    for (const text of ['yes', 'ok', 'go ahead', 'continue', 'done', 'connected']) expect(isRepoWork({ text, history, linked: true }), text).toBe(true);
    expect(isRepoWork({ text: 'now add a dark mode', history, linked: true })).toBe(true);
    for (const text of ['thanks', 'bye', 'lol']) expect(isRepoWork({ text, history, linked: true }), text).toBe(false);
  });

  it('without an account an unrelated question after such a request does not bring the card back', () => {
    const history = [asked, carded];
    expect(isRepoWork({ text: 'yes', history, linked: false })).toBe(true);
    expect(isRepoWork({ text: 'what is the weather in Oslo?', history, linked: false })).toBe(false);
  });

  it('reads tool names, cards and the branch an answer reported', () => {
    expect(recentRepoWork([{ role: 'assistant', content: 'Done.', toolEvents: [{ tool: 'repo_write' }] }], true)).toBe(true);
    expect(recentRepoWork([{ role: 'assistant', content: 'Done.', artifacts: [{ type: 'github_run' }] }], true)).toBe(true);
    expect(recentRepoWork([{ role: 'assistant', content: 'The fix is on dreamstream/fix-login, tests pass.' }], true)).toBe(true);
    expect(recentRepoWork([{ role: 'assistant', content: [{ type: 'text', text: 'Draft pull request #12 is open.' }] }], true)).toBe(true);
    expect(recentRepoWork([{ role: 'assistant', content: 'Paris is the capital of France.' }, { role: 'user', content: 'and Spain?' }], true)).toBe(false);
  });

  it('work that is many messages back is over', () => {
    const talk = Array.from({ length: 6 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'Tell me about tides.' }));
    expect(isRepoWork({ text: 'and why twice a day?', history: [asked, carded, ...talk], linked: true })).toBe(false);
  });
});
