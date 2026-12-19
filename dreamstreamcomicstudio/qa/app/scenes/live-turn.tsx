// QA scene `live-turn` (liveturn LT-2; the scene contract is in qa/app/index.tsx): the Director's turn survives leaving
// the comic. The real studio controller (useStudio) runs over a fake transport that streams a scripted turn:
//
//   1. The page opens on the comic, still, as the studio opens. "Send the sample message" sends one message: the
//      Director reads the brief and starts planning (one live line names the step under way, else "Thinking…").
//   2. "Settings" unmounts the studio, as App does when you open Settings, My comics or another comic. While you are
//      there the Director finishes planning and starts checking the cast: the stream keeps reading, held by
//      components/comicstudio/live/studioStreams.ts.
//   3. "Comic" mounts a new studio for the same comic: the live line is back on the step under way (the steps that
//      finished while you were away land in the reply's receipt).
//   4. "Let the Director finish" streams the reply in. The last line names the moments an alert would hear.
//
// `?step=start` sends at once (step 1 done), `?step=away` opens on step 2 and `?step=back` on step 3 (each plays the
// earlier steps first), so a screenshot needs no clicks. Without a step nothing changes until a press, so the layout
// smoke measures a page that starts still under reduced motion (the composer's controls change state once a turn
// runs). The studio column clips its overflow as the studio's own root does (ComicStudio.tsx). Nothing reaches the
// network and nothing spends: the "server" lives in this page, and so do its timers.
//
// Keep talking while it works (ag-queue, live-agent.md § Up next): "Who is signed in" picks the caps the comic loads
// with. "Live agent off" sends none (the way back: every live-agent stage off). "A creator" (`?who=member`) is a creator
// who is not an admin, on the production stages (COMIC_LIVE_QUEUE, COMIC_STEER and COMIC_CONFLICT_GUARD are `all`):
// the composer never locks while the Director works, "Add a note while it works" puts a note in Up next, and its
// "Add to this" steers it into the running turn, which reads it and says so in the reply (one turn, never a Stop).
// `?step=queued` plays to the note waiting in Up next, `?step=added` on to the note added to the turn (both as a creator).

import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, HEADING, INK, MUTED, OVERLINE, RADIUS_PANEL } from '../../../components/chat/studioDesign';
import { Button, Segmented } from '../../../components/ds';
import { applyOps, type DocOp } from '../../../shared/comic/ops';
import type { ComicDoc, RenderState } from '../../../shared/comic/doc';
import type { SteerRequest, SteerResponse, StreamRequest, StudioEvent } from '../../../shared/comic/events';
import { DEFAULT_CAPS, LIVE_FLAG_ENV, liveCapsFromEnv, type StudioCaps } from '../../../shared/comic/capabilities';
import { ConversationPane } from '../../../components/comicstudio/conversation/ConversationPane';
import { useStudio, type StudioTransport } from '../../../components/comicstudio/useStudio';
import { StudioApiError } from '../../../components/comicstudio/studioApi';
import { subscribeStudioMoments, type StudioMoment } from '../../../components/comicstudio/live/studioStreams';
import { QA_NOW, makeQaDoc, qaImagePaths } from '../../../components/comicstudio/testing/qaFixtures';
import { qaImageUrl } from '../../../components/comicstudio/testing/qaController';
import type { QaAppScene } from '../index';

const PROJECT_ID = 'proj_qa_live_turn';
const SAMPLE_MESSAGE = 'Plan a rooftop chase in six pages, ending on the roof.';
const REPLY_ID = 'lt_reply';
const REPLY_PARTS = ['Here is the plan: ', 'six pages in the rain, ', 'the chase crosses three rooftops, ', 'and it ends with the two of them back to back on the roof.'];
const STEP_MS = 160;
const NOTE = 'Make it night instead.';

type Phase = 'idle' | 'planning' | 'checking' | 'replying' | 'done';
type View = 'comic' | 'settings';
type Step = 'still' | 'start' | 'away' | 'back' | 'queued' | 'added';
/** Who the comic loads for: no live-agent caps (every stage off), or a creator who is not an admin on production's. */
type Who = 'off' | 'member';

