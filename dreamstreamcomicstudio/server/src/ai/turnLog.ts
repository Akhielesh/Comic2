// The answer of a streamed turn, kept for a short time so that a dropped connection or a reload can pick it up
// where it is instead of asking (and paying) again.
//
// Who may read it: the client makes up a random run id and sends it with the turn (ChatRequest.runId); the run is
// kept under that id AND the signed-in person, so nobody else can open it, and it lives in this process's memory only.
//
// What is kept is what the page needs to show the turn as it stands, not every event: the words so far in one piece
// (a `reset` empties them), one entry per card, the last status. Once the final answer is there it stands for the
// words and the cards. Nothing here runs on a clock except one unref'd timer per run that nobody is watching.
//
// Which part ends a turn: Stop, deleting the chat and signing out call `stopTurnRun`. A closed connection does not:
// the run goes on inside the hold it was given, and settles as it would have. A restart gives it a little time, then
// stops it too (drainTurns): the kept answer goes with this process, its cost does not.

import type { Response } from 'express';

export const RUN_ID = /^[A-Za-z0-9_-]{16,64}$/;

/** How long a finished answer waits for its person. */
export const KEEP_FINISHED_MS = 15 * 60_000;
/** A run nobody is connected to ends by itself after this long, whatever it is doing. */
export const MAX_UNWATCHED_MS = 10 * 60_000;
/** Cards kept while a turn is still running; past this they come with the final answer instead. */
export const MAX_RUNNING_CHARS = 1_500_000;
/** Finished answers kept for one person, and for everyone together. The newest always stays. */
export const MAX_PER_PERSON = 6;
export const MAX_TOTAL_CHARS = 24_000_000;
/** A Stop that arrives before the turn it names is remembered this long. */
const EARLY_STOP_MS = 2 * 60_000;
const MAX_EARLY_STOPS = 500;

type Entry = { event: string; data: string; key?: string };
type Sink = Pick<Response, 'write' | 'end' | 'writableEnded' | 'destroyed'>;

const line = (event: string, data: string): string => `event: ${event}\ndata: ${data}\n\n`;
const gone = (res: Sink): boolean => res.writableEnded || res.destroyed;

export class TurnRun {
  private entries: Entry[] = [];
  private words = '';
  private thoughts = '';
  private latest = new Map<string, string>();
  private ending?: Entry;
  private watchers = new Set<Sink>();
  private unwatched?: ReturnType<typeof setTimeout>;
  private onDone: (() => void)[] = [];
  finishedAt?: number;

  constructor(
    readonly key: string,
    readonly person: string,
    private readonly controller: AbortController
  ) {}

  get chars(): number {
    return (
      this.entries.reduce((n, e) => n + e.data.length, 0) + this.words.length + this.thoughts.length + (this.ending?.data.length ?? 0)
    );
  }

  /** Keep one event of the stream and pass it to everyone who joined later. */
  record(event: string, data: unknown): void {
    if (this.finishedAt !== undefined) return;
    const text = JSON.stringify(data);
    this.keep(event, data as Record<string, unknown>, text);
    for (const res of this.watchers) if (!gone(res)) res.write(line(event, text));
  }

  private keep(event: string, data: Record<string, unknown>, text: string): void {
    if (event === 'delta') this.words += String(data?.content ?? '');
    else if (event === 'reasoning') this.thoughts += String(data?.reasoning ?? '');
    else if (event === 'reset') {
      this.words = '';
      this.thoughts = '';
    } else if (event === 'status' || event === 'trace') this.latest.set(event, text);
    else if (event === 'final' || event === 'error' || event === 'refused') {
      this.ending = { event, data: text };
      if (event !== 'final') return;
      this.words = '';
      if (data?.reasoning) this.thoughts = '';
      this.entries = this.entries.filter((e) => e.event !== 'artifact');
    } else if (event === 'artifact') {
      const key = String(data?.key ?? '');
      const at = this.entries.findIndex((e) => e.event === 'artifact' && e.key === key);
      if (at < 0 && this.chars + text.length > MAX_RUNNING_CHARS) return;
      if (at < 0) this.entries.push({ event, data: text, key });
      else this.entries[at] = { event, data: text, key };
    } else this.entries.push({ event, data: text });
  }

  /** The turn as it stands, in the order a page reads it. */
  snapshot(): string {
    const done = this.entries.filter((e) => e.event === 'answer_done');
    const before = this.entries.filter((e) => e.event !== 'answer_done');
    const status = this.ending ? undefined : this.latest.get('status');
    const trace = this.latest.get('trace');
    return [
      line('resumed', JSON.stringify({ running: this.finishedAt === undefined })),
      ...before.map((e) => line(e.event, e.data)),
      ...(trace ? [line('trace', trace)] : []),
      ...(this.thoughts ? [line('reasoning', JSON.stringify({ reasoning: this.thoughts }))] : []),
      ...(status ? [line('status', status)] : []),
      ...(this.words ? [line('delta', JSON.stringify({ content: this.words }))] : []),
      ...done.map((e) => line(e.event, e.data)),
      ...(this.ending ? [line(this.ending.event, this.ending.data)] : [])
    ].join('');
  }

