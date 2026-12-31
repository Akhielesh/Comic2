// The files one run adds to its throwaway branch, and the note its commit carries.
//
// Nothing a person or a model wrote goes into the workflow's YAML: GitHub reads ${{ }} there, and a stray quote would
// change what the job may do. Commands and the folder live in the script, versions match a strict pattern, and the
// branch is ours. The commit message carries the request as base64 for the same reason: "[skip ci]" in a command would
// make GitHub skip the run.

import { randomInt } from 'node:crypto';
import {
  cleanRepoPath,
  RUN_BRANCH_PREFIX,
  RUN_LANGUAGES,
  RUN_SERVICES,
  type GithubRunEnvironment,
  type RunLanguage,
  type RunService
} from '../../../../shared/github.js';
import { GithubError } from './contract.js';

export const RUN_WORKFLOW_PATH = '.github/workflows/dreamstream-run.yml';
export const RUN_SCRIPT_PATH = '.dreamstream/run.sh';
/** Lines around the commands' own output, so the log reader can leave GitHub's set-up out. */
export const OUTPUT_STARTS = 'DreamStream: output starts';
export const OUTPUT_ENDS = 'DreamStream: output ends';
/** In the output of a run that is not counted as passed although nothing in it failed. */
export const ENDED_EARLY =
  'DreamStream: a command ended the shell (exit, exec or a trap) before the end of the script, so this does not count as passed. Take that out and run again.';

export const DEFAULT_TIMEOUT_MINUTES = 10;
const MAX_TIMEOUT_MINUTES = 20;
const MAX_COMMANDS = 20;
const MAX_COMMAND_CHARS = 4_000;
const MAX_ALL_COMMAND_CHARS = 16_000;

// --- Run ids ------------------------------------------------------------------------------------------------------

const RUN_ID_RE = /^[0-9a-z]{6,8}-[0-9a-z]{6}$/;
const BASE36 = '0123456789abcdefghijklmnopqrstuvwxyz';

export const newRunId = (nowMs: number): string =>
  `${Math.floor(nowMs / 1000).toString(36)}-${Array.from({ length: 6 }, () => BASE36[randomInt(36)]).join('')}`;

export const isRunId = (value: unknown): value is string => typeof value === 'string' && RUN_ID_RE.test(value);

/** When a run was started, from its id. */
export const runStartedMs = (runId: string): number => parseInt(runId.split('-')[0], 36) * 1000;

export const runBranchFor = (runId: string): string => `${RUN_BRANCH_PREFIX}${runId}`;

/** The run a branch belongs to, or null for any branch that is not exactly one of ours. */
export const runIdOfBranch = (branch: string): string | null => {
  const id = branch.startsWith(RUN_BRANCH_PREFIX) ? branch.slice(RUN_BRANCH_PREFIX.length) : '';
  return isRunId(id) ? id : null;
};

// --- What was asked for -------------------------------------------------------------------------------------------

export interface RunPlan {
  commands: string[];
  environment?: GithubRunEnvironment;
  directory?: string;
  timeoutMinutes: number;
}

const VERSION_RE = /^\d{1,3}(?:\.\d{1,3}){0,2}$/;

const invalid = (message: string): never => {
  throw new GithubError('invalid', message);
};

