// What a file is, from its bytes: which reader draws it, how exactly to read it, and what to say when its name says
// something else. The kinds the library keeps are decided by the library's own rule (shared/library/fileKinds.ts); this
// adds what a library does not hold: pictures, sound, film, zips, code, and the old Office formats.
import { isZip, sniffKind, zipKind } from '../../../shared/library/fileKinds.js';
import type { LibraryFileKind } from '../../../shared/library/types.js';

/** The same words as `ReaderKind` in services/reader/types.ts (detect.test.ts holds them together). */
export type DetectedKind = 'pdf' | 'doc' | 'book' | 'sheet' | 'slides' | 'markdown' | 'text' | 'code' | 'json' | 'image' | 'audio' | 'video' | 'zip' | 'other';

export interface Detected {
  kind: DetectedKind;
  /** The finer kind, when it is one the library keeps. */
  format?: LibraryFileKind;
  /** For code: the highlighter's name for the language. */
  language?: string;
  /** The name says one thing and the bytes another: a plain sentence. */
  odd?: string;
  /** The exact type as a file ending, whatever the name says: "ods", "tsv", "doc", "png". What a reader switches on. */
  exact: string;
  mime: string;
  /** For 'other': why it cannot be shown and what to do instead, for the person. */
  say?: string;
  /** What a person calls it: "PDF", "Excel 97 spreadsheet", "Python file". */
  label: string;
}

/** How a package is looked into: an open `Zip` fits. */
export interface PackageLook {
  names: readonly string[];
  has(name: string): boolean;
  text(name: string): string;
}

interface Fact {
  kind: DetectedKind;
  mime: string;
  label: string;
  format?: LibraryFileKind;
}

const office = (part: string): string => `application/vnd.openxmlformats-officedocument.${part}`;
const FACTS: Record<string, Fact> = {
  pdf: { kind: 'pdf', format: 'pdf', mime: 'application/pdf', label: 'PDF' },
  docx: { kind: 'doc', format: 'docx', mime: office('wordprocessingml.document'), label: 'Word document' },
  odt: { kind: 'doc', format: 'odt', mime: 'application/vnd.oasis.opendocument.text', label: 'OpenDocument text' },
  rtf: { kind: 'doc', format: 'rtf', mime: 'application/rtf', label: 'Rich text' },
  html: { kind: 'doc', format: 'html', mime: 'text/html', label: 'Web page' },
  epub: { kind: 'book', format: 'epub', mime: 'application/epub+zip', label: 'EPUB book' },
  xlsx: { kind: 'sheet', format: 'xlsx', mime: office('spreadsheetml.sheet'), label: 'Excel spreadsheet' },
  ods: { kind: 'sheet', mime: 'application/vnd.oasis.opendocument.spreadsheet', label: 'OpenDocument spreadsheet' },
  csv: { kind: 'sheet', format: 'csv', mime: 'text/csv', label: 'Table (CSV)' },
  tsv: { kind: 'sheet', format: 'csv', mime: 'text/tab-separated-values', label: 'Table (TSV)' },
  pptx: { kind: 'slides', format: 'pptx', mime: office('presentationml.presentation'), label: 'PowerPoint slides' },
  md: { kind: 'markdown', format: 'md', mime: 'text/markdown', label: 'Markdown' },
  json: { kind: 'json', format: 'json', mime: 'application/json', label: 'JSON data' },
  txt: { kind: 'text', format: 'txt', mime: 'text/plain', label: 'Text' },
  zip: { kind: 'zip', mime: 'application/zip', label: 'zip file' },
  png: { kind: 'image', mime: 'image/png', label: 'PNG picture' },
  jpg: { kind: 'image', mime: 'image/jpeg', label: 'JPEG picture' },
  gif: { kind: 'image', mime: 'image/gif', label: 'GIF picture' },
  webp: { kind: 'image', mime: 'image/webp', label: 'WebP picture' },
  avif: { kind: 'image', mime: 'image/avif', label: 'AVIF picture' },
  bmp: { kind: 'image', mime: 'image/bmp', label: 'BMP picture' },
  ico: { kind: 'image', mime: 'image/x-icon', label: 'Icon' },
  svg: { kind: 'image', mime: 'image/svg+xml', label: 'SVG picture' },
  heic: { kind: 'image', mime: 'image/heic', label: 'HEIC photo' },
  tiff: { kind: 'image', mime: 'image/tiff', label: 'TIFF picture' },
  jxl: { kind: 'image', mime: 'image/jxl', label: 'JPEG XL picture' },
  mp3: { kind: 'audio', mime: 'audio/mpeg', label: 'MP3 sound' },
  wav: { kind: 'audio', mime: 'audio/wav', label: 'WAV sound' },
  flac: { kind: 'audio', mime: 'audio/flac', label: 'FLAC sound' },
  ogg: { kind: 'audio', mime: 'audio/ogg', label: 'Ogg sound' },
  m4a: { kind: 'audio', mime: 'audio/mp4', label: 'M4A sound' },
  aac: { kind: 'audio', mime: 'audio/aac', label: 'AAC sound' },
  aiff: { kind: 'audio', mime: 'audio/aiff', label: 'AIFF sound' },
  weba: { kind: 'audio', mime: 'audio/webm', label: 'WebM sound' },
  mp4: { kind: 'video', mime: 'video/mp4', label: 'MP4 video' },
  mov: { kind: 'video', mime: 'video/quicktime', label: 'QuickTime video' },
  webm: { kind: 'video', mime: 'video/webm', label: 'WebM video' },
  mkv: { kind: 'video', mime: 'video/x-matroska', label: 'Matroska video' },
  avi: { kind: 'video', mime: 'video/x-msvideo', label: 'AVI video' },
  ogv: { kind: 'video', mime: 'video/ogg', label: 'Ogg video' }
};

