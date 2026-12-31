// How much each person's library holds. The numbers and why they are what they are: shared/library/limits.ts. The
// environment can change them without a release; no plan sells storage today, so everyone starts from the same limit and
// one person's can be changed in their usage row (chat_library_usage.limit_bytes).
import { LIBRARY_LIMIT_BYTES, LIBRARY_MAX_FILE_BYTES } from '../../../shared/library/limits.js';

const MB = 1024 * 1024;
const megabytes = (name: string, fallback: number, max: number): number => {
  const raw = (process.env[name] || '').trim();
  const n = Number(raw);
  return raw && Number.isFinite(n) && n > 0 ? Math.min(max, Math.round(n * MB)) : fallback;
};

export const LIBRARY_BUCKET = 'chat-library';

/** Room per person (LIBRARY_LIMIT_MB). */
export const libraryLimitBytes = (): number => megabytes('LIBRARY_LIMIT_MB', LIBRARY_LIMIT_BYTES, 100 * 1024 * MB);

/** The largest file (LIBRARY_FILE_LIMIT_MB); never more than the bucket takes, or than fits a person's room. */
export const libraryMaxFileBytes = (): number => Math.min(megabytes('LIBRARY_FILE_LIMIT_MB', LIBRARY_MAX_FILE_BYTES, LIBRARY_MAX_FILE_BYTES), libraryLimitBytes());