/** Production's live-agent stages (api-proxy/wrangler.jsonc vars since ag-queue), read for someone who is not an admin. */
const PRODUCTION_STAGES = { [LIVE_FLAG_ENV.queue]: 'all', [LIVE_FLAG_ENV.steer]: 'all', [LIVE_FLAG_ENV.conflicts]: 'all' };
const MEMBER_CAPS: StudioCaps = { ...DEFAULT_CAPS, admin: false, ...liveCapsFromEnv(PRODUCTION_STAGES, false) };

/** What the scene's server saw (window.__qaLiveTurn; the scene test reads it). */
export interface LiveTurnRecord {
  /** Message streams opened: one per Director turn. */
  turns: number;
  /** Notes added to a running turn. */
  steered: string[];
  /** Stops the studio sent. */
  stops: number;
}

declare global {
  interface Window {
    __qaLiveTurn?: { record: () => LiveTurnRecord };
  }
}

/** A render the fixture left queued or drawing, as finished. */
const settled = <R extends RenderState>(r: R): R => (r.status === 'queued' || r.status === 'rendering' ? { ...r, status: 'ready' } : r);

/** A pretend backend for one page: the doc it holds, the one open message stream, and the script. */
class ScriptedServer {
  doc: ComicDoc;
  phase: Phase = 'idle';
  private stream: { emit: (e: StudioEvent) => void; end: () => void } | null = null;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private listeners = new Set<() => void>();
  readonly record: LiveTurnRecord = { turns: 0, steered: [], stops: 0 };