/** What nothing here draws, and the honest way on. */
const save = (as: string): string => `Open it in the app that made it, save a copy as ${as}, then open that copy here.`;
const OTHERS: Record<string, { mime: string; label: string; say: string }> = {
  doc: { mime: 'application/msword', label: 'Word 97 document', say: `This is a Word file in the old .doc format, which cannot be shown here. ${save('.docx')}` },
  xls: { mime: 'application/vnd.ms-excel', label: 'Excel 97 spreadsheet', say: `This is an Excel file in the old .xls format, which cannot be shown here. ${save('.xlsx')}` },
  ppt: { mime: 'application/vnd.ms-powerpoint', label: 'PowerPoint 97 slides', say: `This is a PowerPoint file in the old .ppt format, which cannot be shown here. ${save('.pptx')}` },
  msg: { mime: 'application/vnd.ms-outlook', label: 'Outlook message', say: 'This is a saved Outlook message, which cannot be shown here. Open it in Outlook, or save it as a PDF and open that here.' },
  xlsb: { mime: 'application/vnd.ms-excel.sheet.binary.macroenabled.12', label: 'Excel binary spreadsheet', say: `This is an Excel file in the binary .xlsb format, which cannot be shown here. ${save('.xlsx')}` },
  odp: { mime: 'application/vnd.oasis.opendocument.presentation', label: 'OpenDocument slides', say: `These are slides in the OpenDocument format, which cannot be shown here. ${save('.pptx or a PDF')}` },
  odg: { mime: 'application/vnd.oasis.opendocument.graphics', label: 'OpenDocument drawing', say: `This is a drawing in the OpenDocument format, which cannot be shown here. ${save('a PDF')}` },
  pages: { mime: 'application/vnd.apple.pages', label: 'Pages document', say: 'This is a Pages document, which cannot be shown here. In Pages, export it as Word or PDF, then open that here.' },
  numbers: { mime: 'application/vnd.apple.numbers', label: 'Numbers spreadsheet', say: 'This is a Numbers spreadsheet, which cannot be shown here. In Numbers, export it as Excel or PDF, then open that here.' },
  key: { mime: 'application/vnd.apple.keynote', label: 'Keynote slides', say: 'These are Keynote slides, which cannot be shown here. In Keynote, export them as PowerPoint or PDF, then open that here.' },
  mobi: { mime: 'application/x-mobipocket-ebook', label: 'Kindle book', say: 'This is a book in a Kindle format, which cannot be shown here. Look for an EPUB or PDF copy.' },
  djvu: { mime: 'image/vnd.djvu', label: 'DjVu scan', say: 'This is a scan in the DjVu format, which cannot be shown here. Look for a PDF copy.' },
  xps: { mime: 'application/vnd.ms-xpsdocument', label: 'XPS document', say: 'This is an XPS document, which cannot be shown here. Save it as a PDF and open that here.' },
  ps: { mime: 'application/postscript', label: 'PostScript file', say: 'This is a PostScript file, which cannot be shown here. Save it as a PDF and open that here.' },
  psd: { mime: 'image/vnd.adobe.photoshop', label: 'Photoshop picture', say: 'This is a Photoshop picture, which cannot be shown here. Save a copy as PNG or JPEG and open that here.' },
  rar: { mime: 'application/vnd.rar', label: 'RAR archive', say: 'This is a RAR archive, which cannot be opened here. Unpack it on your device, then open the files inside.' },
  '7z': { mime: 'application/x-7z-compressed', label: '7-Zip archive', say: 'This is a 7-Zip archive, which cannot be opened here. Unpack it on your device, then open the files inside.' },
  gz: { mime: 'application/gzip', label: 'Compressed file', say: 'This file is compressed with gzip and cannot be opened here. Unpack it on your device, then open what is inside.' },
  bz2: { mime: 'application/x-bzip2', label: 'Compressed file', say: 'This file is compressed and cannot be opened here. Unpack it on your device, then open what is inside.' },
  xz: { mime: 'application/x-xz', label: 'Compressed file', say: 'This file is compressed and cannot be opened here. Unpack it on your device, then open what is inside.' },
  tar: { mime: 'application/x-tar', label: 'Tar archive', say: 'This is a tar archive, which cannot be opened here. Unpack it on your device, then open the files inside.' },
  exe: { mime: 'application/vnd.microsoft.portable-executable', label: 'Program', say: 'This is a program, not a document. It cannot be opened here.' },
  font: { mime: 'font/sfnt', label: 'Font', say: 'This is a font. Install it on your device to use it.' },
  sqlite: { mime: 'application/vnd.sqlite3', label: 'Database', say: 'This is a database file, which cannot be shown here. Export its tables as CSV and open those here.' },
  parquet: { mime: 'application/vnd.apache.parquet', label: 'Data table (Parquet)', say: 'This is a data table in the Parquet format, which cannot be shown here. Save it as CSV and open that here.' }
};

