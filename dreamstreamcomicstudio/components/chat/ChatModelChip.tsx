import React, { useEffect, useState } from 'react';
import { ChevronDown, KeyRound, Lock, Wand2 } from 'lucide-react';
import { spokenModelName } from '../../shared/modelIdentity';
import { getProviderDef } from '../../shared/providers';
import { ProviderLogo, hasProviderLogo } from '../providerLogos';
import { sourceShortLabel } from '../../services/modelCatalog';
import { getActiveKey, usageFraction, isModelSourceUsable, API_KEYS_CHANGED, type ApiKeyProvider } from '../../services/apiKeys';
import { knownModelTrouble, subscribeModelHealth } from '../../services/modelHealth';
import { cn } from '../../lib/utils';
import { DENSITY, FOCUS_RING, INK, MUTED, TRANSITION, TWO_LINE_TEXT } from './studioDesign';

interface ChatModelChipProps {
  modelId: string | null;
  modelName?: string | null;
  source?: string | null;
  autoMode?: boolean;
  lockedSource?: string | null;
  /** In Auto, the model that gave this chat's latest answer. */
  lastAnsweredBy?: string;
  /**
   * The model locked in Settings when it answers THIS chat (applyLockedChatModel: an Auto chat, or one with no pinned
   * model). The chip then names it, never "Auto".
   */
  locked?: { id: string; name: string; source: string } | null;
  onClick: () => void;
}

/**
 * Who answers this chat, in the message box: the model's name, and beside it the one thing worth knowing before you
 * send. A missing key or a model in trouble says so at every width; the rest gives way first on a narrow screen.
 */
export const ChatModelChip: React.FC<ChatModelChipProps> = ({ modelId, modelName, source, autoMode, lockedSource, lastAnsweredBy, locked, onClick }) => {
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    window.addEventListener(API_KEYS_CHANGED, bump);
    window.addEventListener('focus', bump);
    const unhear = subscribeModelHealth(bump);
    return () => {
      unhear();
      window.removeEventListener(API_KEYS_CHANGED, bump);
      window.removeEventListener('focus', bump);
    };
  }, []);

  const auto = !locked && (Boolean(autoMode) || !modelId);
  const name = locked ? spokenModelName(locked.name || locked.id) : auto ? 'Auto' : spokenModelName(modelName || modelId || 'Auto');
  const service = locked ? locked.source : auto ? lockedSource || null : source || null;
  const def = service ? getProviderDef(service) : null;
  const short = service ? sourceShortLabel(service) : '';

  let note = '';
  let warning = '';
  let title = 'Change model';
  if (locked && service) {
    if (isModelSourceUsable(service)) {
      note = `Locked · ${short}`;
      title = `Locked · ${name} (${def?.label || short}). Change it in Settings → General → Model, or pick a model for this chat.`;
    } else {
      warning = 'Locked · no key';
      title = `Locked · ${name}: no ${def?.label || short} key. Add one in Settings → API Configuration, or change the lock in Settings → General → Model.`;
    }
  } else if (auto) {
    note = lastAnsweredBy ? `last answered by ${lastAnsweredBy}` : lockedSource ? `only ${short}` : 'best per message';
  } else if (service && !isModelSourceUsable(service)) {
    warning = 'no key';
    title = `No ${def?.label || short} key. Add one in Settings → API Configuration to use this model.`;
  } else if (service) {
    const trouble = modelId ? knownModelTrouble(modelId) : null;
    const key = getActiveKey(service as ApiKeyProvider);
    const used = key?.limitUsd ? Math.round(usageFraction(key) * 100) : null;
    if (trouble) warning = trouble;
    else if (used !== null && used >= 100) warning = 'key limit reached';
    else note = used !== null ? `${short}, ${used}% of your key's limit` : short;
  }

  return (
    <button
      type="button" onClick={onClick} title={title}
      className={cn('flex h-9 min-w-0 max-w-full items-center gap-1.5 rounded-full px-2 sm:px-2.5 text-[length:var(--ds-text-sm)] hover:bg-[var(--ds-hover)]', TRANSITION, FOCUS_RING, DENSITY.coarse)}
    >
      {/* On a phone the model's name needs this room more than its mark (or, beside a lock, the arrow) does. */}
      {locked ? <Lock aria-hidden className={cn('size-4 shrink-0', MUTED)} />
        : service && hasProviderLogo(service)
        ? <ProviderLogo provider={service} className={cn('hidden size-4 shrink-0 sm:block [@container(max-width:11rem)]:hidden', MUTED)} />
        : <Wand2 aria-hidden className={cn('hidden size-4 shrink-0 sm:block [@container(max-width:11rem)]:hidden', MUTED)} />}
      {/* On a phone a warning goes under the name: beside it, it would push out the name of the model it is about. */}
      <span className="flex min-w-0 flex-col items-start sm:flex-row sm:items-center sm:gap-1.5">
        <span className={cn('min-w-0 max-w-full text-left font-medium leading-4 sm:leading-normal', warning ? 'truncate' : name === 'Auto' ? 'shrink-0' : TWO_LINE_TEXT, INK)}>{name}</span>
        {warning ? (
          <span className={cn('inline-flex shrink-0 items-center gap-1 text-[length:var(--ds-text-xs)] leading-4 sm:text-[length:var(--ds-text-sm)] sm:leading-normal', INK)}>
            <KeyRound aria-hidden className={cn('size-3.5', !/key/.test(warning) && 'hidden')} /> {warning}
          </span>
        ) : note ? (
          <span className={cn('hidden min-w-0 shrink-[99] truncate sm:inline [@container(max-width:12rem)]:hidden', MUTED)}>{note}</span>
        ) : null}
      </span>
      <ChevronDown aria-hidden className={cn('size-4 shrink-0', locked && 'hidden sm:block', MUTED)} />
    </button>
  );
};
