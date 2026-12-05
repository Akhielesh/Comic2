// Process-level safety net for the backend.
//
// A promise that rejects with nobody listening would otherwise end the Node process (the default
// since Node 15), taking every open request with it. installProcessGuards logs one short line for
// such a rejection and keeps serving. The line carries the error's name and message only: never
// the stack, never a non-Error value (it could be anything, request data included), and the
// structured logger redacts key-shaped text on top.

import type { EventEmitter } from 'node:events';
import { logger } from './logger.js';

/** Long enough to tell errors apart, short enough that one line stays one line. */
export const REJECTION_MESSAGE_MAX = 200;

/** A rejection reduced to what the log line may carry. Never throws. */
export const describeRejection = (reason: unknown): { name: string; message: string } => {
  try {
    if (reason instanceof Error) {
      const name = typeof reason.name === 'string' && reason.name ? reason.name.slice(0, 80) : 'Error';
      const message = typeof reason.message === 'string' ? reason.message.replace(/\s+/g, ' ').trim().slice(0, REJECTION_MESSAGE_MAX) : '';
      return { name, message };
    }
    // Not an Error: say what kind of value it was, never the value itself.
    return { name: reason === null ? 'null' : typeof reason, message: '' };
  } catch {
    return { name: 'unreadable', message: '' };
  }
};

const guarded = new WeakSet<object>();

/** Register the unhandled-rejection logger on `target` (the process by default), once. */
export const installProcessGuards = (target: Pick<EventEmitter, 'on'> = process): void => {
  if (guarded.has(target)) return;
  guarded.add(target);
  target.on('unhandledRejection', (reason: unknown) => {
    logger.error('unhandled_rejection', describeRejection(reason));
  });
};

/** One boot line naming the runtime the backend runs on (the TLS groups depend on OpenSSL). */
export const runtimeVersionsLine = (versions: NodeJS.ProcessVersions = process.versions): string =>
  `[runtime] Node ${versions.node} · OpenSSL ${versions.openssl || 'unknown'}`;