/** By file ending: the highlighter's language and what a person calls the file. Plain words only; the bytes are asked first. */
const CODE: Record<string, [language: string, label: string]> = {
  js: ['javascript', 'JavaScript'], mjs: ['javascript', 'JavaScript'], cjs: ['javascript', 'JavaScript'], jsx: ['javascript', 'JavaScript (JSX)'],
  ts: ['typescript', 'TypeScript'], mts: ['typescript', 'TypeScript'], cts: ['typescript', 'TypeScript'], tsx: ['typescript', 'TypeScript (TSX)'],
  py: ['python', 'Python'], pyw: ['python', 'Python'], pyi: ['python', 'Python'], ipynb: ['json', 'Jupyter notebook'],
  java: ['java', 'Java'], kt: ['kotlin', 'Kotlin'], kts: ['kotlin', 'Kotlin'], scala: ['scala', 'Scala'], groovy: ['groovy', 'Groovy'], gradle: ['groovy', 'Gradle'],
  c: ['c', 'C'], h: ['c', 'C header'], cpp: ['cpp', 'C++'], cc: ['cpp', 'C++'], cxx: ['cpp', 'C++'], hpp: ['cpp', 'C++ header'], hh: ['cpp', 'C++ header'],
  cs: ['csharp', 'C#'], fs: ['fsharp', 'F#'], vb: ['vbnet', 'Visual Basic'], go: ['go', 'Go'], rs: ['rust', 'Rust'], swift: ['swift', 'Swift'], m: ['objectivec', 'Objective-C'], mm: ['objectivec', 'Objective-C'],
  rb: ['ruby', 'Ruby'], php: ['php', 'PHP'], pl: ['perl', 'Perl'], pm: ['perl', 'Perl'], lua: ['lua', 'Lua'], r: ['r', 'R'], jl: ['julia', 'Julia'], dart: ['dart', 'Dart'],
  ex: ['elixir', 'Elixir'], exs: ['elixir', 'Elixir'], erl: ['erlang', 'Erlang'], hs: ['haskell', 'Haskell'], clj: ['clojure', 'Clojure'], ml: ['ocaml', 'OCaml'], nim: ['nim', 'Nim'], zig: ['zig', 'Zig'],
  sh: ['bash', 'Shell script'], bash: ['bash', 'Shell script'], zsh: ['bash', 'Shell script'], ps1: ['powershell', 'PowerShell'], bat: ['dos', 'Batch file'], cmd: ['dos', 'Batch file'],
  sql: ['sql', 'SQL'], css: ['css', 'CSS'], scss: ['scss', 'SCSS'], sass: ['scss', 'Sass'], less: ['less', 'Less'], vue: ['xml', 'Vue'], svelte: ['xml', 'Svelte'],
  xml: ['xml', 'XML'], xsd: ['xml', 'XML'], xsl: ['xml', 'XML'], xslt: ['xml', 'XML'], plist: ['xml', 'Property list'], rss: ['xml', 'Feed'], atom: ['xml', 'Feed'], gpx: ['xml', 'GPX track'], kml: ['xml', 'KML places'],
  yaml: ['yaml', 'YAML'], yml: ['yaml', 'YAML'], toml: ['ini', 'TOML'], ini: ['ini', 'Settings'], cfg: ['ini', 'Settings'], conf: ['ini', 'Settings'], env: ['ini', 'Settings'], properties: ['properties', 'Settings'],
  graphql: ['graphql', 'GraphQL'], gql: ['graphql', 'GraphQL'], proto: ['protobuf', 'Protocol buffers'], tf: ['ini', 'Terraform'], diff: ['diff', 'Changes'], patch: ['diff', 'Changes'],
  tex: ['latex', 'LaTeX'], bib: ['latex', 'BibTeX'], mk: ['makefile', 'Makefile'], cmake: ['cmake', 'CMake'], dockerfile: ['dockerfile', 'Dockerfile'], jsonl: ['json', 'JSON lines'], ndjson: ['json', 'JSON lines']
};
const CODE_NAMES: Record<string, string> = { dockerfile: 'dockerfile', makefile: 'mk', gnumakefile: 'mk', 'cmakelists.txt': 'cmake', '.bashrc': 'sh', '.zshrc': 'sh', '.gitignore': 'conf', '.env': 'env', gemfile: 'rb', rakefile: 'rb', jenkinsfile: 'groovy' };
/** Plain words under another ending. */
const TEXT_ENDINGS = new Set(['txt', 'text', 'log', 'srt', 'vtt', 'nfo', 'rst', 'adoc', 'org', 'ics', 'vcf', 'eml', 'me']);

