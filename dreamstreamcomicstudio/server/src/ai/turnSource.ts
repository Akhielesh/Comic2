// Which service answers a chat turn, and what the person is told when it is not the one they chose.
//
// The rule: a turn is answered by a source that works. A source or model picked in the chat that cannot answer hands
// the turn to one that can, and the reply says so in one line. Two choices are never left: a provider lock from
// Settings, and "only this model". Free only never moves to a service that is paid.
//
// Pure: routes/chat.ts reads the request, looks the catalog up and applies what is decided here.

import type { CapabilityNotice } from '../../../apiTypes.js';
import { modelKey } from '../../../shared/modelIdentity.js';
import { hasFreeSuffix } from '../../../shared/pricing.js';
import { isTextProvider, providerLabel, TEXT_PROVIDER_IDS } from '../../../shared/providers.js';
import { defaultModelForProvider } from './gateway.js';
import { staticModelsFor } from './providers/staticModels.js';
import type { AIProviderId } from './providers/types.js';
import { isProviderRefused } from './providerCircuit.js';

export type SourceKeys = Partial<Record<string, { key: string | null; byok: boolean }>>;

/** Auto's order when no source is named: the gateways first, then the direct services. */
export const AUTO_PROVIDER_ORDER: AIProviderId[] = [
  'openrouter', 'nvidia', 'openai', 'anthropic', 'gemini', 'deepseek', 'zai', 'minimax', 'tencent', 'xai'
];

/** What a request says about where it may be answered. */
export interface TurnRouting {
  /** The source picked in the chat. */
  asked?: AIProviderId;
  /** Settings → "Lock to one provider". */
  locked?: AIProviderId;
  /** Settings → "Preferred default source". */
  preferred?: AIProviderId;
  /** The model picked in the chat. */
  model?: string;
  /** "Only this model". */
  strict: boolean;
  freeOnly: boolean;
}

const sourceId = (value: unknown): AIProviderId | undefined => {
  const id = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return isTextProvider(id) ? id : undefined;
};

/**
 * The routing a request carries, or null for a client that sends none: such a request is served by the older rule
 * (its headers count, and a named source without a key is refused).
 */
export const readTurnRouting = (body: unknown, opts: { source?: unknown; freeOnly?: boolean } = {}): TurnRouting | null => {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (b.routing !== 'auto' && b.routing !== 'pinned') return null;
  const model = typeof b.model === 'string' ? b.model.trim() : '';
  return {
    asked: sourceId(opts.source),
    locked: sourceId(b.lockedSource),
    preferred: sourceId(b.preferredSource),
    ...(model ? { model } : {}),
    strict: b.onlyThisModel === true && Boolean(model),
    freeOnly: opts.freeOnly === true
  };
};

/** Why the source or model that was chosen did not answer. */
export type MoveReason =
  /** The source has no key here. */
  | 'no-key'
  /** The person turned the source off under Sources. */
  | 'off'
  /** The source turned DreamStream's own key down a moment ago. */
  | 'refused'
  /** Nobody can talk to this model: it checks, routes or draws. */
  | 'not-chat'
  /** The message has a picture and the model cannot see one. */
  | 'blind'
  /** The same, but the picture is an earlier message's: the model goes on without it. */
  | 'without-picture'
  /** Only OpenRouter can run this (a recipe). */
  | 'gateway'
  /** DreamStream's own key has no paid room left for now. */
  | 'capped';

export interface ChosenSource {
  provider: AIProviderId;
  apiKey: string;
  /** Set when the turn left the source it would have used. */
  moved?: { from: AIProviderId; reason: 'no-key' | 'off' | 'refused' };
}