  /** Send the turn so far, then everything still to come. Ends the response when the turn is over. */
  follow(res: Response): void {
    res.write(this.snapshot());
    if (this.finishedAt !== undefined) {
      res.end();
      return;
    }
    this.watchers.add(res);
    clearTimeout(this.unwatched);
    res.on('close', () => {
      this.watchers.delete(res);
      this.left();
    });
  }

  /** The connection that started the turn has closed: the turn goes on. */
  left(): void {
    if (this.finishedAt !== undefined || this.watchers.size) return;
    clearTimeout(this.unwatched);
    this.unwatched = setTimeout(() => this.stop(), MAX_UNWATCHED_MS);
    this.unwatched.unref?.();
  }

  whenDone(fn: () => void): void {
    if (this.finishedAt !== undefined) fn();
    else this.onDone.push(fn);
  }

  /** The turn is over and settled. An answer stays for a while; a turn that said nothing is forgotten. */
  finish(): void {
    if (this.finishedAt !== undefined) return;
    this.finishedAt = Date.now();
    clearTimeout(this.unwatched);
    for (const res of this.watchers) if (!gone(res)) res.end();
    this.watchers.clear();
    this.onDone.forEach((fn) => fn());
    this.onDone = [];
    if (!this.ending || this.controller.signal.aborted) forget(this);
    else trim();
  }

  stop(): void {
    this.controller.abort();
    forget(this);
  }
}

const runs = new Map<string, TurnRun>();
const earlyStops = new Map<string, number>();

const forget = (run: TurnRun): void => {
  if (runs.get(run.key) === run) runs.delete(run.key);
};

/** Drop what has waited too long, then the oldest finished answers past the caps. */
const trim = (now = Date.now()): void => {
  const finished = [...runs.values()].filter((r) => r.finishedAt !== undefined).sort((a, b) => b.finishedAt! - a.finishedAt!);
  const perPerson = new Map<string, number>();
  let total = 0;
  for (const run of finished) {
    const mine = (perPerson.get(run.person) ?? 0) + 1;
    perPerson.set(run.person, mine);
    total += run.chars;
    const newest = run === finished[0];
    if (now - run.finishedAt! > KEEP_FINISHED_MS || (!newest && (mine > MAX_PER_PERSON || total > MAX_TOTAL_CHARS))) forget(run);
  }
  for (const [key, at] of earlyStops) if (now - at > EARLY_STOP_MS || earlyStops.size > MAX_EARLY_STOPS) earlyStops.delete(key);
};

const keyOf = (person: unknown, runId: unknown): string | null =>
  typeof person === 'string' && person && typeof runId === 'string' && RUN_ID.test(runId) ? `${person}:${runId}` : null;

const bySignal = new WeakMap<AbortSignal, TurnRun>();
/** The kept run behind a turn's stop signal (routes/chat.ts stopOnClose), if it has one. */
export const turnRunOf = (stop: AbortSignal | undefined): TurnRun | undefined => (stop ? bySignal.get(stop) : undefined);

/** Start keeping a turn. Null without a person or a proper run id: the turn then ends with its connection. */
export const openTurnRun = (person: unknown, runId: unknown, controller: AbortController): TurnRun | null => {
  const key = keyOf(person, runId);
  if (!key) return null;
  trim();
  if (earlyStops.delete(key)) controller.abort();
  const run = new TurnRun(key, String(person), controller);
  bySignal.set(controller.signal, run);
  if (!controller.signal.aborted) runs.set(key, run);
  return run;
};

/** The person's own run, while it is still here. */
export const findTurnRun = (person: unknown, runId: unknown): TurnRun | undefined => {
  trim();
  const key = keyOf(person, runId);
  return key ? runs.get(key) : undefined;
};

/** End the person's own run. One that has not reached this process yet is ended when it does. */
export const stopTurnRun = (person: unknown, runId: unknown): boolean => {
  trim();
  const key = keyOf(person, runId);
  if (!key) return false;
  const run = runs.get(key);
  if (run) run.stop();
  else earlyStops.set(key, Date.now());
  return Boolean(run);
};

// ── When this process has to go ─────────────────────────────────────────────────────────────────

/** Every turn this process is working on, kept or not, with the moment it is over and settled. */
const working = new Map<AbortController, Promise<void>>();

/** A turn has started. Call what comes back when it is over. */
export const turnStarted = (controller: AbortController): (() => void) => {
  let over!: () => void;
  working.set(controller, new Promise<void>((resolve) => (over = resolve)));
  return () => {
    working.delete(controller);
    over();
  };
};

/**
 * A restart: turns still running get `graceMs` to finish, also those nobody is connected to. The rest are stopped then,
 * so each settles what it has spent; ended with the process, their cost would never be written down. Resolves when every
 * turn is over.
 */
export const drainTurns = async (graceMs: number): Promise<void> => {
  let late = false;
  const stopAll = () => {
    late = true;
    for (const controller of working.keys()) controller.abort();
  };
  const timer = setTimeout(stopAll, Math.max(0, graceMs));
  while (working.size) {
    await Promise.all(working.values());
    // One that was on its way in when the wait began.
    if (late) stopAll();
  }
  clearTimeout(timer);
};

export const __resetTurnRunsForTests = (): void => {
  for (const run of runs.values()) run.stop();
  runs.clear();
  earlyStops.clear();
  working.clear();
};
