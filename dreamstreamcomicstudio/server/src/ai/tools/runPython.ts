import { MAX_IMAGE_ATTACHMENTS, MAX_INLINE_ATTACHMENT_CHARS } from '../../../../shared/attachmentLimits.js';
import type { MadeFile, MadeFilesArtifact } from '../../../../apiTypes.js';
import type { ChatTool, ToolContext, ToolExecResult } from './types.js';
import { runPython, type RunPythonFile, type RunPythonResult } from '../../services/pyodideRunner.js';

// `run_python` — the model AUTHORS Python; it runs in a sandboxed Pyodide (CPython/WASM)
// runtime that can compute, convert/transform data, and convert/resize/modify images.
// User-attached files are exposed read-only at /input/<name>. Whatever the code writes to
// /output/ reaches the person: pictures on the picture card, every other file on the
// `made_files` card with a Download button. Pyodide is memory-sandboxed — no host
// filesystem or network access.

const MAX_FILES = MAX_IMAGE_ATTACHMENTS;
const MAX_FILE_BYTES = 16 * 1024 * 1024; // 16MB per attachment
const STDOUT_CAP = 6_000; // chars of stdout (or stderr) fed back to the model
const INLINE_TEXT_CAP = 2_000; // small text/data outputs are echoed inline
const INLINE_TOTAL_CAP = 6_000; // ...up to this much for all of them

// A chat keeps its files inline: the whole chat is saved and synced with them, as it is with pictures and attachments,
// and nothing trims them later. So one file has a limit, and all files of a run share the room one message's own
// attachments have.
const MB = 1024 * 1024;
export const MADE_FILE_MAX_BYTES = 4 * MB;
export const MADE_FILES_MAX_CHARS = MAX_INLINE_ATTACHMENT_CHARS;
export const MADE_FILES_MAX_COUNT = 20;
const TOTAL_MB = Math.floor((MADE_FILES_MAX_CHARS * 3) / 4 / MB);

const PAGE_RULE =
  'Pages, games and browser apps are written straight into the answer as one ```html block: the app runs it there, not in Python.';

// It rides on every turn, so each clause is short. What loads is Pyodide's own package list
// (node_modules/pyodide/pyodide-lock.json), read from the import statements in the script.
const DESCRIPTION =
  'Write and run Python: compute, convert or transform data, convert/resize/modify images. numpy, pandas, Pillow, matplotlib and scipy load on import: import them normally at the top (checking for them first says they are missing). No pip, no internet, no Excel writer (write tables as .csv). READ attached files from /input/ (their names are listed for you); print logs to stdout. WRITE every file the person should get to /output/: pictures are shown, any other file (CSV, PDF, ZIP, text; up to 4 MB) gets a Download button, so name it in words and never link to its path. Nothing outside /output is kept, and no file or variable lasts until the next run. ' +
  `${PAGE_RULE} ` +
  "Example: `from PIL import Image; Image.open('/input/photo.jpg').save('/output/photo.png')`.";

/** Pictures every browser can draw: they go to the picture card. Any other image is a file to download. */
const SHOWN_PICTURE = /^image\/(?:png|jpeg|webp|gif|svg\+xml|bmp)$/;
const ECHOED_TEXT = /^(?:text\/(?!html)|application\/(?:json|xml|yaml))/;
const PAGE_NAME = /\.html?$/i;

// Decode a base64 data URI ("data:<mime>;base64,<...>") into bytes. Returns null if
// the input isn't a base64 data URI we can decode.
const decodeDataUri = (dataUri: string): Uint8Array | null => {
  const m = /^data:[^;,]*;base64,(.*)$/s.exec(dataUri);
  if (!m) return null;
  try {
    const buf = Buffer.from(m[1], 'base64');
    return buf.length ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) : null;
  } catch {
    return null;
  }
};

const sizeText = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  return bytes < MB ? `${Math.round(bytes / 1024)} KB` : `${(bytes / MB).toFixed(1)} MB`;
};

/** "a, b, c and 4 more": a script can write a thousand files. */
const listed = (names: string[], max = 10): string =>
  names.length > max ? `${names.slice(0, max).join(', ')} and ${names.length - max} more` : names.join(', ');

