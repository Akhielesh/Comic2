import type { FilesArtifact, MadeFile, MadeFileLook } from '../../../../apiTypes.js';
import { MAX_IMAGE_ATTACHMENTS, MAX_INLINE_ATTACHMENT_CHARS } from '../../../../shared/attachmentLimits.js';
import { endPythonTurn, newPythonTurn, runPython, type RunPythonFile, type RunPythonOutput, type RunPythonResult } from '../../services/pyodideRunner.js';
import { wordsAsText } from '../files/chatFiles.js';
import type { ChatTool, ToolContext, ToolExecResult } from './types.js';

// `run_python`: the model writes Python, and it runs in a sandbox (Pyodide, CPython on WebAssembly) with no host files
// and no network. Attached files are at /input/<name>. Whatever a script saves in /output reaches the person: pictures
// in the answer, everything else on one files card with previews and download buttons. The bytes travel inside the
// chat, as attached files and pictures already do, so they are still there after a reload.
//
// The scripts of one answer share an interpreter (services/pyodideRunner.ts PythonTurn): variables and files stay for
// the next one, and are gone when the turn ends.

const MAX_FILES = MAX_IMAGE_ATTACHMENTS;
const MAX_FILE_BYTES = 16 * 1024 * 1024; // 16MB per attachment
/** Printed text the model gets back: the start says what the script did, the end usually holds the result. */
const STDOUT_HEAD = 5_000;
const STDOUT_TAIL = 3_000;
const WARNINGS_CAP = 800;
const INLINE_TEXT_CAP = 2_000; // small text/data outputs are echoed inline
/** What one answer may add to a chat in files and pictures, the same as one message may carry in attachments. */
const MAX_CHAT_CHARS = MAX_INLINE_ATTACHMENT_CHARS;
/** The tool's place in a turn is 90 s (toolDeadline.ts); the runner fits the wait, the packages and the script in this. */
const BUDGET_MS = 85_000;
const SCRIPT_MS = 30_000;

// It rides on every turn, so it says only what a script cannot find out by failing.
const DESCRIPTION =
  'Run Python for exact calculations, data work, charts, pictures and files. ' +
  'Installed: numpy, pandas, matplotlib, seaborn, scipy, sklearn, sympy, statsmodels, networkx, PIL, bs4, lxml, pypdf, openpyxl, python-docx, python-pptx, reportlab. Nothing else, no internet, no input(), about 30 seconds a script. ' +
  'Attached files are in /input/. The script starts in /output/: every file saved there, and every chart, goes to the person with a preview and a download button. Give it a clear name, say in a line what it is, and never paste its contents or a link. ' +
  'You read only what is printed and the value of the last line. Scripts of one answer share variables and files; /work/ is for files the person should not get. ' +
  'After an error, fix the line it names and run it again.';

const IMAGE_MIME = /^image\/(?:png|jpeg|webp|gif|svg\+xml)$/;
const TEXT_MIME = /^(?:text\/|application\/(?:json|geo\+json|xml|sql)$)/;

// Decode a data URI ("data:<mime>;base64,<...>", or percent-encoded text) into bytes; null when it cannot be read.
const decodeDataUri = (dataUri: string): Uint8Array | null => {
  const m = /^data:([^,]*),(.*)$/s.exec(dataUri);
  if (!m) return null;
  try {
    const buf = /;base64$/i.test(m[1]) ? Buffer.from(m[2], 'base64') : Buffer.from(decodeURIComponent(m[2]), 'utf8');
    return buf.length ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) : null;
  } catch {
    return null;
  }
};

export const sizeText = (bytes: number): string =>
  bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : bytes >= 1_000 ? `${Math.round(bytes / 1_000)} KB` : `${bytes} bytes`;

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** What is in a file, in one line, so the model can check its work and describe it without opening it again. */
const lookText = (look?: MadeFileLook): string => {
  if (!look) return '';
  if (look.kind === 'table') {
    return look.sheets
      .map((s) => {
        const rows = s.total ?? s.rows.length;
        const columns = s.columns.filter(Boolean);
        return `${s.name ? `sheet "${s.name}": ` : ''}${plural(rows, 'row')}${columns.length ? `, columns ${columns.join(', ')}${s.width > s.columns.length ? ` and ${s.width - s.columns.length} more` : ''}` : ''}`;
      })
      .join('; ');
  }
  if (look.kind === 'text') return plural(look.lines, 'line');
  if (look.kind === 'slides') return `${plural(look.total, 'slide')}: ${look.slides.map((s) => s.title || 'untitled').join(' / ')}`;
  if (look.kind === 'list') return plural(look.total, 'file');
  return [look.pages ? plural(look.pages, 'page') : '', plural(look.words, 'word')].filter(Boolean).join(', ');
};