/** Endings that mean the same file. */
const SAME: Record<string, string> = {
  jpeg: 'jpg', jpe: 'jpg', jfif: 'jpg', tif: 'tiff', heif: 'heic', hif: 'heic', htm: 'html', xhtml: 'html', markdown: 'md', mdown: 'md', mkd: 'md', tab: 'tsv', oga: 'ogg', opus: 'ogg', aif: 'aiff', m4b: 'm4a', m4v: 'mp4', qt: 'mov', ppsx: 'pptx', ppsm: 'pptx', pptm: 'pptx', potx: 'pptx',
  docm: 'docx', dotx: 'docx', dotm: 'docx', xlsm: 'xlsx', xltx: 'xlsx', xltm: 'xlsx', cbz: 'zip', azw: 'mobi', azw3: 'mobi', prc: 'mobi', ttf: 'font', otf: 'font', woff: 'font', woff2: 'font', dll: 'exe', db: 'sqlite', eps: 'ps', tgz: 'gz', dot: 'doc', xlt: 'xls', pps: 'ppt', pot: 'ppt', oxps: 'xps', ott: 'odt', ots: 'ods', otp: 'odp', djv: 'djvu'
};

/** A table's own entry: a file may be called "x.constructor". */
const own = <T>(table: Record<string, T>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);
/** The usual ending for a name's own: "jpeg" is "jpg", "docm" is "docx". */
const usual = (ending: string): string => own(SAME, ending) ?? ending;

