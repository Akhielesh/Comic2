// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cleanLogLine, createLogTail, readLogTail } from './log.js';
import { OUTPUT_ENDS, OUTPUT_STARTS } from './workflowFile.js';

const at = (text: string): string => `2026-12-30T10:00:05.1234567Z ${text}`;
const tailOf = (raw: string) => {
  const tail = createLogTail();
  tail.push(raw);
  return tail.end();
};

describe('the end of a run’s output', () => {
  it('takes off time stamps, colours and GitHub’s markers', () => {
    expect(cleanLogLine(at('\u001b[32m✓\u001b[0m passed'))).toBe('✓ passed');
    expect(cleanLogLine(at('\u001b]8;;https://x.example\u0007link\u001b]8;;\u0007'))).toBe('link');
    expect(cleanLogLine(at('##[group]Run npm test'))).toBe('Run npm test');
    expect(cleanLogLine(at('##[endgroup]'))).toBeNull();
    expect(cleanLogLine(at('##[error]It broke'))).toBe('Error: It broke');
    expect(cleanLogLine(at('10%\r50%\r100%\r'))).toBe('100%');
    expect(cleanLogLine(at('  indented'))).toBe('  indented');
  });

  it('keeps what the commands wrote and leaves the machine’s set-up and clean-up out', () => {
    const raw = [
      '\ufeff' + at('Current runner version'),
      at(`##[group]Run echo '${OUTPUT_STARTS}'`),
      at(`echo '${OUTPUT_STARTS}'`),
      at('##[endgroup]'),
      at(OUTPUT_STARTS),
      at('$ npm test'),
      at('1 failed'),
      at(''),
      at(OUTPUT_ENDS),
      at('##[error]Process completed with exit code 1.'),
      at('Post job cleanup.'),
      ''
    ].join('\n');
    expect(tailOf(raw)).toEqual({ text: '$ npm test\n1 failed\n\nError: Process completed with exit code 1.', truncated: false });
  });

  it('shows the set-up when the commands never started', () => {
    expect(tailOf([at('Set up'), at('##[error]No such version')].join('\n')).text).toBe('Set up\nError: No such version');
  });

  it('keeps the last lines of a long output and says that there was more', () => {
    const { text, truncated } = tailOf([OUTPUT_STARTS, ...Array.from({ length: 1000 }, (_, i) => `line ${i}`), OUTPUT_ENDS].map(at).join('\n'));
    const lines = text.split('\n');
    expect(truncated).toBe(true);
    expect(lines).toHaveLength(200);
    expect(lines.at(-1)).toBe('line 999');
  });

  it('keeps the end of one endless line, whatever pieces it arrives in', () => {
    const tail = createLogTail();
    tail.push(at(OUTPUT_STARTS) + '\n' + at(''));
    for (let i = 0; i < 100; i++) tail.push('x'.repeat(5_000));
    tail.push('END');
    const { text } = tail.end();
    expect(text.length).toBeLessThan(12_001);
    expect(text.endsWith('xEND')).toBe(true);
  });

  it('reads a stream that splits a character in two, and stops at its limit', async () => {
    const bytes = new TextEncoder().encode(at('größe\n'));
    const cut = bytes.indexOf(0xc3) + 1;
    const stream = (parts: Uint8Array[]) =>
      new Response(
        new ReadableStream({
          start(controller) {
            for (const part of parts) controller.enqueue(part);
            controller.close();
          }
        })
      );
    expect((await readLogTail(stream([bytes.slice(0, cut), bytes.slice(cut)]))).text).toBe('größe');
    const many = Array.from({ length: 10 }, (_, i) => new TextEncoder().encode(`line ${i}\n`));
    const short = await readLogTail(stream(many), 20);
    expect(short.truncated).toBe(true);
    expect(short.text).not.toContain('line 9');
  });
});
