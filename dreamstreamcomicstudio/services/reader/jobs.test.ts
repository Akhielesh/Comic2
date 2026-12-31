// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { READ_CAPS } from '../../packages/platform-read/src/caps';
import { ReadRefusal } from '../../packages/platform-read/src/contract';
import { handOver, runJob, troubleOf } from './jobs';
import { PARSERS } from './parsers';

const tell = { part: () => undefined, progress: () => undefined };

describe('one job on one file', () => {
  afterEach(() => vi.restoreAllMocks());

  it('a parser that did not load is our trouble, never "this file is damaged"', async () => {
    vi.spyOn(PARSERS, 'words').mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'));
    const error = await runJob(new Uint8Array(1), 'words', {}, READ_CAPS, tell).catch((e: unknown) => e);
    expect(troubleOf(error)).toEqual({ trouble: 'failed', say: 'What is needed to show this file did not load. Reload the page, then open it again.' });
  });

  it('says what is so, and nothing of what a parser stumbled over', () => {
    expect(troubleOf(new ReadRefusal('password'))).toEqual({ trouble: 'password' });
    expect(troubleOf(new ReadRefusal('unsafe', 'Too many layers.'))).toEqual({ trouble: 'unsafe', say: 'Too many layers.' });
    expect(troubleOf(new DOMException('x', 'NotReadableError'))).toEqual({ trouble: 'gone' });
    expect(troubleOf(new RangeError('Array buffer allocation failed'))).toEqual({ trouble: 'too-large' });
    expect(troubleOf(new RangeError('Maximum call stack size exceeded'))).toEqual({ trouble: 'unsafe' });
    expect(troubleOf(new TypeError("Cannot read properties of undefined (reading 'secret words of the file')"))).toEqual({ trouble: 'damaged' });
    expect(troubleOf(undefined)).toEqual({ trouble: 'damaged' });
  });

  it('hands over the pictures of an answer, and never the file itself', () => {
    const file = new Uint8Array(100);
    const a = new Uint8Array(10);
    const b = new Uint8Array(20);
    expect(handOver({ chapters: [{ blocks: [] }], pictures: { a: { bytes: a, mime: 'image/png' }, b: { bytes: b, mime: 'image/png' }, again: { bytes: a, mime: 'image/png' }, part: { bytes: file.subarray(2, 9), mime: 'image/png' } } }, file.buffer)).toEqual([a.buffer, b.buffer]);
    expect(handOver(file, file.buffer)).toEqual([]);
    expect(handOver(b, file.buffer)).toEqual([b.buffer]);
    expect(handOver('words', file.buffer)).toEqual([]);
  });
});