export const endingOf = (name: string): string => /\.([a-z0-9]{1,12})$/i.exec(name.trim())?.[1]?.toLowerCase() ?? '';

/** An ending that says what a file is ("epub", "jpeg", "py"), and not the end of a title ("Vol.2"). */
export const isKnownEnding = (ending: string): boolean => [FACTS, OTHERS, CODE].some((table) => Object.hasOwn(table, usual(ending))) || TEXT_ENDINGS.has(ending);

const ascii = (b: Uint8Array, from: number, to: number): string => {
  let s = '';
  for (let i = from; i < Math.min(to, b.length); i += 1) s += String.fromCharCode(b[i]);
  return s;
};
const starts = (b: Uint8Array, ...bytes: number[]): boolean => bytes.every((v, i) => b[i] === v);

/** Pictures, sound, film and what cannot be shown, by their first bytes: the file ending, or null for something else. */
const binaryKind = (b: Uint8Array): string | null => {
  if (starts(b, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a)) return 'png';
  if (starts(b, 0xff, 0xd8, 0xff)) return 'jpg';
  if (ascii(b, 0, 4) === 'GIF8') return 'gif';
  if (starts(b, 0xff, 0x0a) || (starts(b, 0, 0, 0, 0x0c) && ascii(b, 4, 8) === 'JXL ')) return 'jxl';
  if (ascii(b, 0, 4) === 'RIFF') {
    const what = ascii(b, 8, 12);
    if (what === 'WEBP') return 'webp';
    if (what === 'WAVE') return 'wav';
    if (what === 'AVI ') return 'avi';
  }
  if (ascii(b, 4, 8) === 'ftyp') {
    const brands = ascii(b, 8, Math.min(b.length, 8 + 64));
    if (/^(?:avif|avis)/.test(brands)) return 'avif';
    if (/^(?:heic|heix|hevc|hevx|heim|heis|mif1|msf1)/.test(brands)) return brands.includes('avif') ? 'avif' : 'heic';
    if (/^(?:M4A |M4B |M4P )/.test(brands)) return 'm4a';
    if (brands.startsWith('qt  ')) return 'mov';
    return 'mp4';
  }
  if (starts(b, 0x1a, 0x45, 0xdf, 0xa3)) return ascii(b, 0, 64).includes('webm') ? 'webm' : 'mkv';
  if (ascii(b, 0, 4) === 'OggS') return ascii(b, 0, 64).includes('theora') ? 'ogv' : 'ogg';
  if (ascii(b, 0, 4) === 'fLaC') return 'flac';
  if (ascii(b, 0, 3) === 'ID3') return 'mp3';
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'aac';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0 && (b[2] & 0xf0) !== 0xf0) return 'mp3';
  if (ascii(b, 0, 4) === 'FORM' && ascii(b, 8, 11) === 'AIF') return 'aiff';
  if (starts(b, 0x49, 0x49, 0x2a, 0) || starts(b, 0x4d, 0x4d, 0, 0x2a)) return 'tiff';
  if (ascii(b, 0, 2) === 'BM' && b.length > 26 && b[6] === 0 && b[7] === 0 && b[8] === 0 && b[9] === 0) return 'bmp';
  if (starts(b, 0, 0, 1, 0) && b[4] > 0 && b[5] === 0) return 'ico';
  if (ascii(b, 0, 4) === '8BPS') return 'psd';
  if (ascii(b, 0, 4) === 'Rar!') return 'rar';
  if (starts(b, 0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c)) return '7z';
  if (starts(b, 0x1f, 0x8b)) return 'gz';
  if (ascii(b, 0, 3) === 'BZh') return 'bz2';
  if (starts(b, 0xfd, 0x37, 0x7a, 0x58, 0x5a)) return 'xz';
  if (ascii(b, 257, 262) === 'ustar') return 'tar';
  if (ascii(b, 60, 68) === 'BOOKMOBI') return 'mobi';
  if (ascii(b, 0, 8) === 'AT&TFORM') return 'djvu';
  if (ascii(b, 0, 4) === '%!PS') return 'ps';
  if (ascii(b, 0, 15) === 'SQLite format 3') return 'sqlite';
  if (ascii(b, 0, 4) === 'PAR1') return 'parquet';
  if (starts(b, 0, 1, 0, 0) || ascii(b, 0, 4) === 'OTTO' || ascii(b, 0, 4) === 'wOFF' || ascii(b, 0, 4) === 'wOF2') return 'font';
  if ((ascii(b, 0, 2) === 'MZ' && b.includes(0)) || ascii(b, 1, 4) === 'ELF' || starts(b, 0xcf, 0xfa, 0xed, 0xfe) || starts(b, 0xca, 0xfe, 0xba, 0xbe)) return 'exe';
  return null;
};

