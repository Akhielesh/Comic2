// @vitest-environment node
/**
 * docs/DATA_CONNECTORS.md lists every outside service the server asks for data, with the limits we keep for it. The two
 * tables are compared with server/src/lib/providerUsage.ts and with the addresses in the code, so a new source without
 * its row fails here, and so does a row whose service is no longer asked.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getConfiguredProviderBudget, monthlyBudgetedProviders, providerForUrl } from '../../server/src/lib/providerUsage.js';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8');
const doc = read('docs/DATA_CONNECTORS.md');

const sources = (dir: string): string[] =>
  fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const at = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === '__fixtures__' ? [] : sources(at);
    return /\.ts$/.test(entry.name) && !/\.test\.|testkit/.test(entry.name) ? [at] : [];
  });
/** The code of the server without its comments. */
const code = sources('server/src').map((file) => read(file).replace(/^\s*(?:\/\/|\/?\*).*$/gm, ''));
const all = code.join('\n');

const table = (heading: string): string[][] => {
  const part = doc.split(`### ${heading}\n`)[1]?.split('\n#')[0] ?? '';
  return part
    .split('\n')
    .filter((line) => /^\| `/.test(line))
    .map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()));
};
const hostsIn = (cell: string): string[] => [...cell.matchAll(/`([a-z0-9.-]+\.[a-z]{2,})(\/[^`]*)?`/g)].map((m) => m[1] + (m[2] ?? ''));
const number = (cell: string): number => Number(cell.replace(/,/g, ''));

const budgetNames = (): string[] => {
  const text = read('server/src/lib/providerUsage.ts');
  const block = text.slice(text.indexOf('const DEFAULT_BUDGETS'));
  return [...block.slice(0, block.indexOf('\n};')).matchAll(/^ {2}'?([a-z0-9-]+)'?: \{/gm)].map((m) => m[1]);
};

describe('the outside services in docs/DATA_CONNECTORS.md', () => {
  const metered = table('Services with a limit of their own');
  const others = table('Services under the common limit');

  it('are every one the server keeps a limit for, with its numbers', () => {
    const names = budgetNames();
    expect(names.length).toBeGreaterThan(60);
    expect(metered.map((row) => row[0].replace(/`/g, '')).sort()).toEqual([...names].sort());
    for (const [name, , minute, day, month] of metered) {
      const id = name.replace(/`/g, '');
      const budget = getConfiguredProviderBudget(id);
      expect([number(minute), number(day)], id).toEqual([budget?.perMin, budget?.perDay]);
      expect(month !== '', `${id}: a month`).toBe(monthlyBudgetedProviders().includes(id));
    }
  });

  it('stand with the address the code asks', () => {
    for (const [name, where] of metered) {
      const id = name.replace(/`/g, '');
      for (const host of hostsIn(where)) {
        expect(all.includes(host.split('/')[0]), `${id}: ${host}`).toBe(true);
        expect(providerForUrl(`https://${host}`), host).toBe(id);
      }
      expect(hostsIn(where).length > 0 || id === 'searxng', id).toBe(true);
    }
    for (const [first] of others) {
      const hosts = hostsIn(first);
      expect(hosts.length, first).toBeGreaterThan(0);
      for (const host of hosts) {
        expect(all.includes(host), host).toBe(true);
        expect(getConfiguredProviderBudget(providerForUrl(`https://${host}/`)), host).toBeNull();
      }
    }
  });

  it('are named when a tool asks an address that is written in the code', () => {
    const asked = new Set<string>();
    for (const text of code) {
      for (const m of text.matchAll(/\b(?:fetchJson|fetchText|fetchTextCapped|gzipText)(?:<[^(]*>)?\(\s*[`'"]https:\/\/([a-z0-9.-]+)/g)) asked.add(m[1]);
    }
    expect(asked.size).toBeGreaterThan(20);
    expect([...asked].filter((host) => !doc.includes(`\`${host}`))).toEqual([]);
  });
});
