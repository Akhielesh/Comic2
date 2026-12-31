// Sample data for the GitHub cards in the Gallery. The account is GitHub's own mascot account and the repository does not
// exist, so no sample points at a person.
import type { GithubActionArtifact, GithubRunArtifact, GithubWorkspaceArtifact } from '../../../apiTypes';

const account = 'octocat';
const repo = 'octocat/habit-tracker';
const sha = '4f9c2ab81d6e07c5a3b9f2d41e6c8a7b5d3f1e20';

export const githubConnectDemo: GithubActionArtifact = { request: { kind: 'connect' } };

export const githubCreateDemo: GithubActionArtifact = {
  connectionId: 'demo-connection',
  account,
  request: { kind: 'create_repo', name: 'habit-tracker', description: 'A small app to keep daily habits, with streaks and reminders.', private: true }
};

export const githubAllowDemo: GithubActionArtifact = { connectionId: 'demo-connection', account, request: { kind: 'allow_repo', repo, private: true } };

export const githubMergeDemo: GithubActionArtifact = {
  connectionId: 'demo-connection',
  account,
  request: { kind: 'merge_pull', repo, number: 12, title: 'Keep a streak when a day is skipped on purpose', headSha: sha, baseBranch: 'main', draft: true, automationPaths: ['.github/workflows/test.yml'] }
};

export const githubIssueDemo: GithubActionArtifact = {
  connectionId: 'demo-connection',
  account,
  request: {
    kind: 'create_issue',
    repo,
    title: 'Reminders arrive an hour late after the clocks change',
    body: 'Steps\n1. Set a reminder for 8:00.\n2. Move the clock over the change to winter time.\n\nWhat happens: the reminder comes at 9:00.\nWhat should happen: it comes at 8:00 local time.\n\nLikely cause: `nextReminder()` adds 24 hours instead of one calendar day.'
  }
};

export const githubAutomationDemo: GithubActionArtifact = {
  connectionId: 'demo-connection',
  account,
  request: {
    kind: 'commit_automation',
    repo,
    branch: 'dreamstream/run-tests-on-push',
    message: 'Run the tests on every push',
    files: [
      {
        path: '.github/workflows/test.yml',
        content:
          'name: Tests\non:\n  push:\n  pull_request:\npermissions:\n  contents: read\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with:\n          node-version: 22\n          cache: npm\n      - run: npm ci\n      - run: npm test\n'
      },
      { path: '.github/workflows/old-tests.yml', content: null }
    ]
  }
};

export const githubWorkspaceDemo: GithubWorkspaceArtifact = {
  account,
  repo,
  private: true,
  branch: 'dreamstream/skip-a-day',
  baseBranch: 'main',
  commit: { sha, message: 'Keep a streak when a day is skipped on purpose' },
  changes: [
    { path: 'src/streaks/skipDay.ts', status: 'added', additions: 48, deletions: 0 },
    { path: 'src/streaks/streaks.ts', status: 'modified', additions: 21, deletions: 9 },
    { path: 'src/components/HabitCard/HabitCard.tsx', status: 'modified', additions: 14, deletions: 3 },
    { path: 'tests/streaks.test.ts', status: 'modified', additions: 62, deletions: 0 },
    { path: 'src/streaks/legacyStreaks.ts', status: 'deleted', additions: 0, deletions: 87 }
  ],
  pull: { number: 12, title: 'Keep a streak when a day is skipped on purpose', draft: true, state: 'open' }
};

export const githubRunDemo: GithubRunArtifact = {
  repo,
  runId: 'demo-run',
  branch: 'dreamstream/skip-a-day',
  commitSha: sha,
  status: 'failed',
  commands: ['npm ci', 'npm test'],
  environment: { languages: { node: '22' }, services: ['postgres'] },
  steps: [
    { name: 'Set up Node 22', status: 'passed' },
    { name: 'npm ci', status: 'passed' },
    { name: 'npm test', status: 'failed' }
  ],
  startedAt: '2026-11-04T10:02:10Z',
  finishedAt: '2026-11-04T10:03:32Z',
  logTail:
    ' ✓ tests/reminders.test.ts (6 tests) 41ms\n ❯ tests/streaks.test.ts (9 tests | 1 failed) 58ms\n   × keeps the streak over a skipped day at the end of a month\n     → expected 30 to be 31\n\n Test Files  1 failed | 1 passed (2)\n      Tests  1 failed | 14 passed (15)\n   Duration  1.92s\n\nError: Process completed with exit code 1.',
  logTruncated: true
};

export const githubRunningDemo: GithubRunArtifact = {
  ...githubRunDemo,
  runId: 'demo-running',
  status: 'running',
  steps: [
    { name: 'Set up Node 22', status: 'passed' },
    { name: 'npm ci', status: 'running' },
    { name: 'npm test', status: 'waiting' }
  ],
  finishedAt: undefined,
  logTail: undefined,
  logTruncated: undefined
};