export const isOldOffice = (b: Uint8Array): boolean => starts(b, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);

/** What an old Office container holds, from the names in its first folder sector: 'locked' is a newer file under a password. */
const oldOfficeKind = (b: Uint8Array): 'doc' | 'xls' | 'ppt' | 'msg' | 'locked' | null => {
  if (b.length < 512) return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const sector = 2 ** Math.min(16, view.getUint16(30, true));
  const folder = (view.getUint32(48, true) + 1) * sector;
  const names: string[] = [];
  for (let at = folder; at + 128 <= b.length && at < folder + sector; at += 128) {
    const n = view.getUint16(at + 64, true);
    if (n < 2 || n > 64) continue;
    let name = '';
    for (let i = 0; i < n - 2; i += 2) name += String.fromCharCode(view.getUint16(at + i, true));
    names.push(name);
  }
  const has = (...any: string[]): boolean => any.some((n) => names.includes(n));
  if (has('EncryptedPackage', 'EncryptionInfo')) return 'locked';
  if (has('WordDocument')) return 'doc';
  if (has('Workbook', 'Book')) return 'xls';
  if (has('PowerPoint Document')) return 'ppt';
  if (names.some((n) => n.startsWith('__substg1.0') || n.startsWith('__properties_version'))) return 'msg';
  return null;
};