const clip = (text: string, head: number, tail: number): string =>
  text.length > head + tail ? `${text.slice(0, head)}\n[${text.length - head - tail} characters left out; print less to see them]\n${text.slice(-tail)}` : text;

const NO_NETWORK = /TLS not supported|XMLHttpRequest|AbortController|URLError|Name or service not known|Temporary failure in name resolution|getaddrinfo|ConnectionError|NewConnectionError|Host is unreachable|Failed to fetch|NetworkError|Max retries exceeded|\[Errno 23\] Host/i;

/** One line on what to do about a failure, when the error alone would send the next try the wrong way. */
const hintFor = (res: RunPythonResult, code: string, inputs: readonly string[]): string => {
  const error = res.error ?? '';
  if (res.missing?.why === 'absent') {
    return `There is no ${res.missing.name} here and it cannot be installed.${res.missing.instead ? ` Instead: ${res.missing.instead}.` : ' Use one of the packages in the tool description, or plain Python.'}`;
  }
  if (res.missing) return `${res.missing.name} could not be fetched just now. Run the same script once more, or do it without ${res.missing.name}.`;
  if (res.timedOut) return 'Make it do less: a smaller sample, numpy or pandas instead of loops, or two shorter scripts with the first part saved in /work. Its variables are gone, its files are kept.';
  if (NO_NETWORK.test(error)) return 'Python here has no internet. Get the data with another tool and put it in the script, or work from what you have.';
  if (res.errorType === 'FileNotFoundError') {
    const have = [...inputs.map((n) => `/input/${n}`), ...(res.files ?? [])];
    return have.length ? `The files here are: ${have.slice(0, 30).join(', ')}.` : 'There are no files here: none is attached to this message, and files from earlier answers are gone. Make the file again from the data in the chat.';
  }
  if (res.errorType === 'NameError' && res.restarted) return 'Python was started again since the last script, so its variables are gone. Files in /output and /work are still there. Define what this script needs again.';
  if (/stack switching|cannot be called from a running event loop/i.test(error)) return 'Use a top-level await instead: write "await main()", not asyncio.run(main()) inside a function.';
  if (/start new thread|does not support processes|_multiprocessing|fork/i.test(error)) return /\bpip\b/.test(code) ? 'Nothing can be installed here. Import the packages in the tool description directly.' : 'There are no threads, processes or other programs here. Do the work in one plain loop.';
  if (/^(?:EOFError|OSError)$/.test(res.errorType ?? '') && /\binput\s*\(/.test(code)) return 'Nobody can type into the script. Put the values in the code instead of input().';
  if (res.errorType === 'MemoryError' || /array is too big|Unable to allocate/.test(error)) return 'It needed too much memory. Read and work through the data in parts.';
  return '';
};

/** The words for a person when a script did not end well. The model gets the real error; a later run that works takes this back. */
const FAILED_NOTICE = { level: 'error' as const, message: 'A script stopped before it finished, so its result is missing.' };
const TIMEOUT_NOTICE = { level: 'error' as const, message: 'A script took too long and was stopped, so its result is missing.' };

type MadePicture = { url: string; title: string };

/** What the scripts of one turn have given the person so far. */
interface Delivered {
  files: Map<string, MadeFile>;
  /** The card that shows them now. */
  card?: FilesArtifact;
  pictures: { name: string; hash?: string; shown: MadePicture; partial: boolean }[];
  /** Notices of runs that failed, until one works. */
  failures: object[];
}

const nameFor = (name: string, taken: (name: string) => boolean): string => {
  if (!taken(name)) return name;
  const dot = name.lastIndexOf('.');
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  for (let n = 2; ; n += 1) if (!taken(`${stem} (${n})${ext}`)) return `${stem} (${n})${ext}`;
};

/** Attached files as the sandbox's input files, each under a name of its own, and those that cannot be opened here. */
const inputFiles = (ctx?: ToolContext): { files: RunPythonFile[]; unread: string[] } => {
  const files: RunPythonFile[] = [];
  const unread: string[] = [];
  for (const att of ctx?.attachments ?? []) {
    if (!att || typeof att.name !== 'string' || typeof att.dataUri !== 'string') continue;
    const bytes = files.length < MAX_FILES ? decodeDataUri(att.dataUri) : null;
    if (!bytes || bytes.length > MAX_FILE_BYTES) unread.push(att.name);
    else files.push({ name: nameFor(att.name, (n) => files.some((f) => f.name === n)), bytes });
  }
  // A file too large for a message, or from an earlier one, is here as its words.
  for (const file of ctx?.files ?? []) {
    if (!file.parts.length || files.length >= MAX_FILES || files.some((f) => f.name === file.name)) continue;
    files.push({ name: nameFor(`${file.name}.txt`, (n) => files.some((f) => f.name === n)), bytes: new TextEncoder().encode(wordsAsText(file)) });
  }
  return { files, unread };
};

export const makeRunPythonTool = (ctx?: ToolContext): ChatTool => {
  let turn = newPythonTurn();
  const nothing = (): Delivered => ({ files: new Map(), pictures: [], failures: [] });
  let delivered = nothing();

  /**
   * Sort what a run made: pictures alone go into the answer as pictures; with any other file they join the card. What
   * does not fit in the chat is named, never dropped in silence.
   */
  const deliver = (at: Delivered, outputs: RunPythonOutput[], failed: boolean) => {
    const images: MadePicture[] = [];
    const replaces: object[] = [];
    const left: NonNullable<FilesArtifact['left']> = [];
    const room = () => MAX_CHAT_CHARS - [...at.files.values()].reduce((n, f) => n + f.dataUri.length, 0) - at.pictures.reduce((n, p) => n + p.shown.url.length, 0);
    const pictures = outputs.filter((o) => IMAGE_MIME.test(o.mimeType));
    const asPictures = pictures.length === outputs.length;
    let changed = false;
    for (const o of outputs) {
      const dataUri = `data:${o.mimeType};base64,${Buffer.from(o.bytes).toString('base64')}`;
      if (asPictures) {
        if (at.pictures.some((p) => o.hash && p.hash === o.hash && !p.partial)) continue;
        // A picture of a run that failed is replaced by its next version. Two finished ones are two pictures.
        const before = at.pictures.findIndex((p) => p.name === o.name && p.partial);
        if (before >= 0) replaces.push(at.pictures.splice(before, 1)[0].shown);
        if (dataUri.length > room()) {
          left.push({ name: o.name, bytes: o.bytes.length, reason: 'large' });
          continue;
        }
        const shown = { url: dataUri, title: nameFor(o.name, (n) => at.pictures.some((p) => p.shown.title === n)) };
        at.pictures.push({ name: o.name, hash: o.hash, shown, partial: failed });
        images.push(shown);
        continue;
      }
      const before = at.files.get(o.name);
      at.files.delete(o.name);
      if (dataUri.length > room()) {
        left.push({ name: o.name, bytes: o.bytes.length, reason: 'large' });
        if (before) changed = true;
        continue;
      }
      at.files.set(o.name, { name: o.name, mimeType: o.mimeType, bytes: o.bytes.length, dataUri, ...(o.look ? { look: o.look } : {}), ...(failed ? { partial: true as const } : {}) });
      changed = true;
    }
    if (!failed) {
      // The work went on from the files of a run that stopped early, and finished.
      for (const [name, f] of at.files) {
        if (!f.partial) continue;
        const { partial: _, ...whole } = f;
        at.files.set(name, whole);
        changed = true;
      }
      for (const p of at.pictures) p.partial = false;
    }
    return { images, replaces, left, changed };
  };

  /** The card with every file of the turn, in place of the one before. */
  const cardOf = (at: Delivered, made: ReturnType<typeof deliver>, left: NonNullable<FilesArtifact['left']>, title: string): FilesArtifact | undefined => {
    if (!made.changed && !(left.length && at.files.size)) return undefined;
    const before = at.card;
    if (before) made.replaces.push(before);
    at.card = undefined;
    if (!at.files.size) return undefined;
    const name = title || before?.title;
    at.card = { ...(name ? { title: name } : {}), files: [...at.files.values()], ...(left.length ? { left } : {}) };
    return at.card;
  };

  return {
    name: 'run_python',
    description: DESCRIPTION,
    parameters: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'The Python to run.' },
        title: { type: 'string', description: 'When it makes files: what they are, in two to five words for the person ("Spring sales workbook").' }
      },
      required: ['code']
    },
    release: () => {
      endPythonTurn(turn);
      turn = newPythonTurn();
      delivered = nothing();
    },
    execute: async (args, signal): Promise<ToolExecResult> => {
      const code = typeof args?.code === 'string' ? args.code : '';
      if (!code.trim()) return { content: 'No Python code was provided to run. Send the whole script in "code".', failed: true, summary: 'No script to run' };
      const title = typeof args?.title === 'string' ? args.title.replace(/\s+/g, ' ').trim().slice(0, 80) : '';

      const { files, unread } = inputFiles(ctx);
      const unreadText = unread.length ? `These attached files could not be opened here (over 16 MB, empty or damaged): ${unread.join(', ')}. Say so.` : '';

      const at = ctx ? delivered : nothing();
      let res: RunPythonResult;
      try {
        // Without a request behind it (the shared static tool) every script stands alone.
        res = await runPython({ code, files, timeoutMs: SCRIPT_MS, budgetMs: BUDGET_MS, signal, ...(ctx ? { turn } : {}) });
      } catch {
        res = { ok: false, stdout: '', stderr: '', outputs: [], error: 'Python did not start.' };
      }

      if (res.busy) {
        return {
          content: 'The script was not run: Python is busy with other scripts right now. Run it once more; if it is still busy, say so in one line, and do not guess its result.',
          notice: { level: 'warn', message: 'Python is busy, so the script was not run. Try again in a minute.' },
          failed: true,
          retryable: true,
          summary: 'Python was busy, so the script was not run'
        };
      }

      const failed = !!res.error;
      const made = deliver(at, res.outputs, failed);
      const left = [...(res.left ?? []), ...made.left];
      const card = cardOf(at, made, left, title);
      const { images, replaces } = made;

      const parts: string[] = [];
      const stdout = res.stdout.trim();
      if (failed) parts.push(stdout ? 'The script stopped with an error. It had printed this before:' : 'The script stopped with an error.');
      if (stdout) parts.push(clip(stdout, STDOUT_HEAD, STDOUT_TAIL));
      else if (res.value) parts.push(`Value of the last line:\n${clip(res.value, STDOUT_HEAD, STDOUT_TAIL)}`);

      const kept = res.outputs.filter((o) => !left.some((l) => l.name === o.name));
      if (kept.length) {
        const where = images.length === kept.length ? 'shown to the person in the answer' : card ? 'on a card with a preview and a download button' : 'already shown';
        parts.push(
          `Saved ${plural(kept.length, 'file')}, ${where}${failed ? ' (marked as possibly not complete)' : ''}:\n${kept
            .map((o) => {
              const about = lookText(o.look);
              return `- ${o.name} (${sizeText(o.bytes.length)}${about ? `; ${about}` : ''})`;
            })
            .join('\n')}`
        );
        for (const o of kept) {
          // Echo small text results so the model can reason over them.
          if (o.bytes.length <= INLINE_TEXT_CAP && TEXT_MIME.test(o.mimeType)) parts.push(`--- ${o.name} ---\n${Buffer.from(o.bytes).toString('utf8')}`);
        }
      }
      if (left.length) {
        parts.push(
          `Too large to give to the person, so not in the answer: ${left.map((l) => `${l.name} (${l.reason === 'many' ? 'more than 40 files' : sizeText(l.bytes)})`).join(', ')}. One answer holds about 6 MB of files. Make it smaller (fewer rows, a smaller picture, a zip) or split it, or say it is too large.`
        );
      }
      if (unreadText) parts.push(unreadText);

      if (failed) {
        const hint = hintFor(res, code, files.map((f) => f.name));
        parts.push(`Error:\n${res.error}`);
        if (hint) parts.push(hint);
        const retryable = res.missing?.why === 'download' || !!(res.error && /packages the script needs did not load|did not start|could not start|stopped unexpectedly/i.test(res.error));
        const notice = res.timedOut ? TIMEOUT_NOTICE : FAILED_NOTICE;
        // One line for all the tries of a turn.
        replaces.push(...at.failures);
        at.failures = [notice];
        return {
          content: parts.join('\n\n'),
          failed: true,
          summary: res.summary ?? 'The script did not run to the end',
          notice,
          ...(stdout ? { printed: true as const } : {}),
          ...(retryable ? { retryable: true as const } : {}),
          ...(images.length ? { images } : {}),
          ...(card ? { artifacts: [{ type: 'files', data: card }] } : {}),
          ...(replaces.length ? { replaces } : {})
        };
      }

      replaces.push(...at.failures);
      at.failures = [];
      if (!stdout && !res.value && !res.outputs.length && !left.length) {
        parts.unshift('The code ran but printed nothing and produced no /output files. If a result was expected, print() it or save it in /output and run it again; its variables are still there.');
      }
      const warnings = res.stderr.trim();
      if (warnings) parts.push(`Warnings:\n${clip(warnings, WARNINGS_CAP / 2, WARNINGS_CAP / 2)}`);
      if (res.restarted) parts.push('Python was started again before this script: variables from earlier scripts are gone, files are kept.');
      const names = kept.map((o) => o.name);
      return {
        content: parts.join('\n\n'),
        summary: names.length ? `Made ${names.slice(0, 2).join(' and ')}${names.length > 2 ? ` and ${names.length - 2} more` : ''}` : (stdout || res.value || 'Ran, with nothing to show').split('\n').slice(0, 2).join(' ').slice(0, 160),
        ...(images.length ? { images } : {}),
        ...(card ? { artifacts: [{ type: 'files', data: card }] } : {}),
        ...(left.length && !card && !images.length
          ? { notice: { level: 'warn' as const, message: `${left[0].name} is too large to keep in the chat (${sizeText(left[0].bytes)}). Ask for a smaller version, or for it in parts.` } }
          : {}),
        ...(replaces.length ? { replaces } : {})
      };
    }
  };
};

/** The shared tool, for callers without a request. Every call stands alone: nothing of one is there for the next. */
export const runPythonTool = makeRunPythonTool();
