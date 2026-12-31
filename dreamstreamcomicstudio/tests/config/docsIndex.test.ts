// @vitest-environment node
/**
 * docs/README.md is the way into the documentation: every document about a feature, the design or the infrastructure
 * has a row there, every path a row names exists, and a relative link in a document leads to a file.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const DOCS = fileURLToPath(new URL('../../docs', import.meta.url));
const index = fs.readFileSync(path.join(DOCS, 'README.md'), 'utf8');

const markdown = (dir: string): string[] =>
  fs.readdirSync(path.join(DOCS, dir), { withFileTypes: true }).flatMap((entry) => {
    const at = dir ? `${dir}/${entry.name}` : entry.name;
    return entry.isDirectory() ? markdown(at) : at.endsWith('.md') ? [at] : [];
  });
/** The first cell of every row, without its code marks. */
const named = index
  .split('\n')
  .filter((line) => line.startsWith('| `'))
  .flatMap((line) => [...line.split(' | ')[0].matchAll(/`([^`]+)`/g)].map((m) => m[1]));

describe('docs/README.md', () => {
  it('has a row for every document about a feature, the design and the infrastructure', () => {
    const wanted = ['features', 'design', 'infrastructure'].flatMap(markdown);
    expect(wanted.length).toBeGreaterThan(50);
    expect(wanted.filter((file) => !index.includes(`\`${file}\``) && !index.includes(`(${file})`))).toEqual([]);
  });

  it('names only what is there', () => {
    expect(named.length).toBeGreaterThan(50);
    expect(named.filter((file) => !fs.existsSync(path.join(DOCS, file)))).toEqual([]);
  });
});

describe('links between documents', () => {
  it('lead to a file', () => {
    const dead = markdown('').flatMap((file) => {
      const text = fs.readFileSync(path.join(DOCS, file), 'utf8').replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]*`/g, '');
      return [...text.matchAll(/\]\(([^)\s]+)\)/g)]
        .map((m) => m[1].split('#')[0])
        .filter((to) => to && !/^[a-z][a-z+.-]*:/i.test(to) && !fs.existsSync(path.resolve(DOCS, path.dirname(file), decodeURI(to))))
        .map((to) => `${file} -> ${to}`);
    });
    expect(dead).toEqual([]);
  });
});

describe('docs/features/component-library.md', () => {
  const read = (file: string) => fs.readFileSync(path.join(DOCS, '..', file), 'utf8');
  const cards = read('components/chat/artifacts/ChatArtifacts.tsx');
  const between = (from: string, to: string) => cards.slice(cards.indexOf(from), cards.indexOf(to, cards.indexOf(from)));
  const types = [...between('const ARTIFACT_RENDERERS', '\n};').matchAll(/^ {2}'?([a-z0-9_]+)'?: \(/gm)].map((m) => m[1]);
  const setOf = (name: string) => new Set([...between(`${name} = new Set([`, '])').matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]));
  const rows = read('docs/features/component-library.md').split('\n').filter((line) => /^\| `[a-z0-9_]+` \| .* \| (yes|no) \| (yes|no) \|$/.test(line));

  it('has one row for every card the chat can draw', () => {
    expect(types.length).toBeGreaterThan(80);
    expect(rows.map((row) => row.split('`')[1]).sort()).toEqual([...types].sort());
  });

  it('says which ones have a glance of their own and which take the whole line', () => {
    const glance = setOf('DENSITY_AWARE_TYPES');
    const wide = setOf('WIDE_IN_GALLERY');
    const wrong = rows.filter((row) => {
      const type = row.split('`')[1];
      return !row.endsWith(` | ${glance.has(type) ? 'yes' : 'no'} | ${wide.has(type) ? 'yes' : 'no'} |`);
    });
    expect(wrong.map((row) => row.split('`')[1])).toEqual([]);
  });
});