const checkedEnvironment = (value: unknown): GithubRunEnvironment | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) return invalid('The run’s environment has to name languages and services.');
  const { languages, services } = value as { languages?: unknown; services?: unknown };
  const out: GithubRunEnvironment = {};

  if (languages !== undefined && languages !== null) {
    if (typeof languages !== 'object' || Array.isArray(languages)) return invalid('Languages have to be a name and a version each, such as node 22.');
    const picked: Partial<Record<RunLanguage, string>> = {};
    for (const [name, version] of Object.entries(languages as Record<string, unknown>)) {
      if (version === undefined || version === null) continue;
      if (!(RUN_LANGUAGES as readonly string[]).includes(name)) return invalid(`A run can set up ${RUN_LANGUAGES.join(', ')}, not ${name.slice(0, 40)}.`);
      const text = String(version).trim();
      if (!VERSION_RE.test(text)) return invalid(`The ${name} version has to be a number such as 22 or 3.12.`);
      picked[name as RunLanguage] = text;
    }
    if (Object.keys(picked).length) out.languages = picked;
  }

  if (services !== undefined && services !== null) {
    if (!Array.isArray(services)) return invalid('Services have to be a list.');
    const unknown = services.find((s) => !(RUN_SERVICES as readonly unknown[]).includes(s));
    if (unknown !== undefined) return invalid(`A run can start ${RUN_SERVICES.join(', ')}, not ${String(unknown).slice(0, 40)}.`);
    const picked = RUN_SERVICES.filter((s) => services.includes(s));
    if (picked.length) out.services = picked;
  }

  return out.languages || out.services ? out : undefined;
};

const checkedCommands = (value: unknown): string[] => {
  const list = (Array.isArray(value) ? value : [])
    .filter((c): c is string => typeof c === 'string')
    .map((c) => c.replace(/\r\n?/g, '\n').trim())
    .filter(Boolean);
  if (!list.length) return invalid('A run needs at least one command.');
  if (list.length > MAX_COMMANDS) return invalid(`A run takes at most ${MAX_COMMANDS} commands. Put longer work in a script in the repository.`);
  if (list.some((c) => c.length > MAX_COMMAND_CHARS) || list.reduce((n, c) => n + c.length, 0) > MAX_ALL_COMMAND_CHARS) {
    return invalid('These commands are too long. Put longer work in a script in the repository and run that.');
  }
  // eslint-disable-next-line no-control-regex
  if (list.some((c) => /[\u0000-\u0008\u000b-\u001f\u007f]/.test(c))) return invalid('A command holds a control character. Write it as plain text.');
  return list;
};

export const checkedRunPlan = (input: { commands: unknown; environment?: unknown; directory?: unknown; timeoutMinutes?: unknown }): RunPlan => {
  const commands = checkedCommands(input.commands);
  const environment = checkedEnvironment(input.environment);
  let directory: string | undefined;
  if (typeof input.directory === 'string' && !/^\s*(?:\.?\/?)\s*$/.test(input.directory)) {
    directory = cleanRepoPath(input.directory.trim().replace(/\/+$/, '')) ?? invalid('The folder has to be a path inside the repository.');
  }
  const minutes = Math.round(Number(input.timeoutMinutes ?? DEFAULT_TIMEOUT_MINUTES));
  return {
    commands,
    ...(environment ? { environment } : {}),
    ...(directory ? { directory } : {}),
    timeoutMinutes: Number.isFinite(minutes) ? Math.min(MAX_TIMEOUT_MINUTES, Math.max(1, minutes)) : DEFAULT_TIMEOUT_MINUTES
  };
};

// --- The script ---------------------------------------------------------------------------------------------------

