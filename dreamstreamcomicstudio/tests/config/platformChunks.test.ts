// The platform renderers stay out of the entry chunk (platform plan §12 W1.7 / W1.8). docx, the vendored PptxGenJS and
// the Markdown → RichDoc converter are loaded only when someone exports (services/platformExport.ts: one `import()`
// each), so a first paint never pays for them. This test reads the REAL production build: for each renderer the app
// calls, its marker strings must be ABSENT from every eagerly loaded chunk (each HTML entry's module script, its
// modulepreloads and everything they import statically) and PRESENT in at least one other chunk, so a marker that
// vanishes (a minifier change, a re-vendored library) fails here instead of passing silently.
//
// Markers (render waveNote 4, corrected; each is a string literal that survives minification and appears in exactly
// one renderer chunk): docx 'w:document'; pptx 'PptxGenJS' (the library's default author) and 'addMedia() is
// disabled' (the vendored P2 guard); markdown 'The rest of this document was too long to include.' (the note names
// no surviving markdown marker: '[DreamStream P0]' and 'remark-gfm' are comments, and remark is already in the app
// through the chat's Markdown, so this sentence from packages/platform-render/src/markdown.ts stands in).
//
// A renderer nothing in the app calls yet is tree-shaken out of the build entirely (W1.9 adds the first docx and
// markdown callers); for it the test only checks that its markers are not eagerly loaded. Whether the app calls a
// renderer is read from the app's own source, not from the build, so a renderer that is called but whose marker is
// missing fails.
//
// How it runs: CI's `verify` job runs `npm run build` before `npm test -- --run` (.github/workflows/ci.yml), so dist/
// is the build of this very commit; there, a missing dist/ fails the test. Locally, run `npm run build` first; without
// a dist/ the test is skipped (a full build is ~1 min and ~2 GB, too heavy for every test run). PLATFORM_CHUNKS_DIST
// points it at another build directory.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

const APP = path.resolve(__dirname, '../..');
const DIST = process.env.PLATFORM_CHUNKS_DIST ? path.resolve(process.env.PLATFORM_CHUNKS_DIST) : path.join(APP, 'dist');
const HTML_ENTRIES = ['index.html', 'live.html'];
const built = existsSync(path.join(DIST, 'index.html'));
const inCi = !!process.env.CI;

interface Renderer {
  name: 'docx' | 'pptx' | 'markdown';
  markers: string[];
  /** A call in app code that loads this renderer (through services/platformExport.ts). */
  callers: RegExp;
}