/** A package's exact type: the library's kinds first, then those it does not hold. */
const packageKind = (zip: PackageLook): string => {
  const mimetype = zip.has('mimetype') ? readQuietly(zip, 'mimetype').trim() : null;
  const held = zipKind(new Set(zip.names), mimetype);
  if (held) return held;
  if (mimetype?.startsWith('application/vnd.oasis.opendocument.')) {
    if (mimetype.includes('spreadsheet')) return 'ods';
    if (mimetype.includes('presentation')) return 'odp';
    if (mimetype.includes('graphics')) return 'odg';
    if (mimetype.includes('text')) return 'odt';
  }
  if (zip.has('xl/workbook.bin')) return 'xlsb';
  if (zip.has('FixedDocumentSequence.fdseq')) return 'xps';
  if (zip.has('Index/Document.iwa') || zip.has('Index.zip') || zip.has('index.apxl')) {
    if (zip.names.some((n) => /Index\/(?:Slide|Presentation)/i.test(n)) || zip.has('index.apxl')) return 'key';
    if (zip.names.some((n) => /Index\/(?:CalculationEngine|Tables\/)/i.test(n)) && !zip.names.some((n) => /Index\/Section/i.test(n))) return 'numbers';
    return 'pages';
  }
  // An Office file whose main part has another name says what it is in its list of types.
  if (zip.has('[Content_Types].xml')) {
    const types = readQuietly(zip, '[Content_Types].xml');
    if (/wordprocessingml\.(?:document|template)|ms-word\.(?:document|template)/.test(types)) return 'docx';
    if (/spreadsheetml\.(?:sheet|template)\.main/.test(types)) return 'xlsx';
    if (/presentationml\.(?:presentation|slideshow|template)\.main/.test(types)) return 'pptx';
  }
  return 'zip';
};
const readQuietly = (zip: PackageLook, name: string): string => {
  try {
    return zip.text(name);
  } catch {
    return '';
  }
};

const wordsKind = (sniffed: LibraryFileKind, head: Uint8Array, name: string, ending: string): string => {
  const bare = name.trim().split(/[\\/]/).pop()?.toLowerCase() ?? '';
  const start = ascii(head, 0, 1024);
  if (/<svg[\s>]/i.test(start) && (ending === 'svg' || /^\s*(?:\ufeff|\xef\xbb\xbf)?\s*(?:<\?xml[^>]*>\s*)?(?:<!DOCTYPE\s+svg[^>]*>\s*)?<svg[\s>]/i.test(start.replace(/<!--[\s\S]*?-->/g, '')))) return 'svg';
  const code = own(CODE_NAMES, bare) ?? (own(CODE, ending) ? ending : null);
  // A page somebody wrote is read as a page; one inside a program's file (.php, .vue) is code.
  if (sniffed === 'html') return code && code !== 'xml' ? code : 'html';
  if (code) return code;
  if (sniffed === 'csv') return ending === 'tsv' || ending === 'tab' || (ending !== 'csv' && /\t/.test(start) && !/,/.test(start)) ? 'tsv' : 'csv';
  if (sniffed === 'txt' && !TEXT_ENDINGS.has(ending)) {
    const shebang = /^#!.*\b(bash|sh|zsh|python|node|ruby|perl|php)/.exec(start)?.[1];
    if (shebang) return ({ python: 'py', node: 'js', ruby: 'rb', perl: 'pl', php: 'php' } as Record<string, string>)[shebang] ?? 'sh';
    if (/^\s*<\?xml\s/.test(start)) return 'xml';
  }
  return sniffed;
};

const articled = (label: string): string => (/^(?:Word|Excel|PowerPoint|PDF|EPUB|PNG|JPEG|GIF|WebP|AVIF|BMP|SVG|HEIC|TIFF|MP3|WAV|MP4|JSON|Zip|Web|Markdown|OpenDocument|QuickTime)/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1));
const an = (label: string): string => (/^(?:slides|data)/i.test(label) || /slides$/.test(label) || /\bdata$/.test(label) ? articled(label) : `${/^(?:[aeio]|SVG|MP|M4|HEIC|XML|XPS|RAR)/i.test(label) ? 'an' : 'a'} ${articled(label)}`);

