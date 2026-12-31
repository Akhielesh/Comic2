import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, CircleCheck, CircleDashed, KeyRound, TriangleAlert, Turtle, Wand2, type LucideIcon } from 'lucide-react';
import { fetchModelCatalog, providerOrigin, sourceLabel, sourceShortLabel, type CatalogModel, type ModelSource } from '../../services/modelCatalog';
import { chatModelPriceText, textPriceAnchor } from '../models/priceWords';
import { spokenModelName } from '../../shared/modelIdentity';
import { focusedTextModels, modelMaker, recentModelsByMaker } from '../models/workspaceData';
import { costContextFromAllowance } from '../../services/costDisplay';
import { useUsageAllowance } from '../usage/useUsageAllowance';
import { getCapabilities } from '../../services/modelCapabilities';
import { searchModels } from '../../services/modelSearch';
import { recommendModels } from '../../services/chatSuggest';
import { isProviderEnabled } from '../../services/sourceGovernance';
import { isModelSourceUsable } from '../../services/apiKeys';
import { PROVIDERS_ORDERED } from '../../shared/providers';
import { ProviderLogo, hasProviderLogo } from '../providerLogos';
import { fetchModelSpeed, isTimeoutProneFreeModel, type ModelSpeed } from '../../services/modelSpeed';
import { fetchModelHealth, healthWords, modelHealthIn, type HealthTone } from '../../services/modelHealth';
import type { ModelHealthReport } from '../../shared/chatStream';
import { requestAccountSettings } from '../account/accountNav';
import { useFormFactor } from '../comicstudio/mobile/useFormFactor';
import { Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, ErrorState, FilterChips, SearchField, Select, Skeleton } from '../ds';
import { BottomSheet } from '../ds/sheet';
import { cn } from '../../lib/utils';
import { CLIP_TEXT, DENSITY, FOCUS_RING, HAIRLINE, HOVER_ROW, INK, MUTED, OVERLINE, RADIUS_CONTROL, RADIUS_PANEL, WRAP_TEXT } from './studioDesign';

type LockSource = ModelSource | null;
type Facet = 'all' | 'working' | 'free' | 'reasoning' | 'vision';

interface ChatModelPickerProps {
  selectedModelId: string | null;
  /** True when the current conversation already has messages (switching mid-chat). */
  hasMessages?: boolean;
  /** True when the conversation contains image attachments (needs a vision model). */
  conversationHasImages?: boolean;
  autoMode?: boolean;
  lockedSource?: LockSource;
  /** Models this person's other chats use, newest first. */
  recentIds?: readonly string[];
  onSelect: (model: CatalogModel) => void;
  onSelectAuto: (lockedSource: LockSource) => void;
  /** The chat keeps to its model even when that model cannot answer. */
  onlyThisModel?: boolean;
  onOnlyThisModel?: (on: boolean) => void;
  onClose: () => void;
}

const FACETS: { value: Facet; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'working', label: 'Working now' },
  { value: 'free', label: 'Free' },
  { value: 'reasoning', label: 'Thinks first' },
  { value: 'vision', label: 'Reads pictures' }
];

const RECENT_SHOWN = 3;
const RECOMMENDED_SHOWN = 5;
const PAGE = 40;

const TONE_ICON: Record<HealthTone, LucideIcon> = { working: CircleCheck, slow: Turtle, trouble: TriangleAlert, quiet: CircleDashed };

/** The first sentence of a description, for one line. */
const purposeOf = (model: CatalogModel): string => {
  const text = (model.description ?? '').replace(/\s+/g, ' ').trim();
  const end = text.search(/[.!?](\s|$)/);
  return end > 0 ? text.slice(0, end) : text;
};

/** The chosen row: a neutral step, because the price sits on it. */
const SELECTED_ROW = cn('bg-[var(--ds-well-strong)]', RADIUS_CONTROL);
const ROW = cn('flex w-full min-w-0 items-start gap-3 px-3 py-2.5 text-left', RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING);

interface RowProps {
  model: CatalogModel;
  selected: boolean;
  /** Why it cannot be chosen here; undefined when it can. */
  blocked?: string;
  needsKey: boolean;
  price: string;
  status: { text: string; Icon: LucideIcon; /** The first word or two carry the answer: set in full ink. */ strong?: boolean } | null;
  /** Why it suits what the person described, in place of its description. */
  why?: string;
  onSelect: () => void;
  onAddKey: () => void;
}