const RENDERERS: Renderer[] = [
  { name: 'docx', markers: ['w:document'], callers: /\b(?:exportDocx|exportMarkdownDocx|loadDocx|loadPlatformRender)\s*\(/ },
  { name: 'pptx', markers: ['PptxGenJS', 'addMedia() is disabled'], callers: /\b(?:exportPptx|loadPptx|loadPlatformRender)\s*\(/ },
  { name: 'markdown', markers: ['The rest of this document was too long to include.'], callers: /\b(?:exportMarkdownDocx|loadMarkdown|loadPlatformRender)\s*\(/ },
];

/**
 * Pro code the reader and the first paint never load (master plan §2.8: the Pro chunk is lazy, never in the reader's
 * first load). Each marker is a literal that survives minification and that only this code holds; none may be in an
 * eagerly loaded chunk or in the reader's own chunk (ComicReaderView-*). PE-QA (S3) extends this list (effect
 * generators, font tables, the Pro editor); the scan below stays the same. Handmade Books adds the share sheet's
 * by-line card: the sheet loads it only for a handmade book, so the public reader's Share button never carries it.
 */
interface ProOnly {
  name: string;
  markers: string[];
}

const PRO_ONLY: ProOnly[] = [
  // PE-MOTION-ENGINE wave note 8: Penner's bounce constant and the seeded hash's multiplier (0x9e3779b1, as minified),
  // the same markers shared/comic/motion/chunks.test.ts checks on an esbuild bundle.
  { name: 'motion engine', markers: ['7.5625', '2654435761'] },
  // Handmade Books: the by-line card's own words (components/comicstudio/handmade/BylineCard.tsx), in no other module.
  { name: 'handmade by-line card', markers: ['Draw a box over the name'] },
  // The Director's voice (shared/comic/voice.ts: its "I heard" leads, in no other client module). The account's voice
  // preference syncs on every page's first load, which needs only the choice guard (shared/comic/voiceChoice.ts); the
  // kids-talk release found the whole voice module riding along and past the index.html ceiling.
  { name: "the Director's voice", markers: ['Heard you:'] },
];

/**
 * Code every page's first load does without, though the readers and the studio load it (so only the eager chunks are
 * scanned, not the reader's). The translation helpers and the language registry (shared/comic/i18n.ts, languages.ts):
 * the publish text check in shared/comic/safety.ts, which every page loads through services/db.ts, reads a comic's
 * editions through shared/comic/i18nState.ts instead. The fast-lane release (the resume coordinator joining the entry)
 * found the registry riding in through safety.ts. Markers: a translation-check sentence from i18n.ts and the Arabic
 * typography hint from languages.ts, each in no other client module.
 */
const LAZY_ONLY: ProOnly[] = [
  { name: 'translation helpers and the language registry', markers: ['This language has not been added yet.', 'Use the Arabic comma'] },
  // The classic Studio's drawing engine rode along with the library (hooks/useProjectManager.ts), and took the image
  // model catalogue with it once its prices came from there: together about 60 kB gzip on every page's first load.
  { name: 'classic drawing engine', markers: ['STRICT_STYLE_LOCK_UNRESOLVED'] },
  { name: 'image model catalogue', markers: ['The everyday choice: pages up to 4K, and careful edits.'] },
  { name: 'file reader (components/reader)', markers: ['These pages are pictures, so there are no words to mark or find.', 'Save it as EPUB, then open it here.'] },
  // The live app has a form of its own with the same button, so only the front page's sign-in is looked for.
  { name: 'sign-in page', markers: ['Enter a valid email address to resend verification'] },
  // Putting a saved trip away needs shared/trip/basics.ts only; the sums of a board on the screen come with the board.
  { name: 'trip board sums (shared/trip/when.ts)', markers: ['so you need the room from'] },
];

/**
 * The first-load ceiling per HTML entry: the gzip -9 bytes of its module scripts, modulepreloads and their static imports
 * (what every visitor pays before first paint, the public share reader and the comics landing included). S2b grew the
 * site entry from 279,251 B (99b870c4) to 303,837 B (the S2b integration): tailwind-merge and 17 components/ds modules
 * moved onto the critical path (App.tsx's cn and DS primitives, DS-3's eager AuthPage, DS-2's StaticSiteHeader).
 *
 * Lead decision D17b (the S2b release; docs/features/pro-edit.md §8): that growth is ACCEPTED for this release with the
 * ceiling pinned; the cut (AuthPage and the Toast host lazy, a clsx-only `cx` in eager chrome) is a later performance
 * package. Taking production's three releases into S2b then raised the site entry from 303,837 B to 308,786 B (+4,949 B),
 * measured on a production build of the merged tree: about three quarters is the slim-reads release's save guards and
 * card projection in hooks/useProjectManager.ts and services/db.ts, the rest is the comics host's own header
 * (ComicsHeader and its routing, which App draws on sign-in, Privacy, Terms and the Library) and the public-page recipes;
 * the token waitlist form gives some back. All of it already ships on production. The ceiling rises by exactly that
 * measured amount (306,000 + 4,949, rounded up to 310,950), so it still holds the measured number plus the same ~2 KB
 * for zlib and build noise: nothing grows it unseen. live.html is unchanged (314,239 B measured). A cut lowers the
 * ceiling here; a reviewed rise raises it with the lead's decision named beside it.
 *
 * Lead decision D17c (the S2b release): the numbers above were measured on a build machine whose installed packages
 * had drifted from package-lock.json (@supabase/supabase-js 2.95.3 installed, 2.118.0 locked; the client is in the
 * eager set). CI installs from the lockfile and measured the same tree at 323,097 B (index.html) and 328,552 B
 * (live.html): 14,320 B and 14,313 B more, the same amount on both entries. Production's lockfile already pins
 * 2.118.0, so those bytes ship today and are not growth from this release; S2b's own growth is unchanged. The
 * ceilings are therefore re-pinned to the lockfile-exact (CI) measurement plus the same ~2 KB of noise. From here on
 * a ceiling is only ever set from a lockfile-exact build, never from a machine whose packages have drifted.
 *
 * R01 (OV-1, the long-word recipes, Button and Badge label spans, MessageText in the ds barrel), measured on a
 * lockfile-exact production build against the same build of its base (production e974314f, which measures the same as
 * c8d20a2c: 323,097 B and 328,552 B, equal to CI's): index.html 323,579 B (+482 B: the label spans and recipes, and
 * ErrorState's toggle slot, which rides in the eager error boundary), live.html 328,552 B (+0 B); index.html's eager
 * CSS +101 B gzip. Both stay under the D17c ceilings, which are unchanged.
 *
 * R02 (the colour layer, the landing in colour, whole-word studio switches, the Settings phone layout), measured on a
 * lockfile-exact production build of the merged head: index.html 323,727 B (+148 B on R01's 323,579 B),
 * live.html 328,552 B (+0 B). The ceilings are unchanged.
 *
 * The drawing engine left the first load (LAZY_ONLY above): CI measured 328,848 B before the cut, a build of the same
 * tree 32,042 B less after it, so about 296,800 B. The ceiling comes down with it, to 300,000 B; live.html is unchanged.
 *
 * Lead decision (the trip, cards and readers release): production measured 296,271 B on the same machine and packages.
 * The joined tree first measured 342,473 B. The words that tell a health question in five languages, the sums of an
 * evidence board and what sums a chat up went out of the saved chats' module (services/chatTitle.ts,
 * shared/evidence/whole.ts, shared/context/copies.ts), and the feedback panel comes after the page
 * (components/feedback/FeedbackHost.tsx): 303,974 B. What is left (+7,703 B) has to be there from the first moment:
 * saving a chat that two devices changed, what may be kept of a card's lent facts, and clearing one account's things
 * when another signs in. The ceiling was the measured size plus the same ~2 KB of noise.
 *
 * The sign-in page left the first load (the cut D17b planned): a visitor who only looks around no longer pays for it, and
 * its code is fetched once the front page has settled or a pointer reaches "Sign in" (services/viewPrefetch.ts).
 * 306,913 B before, 299,791 B after, on the same tree. The ceiling comes down with it.
 */
const EAGER_GZ_CEILING: Record<string, number> = { 'index.html': 301_800, 'live.html': 330_850 };

/**
 * The first-load STYLESHEET ceiling per HTML entry (CL-6): the gzip -9 bytes of the stylesheets the page
 * links in its <head> (`<link rel="stylesheet" href="/assets/….css">`), which every visitor downloads before first
 * paint. Every colour, motion, pattern and font rule lands there, and until R02 nothing measured it. The colour,
 * motion and component work together stays within +5 kB gzip of eager CSS (and +2 kB of eager JS). Set from a lockfile-exact
 * production build: CL-6 alone measured index.html 45,171 B and live.html 35,491 B (its base, 25d36fc7: 43,604 B and 35,491 B, so +1,567 B and +0 B: the
 * colour tokens in all four blocks, the off block and the new recipe utilities). Re-pinned on the merged R02 head
 * (the colour layer, the landing in colour, whole-word studio switches and the Settings phone layout): index.html
 * 45,399 B and live.html 35,491 B, so +1,795 B and +0 B on the base; the extra 228 B over the colour layer alone
 * are the colour-off block's chart greys and the landing, studio and Settings utility classes. The ceiling is the
 * measured size plus 1 kB for zlib and build noise. A rise beyond the noise is a reviewed change, with its reason
 * named here.
 *
 * Lead decision (the trip, cards and readers release): 53,017 B, +6,779 B on production's 46,238 B. All of it is utility
 * classes of the new cards, the trip board and the readers, a good half of them container queries: a card lays itself
 * out by its own width, in the chat, on a board and full screen. Tailwind writes one sheet for the whole app, and a
 * second one loaded later would win over the first one's breakpoints, so it is not split. Ceiling: measured plus 1 kB.
 */
export const EAGER_CSS_GZ_CEILING: Record<string, number> = { 'index.html': 54_050, 'live.html': 36_515 };

/**
 * What opening a page adds to the first load of index.html: the gzip -9 bytes of its chunk and every static import the
 * first load has not brought. My comics carried New comic's start forms, and Settings the admin console with the whole
 * studio behind it (547 kB and 987 kB). Each ceiling is the measured size plus about 5%. My comics came down again when
 * settling old cards stopped bringing the lettering engine and the version history with it (312 kB to 266 kB).
 */
const PAGE_GZ_CEILING: Record<string, number> = { ProjectDashboard: 280_000, AccountSettings: 156_000, ImageWorkspace: 56_000 };

/** The stylesheets an HTML entry links before first paint. */
export const eagerStylesheets = (html: string): string[] =>
  [...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="\/assets\/([^"]+\.css)"/g)].map((m) => m[1]);
/** Their gzip -9 total. */
export const eagerCssGz = (dist: string, html: string): { files: string[]; gz: number } => {
  const files = eagerStylesheets(readFileSync(path.join(dist, html), 'utf8'));
  return { files, gz: files.reduce((sum, f) => sum + gzipSync(readFileSync(path.join(dist, 'assets', f)), { level: 9 }).length, 0) };
};

/** The reader's own chunk: the comic reader is code-split from the studio (one lazy chunk per entry). */
const READER_CHUNK = /^ComicReaderView-[\w-]+\.js$/;

/** App source that ships to the browser: no tests, no server, no packages (the renderers themselves), no build output. */
const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-qa', 'server', 'packages', 'tests', 'qa', 'scripts', 'docs', 'public', 'api-proxy', 'live-worker', 'email-worker', 'data-egress', 'comics-edge', 'functions', 'deploy', '.git']);
const LOADER = path.join(APP, 'services', 'platformExport.ts');

const appSources = (): string[] => {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) {
        if (!SKIP_DIRS.has(name) && !name.startsWith('.') && name !== '__fixtures__') walk(full);
      } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts') && full !== LOADER) {
        out.push(full);
      }
    }
  };
  walk(APP);
  return out;
};

