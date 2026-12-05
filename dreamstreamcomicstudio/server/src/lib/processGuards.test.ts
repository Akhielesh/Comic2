// @vitest-environment node
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { describeRejection, installProcessGuards, REJECTION_MESSAGE_MAX, runtimeVersionsLine } from './processGuards.js';

afterEach(() => vi.restoreAllMocks());

describe('describeRejection', () => {
  it('keeps an error to its name and message', () => {
    const err = new TypeError('Cannot read properties of undefined');
    expect(describeRejection(err)).toEqual({ name: 'TypeError', message: 'Cannot read properties of undefined' });
  });

  it('folds whitespace and caps a long message', () => {
    const out = describeRejection(new Error(`line one\nline two ${'x'.repeat(500)}`));
    expect(out.message.startsWith('line one line two')).toBe(true);
    expect(out.message.length).toBe(REJECTION_MESSAGE_MAX);
  });

  it('never prints a value that is not an Error', () => {
    expect(describeRejection('Bearer abc')).toEqual({ name: 'string', message: '' });
    expect(describeRejection({ body: { email: 'reader@example.com' } })).toEqual({ name: 'object', message: '' });
    expect(describeRejection(null)).toEqual({ name: 'null', message: '' });
    expect(describeRejection(undefined)).toEqual({ name: 'undefined', message: '' });
  });

  it('never throws, even for an error whose fields cannot be read', () => {
    const unreadable = new Error('x');
    Object.defineProperty(unreadable, 'message', {
      get() {
        throw new Error('no');
      }
    });
    expect(describeRejection(unreadable)).toEqual({ name: 'unreadable', message: '' });
  });
});

describe('installProcessGuards', () => {
  it('logs one short line for an unhandled rejection, once per target, and keeps running', () => {
    const target = new EventEmitter();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    installProcessGuards(target);
    installProcessGuards(target);
    expect(target.listenerCount('unhandledRejection')).toBe(1);

    const err = new RangeError('Input buffers must have the same byte length');
    (err as Error & { requestBody?: string }).requestBody = 'never logged';
    expect(() => target.emit('unhandledRejection', err, Promise.resolve())).not.toThrow();

    expect(error).toHaveBeenCalledTimes(1);
    const line = JSON.parse(String(error.mock.calls[0][0]));
    expect(line).toMatchObject({ level: 'error', event: 'unhandled_rejection', name: 'RangeError', message: 'Input buffers must have the same byte length' });
    expect(JSON.stringify(line)).not.toContain('never logged');
    expect(line).not.toHaveProperty('stack');
  });
});

describe('runtimeVersionsLine', () => {
  it('names the Node and OpenSSL versions on one line', () => {
    expect(runtimeVersionsLine({ ...process.versions, node: '22.0.0', openssl: '3.5.1' })).toBe('[runtime] Node 22.0.0 · OpenSSL 3.5.1');
    expect(runtimeVersionsLine()).toContain(process.versions.openssl);
  });
});
