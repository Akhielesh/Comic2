// @vitest-environment node
// One app-language source (owner decision 24, LANG-1): every language the app names to a person, on screen, to a screen
// reader, in a message, a label, a file or folder name, goes through shared/appLanguage.ts `languageName` (and
// `ownLanguageName` for the language's own name beside it). That module is the one place a later app-language release
// changes. Reading a language's English name straight off the registry (`languageSpec(x).english`, `l.english`)
// elsewhere would be one more place to find again.
//
// Scans the app's source (tests aside) for `.english` and allows it only where the English name is data, never shown
// as the app's words, each file with its count and reason. A new use fails here: name the language with languageName.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { languageName } from '../../shared/appLanguage';

const ROOT = join(__dirname, '..', '..');
const SOURCE_ROOTS = ['App.tsx', 'index.tsx', 'components', 'contexts', 'hooks', 'services', 'shared', 'server/src'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '.git', 'coverage', 'live']);

/** Files that read `.english` as data, with how many times and why. */
const ALLOWED: Record<string, { n: number; why: string }> = {
  'shared/appLanguage.ts': { n: 1, why: 'the one app-language source itself (languageName)' },
  'components/comicstudio/i18n/LanguagesTab.tsx': { n: 1, why: 'the language search matches what a person types against the English name' },
  'components/comicstudio/studioApi.ts': { n: 1, why: 'the languages API field `english` (data the client parses)' },
  'server/src/routes/comic.ts': { n: 1, why: 'the languages API field `english` (data the route sends)' },
  'server/src/comic/i18n/prompts.ts': { n: 4, why: 'the translator model reads language names in English, whatever the app speaks' },
  'server/src/comic/i18n/translate.ts': { n: 1, why: 'a repair note to the translator model, never shown to a person' },
  'server/src/comic/i18n/index.ts': { n: 2, why: 'matching a language a person typed by its English name' },
  'server/src/comic/replies.ts': { n: 3, why: 'matching a language a reply names, by its English name' },
  'server/src/comic/tools/breakdown.ts': { n: 1, why: 'matching a language the Director named, by its English name' },
  'server/src/comic/tools/languageAsk.ts': { n: 1, why: 'matching a language a person names, by its English name' },
  'components/comicshost/landing/ReadSection.tsx': { n: 1, why: 'a landing comic’s own `english` flag (not a language name)' }
};

const sourceFiles = (path: string): string[] => {
  let st;
  try {
    st = statSync(path);
  } catch {
    return [];
  }
  if (st.isFile()) return /\.(ts|tsx)$/.test(path) && !/\.(test|spec)\.[a-z]+$/.test(path) ? [path] : [];
  return readdirSync(path)
    .filter((name) => !SKIP_DIRS.has(name))
    .flatMap((name) => sourceFiles(join(path, name)));
};

describe('one app-language source (owner decision 24)', () => {
  it('names languages in the app’s language', () => {
    expect(languageName('te')).toBe('Telugu');
    expect(languageName('xx-unknown')).toBe('xx-unknown');
  });

  it('no source file reads a language’s English name straight off the registry, except where it is data', () => {
    const files = SOURCE_ROOTS.flatMap((p) => sourceFiles(join(ROOT, p)));
    expect(files.length).toBeGreaterThan(100);
    const offenders: string[] = [];
    for (const file of files) {
      const rel = relative(ROOT, file).split('\\').join('/');
      const n = (readFileSync(file, 'utf8').match(/\.english\b/g) || []).length;
      if (!n) continue;
      const allowed = ALLOWED[rel]?.n ?? 0;
      if (n > allowed) offenders.push(`${rel}: ${n} use(s) of .english (allowed ${allowed}); name the language with languageName`);
    }
    expect(offenders).toEqual([]);
  });
});