/** Files (relative to the app) whose code calls this renderer. */
const callersOf = (r: Renderer, sources: string[]): string[] =>
  sources.filter((f) => r.callers.test(readFileSync(f, 'utf8'))).map((f) => path.relative(APP, f));

const STATIC_IMPORT = /\bfrom\s*["']\.\/([\w.-]+\.js)["']|\bimport\s*["']\.\/([\w.-]+\.js)["']/g;

/** These chunks and everything they import statically. */
const withStaticImports = (assets: string, queue: string[]): Set<string> => {
  const seen = new Set<string>();
  while (queue.length) {
    const name = queue.shift()!;
    if (seen.has(name) || !existsSync(path.join(assets, name))) continue;
    seen.add(name);
    const code = readFileSync(path.join(assets, name), 'utf8');
    for (const m of code.matchAll(STATIC_IMPORT)) queue.push(m[1] || m[2]);
  }
  return seen;
};

/** The chunks a page loads before any `import()`: its module scripts and modulepreloads, and their static imports. */
const eagerChunks = (assets: string, entries: string[] = HTML_ENTRIES): Set<string> => {
  const queue: string[] = [];
  for (const html of entries) {
    const file = path.join(DIST, html);
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/<script\b[^>]*\btype="module"[^>]*\bsrc="\/assets\/([^"]+\.js)"/g)) queue.push(m[1]);
    for (const m of text.matchAll(/<link\b[^>]*\brel="modulepreload"[^>]*\bhref="\/assets\/([^"]+\.js)"/g)) queue.push(m[1]);
  }
  return withStaticImports(assets, queue);
};