const oddSentence = (ending: string, exact: string, label: string): string | undefined => {
  if (!ending) return undefined;
  const named = usual(ending);
  if (named === exact) return undefined;
  // Only an ending that means one certain kind of file can be wrong about it; words may be called anything.
  const claims = own(FACTS, named) ?? own(OTHERS, named);
  if (!claims) return undefined;
  const wordsAsWords = (e: string): boolean => ['txt', 'md', 'csv', 'tsv', 'json', 'html', 'svg'].includes(e) || Object.hasOwn(CODE, e);
  if (wordsAsWords(named) && wordsAsWords(exact)) return undefined;
  if (named === 'm4a' && exact === 'mp4') return undefined;
  return `Its name ends in .${ending}, but it is ${an(label)}. It is shown as what it is.`;
};

/**
 * What the file is. `head`: its first bytes, 4 KB or all of it (an old Office file is only told apart by more than the
 * first 4 KB, so give the whole file when it is at hand). `zip`: the opened package when the bytes are one; without it
 * a package is only known as 'zip', or by its name.
 */
export const detectFile = (head: Uint8Array, name: string, declared = '', zip?: PackageLook): Detected => {
  const ending = endingOf(name);
  const answer = (exact: string, extra: Partial<Detected> = {}): Detected => {
    const fact = own(FACTS, exact);
    if (fact) {
      const odd = oddSentence(ending, exact, fact.label);
      return { kind: fact.kind, ...(fact.format ? { format: fact.format } : {}), exact, mime: fact.mime, label: fact.label, ...(odd ? { odd } : {}), ...extra };
    }
    const code = own(CODE, exact);
    // JSON Lines is a list of values, one on every line: it opens as data, not as code.
    if (code) return { kind: exact === 'jsonl' || exact === 'ndjson' ? 'json' : 'code', format: 'txt', language: code[0], exact, mime: 'text/plain', label: code[1], ...extra };
    const other = own(OTHERS, exact);
    if (other) return { kind: 'other', exact, mime: other.mime, label: other.label, say: other.say, ...extra };
    return { kind: 'other', exact: ending || 'bin', mime: declared || 'application/octet-stream', label: 'File', say: 'This kind of file cannot be shown here. You can download it and open it in the app it belongs to.', ...extra };
  };

  if (!head.length) return answer(own(FACTS, usual(ending)) ? usual(ending) : 'txt');
  if (isZip(head)) {
    if (zip) return answer(packageKind(zip));
    const named = usual(ending);
    return answer(['docx', 'odt', 'epub', 'xlsx', 'ods', 'pptx', 'xlsb', 'odp', 'pages', 'numbers', 'key'].includes(named) ? named : 'zip');
  }
  if (isOldOffice(head)) {
    const named = usual(ending);
    const kind = oldOfficeKind(head);
    if (kind === 'locked') {
      const what = named === 'xlsx' ? 'Excel file' : named === 'pptx' ? 'PowerPoint file' : named === 'docx' ? 'Word file' : 'Office file';
      return { kind: 'other', exact: 'locked', mime: 'application/x-ole-storage', label: `Locked ${what}`, say: `This ${what} is locked with a password, and locked Office files cannot be opened here. Open it in Office, save a copy without the password, then open that copy here.` };
    }
    return answer(kind ?? (own(OTHERS, named) ? named : 'ole'));
  }
  // Pictures, sound and film first: some start with bytes that could pass for words.
  const binary = binaryKind(head);
  const sniffed = sniffKind(head, name, declared);
  if (sniffed === 'pdf' || sniffed === 'rtf') return answer(sniffed);
  if (binary && !(sniffed && (binary === 'mp3' || binary === 'aac' || binary === 'bmp' || binary === 'exe'))) return answer(binary);
  if (sniffed && sniffed !== 'zip') return answer(wordsKind(sniffed, head, name, ending));
  return answer('');
};

/** What the file picker offers: everything a reader here can show. */
export const READER_ACCEPT = Object.keys(FACTS)
  .concat('jpeg', 'htm', 'markdown', 'tif', 'heif', 'docm', 'xlsm', 'pptm', 'ppsx', 'm4v')
  .concat(Object.keys(CODE))
  .map((e) => `.${e}`)
  .join(',');
