// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GithubError } from './contract.js';
import {
  checkedRunPlan,
  ENDED_EARLY,
  isRunId,
  newRunId,
  noteInMessage,
  OUTPUT_ENDS,
  OUTPUT_STARTS,
  runBranchFor,
  RUN_SCRIPT_PATH,
  runFiles,
  runIdOfBranch,
  runMessage,
  runScript,
  runStartedMs,
  runWorkflow
} from './workflowFile.js';

const RUN = 'tddr1c-abc123';
let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'github-run-'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** Runs the generated script with bash, as the workflow does. */
const run = (commands: string[], directory?: string) => {
  mkdirSync(join(folder, '.dreamstream'), { recursive: true });
  writeFileSync(join(folder, RUN_SCRIPT_PATH), runScript(checkedRunPlan({ commands, directory })));
  const done = spawnSync('bash', [RUN_SCRIPT_PATH, join(folder, 'end')], { cwd: folder, encoding: 'utf8', input: '', env: { PATH: process.env.PATH, HOME: folder } });
  return { code: done.status, out: done.stdout + done.stderr };
};

describe('the script of a run', () => {
  it('runs every command in order, shows each one, and passes', () => {
    expect(run(['echo one', 'echo two'])).toEqual({ code: 0, out: '$ echo one\none\n$ echo two\ntwo\n' });
  });

  it('stops at the first command that fails, with its exit code', () => {
    const { code, out } = run(['echo one', '(exit 7)', 'echo never']);
    expect(code).toBe(7);
    expect(out).not.toContain('never');
  });

  it.each([
    ['a failing line inside a command of several lines', 'false\necho never'],
    ['a failing part of a pipe', 'false | cat\necho never'],
    ['a command that turns -e off', 'set +e; false'],
    ['a command that does not exist', 'no-such-command-here']
  ])('stops at %s', (_what, command) => {
    const { code, out } = run([command, 'echo never']);
    expect(code).not.toBe(0);
    expect(out.replace(/^[$>].*$/gm, '')).not.toContain('never');
  });

  it('carries the folder and exported variables from one command to the next', () => {
    expect(run(['mkdir -p sub', 'cd sub', 'export WHO=world', 'echo "hi $WHO from $(basename "$PWD")"']).out).toContain('hi world from sub');
  });

  it('starts in the folder it was given, whatever its name', () => {
    mkdirSync(join(folder, "it's a $(folder)"), { recursive: true });
    expect(run(['basename "$PWD"'], "it's a $(folder)").out).toContain("\nit's a $(folder)\n");
  });

  it('takes quotes, several lines, a here-document and shell signs as they are written', () => {
    const { code, out } = run([
      `echo 'single' "double" \\$HOME`,
      `printf '%s\\n' "it's"`,
      'cat <<EOF\nline $((1 + 1))\n\'quoted\'\nEOF',
      'echo "100% done %s"'
    ]);
    expect(code).toBe(0);
    expect(out).toContain('\nsingle double $HOME\n');
    expect(out).toContain("\nit's\n");
    expect(out).toContain("\nline 2\n'quoted'\n");
    expect(out).toContain('\n100% done %s\n');
    expect(out).toContain('$ cat <<EOF\n> line');
  });

  it('does not let an open quote in one command swallow the next', () => {
    const { code, out } = run(['echo "open', 'echo second"']);
    expect(code).not.toBe(0);
    expect(out).not.toContain('\nsecond');
  });
});