/** One model: its name, what it is for, how it has been doing, and its price. Ink throughout: the price sits here. */
const ModelRow: React.FC<RowProps> = ({ model, selected, blocked, needsKey, price, status, why, onSelect, onAddKey }) => {
  const caps = getCapabilities(model);
  const purpose = why ?? purposeOf(model);
  const facts = [caps.reasoning ? 'Thinks first' : null, caps.imageInput ? 'Reads pictures' : null].filter(Boolean).join(' · ');
  const Status = needsKey ? KeyRound : status?.Icon;
  const statusText = needsKey ? 'Needs your key' : blocked ?? status?.text;
  const [lead, ...rest] = status?.strong && !needsKey && !blocked ? status.text.split(', ') : [''];
  const body = (
    <>
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center">
        {selected ? <Check aria-hidden className={cn('size-4', INK)} />
          : hasProviderLogo(model.source) ? <ProviderLogo provider={model.source} className={cn('size-4', MUTED)} /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline justify-between gap-3">
          <span className={cn('text-[length:var(--ds-text-base)] font-medium leading-5', INK, CLIP_TEXT)}>{spokenModelName(model.name)}</span>
          <span className={cn('shrink-0 text-[length:var(--ds-text-sm)] tabular-nums leading-5', INK)}>{price}</span>
        </span>
        <span className={cn('block text-[length:var(--ds-text-sm)] leading-5', MUTED, WRAP_TEXT, 'sm:truncate')}>
          {sourceShortLabel(providerOrigin(model))}{purpose ? `. ${purpose.charAt(0).toUpperCase()}${purpose.slice(1)}` : ''}
        </span>
        {statusText || facts ? (
          <span className={cn('flex min-w-0 items-center gap-1 text-[length:var(--ds-text-sm)] leading-5', MUTED)}>
            {statusText ? (
              <span className={cn('inline-flex min-w-0 items-center gap-1.5', (needsKey || blocked) && INK)}>
                {Status && !blocked ? <Status aria-hidden className={cn('size-3.5 shrink-0', lead && INK)} /> : null}
                <span className={CLIP_TEXT}>{lead ? <><span className={cn('font-medium', INK)}>{lead}</span>{rest.length ? `, ${rest.join(', ')}` : ''}</> : statusText}</span>
              </span>
            ) : null}
            {facts ? <span className={cn('hidden sm:inline', CLIP_TEXT)}>{statusText ? '· ' : ''}{facts}</span> : null}
          </span>
        ) : null}
      </span>
    </>
  );
  if (needsKey) {
    return (
      <li className="flex items-center gap-2 pr-3">
        <span className={cn(ROW, 'flex-1')}>{body}</span>
        <Button type="button" variant="outline" size="sm" onClick={onAddKey} aria-label={`Add a ${sourceLabel(model.source)} key for ${spokenModelName(model.name)}`}>Add key</Button>
      </li>
    );
  }
  return (
    <li>
      <button type="button" onClick={onSelect} disabled={Boolean(blocked)} aria-current={selected ? 'true' : undefined} className={cn(ROW, selected ? SELECTED_ROW : HOVER_ROW, 'disabled:cursor-not-allowed disabled:opacity-60')}>
        {body}
      </button>
    </li>
  );
};

const Group: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="min-w-0">
    <h3 className={cn('px-3 pb-1', OVERLINE)}>{title}</h3>
    <ul className="m-0 list-none p-0">{children}</ul>
  </section>
);

