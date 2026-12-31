/**
 * What pdf.js fetches while it draws a PDF: character maps for Asian text, the fonts every PDF may name without
 * carrying them, and the decoders for two old picture formats. Pinned, and served from our own origin only.
 *
 *   source   the installed `pdfjs-dist` package, except the four Liberation Sans files: the package carries version 1,
 *            which the licence gate keeps out of a browser, so version 2 (OFL-1.1) lies in services/reader/pdfFonts;
 *   pin      PDF_ASSETS_PIN below: the package version, how many files and bytes, and one SHA-256 over all of them;
 *   build    `pdfAssets()` in vite.config.ts copies exactly these files to `/pdfjs/<version>/` and stops the build when
 *            anything differs from the pin; `vite dev` and `vite preview` answer the same addresses;
 *   edge     `servePdfAsset` in functions/_middleware.ts is the only thing that answers under `/pdfjs/`: a file of this
 *            list, checked by its first bytes, or a 404. Never the app's page. public/_headers holds no rule for it.
 *
 * Left out on purpose: the script engine (`quickjs-eval.*`), because no script in a file is ever run, and the colour
 * profile tools, which only work when the worker may use the network, and ours may not.
 *
 * The same design as services/pyodideRuntime.ts. No imports: the reader, the Vite config, the Pages Function and the
 * tests all use this file.
 *
 * To update pdf.js: install the new exact version, read its release notes, then run
 * `npx vitest run tests/edge/pdfAssets.test.ts`. It names what differs; copy the new pin once you trust the release.
 */
export const PDF_ASSETS_PIN = {
  package: 'pdfjs-dist',
  version: '6.4.299',
  files: 186,
  bytes: 3_969_290,
  /** Of the lines `<sha256 of the file>  <name>\n`, sorted by name. */
  sha256: 'a3257da78ea13d5fce78ca4dc70be07bb0ec1e8f56cf515fae5bc3f097b40a95'
} as const;

const CMAPS = `
  78-EUC-H 78-EUC-V 78-H 78-RKSJ-H 78-RKSJ-V 78-V 78ms-RKSJ-H 78ms-RKSJ-V 83pv-RKSJ-H 90ms-RKSJ-H 90ms-RKSJ-V
  90msp-RKSJ-H 90msp-RKSJ-V 90pv-RKSJ-H 90pv-RKSJ-V Add-H Add-RKSJ-H Add-RKSJ-V Add-V Adobe-CNS1-0
  Adobe-CNS1-1 Adobe-CNS1-2 Adobe-CNS1-3 Adobe-CNS1-4 Adobe-CNS1-5 Adobe-CNS1-6 Adobe-CNS1-UCS2 Adobe-GB1-0
  Adobe-GB1-1 Adobe-GB1-2 Adobe-GB1-3 Adobe-GB1-4 Adobe-GB1-5 Adobe-GB1-UCS2 Adobe-Japan1-0 Adobe-Japan1-1
  Adobe-Japan1-2 Adobe-Japan1-3 Adobe-Japan1-4 Adobe-Japan1-5 Adobe-Japan1-6 Adobe-Japan1-UCS2 Adobe-Korea1-0
  Adobe-Korea1-1 Adobe-Korea1-2 Adobe-Korea1-UCS2 B5-H B5-V B5pc-H B5pc-V CNS-EUC-H CNS-EUC-V CNS1-H CNS1-V
  CNS2-H CNS2-V ETHK-B5-H ETHK-B5-V ETen-B5-H ETen-B5-V ETenms-B5-H ETenms-B5-V EUC-H EUC-V Ext-H Ext-RKSJ-H
  Ext-RKSJ-V Ext-V GB-EUC-H GB-EUC-V GB-H GB-V GBK-EUC-H GBK-EUC-V GBK2K-H GBK2K-V GBKp-EUC-H GBKp-EUC-V
  GBT-EUC-H GBT-EUC-V GBT-H GBT-V GBTpc-EUC-H GBTpc-EUC-V GBpc-EUC-H GBpc-EUC-V H HKdla-B5-H HKdla-B5-V
  HKdlb-B5-H HKdlb-B5-V HKgccs-B5-H HKgccs-B5-V HKm314-B5-H HKm314-B5-V HKm471-B5-H HKm471-B5-V HKscs-B5-H
  HKscs-B5-V Hankaku Hiragana KSC-EUC-H KSC-EUC-V KSC-H KSC-Johab-H KSC-Johab-V KSC-V KSCms-UHC-H
  KSCms-UHC-HW-H KSCms-UHC-HW-V KSCms-UHC-V KSCpc-EUC-H KSCpc-EUC-V Katakana NWP-H NWP-V RKSJ-H RKSJ-V Roman
  UniCNS-UCS2-H UniCNS-UCS2-V UniCNS-UTF16-H UniCNS-UTF16-V UniCNS-UTF32-H UniCNS-UTF32-V UniCNS-UTF8-H
  UniCNS-UTF8-V UniGB-UCS2-H UniGB-UCS2-V UniGB-UTF16-H UniGB-UTF16-V UniGB-UTF32-H UniGB-UTF32-V UniGB-UTF8-H
  UniGB-UTF8-V UniJIS-UCS2-H UniJIS-UCS2-HW-H UniJIS-UCS2-HW-V UniJIS-UCS2-V UniJIS-UTF16-H UniJIS-UTF16-V
  UniJIS-UTF32-H UniJIS-UTF32-V UniJIS-UTF8-H UniJIS-UTF8-V UniJIS2004-UTF16-H UniJIS2004-UTF16-V
  UniJIS2004-UTF32-H UniJIS2004-UTF32-V UniJIS2004-UTF8-H UniJIS2004-UTF8-V UniJISPro-UCS2-HW-V
  UniJISPro-UCS2-V UniJISPro-UTF8-V UniJISX0213-UTF32-H UniJISX0213-UTF32-V UniJISX02132004-UTF32-H
  UniJISX02132004-UTF32-V UniKS-UCS2-H UniKS-UCS2-V UniKS-UTF16-H UniKS-UTF16-V UniKS-UTF32-H UniKS-UTF32-V
  UniKS-UTF8-H UniKS-UTF8-V V WP-Symbol
`
  .trim()
  .split(/\s+/);