describe('the step that runs the script', () => {
  /** The step out of the workflow file itself, run the way GitHub runs `shell: bash`. */
  const step = (commands: string[]) => {
    const text = runWorkflow(RUN, checkedRunPlan({ commands }));
    writeFileSync(join(folder, 'step.sh'), text.slice(text.indexOf('run: |\n') + 7).replace(/^ {10}/gm, ''));
    mkdirSync(join(folder, '.dreamstream'), { recursive: true });
    mkdirSync(join(folder, 'temp'), { recursive: true });
    writeFileSync(join(folder, RUN_SCRIPT_PATH), runScript(checkedRunPlan({ commands })));
    const done = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', 'step.sh'], {
      cwd: folder,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: folder, RUNNER_TEMP: join(folder, 'temp') }
    });
    return { code: done.status, out: done.stdout };
  };

  it('marks where the output starts and ends, and ends with the script’s exit code', () => {
    const { code, out } = step(['printf no-newline', 'exit 3']);
    expect(code).toBe(3);
    expect(out.startsWith(`${OUTPUT_STARTS}\n`)).toBe(true);
    expect(out.endsWith(`\n${OUTPUT_ENDS}\n`)).toBe(true);
    expect(out).not.toContain(ENDED_EARLY);
  });

  it.each([
    ['exit 0', 'echo lint; exit 0'],
    ['exit 0 inside a check', 'if [ ! -f x ]; then echo skip; exit 0; fi'],
    ['exec', 'exec true'],
    ['a trap that hides a failure', "trap 'exit 0' EXIT; false"],
    ['a trap that hides a failure further on', "trap 'exit 0' EXIT"]
  ])('does not pass when %s ends the shell before the last command', (_what, command) => {
    const { code, out } = step([command, 'echo tests; false', 'echo never']);
    expect(code).toBe(1);
    expect(out).toContain(`${ENDED_EARLY}\n${OUTPUT_ENDS}\n`);
    expect(out).not.toMatch(/^never$/m);
  });

  it.each([
    ['a command that fails', ['false', 'echo never'], 1],
    ['a failing line inside a command', ['echo a\nfalse\necho never'], 1],
    ['exit with an error', ['exit 4', 'echo never'], 4],
    ['exec of something that fails', ['exec false', 'echo never'], 1],
    ['a trap that keeps the failure', ["trap 'echo tidy' EXIT", '(exit 6)', 'echo never'], 6]
  ])('ends with the exit code of %s, and says nothing about an early end', (_what, commands, expected) => {
    const { code, out } = step(commands as string[]);
    expect(code).toBe(expected);
    expect(out).not.toContain(ENDED_EARLY);
    expect(out).not.toMatch(/^never$/m);
  });

  it.each([
    ['exit in a shell of its own', ['(exit 0)', "bash -c 'exit 0'", 'echo last']],
    ['a failure the command itself allows', ['false || true', 'set +e\nfalse\ntrue', 'echo last']],
    ['a trap that only tidies up', ["trap 'echo tidy' EXIT", 'echo last']],
    ['another folder, other arguments and stricter settings', ['mkdir -p sub && cd sub', 'set -- a b', 'set -uC', 'echo last']],
    ['output sent elsewhere by exec', ['exec 3>&1', 'echo last >&3']],
    ['a server left running', ['sleep 0.2 & echo started', 'echo last']]
  ])('passes with %s, once every command had its turn', (_what, commands) => {
    const { code, out } = step(commands);
    expect(code).toBe(0);
    expect(out).toMatch(/^last$/m);
    expect(out).not.toContain(ENDED_EARLY);
  });
});

describe('the workflow of a run', () => {
  const plan = checkedRunPlan({
    commands: ['echo "${{ secrets.GITHUB_TOKEN }}"', "echo '\n      - uses: evil/action@v1'"],
    environment: { languages: { python: '3.12', node: '22' }, services: ['redis', 'postgres'] },
    directory: 'apps/web',
    timeoutMinutes: 12
  });
  const text = runWorkflow(RUN, plan);

  it('starts only for its own branch, reads only, and stops by itself', () => {
    expect(text).toContain(`on:\n  push:\n    branches:\n      - '${runBranchFor(RUN)}'\n`);
    expect(text).toContain('permissions:\n  contents: read\n');
    expect(text).toContain('timeout-minutes: 12\n');
    expect(text).toContain('persist-credentials: false');
    expect(text).not.toContain('write');
  });

  it('uses every action by its full commit', () => {
    const uses = [...text.matchAll(/uses: (.*)/g)].map((m) => m[1]);
    expect(uses).toHaveLength(3);
    for (const action of uses) expect(action).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40} # v[\d.]+$/);
  });

  it('holds no word of the commands or the folder, which live in the script', () => {
    expect(text).not.toContain('${{');
    expect(text).not.toContain('evil');
    expect(text).not.toContain('apps/web');
    const files = Object.fromEntries(runFiles(RUN, plan).map((f) => [f.path, f.content]));
    expect(files[RUN_SCRIPT_PATH]).toContain("cd -- './apps/web'");
    expect(files[RUN_SCRIPT_PATH]).toContain('evil/action');
  });

  it('starts the services with an address for the code to use', () => {
    expect(text).toContain('image: postgres:17');
    expect(text).toContain('image: redis:7');
    expect(text).toContain('DATABASE_URL: postgresql://');
    expect(text).toContain('REDIS_URL: redis://localhost:6379');
    const two = runWorkflow(RUN, checkedRunPlan({ commands: ['true'], environment: { services: ['mysql', 'postgres'] } }));
    expect(two.match(/DATABASE_URL: /g)).toHaveLength(1);
    expect(two).toContain('DATABASE_URL: postgresql://');
    expect(two).toContain('MYSQL_URL: mysql://');
  });

  it('refuses to write a version or an id that is not one', () => {
    expect(() => runWorkflow("x'\n", plan)).toThrow(GithubError);
    expect(() => runWorkflow(RUN, { ...plan, environment: { languages: { node: "22'\n" } } })).toThrow(GithubError);
  });
});