const PickerBody: React.FC<ChatModelPickerProps> = ({ selectedModelId, hasMessages, conversationHasImages, autoMode, lockedSource, recentIds, onSelect, onSelectAuto, onlyThisModel = false, onOnlyThisModel, onClose }) => {
  const [models, setModels] = useState<CatalogModel[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [facet, setFacet] = useState<Facet>('all');
  const [service, setService] = useState<ModelSource | 'all'>('all');
  const [shown, setShown] = useState(PAGE);
  const [speed, setSpeed] = useState<Record<string, ModelSpeed>>({});
  const [health, setHealth] = useState<ModelHealthReport | null>(null);
  // Ages are told from the report's own moment, on the server's clock: a wrong clock here cannot bend them, and they do
  // not tick.
  const now = health ? Date.parse(health.checkedAt) || Date.now() : 0;

  useEffect(() => {
    let on = true;
    setError(null);
    fetchModelCatalog({ modality: 'text' })
      .then((res) => {
        if (!on) return;
        setModels(res.models || []);
        if (res.degraded) setError(res.message || 'Some models could not be loaded.');
      })
      .catch(() => {
        if (!on) return;
        setModels([]);
        setError('The list of models could not be loaded.');
      });
    return () => { on = false; };
  }, [attempt]);
  useEffect(() => {
    let on = true;
    void fetchModelSpeed().then((s) => { if (on) setSpeed(s); });
    void fetchModelHealth().then((h) => { if (on) setHealth(h); });
    return () => { on = false; };
  }, []);
  useEffect(() => setShown(PAGE), [query, facet, service]);

  // Prices in this person's words: dollars only when no usage limit applies; otherwise no figure, compared with one
  // named model (components/models/priceWords.ts). A status not read yet counts as governed.
  const costs = costContextFromAllowance(useUsageAllowance());
  const all = useMemo(() => (models ?? []).filter((m) => isProviderEnabled(m.source)), [models]);
  const priceAnchor = useMemo(() => textPriceAnchor(models ?? []), [models]);
  const services = useMemo(() => {
    const present = new Set(all.map((m) => m.source));
    return PROVIDERS_ORDERED.filter((d) => present.has(d.id));
  }, [all]);
  const usableServices = useMemo(() => PROVIDERS_ORDERED.filter((d) => isProviderEnabled(d.id) && isModelSourceUsable(d.id)), []);

  const readsPictures = (m: CatalogModel) => !conversationHasImages || getCapabilities(m).imageInput;
  const choosable = (m: CatalogModel) => isModelSourceUsable(m.source) && m.apiCallable !== false && readsPictures(m);
  const wordsFor = (m: CatalogModel) => healthWords(modelHealthIn(health, m.id), { now, reported: health !== null, usualMs: speed[m.id]?.p50Ms });
  // Recommended means it will answer: never a slow one, or one whose last answer failed.
  const doubtful = (m: CatalogModel) => ['slow', 'trouble'].includes(wordsFor(m)?.tone ?? '');
  const anyWorking = useMemo(() => all.some((m) => healthWords(modelHealthIn(health, m.id), { now, reported: true })?.tone === 'working'), [all, health, now]);

  const recent = useMemo(() => {
    const byId = new Map(all.map((m) => [m.id, m]));
    return (recentIds ?? []).map((id) => byId.get(id)).filter((m): m is CatalogModel => Boolean(m)).slice(0, RECENT_SHOWN);
  }, [all, recentIds]);
  const recommended = useMemo(() => {
    const skip = new Set(recent.map((m) => m.id));
    const fit = focusedTextModels(all).filter((m) => choosable(m) && !doubtful(m) && !skip.has(m.id));
    // The ones that just answered come first, then one of each maker not named yet.
    const answering = recentModelsByMaker(fit.filter((m) => wordsFor(m)?.tone === 'working'), 1);
    const named = new Set(answering.map((m) => modelMaker(m).id));
    return [...answering, ...recentModelsByMaker(fit.filter((m) => !named.has(modelMaker(m).id)), 1)].slice(0, RECOMMENDED_SHOWN);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, recent, health, conversationHasImages]);
  const found = useMemo(() => searchModels(all, query).filter((m) => {
    if (service !== 'all' && m.source !== service) return false;
    if (facet === 'working') return wordsFor(m)?.tone === 'working';
    const caps = getCapabilities(m);
    return facet === 'all' || (facet === 'free' ? caps.isFree : facet === 'reasoning' ? caps.reasoning : caps.imageInput);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [all, query, facet, service, health]);
  // Not a name but a need ("debug a React component"): what suits it, when no model is called that.
  const suited = useMemo(() => {
    if (found.length || facet !== 'all' || service !== 'all' || query.trim().split(/\s+/).length < 2) return [];
    return recommendModels(query, all.filter((m) => choosable(m) && !doubtful(m)), RECOMMENDED_SHOWN);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found, all, query, facet, service, health]);
  const looking = Boolean(query.trim()) || facet !== 'all' || service !== 'all';
  // Browsing, a model already named above is not named twice.
  const listed = useMemo(() => {
    if (looking) return found;
    const above = new Set([...recent, ...recommended]);
    return found.filter((m) => !above.has(m));
  }, [found, looking, recent, recommended]);

  const troubled = health ? Object.entries(health.providers).filter(([id, h]) => h.state === 'trouble' && isProviderEnabled(id as ModelSource) && all.some((m) => m.source === id)).map(([id]) => sourceLabel(id as ModelSource)) : [];

  const notes = [
    costs.governed && priceAnchor ? `Prices are compared with ${spokenModelName(priceAnchor.name)}.` : '',
    hasMessages ? 'The model you choose carries on from this conversation.' : ''
  ].filter(Boolean);

  const row = (m: CatalogModel, why?: string) => {
    const words = wordsFor(m);
    const status = words && words.text !== 'Not used recently'
      ? { text: words.text, Icon: TONE_ICON[words.tone], strong: words.tone !== 'quiet' }
      : isTimeoutProneFreeModel(m.id, m.isFree) ? { text: 'Very large free model, often slow', Icon: Turtle }
      : words ? { text: words.text, Icon: TONE_ICON[words.tone] } : null;
    return (
      <ModelRow
        key={`${m.source}:${m.id}`}
        model={m}
        selected={!autoMode && m.id === selectedModelId}
        needsKey={!isModelSourceUsable(m.source)}
        blocked={readsPictures(m) ? undefined : 'Cannot read the pictures in this chat'}
        price={chatModelPriceText(m, priceAnchor, costs)}
        status={status}
        why={why}
        onSelect={() => onSelect(m)}
        onAddKey={() => { onClose(); requestAccountSettings('settings'); }}
      />
    );
  };

  return (
    // On a phone held sideways the search and the filters would leave room for one model: there all of it scrolls together.
    <div className="flex min-h-0 flex-1 flex-col compact-h:-mx-3 compact-h:block compact-h:overflow-y-auto compact-h:overscroll-contain compact-h:px-3">
      <div className="space-y-3 pb-3 compact-h:pt-1">
        <SearchField value={query} onChange={setQuery} label="Search models" placeholder="Search by name, or say what you want to do" />
        <div className="flex min-w-0 items-center gap-2">
          <FilterChips<Facet> value={facet} onChange={setFacet} options={anyWorking ? FACETS : FACETS.filter((f) => f.value !== 'working')} label="Filter models" scroll />
          {/* Not on a phone, where it would take a line of its own: the search finds a service by name there. */}
          {services.length > 1 ? (
            <Select
              aria-label="Service" size="sm" wrapperClassName="ml-auto hidden w-40 shrink-0 sm:inline-flex"
              value={service} onChange={(e) => setService(e.target.value as ModelSource | 'all')}
              options={[{ value: 'all', label: 'Every service' }, ...services.map((d) => ({ value: d.id, label: d.label }))]}
            />
          ) : null}
        </div>
      </div>

      <div className="-mx-3 min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain pb-3 compact-h:overflow-visible" data-model-list="">
        {troubled.length ? (
          <p role="status" className={cn('mx-3 flex items-start gap-2 px-3 py-2 text-[length:var(--ds-text-sm)] leading-5', HAIRLINE, RADIUS_PANEL, INK)}>
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span className={WRAP_TEXT}>Several models from {troubled.join(' and ')} did not answer in the last half hour. Pick one marked Working, or use Auto.</span>
          </p>
        ) : null}

        {!looking ? (
          <section>
            <ul className="m-0 list-none p-0">
              <li>
                <button type="button" onClick={() => onSelectAuto(lockedSource ?? null)} aria-current={autoMode ? 'true' : undefined} className={cn(ROW, autoMode ? SELECTED_ROW : HOVER_ROW)}>
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center">
                    {autoMode ? <Check aria-hidden className={cn('size-4', INK)} /> : <Wand2 aria-hidden className={cn('size-4', MUTED)} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn('block text-[length:var(--ds-text-base)] font-medium leading-5', INK)}>Auto</span>
                    <span className={cn('block text-[length:var(--ds-text-sm)] leading-5', MUTED)}>Picks a model that suits each message</span>
                  </span>
                </button>
              </li>
            </ul>
            {usableServices.length > 1 && autoMode ? (
              <label className={cn('flex flex-wrap items-center gap-2 px-3 pl-11 pt-1 text-[length:var(--ds-text-sm)]', MUTED)}>
                Only use models from
                <Select
                  size="sm" wrapperClassName="w-auto max-w-56"
                  value={lockedSource ?? ''} onChange={(e) => onSelectAuto((e.target.value || null) as LockSource)}
                  options={[{ value: '', label: 'any service' }, ...usableServices.map((d) => ({ value: d.id, label: d.label }))]}
                />
              </label>
            ) : null}
            {selectedModelId && !autoMode && onOnlyThisModel ? (
              <div className="px-3 pt-2">
                <Checkbox
                  checked={onlyThisModel} onCheckedChange={onOnlyThisModel}
                  label="Only the model I chose"
                  description={onlyThisModel ? 'If it cannot answer, you are told and nothing else is asked.' : 'If it cannot answer, another model does, and the reply says which.'}
                />
              </div>
            ) : null}
          </section>
        ) : null}

        {models === null ? (
          <div className="space-y-2 px-3" aria-label="Loading models" role="status">
            {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14" />)}
          </div>
        ) : (
          <>
            {error ? (
              <div className="px-3">
                <ErrorState title={error} onRetry={() => { setModels(null); setAttempt((n) => n + 1); }} />
              </div>
            ) : null}
            {!looking && recent.length ? <Group title="Recent">{recent.map((m) => row(m))}</Group> : null}
            {!looking && recommended.length ? <Group title="Recommended">{recommended.map((m) => row(m))}</Group> : null}
            {listed.length ? (
              <Group title={looking ? `${listed.length} ${listed.length === 1 ? 'model' : 'models'}` : recent.length || recommended.length ? 'More models' : 'All models'}>
                {listed.slice(0, shown).map((m) => row(m))}
              </Group>
            ) : suited.length ? (
              <Group title="Good for that">{suited.map((s) => row(s.model, s.reasons.slice(0, 2).join(', ')))}</Group>
            ) : looking && !error ? (
              <p className={cn('px-3 py-10 text-center text-[length:var(--ds-text-base)]', MUTED)}>No model matches that. Try fewer words, or another filter.</p>
            ) : null}
            {listed.length > shown ? (
              <div className="px-3">
                <Button type="button" variant="outline" size="sm" onClick={() => setShown((n) => n + PAGE)}>Show more <ChevronRight aria-hidden /></Button>
              </div>
            ) : null}
          </>
        )}
      </div>
      {notes.length ? (
        <p className={cn('border-t border-[var(--ds-hairline)] py-3 text-[length:var(--ds-text-sm)] leading-5 sm:pb-0', MUTED)}>
          {notes.map((note) => <span key={note}>{note} </span>)}
        </p>
      ) : null}
    </div>
  );
};

/** Choose who answers this chat: a dialog on a desktop, a sheet on a phone. */
export const ChatModelPicker: React.FC<ChatModelPickerProps> = (props) => {
  const phone = useFormFactor().width < 640;
  // What opened it, read while it is still focused: focus goes back there on a phone too.
  const opener = useRef<HTMLElement | null>(typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null));
  if (phone) {
    return (
      <BottomSheet open onClose={props.onClose} label="Choose a model" title="Choose a model" detents={['full']} anchorRef={opener}>
        {/* The sheet itself takes the focus: a keyboard popping up over the list, or a ring on a filter, would be noise. */}
        <div tabIndex={-1} data-autofocus="" className="flex h-full min-h-0 flex-col px-4 outline-none"><PickerBody {...props} /></div>
      </BottomSheet>
    );
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) props.onClose(); }}>
      <DialogContent size="lg" className="flex h-[min(44rem,calc(100dvh-2rem))] flex-col gap-3 overflow-hidden pb-4">
        <DialogHeader>
          <DialogTitle>Choose a model</DialogTitle>
          <DialogDescription className="sr-only">Pick who answers in this chat, or let Auto choose for each message.</DialogDescription>
        </DialogHeader>
        <PickerBody {...props} />
      </DialogContent>
    </Dialog>
  );
};