const FOXIT = ['Dingbats', 'Fixed', 'FixedBold', 'FixedBoldItalic', 'FixedItalic', 'Serif', 'SerifBold', 'SerifBoldItalic', 'SerifItalic', 'Symbol'];
const LIBERATION = ['Bold', 'BoldItalic', 'Italic', 'Regular'];

/** Every file, as `<folder>/<file>`, sorted. */
export const PDF_ASSET_NAMES: readonly string[] = [
  ...CMAPS.map((n) => `cmaps/${n}.bcmap`),
  ...FOXIT.map((n) => `standard_fonts/Foxit${n}.pfb`),
  ...LIBERATION.map((n) => `standard_fonts/LiberationSans-${n}.ttf`),
  // The .js twins are for a browser that turns WebAssembly off (iPhone's Lockdown Mode does).
  'wasm/jbig2.wasm',
  'wasm/jbig2_nowasm_fallback.js',
  'wasm/openjpeg.wasm',
  'wasm/openjpeg_nowasm_fallback.js'
].sort();
const KNOWN = new Set(PDF_ASSET_NAMES);

export const PDF_ASSETS_ROOT = '/pdfjs';
/** `/pdfjs/<version>/`. */
export const PDF_ASSETS_BASE = `${PDF_ASSETS_ROOT}/${PDF_ASSETS_PIN.version}/`;

/** Where a file of the list is on disk, from the app's folder. */
export const pdfAssetSource = (name: string): string =>
  name.startsWith('standard_fonts/Liberation') ? `services/reader/pdfFonts/${name.slice('standard_fonts/'.length)}` : `node_modules/${PDF_ASSETS_PIN.package}/${name}`;

/** Is this inside the folder at all, whatever a static server might fold onto it (letter case, escapes, slashes)? */
export function isPdfAssetPath(pathname: string): boolean {
  let p = pathname;
  try {
    p = decodeURIComponent(p);
  } catch {
    /* malformed escapes: judge the raw path */
  }
  p = p.replace(/\\/g, '/').replace(/\/{2,}/g, '/').toLowerCase();
  return p === PDF_ASSETS_ROOT || p.startsWith(`${PDF_ASSETS_ROOT}/`);
}

/** The file this path names, or null. Exact: this version's folder and a name of the list, nothing decoded. */
export function pdfAssetAt(pathname: string): string | null {
  if (!pathname.startsWith(PDF_ASSETS_BASE)) return null;
  const name = pathname.slice(PDF_ASSETS_BASE.length);
  return KNOWN.has(name) ? name : null;
}

interface AssetKind {
  type: string;
  /** Its first bytes, one character each; null stands for any byte. */
  starts: (number | null)[];
}
const bytesOf = (s: string) => [...s].map((c) => c.charCodeAt(0));
const KINDS: Record<string, AssetKind> = {
  bcmap: { type: 'application/octet-stream', starts: [null, 0xe0, ...bytesOf('RCopyright 1990-2009 Adobe')] },
  pfb: { type: 'application/octet-stream', starts: [1, 0, 4, 2, 0, 1] },
  ttf: { type: 'font/ttf', starts: [0, 1, 0, 0, 0] },
  wasm: { type: 'application/wasm', starts: bytesOf('\0asm\x01\0\0\0') },
  js: { type: 'text/javascript; charset=utf-8', starts: bytesOf('/* THIS FILE IS GENERATED') }
};
const kindOf = (name: string): AssetKind => KINDS[name.slice(name.lastIndexOf('.') + 1)];

/** How many leading bytes `looksLikePdfAsset` needs at most. */
export const PDF_ASSET_FIRST_BYTES = 40;

/** The Content-Type a file of the list is served with. */
export const pdfAssetType = (name: string): string => kindOf(name).type;

/**
 * Do these leading bytes belong to the file? `null` while they match so far and more are needed; pass `final` when
 * there are no more. This tells the real file from a page a static host answers a missing file with.
 */
export function looksLikePdfAsset(name: string, head: Uint8Array, final = false): boolean | null {
  const { starts } = kindOf(name);
  const n = Math.min(head.length, starts.length);
  for (let i = 0; i < n; i++) if (starts[i] !== null && head[i] !== starts[i]) return false;
  if (head.length >= starts.length) return true;
  return final ? false : null;
}

/** A year, never asked about again (the address carries the version), and for our own pages only. */
export const PDF_ASSETS_CACHE_CONTROL = 'public, max-age=31536000, immutable';
export const PDF_ASSETS_RESOURCE_POLICY = 'same-origin';

/**
 * The worker that parses the file: a build file (`/assets/pdf.worker.min-<hash>.mjs`) that gets a policy of its own.
 * It may run its own code and the two decoders and nothing else, so nothing a file does to it can reach the network;
 * what it needs is fetched by the page and handed over (services/reader/pdfEngine.ts).
 */
export const PDF_WORKER_FILE = /^\/assets\/pdf\.worker(?:\.min)?-[A-Za-z0-9_-]{8}\.m?js$/;
export const PDF_WORKER_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