describe('what a run may ask for', () => {
  it.each([
    [{ commands: [] }],
    [{ commands: ['  '] }],
    [{ commands: 'npm test' }],
    [{ commands: Array(21).fill('true') }],
    [{ commands: ['x'.repeat(4_001)] }],
    [{ commands: ['echo \u0007'] }],
    [{ commands: ['true'], environment: { languages: { rust: '1' } } }],
    [{ commands: ['true'], environment: { languages: { node: 'lts/*' } } }],
    [{ commands: ['true'], environment: { services: ['mongodb'] } }],
    [{ commands: ['true'], directory: '../up' }]
  ])('refuses %j', (input) => {
    expect(() => checkedRunPlan(input)).toThrow(GithubError);
  });

  it('keeps the time between 1 and 20 minutes, 10 when nothing is said', () => {
    const minutes = (timeoutMinutes?: unknown) => checkedRunPlan({ commands: ['true'], timeoutMinutes }).timeoutMinutes;
    expect([minutes(), minutes(0), minutes(500), minutes('x'), minutes(5)]).toEqual([10, 1, 20, 10, 5]);
  });

  it('takes "." as the whole repository', () => {
    for (const directory of ['.', './', '/', '']) expect(checkedRunPlan({ commands: ['true'], directory }).directory).toBeUndefined();
    expect(checkedRunPlan({ commands: ['true'], directory: './apps/web/' }).directory).toBe('apps/web');
  });
});

describe('ids and the note in the commit message', () => {
  it('tells from an id when the run was started, and owns only branches of exactly that form', () => {
    const now = Date.parse('2026-12-30T10:00:00Z');
    const id = newRunId(now);
    expect(isRunId(id)).toBe(true);
    expect(runStartedMs(id)).toBe(now);
    expect(runIdOfBranch(runBranchFor(id))).toBe(id);
    for (const branch of ['main', 'dreamstream-run/', 'dreamstream-run/mine', `dreamstream-run/${id}/x`, `x/dreamstream-run/${id}`]) {
      expect(runIdOfBranch(branch)).toBeNull();
    }
  });

  it('carries the request in a form GitHub cannot take for an instruction', () => {
    const note = { ...checkedRunPlan({ commands: ['echo "[skip ci]"', 'echo ünï\nx'] }), branch: 'dreamstream/work', sha: 'a'.repeat(40) };
    const message = runMessage(RUN, note);
    expect(message).not.toContain('skip ci');
    expect(noteInMessage(message)).toEqual(note);
  });

  it('ignores a note that is missing, broken, or asks for something a run may not have', () => {
    const with64 = (value: unknown) => `x\n\ndreamstream-run: ${Buffer.from(JSON.stringify(value)).toString('base64')}\n`;
    for (const message of [
      undefined,
      'Just a commit',
      'dreamstream-run: %%%',
      with64(null),
      with64({ commands: ['true'], branch: 'x', sha: 'nope' }),
      with64({ commands: ['true'], branch: 'x\ny', sha: 'a'.repeat(40) }),
      with64({ commands: ['true'], environment: { languages: { node: '1\n' + 'x' } }, branch: 'x', sha: 'a'.repeat(40) })
    ]) {
      expect(noteInMessage(message)).toBeNull();
    }
  });
});