  constructor(private readonly who: Who) {
    const base = makeQaDoc('lake-1p');
    // Nothing drawing: the only live work on this page is the Director's turn.
    this.doc = {
      ...base,
      id: PROJECT_ID,
      conversation: [],
      pages: base.pages.map((p) => ({ ...p, render: settled(p.render) })),
      cast: base.cast.map((c) => ({ ...c, sheet: settled(c.sheet) })),
      places: base.places.map((p) => ({ ...p, sheet: settled(p.sheet) })),
      style: { ...base.style, options: base.style.options.map((o) => ({ ...o, render: settled(o.render) })) },
      cover: { ...base.cover, render: settled(base.cover.render) }
    };
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  dispose(): void {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers.clear();
  }

  private setPhase(phase: Phase): void {
    this.phase = phase;
    this.listeners.forEach((fn) => fn());
  }

  private later(ms: number, fn: () => void): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  private commit(ops: DocOp[]): number {
    const rev = this.doc.rev + 1;
    this.doc = { ...applyOps(this.doc, ops, QA_NOW + rev), rev };
    this.stream?.emit({ type: 'ops', rev, ops });
    return rev;
  }

  private step(id: string, label: string, phase: 'start' | 'end'): void {
    this.stream?.emit({ type: 'activity', id, label, phase, ...(phase === 'end' ? { ok: true } : {}) });
  }

  /** The person left the comic: the Director finishes planning and starts checking the cast meanwhile. */
  away(): void {
    if (this.phase !== 'planning') return;
    this.later(STEP_MS * 2, () => {
      this.step('lt_plan', 'Planning six pages', 'end');
      this.step('lt_cast', 'Checking the cast', 'start');
      this.setPhase('checking');
    });
  }

  /** "Let the Director finish": the reply streams in, lands, and the turn closes. */
  finish(): void {
    if (this.phase !== 'planning' && this.phase !== 'checking') return;
    const wasChecking = this.phase === 'checking';
    this.setPhase('replying');
    if (wasChecking) this.step('lt_cast', 'Checking the cast', 'end');
    else this.step('lt_plan', 'Planning six pages', 'end');
    // A note added to this turn is read before the reply (the server's extra round), and the reply says so.
    const parts = this.record.steered.length ? [...REPLY_PARTS, ` I read your note while I worked (“${this.record.steered.join(' ')}”) and folded it in.`] : REPLY_PARTS;
    parts.forEach((text, i) => this.later(STEP_MS * (i + 1), () => this.stream?.emit({ type: 'delta', msgId: REPLY_ID, text })));
    this.later(STEP_MS * (parts.length + 2), () => {
      this.commit([{ op: 'message', msg: { id: REPLY_ID, role: 'assistant', text: parts.join(''), at: QA_NOW + 50 } }]);
      this.stream?.emit({ type: 'done', rev: this.doc.rev, spentUsd: 0 });
      this.stream?.end();
      this.stream = null;
      this.setPhase('done');
    });
  }

  /**
   * POST /steer, as the server answers it: a note while the turn runs is committed as a steered message the turn reads;
   * with no turn running it is NOT_RUNNING (the studio then keeps the note first in Up next).
   */
  readonly steer = async (_id: string, req: SteerRequest): Promise<SteerResponse> => {
    if (!this.stream || (this.phase !== 'planning' && this.phase !== 'checking')) {
      throw new StudioApiError('conflict', 'The director just finished this step.', { status: 409, code: 'NOT_RUNNING' });
    }
    this.record.steered.push(req.text);
    const msgId = `lt_note_${this.record.steered.length}`;
    this.commit([{ op: 'message', msg: { id: msgId, role: 'user', text: req.text, at: QA_NOW + 20 + this.record.steered.length, steered: true } }]);
    return { ok: true, msgId };
  };

  readonly transport: StudioTransport = {
    // "Live agent off" loads with no caps (an older server, or every stage off); "A creator" with production's.
    loadStudioProject: async () => ({ doc: this.doc, urls: this.sign(qaImagePaths(this.doc)), ...(this.who === 'member' ? { caps: MEMBER_CAPS } : {}) }),
    signStudioUrls: async (_id: string, paths: string[]) => this.sign(paths),
    cancelStudio: async () => {
      this.record.stops += 1;
      this.dispose();
      // As the server does: a stopped turn ends with an ordinary `done`, never an error.
      this.stream?.emit({ type: 'done', rev: this.doc.rev, spentUsd: 0 });
      this.stream?.end();
      this.stream = null;
      this.setPhase('done');
    },
    streamStudio: (_id: string, req: StreamRequest, onEvent: (e: StudioEvent) => void, signal?: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new StudioApiError('aborted', 'Cancelled.')), { once: true });
        if (req.kind !== 'message') {
          // Edits save at once; any other action has nothing to do in this scene.
          onEvent({ type: 'hello', rev: this.doc.rev, turnId: 'qa_action' });
          if (req.action.type === 'patch' && Array.isArray(req.action.ops)) {
            const rev = this.doc.rev + 1;
            this.doc = { ...applyOps(this.doc, req.action.ops, QA_NOW + rev), rev };
            onEvent({ type: 'ops', rev, ops: req.action.ops, origin: 'user' });
          }
          onEvent({ type: 'done', rev: this.doc.rev, spentUsd: 0 });
          resolve();
          return;
        }
        this.record.turns += 1;
        this.stream = { emit: onEvent, end: resolve };
        this.later(STEP_MS, () => onEvent({ type: 'hello', rev: this.doc.rev, turnId: 'qa_turn_1' }));
        this.later(STEP_MS * 2, () => this.commit([{ op: 'message', msg: { id: 'lt_user', role: 'user', text: req.text, at: QA_NOW + 10 } }]));
        this.later(STEP_MS * 3, () => this.step('lt_read', 'Reading your brief', 'start'));
        this.later(STEP_MS * 6, () => {
          this.step('lt_read', 'Reading your brief', 'end');
          this.step('lt_plan', 'Planning six pages', 'start');
          this.setPhase('planning');
        });
      })
  };

  private sign(paths: string[]): Record<string, string> {
    const out: Record<string, string> = {};
    for (const p of paths) {
      const url = qaImageUrl(p, 'svg');
      if (url) out[p] = url;
    }
    return out;
  }
}

/** What the page asked the studio to do, once each per page (a remount after Settings never does it again). */
interface Asked {
  sent: boolean;
  noted: boolean;
  added: boolean;
}

