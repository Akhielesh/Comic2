// What the chat loads with its page for the sake of files, and what waits for the first one. Follows the imports in the
// sources, so it needs no build; the built page is held to the same by tests/config/platformChunks.test.ts.
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const APP = path.resolve(__dirname, '../..');
const at = (from: string, to: string): string | null => {
  const base = path.resolve(path.dirname(from), to);
  return [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')].find((f) => existsSync(f) && statSync(f).isFile()) ?? null;
};
/** Everything a file brings along at once: `import type` and `import()` bring nothing. */
const brings = (start: string): Set<string> => {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const walk = (file: string): void => {
    if (seen.has(file)) return;
    seen.add(file);
    const code = readFileSync(file, 'utf8');
    for (const [, what, from] of code.matchAll(/^\s*(?:import|export)\s+(?!type\b)([^;'"]*?)(?:\s*from\s*)?['"]([^'"]+)['"]/gm)) {
      // import { type A, type B } brings nothing either.
      const named = /^\{([^}]*)\}$/.exec(what.trim())?.[1].split(',').map((n) => n.trim()).filter(Boolean);
      if (named?.length && named.every((n) => n.startsWith('type '))) continue;
      if (!from.startsWith('.')) packages.add(from);
      else {
        const next = at(file, from);
        if (next && /\.tsx?$/.test(next)) walk(next);
      }
    }
  };
  walk(path.join(APP, start));
  return new Set([...[...seen].map((f) => path.relative(APP, f)), ...packages]);
};

describe('what comes with the chat', () => {
  it.each(['components/reader/useReaderPane.tsx', 'components/chat/useReaderDesk.ts', 'components/chat/FileRefChip.tsx'])('%s brings neither the reader nor a format', (start) => {
    const files = [...brings(start)];
    expect(files.filter((f) => /components\/reader\/(ReaderShell|ReaderWindow|ReaderBar|ReaderRail|registry|adapters)/.test(f))).toEqual([]);
    expect(files.filter((f) => /services\/reader\/(source|identify|parsers|jobs|readerClient|pdf)|packages\/platform-read/.test(f))).toEqual([]);
    expect(files.filter((f) => /^(pdfjs-dist|jszip|fflate|saxes|mammoth|lowlight|highlight\.js|@aiden0z)/.test(f))).toEqual([]);
  });

  it('the reader itself brings no format: each comes with the first file of its kind', () => {
    const files = [...brings('components/reader/ReaderWindow.tsx')];
    expect(files).toContain('components/reader/ReaderShell.tsx');
    expect(files.filter((f) => /components\/reader\/adapters\//.test(f))).toEqual([]);
    expect(files.filter((f) => /^(pdfjs-dist|jszip|fflate|saxes|mammoth|lowlight|highlight\.js|@aiden0z)/.test(f))).toEqual([]);
  });
});