const quoted = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`;

/** How a command is shown before it runs: `$ first line`, `> each further line`. */
const shown = (command: string): string =>
  command
    .split('\n')
    .map((line, i) => `${i ? '>' : '$'} ${line}`)
    .join('\n');

/**
 * Each command in its own `eval`, so an open quote in one cannot swallow the next, and all of them in one shell, so
 * `cd` and `export` carry over. `-e` stops inside a command of several lines; the check after it stops when a command
 * turned `-e` off. The last line leaves a file behind: a command can end this shell without an error (`exit`, `exec`,
 * a trap), and only that file says that every command had its turn.
 */
export const runScript = (plan: RunPlan): string =>
  [
    '#!/usr/bin/env bash',
    '# Written by DreamStream for one run: every command in order, in one shell, until one fails.',
    'dreamstream_end=$1; shift',
    'set -eo pipefail',
    '',
    ...(plan.directory ? [`cd -- ${quoted(`./${plan.directory}`)}`, ''] : []),
    ...plan.commands.flatMap((command) => [
      `printf '%s\\n' ${quoted(shown(command))}`,
      `eval ${quoted(command)}`,
      'dreamstream_status=$?; [ "$dreamstream_status" -eq 0 ] || exit "$dreamstream_status"',
      ''
    ]),
    ': > "$dreamstream_end"',
    ''
  ].join('\n');

// --- The workflow -------------------------------------------------------------------------------------------------

const CHECKOUT = 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1';

/** Caches would be kept for a branch that is about to go, out of the person's own allowance, so each stays off. */
const SETUP: Record<RunLanguage, { label: string; uses: string; input: string; more: string[] }> = {
  node: { label: 'Node', uses: 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0', input: 'node-version', more: ['package-manager-cache: false'] },
  python: { label: 'Python', uses: 'actions/setup-python@6d4fd22b20465ccc0f7354476588e8df7c9ca0e0 # v7.1.0', input: 'python-version', more: [] },
  go: { label: 'Go', uses: 'actions/setup-go@d8cbb8045d7f43706b9177cceb36c1f91a6644d5 # v7.1.0', input: 'go-version', more: ['cache: false'] },
  java: { label: 'Java', uses: 'actions/setup-java@d1374f8ac74474200d16ef8ecee22c7ae7a51880 # v6.3.0', input: 'java-version', more: ["distribution: 'temurin'"] }
};

/** The credentials belong to a database that lives inside the runner for these few minutes and is reachable from nowhere else. */
const SERVICE: Record<RunService, { image: string; env: Record<string, string>; port: number; health: string; url: Record<string, string> }> = {
  postgres: {
    image: 'postgres:17',
    env: { POSTGRES_USER: 'postgres', POSTGRES_PASSWORD: 'postgres', POSTGRES_DB: 'app' },
    port: 5432,
    health: 'pg_isready -U postgres',
    url: { DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/app', POSTGRES_URL: 'postgresql://postgres:postgres@localhost:5432/app' }
  },
  redis: { image: 'redis:7', env: {}, port: 6379, health: 'redis-cli ping', url: { REDIS_URL: 'redis://localhost:6379' } },
  mysql: {
    image: 'mysql:8.4',
    env: { MYSQL_ROOT_PASSWORD: 'mysql', MYSQL_DATABASE: 'app' },
    port: 3306,
    health: 'mysqladmin ping -h 127.0.0.1 -uroot -pmysql',
    // 127.0.0.1, not localhost: MySQL clients take localhost to mean a socket file.
    url: { DATABASE_URL: 'mysql://root:mysql@127.0.0.1:3306/app', MYSQL_URL: 'mysql://root:mysql@127.0.0.1:3306/app' }
  }
};

const serviceLines = (services: RunService[]): string[] => {
  if (!services.length) return [];
  // With two databases DATABASE_URL is the first one's; each also has a name of its own.
  const urls = Object.assign({}, ...services.map((s) => SERVICE[s].url).reverse()) as Record<string, string>;
  return [
    '    services:',
    ...services.flatMap((name) => {
      const { image, env, port, health } = SERVICE[name];
      return [
        `      ${name}:`,
        `        image: ${image}`,
        ...(Object.keys(env).length ? ['        env:', ...Object.entries(env).map(([k, v]) => `          ${k}: ${v}`)] : []),
        '        ports:',
        `          - '${port}:${port}'`,
        '        options: >-',
        `          --health-cmd "${health}"`,
        '          --health-interval 5s',
        '          --health-timeout 5s',
        '          --health-retries 20'
      ];
    }),
    '    env:',
    ...Object.entries(urls).map(([k, v]) => `      ${k}: ${v}`)
  ];
};

export const runWorkflow = (runId: string, plan: RunPlan): string => {
  const languages = RUN_LANGUAGES.filter((name) => plan.environment?.languages?.[name]);
  // Checked where they come in, and once more here: these are the only two values that reach the YAML.
  if (!isRunId(runId) || languages.some((name) => !VERSION_RE.test(plan.environment?.languages?.[name] as string))) {
    throw new GithubError('invalid', 'This run cannot be written down safely.');
  }
  return [
    '# Written by DreamStream for one run. The branch goes away once the run has been read.',
    'name: DreamStream run',
    'on:',
    '  push:',
    '    branches:',
    `      - '${runBranchFor(runId)}'`,
    'permissions:',
    '  contents: read',
    'jobs:',
    '  run:',
    '    name: Run',
    '    runs-on: ubuntu-latest',
    `    timeout-minutes: ${Math.trunc(plan.timeoutMinutes)}`,
    ...serviceLines(plan.environment?.services ?? []),
    '    steps:',
    '      - name: Get the code',
    `        uses: ${CHECKOUT}`,
    '        with:',
    '          persist-credentials: false',
    ...languages.flatMap((name) => {
      const { label, uses, input, more } = SETUP[name];
      const version = plan.environment?.languages?.[name] as string;
      return [
        `      - name: Set up ${label} ${version}`,
        `        uses: ${uses}`,
        '        with:',
        `          ${input}: '${version}'`,
        ...more.map((line) => `          ${line}`)
      ];
    }),
    '      - name: Run the commands',
    '        shell: bash',
    '        run: |',
    `          echo '${OUTPUT_STARTS}'`,
    '          code=0',
    '          end="$RUNNER_TEMP/dreamstream-end"',
    `          bash ${RUN_SCRIPT_PATH} "$end" < /dev/null 2>&1 || code=$?`,
    '          echo',
    '          if [ "$code" -eq 0 ] && [ ! -e "$end" ]; then',
    `            echo '${ENDED_EARLY}'`,
    '            code=1',
    '          fi',
    `          echo '${OUTPUT_ENDS}'`,
    '          exit "$code"',
    ''
  ].join('\n');
};

/** Every file a run commit adds. The attributes keep a repository's own line-ending rules away from the script. */
export const runFiles = (runId: string, plan: RunPlan): { path: string; content: string }[] => [
  { path: RUN_WORKFLOW_PATH, content: runWorkflow(runId, plan) },
  { path: RUN_SCRIPT_PATH, content: runScript(plan) },
  { path: '.dreamstream/.gitattributes', content: 'run.sh -text -filter\n' }
];

// --- The commit message -------------------------------------------------------------------------------------------

/** What the card needs to show a run again after its branch is gone. */
export interface RunNote extends RunPlan {
  /** The branch the code came from, and its commit. */
  branch: string;
  sha: string;
}

const NOTE_LABEL = 'dreamstream-run:';

export const runMessage = (runId: string, note: RunNote): string =>
  `DreamStream run ${runId}\n\n${NOTE_LABEL} ${Buffer.from(JSON.stringify(note), 'utf8').toString('base64')}\n`;

/** The note in a run's commit message, checked like any other input: anyone who can push can write one. */
export const noteInMessage = (message: unknown): RunNote | null => {
  const encoded = typeof message === 'string' ? new RegExp(`^${NOTE_LABEL} ([A-Za-z0-9+/=]{1,60000})\\s*$`, 'm').exec(message)?.[1] : undefined;
  if (!encoded) return null;
  try {
    const raw = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')) as Record<string, unknown>;
    const { branch, sha } = raw;
    // The branch is one GitHub has, not one of ours, so it may hold more than isBranchName allows.
    // eslint-disable-next-line no-control-regex
    if (typeof branch !== 'string' || !branch || branch.length > 255 || /[\u0000-\u0020\u007f]/.test(branch)) return null;
    if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha)) return null;
    return { ...checkedRunPlan(raw as unknown as RunPlan), branch, sha };
  } catch {
    return null;
  }
};