const TOO_BIG = `Too big to keep in the chat: the most is ${MADE_FILE_MAX_BYTES / MB} MB a file.`;
const NO_ROOM = `Left out: the most is ${TOTAL_MB} MB for all files of one run.`;
const TOO_MANY = `Left out: the most is ${MADE_FILES_MAX_COUNT} files a run. Ask for one zip.`;

/** The files for the card. One over a limit is still named, with why it is not there and no data. */
const madeFiles = (res: RunPythonResult): MadeFile[] => {
  let chars = 0;
  let given = 0;
  const files = res.outputs
    .filter((out) => !SHOWN_PICTURE.test(out.mimeType))
    .map((out): MadeFile => {
      const file = { name: out.name, mimeType: out.mimeType, size: out.bytes.length };
      const head = `data:${out.mimeType};base64,`;
      const length = head.length + Math.ceil(file.size / 3) * 4;
      const note =
        file.size > MADE_FILE_MAX_BYTES ? TOO_BIG : given >= MADE_FILES_MAX_COUNT ? TOO_MANY : chars + length > MADE_FILES_MAX_CHARS ? NO_ROOM : '';
      if (note) return { ...file, note };
      chars += length;
      given += 1;
      return { ...file, dataUrl: `${head}${Buffer.from(out.bytes).toString('base64')}` };
    });
  const uncopied = (res.leftOut ?? []).map((f): MadeFile => ({
    ...f,
    mimeType: 'application/octet-stream',
    note: f.size > MADE_FILE_MAX_BYTES ? TOO_BIG : res.outputs.length >= MADE_FILES_MAX_COUNT ? TOO_MANY : NO_ROOM
  }));
  return [...files, ...uncopied];
};

/** The card, without a thousand rows for the files that are not there. */
const madeFilesCard = (files: MadeFile[]): MadeFilesArtifact => {
  const there = files.filter((f) => f.dataUrl);
  const missing = files.filter((f) => !f.dataUrl);
  const shown = [...there, ...missing.slice(0, MADE_FILES_MAX_COUNT)];
  return {
    title: files.length === 1 ? files[0].name : `${files.length} files`,
    files: shown,
    ...(shown.length < files.length ? { more: files.length - shown.length } : {})
  };
};

/** The script is mainly a web page or a browser game, which the chat runs itself when it is in the answer. */
const buildsPage = (code: string, res: RunPythonResult): boolean =>
  [...res.outputs.map((o) => o.name), ...(res.outside ?? [])].some((name) => PAGE_NAME.test(name)) ||
  /<!doctype\s+html/i.test(code) ||
  (/<canvas\b/i.test(code) && /<script\b/i.test(code));

/** What a limit of the sandbox means for the next try: Python's own message only names it. */
const LIMIT_HINTS: readonly [RegExp, string][] = [
  [/MemoryError/, 'Python has little memory here. Work through the data in smaller parts, and keep only what the result needs.'],
  [/No space left on device/, 'There is little room for files here, /tmp included. Write less, or delete what is no longer needed.'],
  [/stack switching not supported/, 'asyncio.run() does not work here. Write await main() at the top level instead.']
];

/** For the person, beside what the script had made until then. */
const STOPPED_HALFWAY = 'The script stopped on an error before it was done, so what it made may not be complete.';

const printed = (text: string, from: 'stdout' | 'stderr'): string =>
  text.length > STDOUT_CAP ? `${text.slice(0, STDOUT_CAP)}\n…(${from} truncated)` : text;

/** Scripts of one person may follow each other in the same Python. Without a sign-in only those of one request do. */
const ownerOf = (ctx?: ToolContext): string | symbol | undefined => ctx && (ctx.userId ?? Symbol('request'));