/** The studio, mounted only while the comic is the view (as in App): leaving unmounts it. */
const StudioView: React.FC<{
  server: ScriptedServer;
  asked: React.MutableRefObject<Asked>;
  sendWanted: boolean;
  noteWanted: boolean;
  addWanted: boolean;
  onSent: () => void;
}> = ({ server, asked, sendWanted, noteWanted, addWanted, onSent }) => {
  const studio = useStudio(PROJECT_ID, { transport: server.transport, steerStudio: server.steer });
  const sendRef = useRef(studio.send);
  sendRef.current = studio.send;
  const sendNowRef = useRef(studio.sendNow);
  sendNowRef.current = studio.sendNow;
  const onSentRef = useRef(onSent);
  onSentRef.current = onSent;
  const loaded = !!studio.doc;
  const working = !!studio.messageBusy;
  const firstQueued = studio.queueSteers ? studio.queue?.[0]?.id : undefined;
  // The sample message goes once per page, once it is asked for and the comic has loaded.
  useEffect(() => {
    if (!loaded || !sendWanted || asked.current.sent) return;
    asked.current.sent = true;
    onSentRef.current();
    void sendRef.current(SAMPLE_MESSAGE);
  }, [loaded, sendWanted, asked]);
  // A note typed while the Director works: the box never locks, the note waits in Up next.
  useEffect(() => {
    if (!loaded || !noteWanted || !working || asked.current.noted) return;
    asked.current.noted = true;
    void sendRef.current(NOTE);
  }, [loaded, noteWanted, working, asked]);
  // `?step=added`: the note's "Add to this", as the person would press it.
  useEffect(() => {
    if (!addWanted || !firstQueued || asked.current.added) return;
    asked.current.added = true;
    void sendNowRef.current?.(firstQueued);
  }, [addWanted, firstQueued, asked]);
  return (
    // As the studio itself does (ComicStudio.tsx): the pane mounts once the comic has loaded (a still line until then,
    // so the composer never fades from its loading state), and the root clips its overflow, so the composer's chip
    // strip never widens the page on a phone in landscape while it first measures itself.
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      {loaded ? (
        <ConversationPane studio={studio} />
      ) : (
        <p role="status" className={cn('m-0 px-4 py-6 text-center text-[length:var(--ds-text-sm)]', MUTED)}>
          Opening the comic…
        </p>
      )}
    </div>
  );
};

const SettingsView: React.FC = () => (
  <section aria-labelledby="lt-settings-title" className={cn('mx-auto mt-6 w-full max-w-3xl min-w-0 border border-[var(--ds-hairline-soft)] p-6', RADIUS_PANEL)}>
    <h2 id="lt-settings-title" className={cn('m-0 text-[length:var(--ds-text-base)]', HEADING)}>
      Settings
    </h2>
    <p className={cn('m-0 mt-2 text-[length:var(--ds-text-sm)]', MUTED)}>The comic is closed here. Its Director keeps working; go back to see where it got to.</p>
  </section>
);

const MOMENT_WORDS: Record<StudioMoment['phase'], string> = { replied: 'The Director replied', settled: 'The work settled' };

const momentLine = (m: StudioMoment): string => (m.phase === 'settled' ? `${MOMENT_WORDS.settled} (${m.outcome ?? 'done'})` : MOMENT_WORDS.replied);

const search = (): URLSearchParams => new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);

const wantedStep = (): Step => {
  const v = search().get('step');
  return v === 'start' || v === 'away' || v === 'back' || v === 'queued' || v === 'added' ? v : 'still';
};

/** `?who=member`, or a step that needs Up next (`queued`, `added`): a creator on production's stages. */
const wantedWho = (): Who => {
  const step = wantedStep();
  return search().get('who') === 'member' || step === 'queued' || step === 'added' ? 'member' : 'off';
};

function LiveTurnScene() {
  const [first] = useState(wantedWho);
  const [who, setWho] = useState<Who>(first);
  // A new "Who" is a new page: a fresh server and studio. The URL's step plays only for the Who it opened with.
  return <LiveTurnPage key={who} who={who} step={who === first ? wantedStep() : 'still'} onWho={setWho} />;
}

