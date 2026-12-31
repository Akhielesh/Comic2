// Shared tool interface for the agentic chat loop.
//
// Kept separate from registry.ts so the many free-API tool modules can import the
// contract without importing the registry itself (which imports them).

import type { ApiUsage, ChatArtifact, NextRoute } from '../../../../apiTypes.js';
import type { CitedPage } from '../../../../shared/citations.js';
import type { ChatFile } from '../files/chatFiles.js';
import type { PlatformDocsAccess } from './platformDocs.js';
import type { NextStep } from '../capability/nextRoutes.js';
import type { DesignScene } from '../../../../shared/design3d/spec.js';

/**
 * Per-request situational context made available to tools that benefit from it
 * (news region/language, "near me" geocoding, unit defaults).
 */
export interface ToolContext {
  timezone?: string;
  locale?: string;
  units?: 'metric' | 'imperial';
  location?: { city?: string; region?: string; country?: string; lat?: number; lng?: number };
  /** Files attached to the current user turn (base64 data URIs) — read by run_python. */
  attachments?: { name: string; mimeType: string; dataUri: string }[];
  /** The files of this chat with their words, for read_file and for a script whose file did not travel. */
  files?: readonly ChatFile[];
  /** The signed-in user — required for connector tools to scope to THEIR connections. */
  userId?: string;
  /**
   * Server-only: this request's platform-docs answer (ai/tools/platformDocs.ts `platformDocsFor(req)`). The platform
   * tools (email_draft, deck_create) are built only from an answer that module issued and enabled; a value copied
   * from the client (`clientContext.platformDocs`) or any look-alike object is ignored.
   */
  platformDocs?: PlatformDocsAccess;
  /** The user's usage is governed (shares of usage, never '$'). Absent counts as governed. */
  governed?: boolean;
  /**
   * Addresses the user typed in their OWN latest message (never attachments, thread bodies, pasted-text blocks or tool
   * output): the only recipients a platform email draft may pre-fill. Absent: every recipient is shown as a suggestion
   * only.
   */
  userTypedAddresses?: string[];
  /**
   * Addresses inside the pasted-text blocks of that message (ai/tools/platformDocs.ts `addressesPastedIn`): a platform
   * email draft flags them with reason 'pasted' and never pre-fills them.
   */
  pastedAddresses?: string[];
  /**
   * dr-chatlink: this chat's DreamStream switch is on (the request carried its workspace context) for a signed-in
   * person, so comic_status may read their own comics. Absent: it reads nothing.
   */
  dreamstream?: boolean;
  /** The page that asked saves a live board it is given (ChatClientContext.savesBoards). Absent: no tool makes one. */
  savesBoards?: boolean;
  /**
   * The person's own words this turn answers (ai/capability/followUp.ts), never a tool result or an answer of ours.
   * official_page opens only a repository that is written here.
   */
  asked?: string;
  /**
   * Everything the person wrote in this chat, newest first, without the words of files and books. A tool looks a figure
   * up here before it calls it theirs (rent_or_buy). Never logged and never sent on.
   */
  said?: string;
  /**
   * The 3D design this chat already shows, read from the request through shared/design3d readRequestDesign
   * (routes/chat.ts). build_3d_design changes it part by part. Absent: the next design starts from nothing.
   */
  design3d?: DesignScene;
}

export type ToolFailure = 'provider' | 'input' | 'empty' | 'not_configured' | 'not_connected';

export interface ToolExecResult {
  /** Text fed back to the model as the tool result. */
  content: string;
  /** What of `content` an unfinished answer keeps with its chat, when that is not simply its start: a service only lent some of it, or it opens with instructions. */
  kept?: string;
  /** Images to surface in the UI (image search, recipe photos, QR codes, etc.). */
  images?: { url: string; title?: string; thumbnail?: string; source?: string; pageUrl?: string; width?: number; height?: number; license?: string; licenseUrl?: string; author?: string }[];
  /**
   * The pages this answer can stand on. `snippet` is what the page or the search result says, copied (at most 400
   * characters); a tool that read the whole page gives it as `text` instead, and the end of the turn takes the passage
   * the answer used from it. `text` never leaves the server.
   */
  citations?: CitedPage[];
  /** Typed rich-output artifacts (weather, etc.) rendered as components. */
  artifacts?: ChatArtifact[];
  /**
   * The tool ran but did not do what was asked (a script that raised, a service that said no). The step counts as failed
   * and `content` still goes to the model, marked as data. A notice of level 'error' without any card means the same.
   */
  failed?: true;
  /** One short line for the step instead of the start of `content`: for a failure, the real error ("KeyError: 'Close' (line 2)"). */
  summary?: string;
  /** With `failed`: the same call may work a second time (busy, a dropped download). Unset, an identical repeat is not run. */
  retryable?: true;
  /** With `failed`: real output came before the failure (a script that printed, then stopped), so its figures have a source. */
  printed?: true;
  /** A capability gap to surface (degraded mode, missing key, empty result). */
  notice?: { level: 'info' | 'warn' | 'error'; message: string; fix?: string };
  /**
   * The tool ran and did not get what was asked for, and why. A tool that handles its own errors returns normally, so
   * this is the only way the turn can tell a real result from "unavailable": the step counts as failed, a figure in the
   * answer counts as unsourced, and the person gets the next real way to get it.
   * 'provider': the source did not answer (worth another try). 'input': the arguments were wrong. 'empty': the source
   * answered and has nothing. 'not_configured': this server cannot do it. 'not_connected': an account must be linked.
   */
  failure?: ToolFailure;
  /**
   * What this result makes out of date: the very objects (a picture, a card's `data`, a notice) this tool returned
   * earlier in the same turn. A script that is corrected and run again shows its new file, not the new one and the old.
   */
  replaces?: readonly object[];
  /**
   * With `failure`: the real ways to still get it, when they are not the usual ones for this tool. They show as one
   * card under the answer (ai/capability/nextRoutes.ts stepForResult).
   */
  routes?: NextRoute[];
  /** The same with its own title and reason. */
  nextStep?: NextStep;
  /**
   * Provider usage of the model calls this tool made itself (the agent meta-tools: swarm,
   * delegate, deep research). runChat adds it into the turn's usage so the route settles it;
   * it is never shown to the model.
   */
  usage?: ApiUsage;
}

/** What a long tool may say while it is still running. The chat shows it; a caller with no screen gives none. */
export interface ToolLive {
  /** A part of the work started or finished. Each part has its own name, so several can run at once. */
  step(e: { phase: 'start' | 'end'; tool: string; query?: string; ok?: boolean; summary?: string }): void;
  /** A card as it stands now. `slot` is its place in the final `artifacts`: the same slot is the same card on screen. */
  artifact(slot: number, artifact: ChatArtifact): void;
}

export interface ChatTool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute: (args: Record<string, unknown>, signal?: AbortSignal, live?: ToolLive) => Promise<ToolExecResult>;
  /** The turn is over: give back what the tool kept between its calls (run_python's interpreter and files). */
  release?: () => void;
}