export const makeRunPythonTool = (ctx?: ToolContext, owner = ownerOf(ctx)): ChatTool => ({
  name: 'run_python',
  description: DESCRIPTION,
  parameters: {
    type: 'object',
    properties: {
      code: { type: 'string', description: 'The Python to run.' }
    },
    required: ['code']
  },
  execute: async (args, signal) => {
    const code = typeof args?.code === 'string' ? args.code : '';
    if (!code.trim()) return { content: 'No Python code was provided to run.' };

    // Decode the current turn's attachments into sandbox input files.
    const files: RunPythonFile[] = [];
    for (const att of ctx?.attachments ?? []) {
      if (files.length >= MAX_FILES) break;
      if (!att || typeof att.name !== 'string' || typeof att.dataUri !== 'string') continue;
      const bytes = decodeDataUri(att.dataUri);
      if (!bytes || bytes.length > MAX_FILE_BYTES) continue;
      files.push({ name: att.name, bytes });
    }

    // Tell the model exactly which files it can open (it can't see the disk otherwise).
    const codeWithFiles = files.length
      ? `# Available input files: ${files.map((f) => `/input/${f.name}`).join(', ')}\n${code}`
      : code;

    let res;
    try {
      res = await runPython({ code: codeWithFiles, files, owner, timeoutMs: 15_000, signal });
    } catch (err) {
      return {
        content: `The Python runtime could not start: ${(err as Error)?.message || 'unknown error'}.`,
        notice: { level: 'error', message: 'Python runtime unavailable' }
      };
    }

    if (res.busy) {
      return {
        content: 'The script was not run: Python is busy with other scripts right now. Say so in one line, and do not guess its result.',
        notice: { level: 'warn', message: 'Python is busy, so the script was not run. Try again in a minute.' }
      };
    }

    const parts: string[] = [];
    const error = res.error?.trim() ?? '';
    // The runner ends stderr with the error, which is said on its own.
    const stderr = res.stderr.replace(error, '').trim();
    if (error) {
      // It comes first, also when the script had already made something: the step's summary is the start of this text, and
      // a script that stopped halfway did not work (components/chat/turnStage.ts stepWorked).
      parts.push(`Python error:\n${error}`, ...LIMIT_HINTS.filter(([limit]) => limit.test(error)).map(([, hint]) => hint));
      if (stderr) parts.push(printed(stderr, 'stderr'));
    }
    const stdout = res.stdout.trim();
    if (stdout) parts.push(printed(stdout, 'stdout'));

    const pictures = res.outputs.filter((out) => SHOWN_PICTURE.test(out.mimeType));
    const images = pictures.map((out) => ({ url: `data:${out.mimeType};base64,${Buffer.from(out.bytes).toString('base64')}`, title: out.name }));
    if (pictures.length) parts.push(`Shown to the person as pictures: ${listed(pictures.map((p) => p.name))}.`);

    const made = madeFiles(res);
    const given = made.filter((f) => f.dataUrl);
    const missing = made.filter((f) => !f.dataUrl);
    if (given.length) {
      parts.push(
        `Given to the person, each with a Download button: ${listed(given.map((f) => `${f.name} (${f.size ? sizeText(f.size) : 'empty'})`), MADE_FILES_MAX_COUNT)}. Name them in words. Do not write a link or a path such as /output/${given[0].name}: it opens nothing for the person.`
      );
    }
    if (missing.length) {
      const why = [...new Set(missing.map((f) => f.note))].join(' ');
      parts.push(`NOT given to the person: ${listed(missing.map((f) => `${f.name} (${sizeText(f.size)})`))}. ${why} Say so, and offer a smaller file or a zip.`);
    }
    if (res.outside?.length) {
      parts.push(`Written outside /output, so it is gone and the person cannot get it: ${listed(res.outside)}. If they should have it, run again and write it to /output.`);
    }
    if (buildsPage(code, res)) parts.push(PAGE_RULE);

    // Echo small text/data results inline so the model can reason over them.
    let echoed = 0;
    for (const out of res.outputs) {
      if (!out.bytes.length || out.bytes.length > INLINE_TEXT_CAP || !ECHOED_TEXT.test(out.mimeType)) continue;
      if (echoed + out.bytes.length > INLINE_TOTAL_CAP) continue;
      echoed += out.bytes.length;
      parts.push(`--- ${out.name} ---\n${Buffer.from(out.bytes).toString('utf8')}`);
    }

    // A log goes to stderr: a script that wrote only there did print something.
    if (!parts.length) parts.push(stderr ? printed(stderr, 'stderr') : 'The code ran but printed nothing and produced no /output files.');

    const result: ToolExecResult = { content: parts.join('\n\n') };
    if (error) result.notice = { level: 'error', message: images.length || made.length ? STOPPED_HALFWAY : 'Python error' };
    if (images.length) result.images = images;
    if (made.length) result.artifacts = [{ type: 'made_files', data: madeFilesCard(made) }];
    return result;
  }
});

export const runPythonTool = makeRunPythonTool();
