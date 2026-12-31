// The end of a run's output, cleaned for reading: no time stamps, colour codes or GitHub's own group markers.
//
// The log is read as a stream and only its last lines are kept, so a very long one costs no memory.

import { OUTPUT_ENDS, OUTPUT_STARTS } from './workflowFile.js';

const MAX_LINES = 200;
const MAX_CHARS = 12_000;
/** A line without an end (a progress bar, a minified file) is cut to its last part. */
const MAX_LINE_CHARS = 4_000;
/** Past this the end is not worth the wait; the run's page on GitHub has it all. */
export const MAX_LOG_BYTES = 64_000_000;

export interface LogTail {
  text: string;
  /** Earlier output was left out, or the log was too long to read to its end. */
  truncated: boolean;
}

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\-_])/g;
const TIME_RE = /^\ufeff?\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z ?/;

/** One raw log line as a person would have seen it, or null for a line that is only GitHub's bookkeeping. */
export const cleanLogLine = (raw: string): string | null => {
  const seen = raw.replace(TIME_RE, '').replace(ANSI_RE, '').replace(/\r+$/, '');
  const line = seen
    // A progress bar rewrites its line: only the last state was left on the screen.
    .slice(seen.lastIndexOf('\r') + 1)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .trimEnd();
  if (/^##\[endgroup\]/.test(line)) return null;
  return line
    .replace(/^##\[(?:group|command|section|notice)\]/, '')
    .replace(/^##\[error\]/, 'Error: ')
    .replace(/^##\[warning\]/, 'Warning: ')
    .replace(/^##\[debug\]/, 'Debug: ');
};

export const createLogTail = () => {
  let kept: string[] = [];
  let chars = 0;
  let dropped = false;
  let rest = '';
  let place: 'before' | 'inside' | 'after' = 'before';

  const keep = (line: string): void => {
    const text = line.length > MAX_LINE_CHARS ? `…${line.slice(-MAX_LINE_CHARS)}` : line;
    kept.push(text);
    chars += text.length + 1;
    while (kept.length > MAX_LINES || (chars > MAX_CHARS && kept.length > 1)) {
      chars -= (kept.shift() as string).length + 1;
      dropped = true;
    }
  };

  const take = (raw: string): void => {
    const line = cleanLogLine(raw);
    if (line === null) return;
    if (place === 'after') {
      // Clean-up from here on, except the one line that says how the commands ended.
      if (/^Error: Process completed with exit code \d+/.test(line)) keep(line);
    } else if (place === 'before' && line === OUTPUT_STARTS) {
      // Everything so far was GitHub setting the machine up.
      place = 'inside';
      kept = [];
      chars = 0;
      dropped = false;
    } else if (place === 'inside' && line === OUTPUT_ENDS) {
      place = 'after';
    } else {
      keep(line);
    }
  };

  return {
    push(chunk: string): void {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop() as string;
      for (const line of lines) take(line);
      // An unfinished line may still start with its time stamp, so its beginning goes only once it is far too long.
      if (rest.length > MAX_LINE_CHARS * 8) rest = rest.slice(-MAX_LINE_CHARS * 2);
    },
    end(cutShort = false): LogTail {
      if (rest) take(rest);
      rest = '';
      while (kept.length && !kept[kept.length - 1].trim()) kept.pop();
      while (kept.length && !kept[0].trim()) kept.shift();
      return { text: kept.join('\n'), truncated: dropped || cutShort };
    }
  };
};

export const readLogTail = async (res: Response, maxBytes = MAX_LOG_BYTES): Promise<LogTail> => {
  const tail = createLogTail();
  const decoder = new TextDecoder('utf-8');
  const reader = res.body?.getReader?.();
  if (!reader) {
    tail.push(await res.text());
    return tail.end();
  }
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    tail.push(decoder.decode(value, { stream: true }));
    if (size > maxBytes) {
      void reader.cancel().catch(() => {});
      return tail.end(true);
    }
  }
  tail.push(decoder.decode());
  return tail.end();
};