const LiveTurnPage: React.FC<{ who: Who; step: Step; onWho: (who: Who) => void }> = ({ who, step, onWho }) => {
  const [server] = useState(() => new ScriptedServer(who));
  const [view, setView] = useState<View>('comic');
  const [phase, setPhase] = useState<Phase>(server.phase);
  const [heard, setHeard] = useState<string[]>([]);
  const askedRef = useRef<Asked>({ sent: false, noted: false, added: false });
  // Without a step the page stays still until "Send the sample message"; any step sends at once.
  const [sendWanted, setSendWanted] = useState(step !== 'still');
  const [sent, setSent] = useState(false);
  const [noteWanted, setNoteWanted] = useState(step === 'queued' || step === 'added');
  const member = who === 'member';

  useEffect(() => server.onChange(() => setPhase(server.phase)), [server]);
  useEffect(() => () => server.dispose(), [server]);
  useEffect(() => subscribeStudioMoments((m) => m.projectId === PROJECT_ID && setHeard((list) => [...list, momentLine(m)].slice(-4))), []);
  useEffect(() => {
    window.__qaLiveTurn = { record: () => ({ ...server.record, steered: [...server.record.steered] }) };
    return () => {
      delete window.__qaLiveTurn;
    };
  }, [server]);

  // ?step=away / ?step=back: play the earlier steps without clicks.
  useEffect(() => {
    if (step !== 'away' && step !== 'back') return;
    if (phase === 'planning' && view === 'comic') {
      setView('settings');
      server.away();
    } else if (step === 'back' && phase === 'checking' && view === 'settings') {
      setView('comic');
    }
  }, [step, phase, view, server]);

  const go = (next: View) => {
    setView(next);
    if (next === 'settings') server.away();
  };
  const canFinish = phase === 'planning' || phase === 'checking';

  return (
    <main aria-labelledby="live-turn-title" className={cn('flex h-[100dvh] min-h-0 min-w-0 flex-col', CANVAS_BG, INK)}>
      <header className="mx-auto flex w-full min-w-0 max-w-3xl shrink-0 flex-col gap-3 px-4 pb-3 pt-4 sm:px-6">
        <div className="flex min-w-0 flex-col gap-1">
          <p className={cn('m-0', OVERLINE)}>Director chat</p>
          <h1 id="live-turn-title" className={cn('m-0 text-[length:var(--ds-text-lg)]', HEADING)}>
            Leave mid-turn and come back
          </h1>
          <p className={cn('m-0 text-[length:var(--ds-text-sm)]', MUTED)}>
            Open Settings while the Director is planning, then go back to the comic: the steps and the thinking line are still there, and the reply streams in.
            {member && ' As a creator, add a note while it works: it waits in Up next, and Add to this hands it to the Director without stopping anything.'}
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Segmented<Who>
            label="Who is signed in"
            className="w-64 shrink-0"
            value={who}
            onChange={onWho}
            options={[
              { value: 'off', label: 'Live agent off' },
              { value: 'member', label: 'A creator' }
            ]}
          />
          <Segmented<View>
            label="Where you are"
            className="w-52 shrink-0"
            value={view}
            onChange={go}
            options={[
              { value: 'comic', label: 'Comic' },
              { value: 'settings', label: 'Settings' }
            ]}
          />
          <Button variant="outline" size="sm" disabled={sendWanted || sent || view !== 'comic'} onClick={() => setSendWanted(true)}>
            Send the sample message
          </Button>
          {member && (
            <Button variant="outline" size="sm" disabled={noteWanted || !canFinish || view !== 'comic'} onClick={() => setNoteWanted(true)}>
              Add a note while it works
            </Button>
          )}
          <Button variant="outline" size="sm" disabled={!canFinish} onClick={() => server.finish()}>
            Let the Director finish
          </Button>
        </div>
        <p aria-live="polite" data-qa-live-moments="" className={cn('m-0 min-w-0 text-[length:var(--ds-text-xs)] [overflow-wrap:anywhere]', MUTED)}>
          {heard.length ? `What an alert would hear: ${heard.join(' · ')}` : 'What an alert would hear: nothing yet'}
        </p>
      </header>
      {view === 'comic' ? (
        <StudioView
          server={server}
          asked={askedRef}
          sendWanted={sendWanted}
          noteWanted={noteWanted && canFinish}
          addWanted={step === 'added' && canFinish}
          onSent={() => setSent(true)}
        />
      ) : (
        <SettingsView />
      )}
    </main>
  );
};

const scene: QaAppScene = { id: 'live-turn', title: 'Director turn: leave mid-turn and come back', Scene: LiveTurnScene };
export default scene;
