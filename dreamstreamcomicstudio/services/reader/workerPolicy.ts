// The rules the reader's worker is served with (functions/_middleware.ts). A module worker takes its policy from its own
// file's answer, so nothing a file does to a parser can reach the network from there: the worker may load our own parsers
// and that is all. A document's bytes come from the page, and its pictures go back to the page.
/** The worker's build file. */
export const READER_WORKER_FILE = /^\/assets\/reader\.worker-[A-Za-z0-9_-]{8}\.js$/;
export const READER_WORKER_CSP = "default-src 'none'; script-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