/** The part of a model id that names the model: the same one has another prefix, and sometimes dots, elsewhere. */
const bareKey = (id: string): string => modelKey(id).replace(/^.*\//, '').replace(/\./g, '-');

/** The same model under another service's name. A `:free` id stays its own model. */
export const sameModelElsewhere = (a: string, b: string): boolean => {
  const key = bareKey(a);
  return key !== '' && key === bareKey(b);
};

/** A direct service's own id for a model, when it sells it. */
export const directModelId = (provider: AIProviderId, model: string): string | undefined =>
  staticModelsFor(provider).find((m) => sameModelElsewhere(m.id, model))?.id;

/** Can this service's everyday model look at a picture? The gateways pick their own. */
const defaultSees = (provider: AIProviderId): boolean => {
  if (provider === 'openrouter') return true;
  const id = defaultModelForProvider(provider);
  return Boolean(id && staticModelsFor(provider).find((m) => sameModelElsewhere(m.id, id))?.supportsImageInput);
};

/** NVIDIA lists bare ids: only the name says that a model reads pictures. */
const NVIDIA_SEES = /\b(vl|vlm|vila|neva|vision|llava)\b/i;

/** A direct service's model that cannot see pictures. False when nobody knows. */
export const isBlindDirectModel = (provider: AIProviderId, model: string): boolean => {
  if (provider === 'openrouter') return false;
  if (provider === 'nvidia') return !NVIDIA_SEES.test(model);
  const known = staticModelsFor(provider).find((m) => sameModelElsewhere(m.id, model));
  return Boolean(known) && !known!.supportsImageInput;
};

/** The same service's own model for a message with a picture. */
export const seeingDirectModel = (provider: AIProviderId): string | undefined => {
  const id = defaultModelForProvider(provider);
  const seeing = staticModelsFor(provider).filter((m) => m.supportsImageInput);
  return (seeing.find((m) => id && sameModelElsewhere(m.id, id)) ?? seeing.sort((a, b) => a.pricing.completionPerToken - b.pricing.completionPerToken)[0])?.id;
};

/**
 * The next source a turn may move to. One that serves the very model that was picked comes first, then the person's
 * preferred source, then Auto's order. `sameBilling` keeps the turn on the same purse (a person's own keys, or
 * DreamStream's): what a turn may cost was decided for one of them.
 */
export const nextSource = (
  keys: SourceKeys,
  opts: {
    not: readonly AIProviderId[];
    freeOnly?: boolean;
    model?: string;
    preferred?: AIProviderId;
    sameBilling?: boolean;
    sees?: boolean;
    allow?: (provider: AIProviderId) => boolean;
  }
): { provider: AIProviderId; apiKey: string } | null => {
  const usable = AUTO_PROVIDER_ORDER.filter((id) => {
    const entry = keys[id];
    if (!entry?.key || opts.not.includes(id)) return false;
    // Only the gateway has free models: on every other service the turn would cost something.
    if (opts.freeOnly && id !== 'openrouter') return false;
    if (opts.sameBilling !== undefined && entry.byok !== opts.sameBilling) return false;
    if (!entry.byok && isProviderRefused(id)) return false;
    if (opts.sees && !defaultSees(id)) return false;
    return !opts.allow || opts.allow(id);
  });
  const model = opts.model;
  const best =
    (model ? usable.find((id) => directModelId(id, model)) : undefined) ??
    usable.find((id) => id === opts.preferred) ??
    usable[0];
  return best ? { provider: best, apiKey: keys[best]!.key! } : null;
};

/** The source a turn runs on, or null when the one it may not leave has no key (and when there is none at all). */
export const chooseSource = (
  routing: TurnRouting,
  keys: SourceKeys,
  allowed: (provider: string) => boolean = () => true,
  /** Sources a move takes only when there is no other (one that may not see what this chat holds). */
  avoid: (provider: AIProviderId) => boolean = () => false
): ChosenSource | null => {
  const works = (id: AIProviderId): boolean => Boolean(keys[id]?.key);
  const refused = (id: AIProviderId): boolean => !keys[id]?.byok && isProviderRefused(id);
  const take = (id: AIProviderId): ChosenSource => ({ provider: id, apiKey: keys[id]!.key! });
  const bound = Boolean(routing.locked) || routing.strict;
  const move = (from: AIProviderId, reason: 'no-key' | 'off' | 'refused'): ChosenSource | null => {
    const opts = { not: [from], freeOnly: routing.freeOnly, model: routing.model, preferred: routing.preferred };
    const next = nextSource(keys, { ...opts, allow: (id) => !avoid(id) }) ?? nextSource(keys, opts);
    return next ? { ...next, moved: { from, reason } } : null;
  };
  const missing = (id: AIProviderId): 'no-key' | 'off' => (allowed(id) ? 'no-key' : 'off');

  const { asked, locked, preferred } = routing;
  if (asked && works(asked) && !(refused(asked) && !bound)) return take(asked);
  if (locked) {
    if (!works(locked)) return null;
    return asked && asked !== locked ? { ...take(locked), moved: { from: asked, reason: missing(asked) } } : take(locked);
  }
  if (asked) {
    if (works(asked)) return move(asked, 'refused') ?? take(asked);
    return routing.strict ? null : move(asked, missing(asked));
  }
  // Nothing was picked: the preferred source, then Auto's order. A source that turned our key down a moment ago is
  // passed over while another one works.
  const order = [...(preferred ? [preferred] : []), ...AUTO_PROVIDER_ORDER.filter((id) => id !== preferred)].filter(works);
  if (preferred && !works(preferred)) {
    const next = move(preferred, missing(preferred));
    if (next) return next;
  }
  const first = order[0];
  if (!first) return null;
  if (!refused(first)) return take(first);
  return move(first, 'refused') ?? take(first);
};

/** The locked or asked source of a turn that cannot be answered, and the words for it. */
export const noSourceMessage = (routing: TurnRouting, allowed: (provider: string) => boolean = () => true): { message: string; source?: AIProviderId; locked?: true } => {
  const { locked, asked, strict } = routing;
  const held = locked ?? (strict ? asked : undefined);
  if (held) {
    const name = providerLabel(held);
    const why = allowed(held) ? `there is no ${name} key to use` : `${name} is turned off under Sources`;
    return locked
      ? { message: `Settings keeps this chat on ${name}, and ${why}. Add a key, or answer this one with Auto.`, source: held, locked: true }
      : { message: `You asked for this model only, and ${why}. Add a key, or let another model answer.`, source: held };
  }
  if (routing.freeOnly && TEXT_PROVIDER_IDS.some((id) => id !== 'openrouter')) {
    return { message: 'No free model can be reached from here right now. Turn off Free only, or add an OpenRouter key in Settings, API keys.' };
  }
  return { message: 'No AI service is set up for this chat yet. Add a key in Settings, API keys, and send this again.' };
};

// ── What the reply says about it ────────────────────────────────────────────────────────────────

/** One move of a turn: who was chosen, and why somebody else answers. */
export interface TurnMove {
  reason: MoveReason;
  /** The model that was picked, when it was a model that could not answer. */
  model?: string;
  /** The source that was left. */
  source?: AIProviderId;
}

/** What answered: enough to say it, and on whose bill. */
export interface AnsweredBy {
  provider: string;
  model: string;
  /** Asked with the person's own key. */
  own: boolean;
}

/** The name of a model a direct service sells. */
const directName = (id: string): string | undefined => {
  for (const provider of TEXT_PROVIDER_IDS) {
    const name = staticModelsFor(provider).find((m) => sameModelElsewhere(m.id, id))?.name;
    if (name) return name;
  }
  return undefined;
};

export const SOURCE_NOTICE_TOOL = 'chat_source';

/** "on your own OpenRouter key" when the turn spent that, "on your DreamStream usage" when it spent the allowance. */
const billedTo = (by: AnsweredBy): string =>
  hasFreeSuffix(by.model) ? '' : by.own ? ` on your own ${providerLabel(by.provider)} key` : ' on your DreamStream usage';

/** The line under a reply that came from somewhere else than was chosen, and how to change it. */
export const movedNotice = (move: TurnMove, by: AnsweredBy, nameOf: (model: string) => string | undefined = () => undefined): CapabilityNotice => {
  const said = (id: string) => nameOf(id) || directName(id) || id;
  const answered = said(by.model);
  const picked = move.model ? said(move.model) : 'The model you picked';
  const at = new Date().toISOString();
  const line = (message: string, fix: string): CapabilityNotice => ({ tool: SOURCE_NOTICE_TOOL, level: 'info', message, fix, at });
  const from = move.source ? providerLabel(move.source) : '';
  const through = `${answered} answered through ${providerLabel(by.provider)}${billedTo(by)}`;
  switch (move.reason) {
    case 'no-key':
      return line(`There is no ${from} key to use here, so ${through}.`, `Add a ${from} key in Settings, API keys, or pick another model for this chat.`);
    case 'off':
      return line(`${from} is turned off under Sources, so ${through}.`, `Turn ${from} on in Settings, Sources, or pick another model for this chat.`);
    case 'refused':
      return line(`${from} is not answering DreamStream right now, so ${through}.`, 'Nothing to change. It goes back by itself when the service works again.');
    case 'not-chat':
      return line(`${picked} is not made for chatting, so ${answered} answered instead.`, 'Pick a chat model for this chat, or leave it on Auto.');
    case 'blind':
      return line(`${picked} cannot see pictures, so ${move.source && move.source !== by.provider ? through : `${answered} answered this one`}.`, 'Pick a model marked "Reads pictures" to keep one model for the whole chat.');
    case 'without-picture':
      return line(`${picked} cannot see pictures, so it answered without the one sent earlier.`, 'To ask about the picture, pick a model marked "Reads pictures", or use Auto.');
    case 'gateway':
      return line(`Recipes run through OpenRouter only, so ${answered} answered${billedTo(by)}.`, `To use ${from || 'the service you picked'}, ask in the chat instead of running the recipe.`);
    case 'capped':
      return line(
        move.model
          ? `${picked} is not available on DreamStream's shared key right now, so ${answered}, a free model, answered.`
          : `DreamStream's shared key has no room for paid models right now, so ${answered}, a free model, answered.`,
        `Try ${move.model ? 'it' : 'the full models'} again later, or add your own key in Settings, API keys.`
      );
  }
};

/** Stands where an older picture was, for a model that cannot see it. */
export const PICTURE_SENT_EARLIER = '[A picture was sent here earlier. You cannot see it. If it matters, say so and never describe it.]';