describe('platform renderers stay out of the entry chunk (real build)', () => {
  it('a build is there to check (CI builds before it tests)', () => {
    if (inCi) expect(built, `no ${path.relative(APP, DIST)}/index.html: run \`npm run build\` before the tests`).toBe(true);
  });

  describe.skipIf(!built)('dist/', () => {
    const assets = path.join(DIST, 'assets');
    const chunks = built ? readdirSync(assets).filter((f) => f.endsWith('.js')) : [];
    const eager = built ? eagerChunks(assets) : new Set<string>();
    const lazy = chunks.filter((c) => !eager.has(c));
    const read = (name: string) => readFileSync(path.join(assets, name), 'utf8');
    const sources = appSources();

    it('finds the entry chunks and their static imports, and lazy chunks besides', () => {
      expect([...eager].some((c) => /^main-/.test(c))).toBe(true);
      expect(eager.size).toBeGreaterThan(1); // the entry imports at least the React vendor chunk
      expect(lazy.length).toBeGreaterThan(0);
    });

    for (const [html, ceiling] of Object.entries(EAGER_GZ_CEILING)) {
      it(`${html}: the first load stays under its gzip ceiling (${ceiling.toLocaleString('en')} B)`, () => {
        const files = [...eagerChunks(assets, [html])];
        expect(files.length, `${html} loads no module script`).toBeGreaterThan(0);
        const gz = files.reduce((sum, f) => sum + gzipSync(readFileSync(path.join(assets, f)), { level: 9 }).length, 0);
        expect(gz, `${html} first load is ${gz} B gz (${files.join(', ')}); lower EAGER_GZ_CEILING after a cut, or raise it with a lead decision`).toBeLessThanOrEqual(ceiling);
      });
    }

    for (const [page, ceiling] of Object.entries(PAGE_GZ_CEILING)) {
      it(`${page}: opening it stays under its gzip ceiling (${ceiling.toLocaleString('en')} B)`, () => {
        const chunk = chunks.filter((c) => c.startsWith(`${page}-`));
        expect(chunk, `one ${page}-* chunk`).toHaveLength(1);
        const first = eagerChunks(assets, ['index.html']);
        const files = [...withStaticImports(assets, chunk)].filter((f) => !first.has(f));
        const gz = files.reduce((sum, f) => sum + gzipSync(readFileSync(path.join(assets, f)), { level: 9 }).length, 0);
        expect(gz, `${page} adds ${gz} B gz in ${files.length} files; import what its first view does not draw with import()`).toBeLessThanOrEqual(ceiling);
      });
    }

    for (const [html, ceiling] of Object.entries(EAGER_CSS_GZ_CEILING)) {
      it(`${html}: the first-load stylesheets stay under their gzip ceiling (${ceiling.toLocaleString('en')} B)`, () => {
        if (!existsSync(path.join(DIST, html))) return;
        const { files, gz } = eagerCssGz(DIST, html);
        expect(files.length, `${html} links no stylesheet`).toBeGreaterThan(0);
        expect(gz, `${html} first-load CSS is ${gz} B gz (${files.join(', ')}); lower EAGER_CSS_GZ_CEILING after a cut, or raise it with a lead decision`).toBeLessThanOrEqual(ceiling);
      });
    }

    it('the comic pitch deck calls the PowerPoint renderer, so its markers must be in the build', () => {
      expect(callersOf(RENDERERS.find((r) => r.name === 'pptx')!, sources)).toContain(path.join('components', 'comicstudio', 'export', 'pitchDeck.ts'));
    });

    for (const pro of PRO_ONLY) {
      it(`${pro.name}: never in an eagerly loaded chunk or in the reader's chunk`, () => {
        const reader = chunks.filter((c) => READER_CHUNK.test(c));
        expect(reader.length, 'no ComicReaderView-* chunk in the build: the reader chunk was renamed or merged').toBeGreaterThan(0);
        const scanned = [...new Set([...eager, ...reader])];
        for (const marker of pro.markers) {
          expect(scanned.filter((c) => read(c).includes(marker)), `"${marker}" (${pro.name}) is in the reader or an eagerly loaded chunk`).toEqual([]);
        }
      });
    }

    for (const l of LAZY_ONLY) {
      it(`${l.name}: never in an eagerly loaded chunk, and in a lazy one`, () => {
        for (const marker of l.markers) {
          expect([...eager].filter((c) => read(c).includes(marker)), `"${marker}" (${l.name}) is in an eagerly loaded chunk`).toEqual([]);
          expect(lazy.filter((c) => read(c).includes(marker)).length, `"${marker}" (${l.name}) is in no lazy chunk: the marker vanished or moved`).toBeGreaterThan(0);
        }
      });
    }

    for (const r of RENDERERS) {
      it(`${r.name}: markers are never eagerly loaded, and are in a lazy chunk whenever the app calls it`, () => {
        const callers = callersOf(r, sources);
        for (const marker of r.markers) {
          const inEager = [...eager].filter((c) => read(c).includes(marker));
          expect(inEager, `"${marker}" (${r.name}) is in an eagerly loaded chunk`).toEqual([]);
          if (callers.length) {
            const inLazy = lazy.filter((c) => read(c).includes(marker));
            expect(inLazy.length, `"${marker}" (${r.name}, called from ${callers.join(', ')}) is in no lazy chunk: the marker vanished or the renderer moved`).toBeGreaterThan(0);
          }
        }
      });
    }
  });
});
