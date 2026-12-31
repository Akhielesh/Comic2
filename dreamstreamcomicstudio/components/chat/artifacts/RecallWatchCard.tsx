import React, { useMemo } from 'react';
import type { RecallAnswer, RecallArea, RecallNotice, RecallThing, RecallWatchArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { newRowId } from '../../../services/board/datasets';
import type { OwnedThing } from '../../../shared/board/data/types';
import { shortCompany, thingName } from '../../../shared/recalls/match';
import { AREA_NAMES, RECALL_AREAS, RECALL_SOURCES } from '../../../shared/recalls/sources';
import { addThing, checkedSince, fitAnswer, keepCheck, markOf, MOST_THINGS, ownedLike, thingViews, watchLine } from '../../../shared/recalls/things';
import { answerSentence, answerState, coverageSentence, dayWords, listOf, missedChecks, opening, partChecks, tallySentence } from '../../../shared/recalls/words';
import { Button } from '../../ds/Button';
import { FILTER_CHIP, FILTER_CHIP_ON } from '../../ds/FilterChips';
import { Input } from '../../ds/Input';
import { Segmented } from '../../ds/Segmented';
import { Select } from '../../ds/Select';
import { FOCUS_RING, RADIUS_CONTROL, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_VALUE } from '../studioDesign';
import { GlanceMeta, GlanceRow, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, useCardFrame, useCompact, useLiveData, usePeek, useWidgetView, type LiveDataApi } from './kit';
import { QuietLink } from './MarketParts';
import { CheckAll, CheckStatus, detailWords, listedActions, MODEL_YEARS, MyThings, readNotice, ThingForm, ThingIcon } from './recalls/MyThings';
import { checkedWords, MissedLine, NoticeDesk, noticePhoto, Photo, remedyName, StateWords, WhereWeLooked, type NoticeActions } from './recalls/RecallParts';
import { useBelongings, type Belongings } from './recalls/useBelongings';

// Is this thing I own part of a recall (docs/features/component-library.md)?
//  - compact: the answer in a sentence, then the one notice that matters: what is wrong, what to do first, the official
//    link. Several things, or the person's own list, are rows with their state in words.
//  - detailed: every notice by how well it fits with one open beside the list, a model or lot number that sorts them
//    again at once, where we looked and what nobody could answer, and the person's own list to check with one press.
// How well a notice fits is worked out by plain code (shared/recalls/match.ts). A source that did not answer is always
// named, and "no match" is never drawn or worded as "safe".

interface Typed { brand: string; model: string; lot: string }

/** The answer as the person sees it: sorted by what they typed, and what they called "not mine" out of the way. */
const useAnswer = (answer: RecallAnswer, b: Belongings) => {
  const name = thingName(answer.thing);
  const owned = ownedLike(b.data, answer.thing);
  const [typed, setTyped] = useWidgetView<Typed>(`recall-typed-${name}`, { brand: '', model: answer.thing.model ?? owned?.model ?? '', lot: answer.thing.lot ?? owned?.lot ?? '' });
  const [hidden, setHidden] = useWidgetView<string[]>(`recall-hidden-${name}`, []);
  const thing = useMemo<RecallThing>(() => {
    const brand = answer.thing.brand ?? (typed.brand.trim() || undefined);
    const { model: _m, lot: _l, ...rest } = answer.thing;
    return { ...rest, ...(brand ? { brand } : {}), ...(typed.model.trim() ? { model: typed.model.trim() } : {}), ...(typed.lot.trim() ? { lot: typed.lot.trim() } : {}) };
  }, [answer.thing, typed]);
  const fitted = useMemo(() => fitAnswer(thing, answer), [thing, answer]);
  const actions: NoticeActions = owned
    ? listedActions(b, owned)
    : {
        canFinish: false,
        markOf: (n) => (hidden.includes(n.id) ? 'not_mine' : undefined),
        mark: (n, as) => setHidden((h) => (as ? [...h, n.id] : h.filter((id) => id !== n.id)))
      };
  const gone = fitted.notices.filter((n) => ['not_mine', 'done'].includes(actions.markOf(n) ?? ''));
  const open = fitted.notices.filter((n) => !gone.includes(n));
  // The counts go down by what the person has answered, also when some of a long list is not here.
  const found = gone.reduce((f, n) => ({ ...f, [n.strength]: f[n.strength] - 1 }), fitted.found);
  const left: RecallAnswer = { ...fitted, notices: open, found };
  return { name: thingName(thing), owned, thing, typed, setTyped, actions, fitted, left, gone };
};
type Read = ReturnType<typeof useAnswer>;

const sentenceOf = (r: Pick<Read, 'left' | 'gone' | 'name'>, since?: string): string => {
  const state = answerState(r.left);
  if ((state === 'none' || state === 'similar') && r.gone.length) return `You have answered ${r.gone.length === 1 ? 'the one recall' : `all ${r.gone.length} recalls`} found for ${r.name}.`;
  return answerSentence(r.left, r.left.notices, since);
};

const KeepButton: React.FC<{ r: Read; b: Belongings; areas: readonly RecallArea[]; variant?: 'outline' | 'ghost'; className?: string }> = ({ r, b, areas, variant = 'outline', className }) => {
  if (!b.ready || r.owned || !r.thing.product || b.data.things.length >= MOST_THINGS || answerState(r.fitted) === 'ask') return null;
  const keep = () => {
    const id = newRowId('own');
    b.edit((d) => keepCheck(addThing(d, r.thing, id, b.today), id, r.fitted, areas), 'Put a thing on the list', `On your list: ${r.name}`);
  };
  return <Button size="sm" variant={variant} onClick={keep} className={className}>Keep on my list</Button>;
};

/** Ask again with one thing changed. The others checked with it stay in the question. */
interface Swap { can: boolean; busy: boolean; year?: number; to: (thing: RecallThing) => void }
const swapAt = (live: LiveDataApi, answers: readonly RecallAnswer[], at: number): Swap => ({
  can: live.canRefresh,
  busy: live.refreshing,
  year: live.refreshing ? (live.patch?.things as RecallThing[] | undefined)?.[at]?.year : undefined,
  to: (thing) => void live.refresh({ things: answers.map((a, i) => (i === at ? thing : a.thing)) })
});

// ── What the agency needs to know ────────────────────────────────────────────

/** A car without a year, or under another name than the agency uses. */
const Ask: React.FC<{ answer: RecallAnswer; swap: Swap; few?: boolean }> = ({ answer, swap, few = false }) => {
  if (answerState(answer) !== 'ask') return null;
  if (!swap.can) return <p className={cn('m-0', WIDGET_LABEL)}>Tell the chat the year and the exact model to check it.</p>;
  const thing = answer.thing;
  if (!thing.year) {
    return (
      <label className={cn('flex max-w-40 flex-col gap-1', WIDGET_LABEL)}>
        Model year
        <Select value={String(swap.year ?? '')} disabled={swap.busy} placeholder="Pick a year" onChange={(e) => swap.to({ ...thing, year: Number(e.target.value) })} options={MODEL_YEARS.map((y) => ({ value: String(y), label: String(y) }))} />
      </label>
    );
  }
  const names = answer.names ?? [];
  if (!names.length) return null;
  if (names.length > (few ? 4 : 14)) {
    return (
      <label className={cn('flex max-w-60 flex-col gap-1', WIDGET_LABEL)}>
        {`${thing.brand ?? ''} models of ${thing.year}`.trim()}
        <Select value="" disabled={swap.busy} placeholder="Pick yours" onChange={(e) => swap.to({ ...thing, product: e.target.value })} options={names.map((n) => ({ value: n, label: n }))} />
      </label>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      {names.map((n) => <Button key={n} size="sm" variant="outline" disabled={swap.busy} onClick={() => swap.to({ ...thing, product: n })}>{n}</Button>)}
    </div>
  );
};

/** The makers named most often, to pick a brand from when none was given. */
const makersIn = (notices: readonly RecallNotice[]): string[] => {
  const count = new Map<string, number>();
  for (const n of notices) for (const name of new Set((n.companies ?? []).slice(0, 2).map(shortCompany))) if (name && name.length <= 28) count.set(name, (count.get(name) ?? 0) + 1);
  return [...count].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 6).map(([name]) => name);
};

/** The person's own model and lot: the notices are sorted again as they type. */
const Yours: React.FC<{ r: Read; answer: RecallAnswer; swap: Swap }> = ({ r, answer, swap }) => {
  const { typed, setTyped } = r;
  const set = (key: keyof Typed) => (e: React.ChangeEvent<HTMLInputElement>) => setTyped((t) => ({ ...t, [key]: e.target.value }));
  if (answer.kind === 'vehicle') {
    if (!answer.thing.year || !swap.can) return null;
    return (
      <label className={cn('flex items-center gap-2', WIDGET_LABEL)}>
        Model year
        <Select wrapperClassName="w-28" value={String(swap.year ?? answer.thing.year)} disabled={swap.busy} onChange={(e) => swap.to({ ...answer.thing, year: Number(e.target.value) })} options={MODEL_YEARS.map((y) => ({ value: String(y), label: String(y) }))} />
      </label>
    );
  }
  const total = answer.found.exact + answer.found.brand + answer.found.similar;
  if (!total) return null;
  const makers = answer.thing.brand ? [] : makersIn(answer.notices);
  const close = answer.notices.filter((n) => n.strength !== 'similar').length;
  const more = answer.thing.brand ? answer.found.exact + answer.found.brand - close : total - answer.notices.length;
  const code = typed.model.trim() || typed.lot.trim();
  const lot = answer.kind === 'food' || answer.kind === 'medicine' ? 'Lot or batch on the pack' : 'Lot or batch';
  return (
    <section aria-label="Is it yours" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
        {answer.thing.brand ? null : (
          <label className={cn('flex min-w-0 max-w-48 flex-1 basis-32 flex-col gap-1', WIDGET_LABEL)}>
            Brand
            <Input className="h-9" value={typed.brand} onChange={set('brand')} maxLength={60} autoComplete="off" />
          </label>
        )}
        <label className={cn('flex min-w-0 max-w-48 flex-1 basis-32 flex-col gap-1', WIDGET_LABEL)}>
          Your model
          <Input className="h-9" value={typed.model} onChange={set('model')} maxLength={60} autoComplete="off" />
        </label>
        <label className={cn('flex min-w-0 max-w-48 flex-1 basis-32 flex-col gap-1', WIDGET_LABEL)}>
          {lot}
          <Input className="h-9" value={typed.lot} onChange={set('lot')} maxLength={60} autoComplete="off" />
        </label>
      </div>
      {makers.length > 1 ? (
        <div role="group" aria-label="Brands named most" className="flex flex-wrap gap-1.5">
          {makers.map((m) => {
            const on = typed.brand.trim().toLowerCase() === m.toLowerCase();
            return <button key={m} type="button" aria-pressed={on} onClick={() => setTyped((t) => ({ ...t, brand: on ? '' : m }))} className={cn(FILTER_CHIP, on && FILTER_CHIP_ON, FOCUS_RING)}>{m}</button>;
          })}
        </div>
      ) : null}
      <p className={cn('m-0', WIDGET_LABEL)}>
        {more > 0 && (code || typed.brand.trim()) && swap.can ? (
          <>
            {`Compared with the ${answer.notices.length} notices here. ${more} more are not shown. `}
            <Button size="sm" variant="link" className="h-auto p-0 coarse:min-h-11" loading={swap.busy} onClick={() => swap.to(r.thing)}>Look through all of them</Button>
          </>
        ) : 'Read them off the label. They are compared here on this page, and the agencies never see them.'}
      </p>
    </section>
  );
};

/** Where the thing was bought decides who is asked. */
const Areas: React.FC<{ areas: readonly RecallArea[]; onChange: (areas: RecallArea[]) => void; disabled?: boolean }> = ({ areas, onChange, disabled }) => {
  const all = areas.length === RECALL_AREAS.length;
  return (
    <Segmented<string>
      size="sm"
      label="Bought in"
      disabled={disabled}
      value={all ? 'all' : areas.length === 1 ? areas[0] : ''}
      onChange={(v) => onChange(v === 'all' ? [...RECALL_AREAS] : [v as RecallArea])}
      options={[...RECALL_AREAS.map((a) => ({ value: a as string, label: a })), { value: 'all', label: 'All three' }]}
    />
  );
};

// ── One thing, all of it ─────────────────────────────────────────────────────

const AnswerPage: React.FC<{ answer: RecallAnswer; data: RecallWatchArtifact; b: Belongings; live: LiveDataApi; swap: Swap; bought: React.ReactNode }> = ({ answer, data, b, live, swap, bought }) => {
  const r = useAnswer(answer, b);
  const again = live.canRefresh ? () => void live.refresh() : undefined;
  const opened = r.owned ? (n: RecallNotice) => readNotice(b, r.owned as OwnedThing, n) : undefined;
  const state = answerState(r.left);
  // A model already found in a notice is settled, so its fields step back. Otherwise typing it is the next thing to do.
  const settled = answerState(answer) === 'match' && answer.kind !== 'vehicle';
  const yours = <Yours r={r} answer={answer} swap={swap} />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p aria-live="polite" className={cn('min-w-0 flex-1 basis-64', WIDGET_LEAD, state === 'match' && 'font-semibold')}>{sentenceOf(r, data.since)}</p>
          {r.owned ? <span className={WIDGET_LABEL}>On your list</span> : <KeepButton r={r} b={b} areas={data.areas} />}
        </div>
        <MissedLine answers={[answer]} onRetry={again} busy={live.refreshing} said={state === 'unsure'} />
        {r.fitted.notices.length || state === 'ask' ? null : <p className={cn('m-0', WIDGET_LABEL)}>{coverageSentence(answer)}</p>}
        <Ask answer={answer} swap={swap} />
      </div>
      {settled ? null : yours}
      <NoticeDesk id={thingName(answer.thing)} thing={r.thing} notices={r.fitted.notices} found={r.fitted.found} actions={r.actions} onOpened={opened} />
      {settled ? yours : null}
      <WhereWeLooked answer={answer} areas={data.areas}>{bought}</WhereWeLooked>
    </div>
  );
};

/** Several things: each with its state in words, and one of them open. */
const ThingPick: React.FC<{ answers: readonly RecallAnswer[]; at: number; onPick: (i: number) => void }> = ({ answers, at, onPick }) => (
  <div role="group" aria-label="Things checked" className="grid gap-x-2 gap-y-1 [grid-template-columns:repeat(auto-fit,minmax(min(100%,11rem),1fr))]">
    {answers.map((a, i) => (
      <button key={`${thingName(a.thing)}-${i}`} type="button" aria-pressed={i === at} onClick={() => onPick(i)} className={cn('flex min-w-0 items-start gap-2 px-2.5 py-2 text-left can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', i === at && 'bg-[var(--ds-active)]', RADIUS_CONTROL, TRANSITION, FOCUS_RING, '-outline-offset-2')}>
        <ThingIcon thing={a.thing} />
        <span className="flex min-w-0 flex-col">
          <span className={WIDGET_VALUE}>{thingName(a.thing)}</span>
          <StateWords state={answerState(a)} kind={a.kind} />
        </span>
      </button>
    ))}
  </div>
);

// ── Compact ──────────────────────────────────────────────────────────────────

/** Recalls to look through when no brand was given: the newest, each with its own words in the sentence's place. */
const Newest: React.FC<{ notice: RecallNotice }> = ({ notice: n }) => {
  const peek = usePeek(n.id, opening(n.hazard ?? n.title, 90));
  return (
    <li {...peek.bind} className={cn('-mx-2 grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-2 px-2 py-1.5', peek.on && 'bg-[var(--ds-hover)]', RADIUS_CONTROL, TRANSITION)}>
      <span className={cn('tabular-nums', WIDGET_LABEL)}>{n.date ? dayWords(n.date) : 'No date'}</span>
      <QuietLink href={n.url} className={cn('line-clamp-2', WIDGET_BODY, 'decoration-transparent can-hover:hover:decoration-current')}>{n.title}</QuietLink>
    </li>
  );
};

const Glimpse: React.FC<{ answer: RecallAnswer; data: RecallWatchArtifact; b: Belongings; live: LiveDataApi; showAll?: () => void }> = ({ answer, data, b, live, showAll }) => {
  const r = useAnswer(answer, b);
  const top = r.left.notices[0];
  const close = top && top.strength !== 'similar' ? top : undefined;
  const more = r.left.found.exact + r.left.found.brand + r.left.found.similar - (close ? 1 : 0);
  const browse = !close && !answer.thing.brand ? [...r.left.notices].sort((x, y) => (y.date ?? '').localeCompare(x.date ?? '')).slice(0, 3) : [];
  const asked = answer.checks.filter((c) => c.state === 'ok' || c.state === 'part').map((c) => RECALL_SOURCES[c.source].covers);
  return (
    <div className="flex flex-col gap-2.5">
      {browse.length ? (
        <LinkGroup>
          <PeekLine>{sentenceOf(r, data.since)}</PeekLine>
          <ul className="m-0 mt-1 list-none p-0">{browse.map((n) => <Newest key={n.id} notice={n} />)}</ul>
        </LinkGroup>
      ) : (
      <GlanceRow
        lead={close && noticePhoto(close) ? <Photo notice={close} className="size-16" /> : undefined}
        say={
          <div className="flex flex-col gap-1.5">
            <p className={cn(WIDGET_LEAD, close?.strength === 'exact' && 'font-semibold')}>{sentenceOf(r, data.since)}</p>
            {close?.urgent ? <p className={cn('m-0 font-semibold', WIDGET_LABEL_SIZE, STATUS_INK.error)}>{close.urgent}</p> : null}
            {close ? (
              <>
                <p className={cn('m-0 line-clamp-4', WIDGET_BODY)}>{opening(close.hazard ?? close.text ?? close.title, 150)}</p>
                <p className={cn('m-0 line-clamp-5', WIDGET_BODY)}>
                  <span className="font-semibold">{`${remedyName(close)}: `}</span>
                  {close.remedy ? opening(close.remedy, 170) : 'the notice does not say.'}
                </p>
                <GlanceMeta items={[close.date ? dayWords(close.date) : 'No date listed', <QuietLink key="n" href={close.url}>{`Official ${RECALL_SOURCES[close.source].short} notice`}</QuietLink>]} />
              </>
            ) : null}
            {!close && answer.checks.some((c) => c.state !== 'missed' && c.state !== 'ask') ? <p className={cn('m-0', WIDGET_LABEL)}>{coverageSentence(answer)}</p> : null}
          </div>
        }
      />
      )}
      <MissedLine answers={[answer]} onRetry={live.canRefresh ? () => void live.refresh() : undefined} busy={live.refreshing} said={answerState(r.left) === 'unsure'} />
      <Ask answer={answer} swap={swapAt(live, [answer], 0)} few />
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <GlanceMeta items={[checkedWords(answer.checkedAt), (close || browse.length) && asked.length ? `Covers ${listOf(asked)}` : null]} />
        <span className="-mx-3 flex flex-wrap items-center">
          <KeepButton r={r} b={b} areas={data.areas} variant="ghost" />
          {showAll && r.fitted.notices.length ? <Button size="sm" variant="ghost" onClick={showAll}>{close ? (more > 0 ? `See all ${more + 1}` : answer.kind === 'vehicle' ? 'More about it' : 'Is it mine?') : browse.length ? (more > browse.length ? `See all ${more}` : 'Is it mine?') : `See the ${more === 1 ? 'similar one' : `${more} similar`}`}</Button> : null}
        </span>
      </div>
    </div>
  );
};

/** A thing and its state; pointing at it says its own sentence where the card's sentence was. */
const StateRow: React.FC<{ id: string; thing: RecallThing; name: string; state: React.ComponentProps<typeof StateWords>['state']; fresh?: boolean; say: string; onOpen?: () => void }> = ({ id, thing, name, state, fresh, say, onOpen }) => {
  const peek = usePeek(id, say);
  return (
    <li>
      <button
        {...peek.button}
        onClick={onOpen ?? peek.button.onClick}
        data-on={peek.on || undefined}
        className={cn('-mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 px-2 py-1.5 text-left can-hover:hover:bg-[var(--ds-hover)] data-[on]:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, TRANSITION, FOCUS_RING, '-outline-offset-2')}
      >
        <ThingIcon thing={thing} />
        <span className="recall-row min-w-0 flex-1">
          <span className={cn('flex min-w-0 flex-wrap items-baseline gap-x-1.5', WIDGET_BODY)}>{name}{detailWords(thing) ? <span className={WIDGET_CAPTION}>{detailWords(thing)}</span> : null}</span>
          <StateWords state={state} fresh={fresh} kind={thing.kind} />
        </span>
      </button>
    </li>
  );
};

const URGENCY = { match: 0, close: 1, ask: 2, unsure: 3, similar: 4, none: 5 } as const;

const SeveralGlimpse: React.FC<{ data: RecallWatchArtifact; live: LiveDataApi; onOpen: (i: number) => void; showAll?: () => void }> = ({ data, live, onOpen, showAll }) => {
  const rows = data.answers.map((a, i) => ({ a, i, state: answerState(a), name: thingName(a.thing) }));
  const ranked = [...rows].sort((x, y) => URGENCY[x.state] - URGENCY[y.state] || x.i - y.i);
  return (
    <LinkGroup className="flex flex-col gap-2">
      <PeekLine>{tallySentence(rows.map((r) => r.state))}</PeekLine>
      <ul className="m-0 list-none p-0">
        {ranked.map((r) => <StateRow key={r.i} id={String(r.i)} thing={r.a.thing} name={r.name} state={r.state} say={answerSentence(r.a, r.a.notices, data.since)} onOpen={showAll ? () => onOpen(r.i) : undefined} />)}
      </ul>
      <MissedLine answers={data.answers} onRetry={live.canRefresh ? () => void live.refresh() : undefined} busy={live.refreshing} />
      <GlanceMeta items={[checkedWords(data.checkedAt), 'No match does not prove a thing is safe']} />
    </LinkGroup>
  );
};

const MineGlimpse: React.FC<{ b: Belongings; areas: readonly RecallArea[]; onOpen: (id: string) => void; showAll?: () => void }> = ({ b, areas, onOpen, showAll }) => {
  const views = useMemo(() => thingViews(b.data), [b.data]);
  if (!views.length) {
    return (
      <div className="flex flex-col gap-3">
        <p className={WIDGET_LEAD}>Put the things you own on a list, and check them all for recalls with one press.</p>
        <ThingForm short action={b.sample ? 'Add it' : 'Add and check it'} onSave={(t) => {
          const id = newRowId('own');
          b.edit((d) => addThing(d, t, id, b.today), 'Put a thing on the list', `On your list: ${thingName(t)}`);
          if (!b.sample) b.checking.start([{ ...t, id, added: b.today }], areas);
        }} />
        <GlanceMeta items={['Kept on this device only']} />
      </div>
    );
  }
  const shown = views.slice(0, 5);
  const since = views.every((v) => v.check) ? checkedSince(b.data) : undefined;
  return (
    <LinkGroup className="flex flex-col gap-2">
      <PeekLine>{watchLine(b.data, views).say}</PeekLine>
      <ul className="m-0 list-none p-0">
        {shown.map((v) => (
          <StateRow key={v.thing.id} id={v.thing.id} thing={v.thing} name={v.name} state={v.state} fresh={v.fresh.length > 0} onOpen={showAll ? () => onOpen(v.thing.id) : undefined}
            say={v.open[0] ? `${dayWords(v.open[0].date) || 'No date listed'}: ${v.open[0].title}` : v.check ? `${v.name}: ${checkedWords(v.check.at).toLowerCase()}, ${v.missed.length ? 'in part' : 'no open recall'}.` : `${v.name} has not been checked yet.`} />
        ))}
      </ul>
      <CheckStatus b={b} />
      <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
        <CheckAll b={b} areas={areas} />
        {showAll ? <Button size="sm" variant="ghost" onClick={showAll}>{views.length > shown.length ? `Open all ${views.length}` : 'Open my list'}</Button> : null}
        {since ? <span className={cn('ml-1.5', WIDGET_CAPTION)}>{checkedWords(since)}</span> : null}
      </div>
    </LinkGroup>
  );
};

// ── The card ─────────────────────────────────────────────────────────────────

type View = 'check' | 'mine';

export const RecallWatchCard: React.FC<{ data: RecallWatchArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const live = useLiveData();
  const b = useBelongings();
  const answers = useMemo(() => (data.answers ?? []).filter((a) => a?.thing?.product && Array.isArray(a.notices) && Array.isArray(a.checks)), [data.answers]);
  const [view, setView] = useWidgetView<View>('recall-view', data.mine || !answers.length ? 'mine' : 'check');
  // The one that needs the person most is open first.
  const first = useMemo(() => {
    const states: number[] = answers.map((a) => URGENCY[answerState(a)]);
    return Math.max(0, states.indexOf(Math.min(...states)));
  }, [answers]);
  const [at, setAt] = useWidgetView<number>('recall-at', first);
  const [, setThing] = useWidgetView<string>('recall-thing', '');
  const [picked, setPicked] = useWidgetView<RecallArea[] | null>('recall-areas', null);
  const mine = view === 'mine' || !answers.length;
  const asked = live.refreshing ? (live.patch?.countries as RecallArea[] | undefined) : undefined;
  const areas = (mine ? picked : asked) ?? (data.areas?.length ? data.areas : [...RECALL_AREAS]);
  const waiting = <p role="status" className={cn('m-0', WIDGET_LABEL)}>Opening your list.</p>;

  if (compact) {
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          {mine ? (
            b.ready ? <MineGlimpse b={b} areas={areas} showAll={showAll} onOpen={(id) => { setThing(id); showAll?.(); }} /> : waiting
          ) : answers.length > 1 ? (
            <SeveralGlimpse data={{ ...data, answers }} live={live} showAll={showAll} onOpen={(i) => { setAt(i); showAll?.(); }} />
          ) : (
            <Glimpse answer={answers[0]} data={data} b={b} live={live} showAll={showAll} />
          )}
        </SurfaceBody>
      </Surface>
    );
  }

  const now = Math.min(at, answers.length - 1);
  const answer = answers[now];
  const missing = answers.some((a) => missedChecks(a).length || partChecks(a).length);
  const bought = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className={WIDGET_LABEL}>Bought in</span>
      <Areas areas={areas} disabled={live.refreshing} onChange={(next) => (mine ? setPicked(next) : void live.refresh({ countries: next }))} />
    </div>
  );
  return (
    <Surface
      header={
        <>
          <SurfaceTitle>{mine ? 'My things' : 'Recall check'}</SurfaceTitle>
          <GlanceMeta items={mine ? [] : [checkedWords(data.checkedAt), data.since ? `Only since ${dayWords(data.since)}` : null, listOf((data.areas ?? []).map((a) => AREA_NAMES[a]))]} />
        </>
      }
      right={answers.length ? <Segmented<View> size="sm" label="Show" value={mine ? 'mine' : 'check'} onChange={setView} options={[{ value: 'check', label: 'This check' }, { value: 'mine', label: b.data.things.length ? `My things, ${b.data.things.length}` : 'My things' }]} /> : null}
      footer={<GlanceMeta items={[mine || missing ? null : 'Read from the agencies\u2019 own lists', 'No match does not prove a thing is safe', 'Look at the official notice before you act']} />}
    >
      <SurfaceBody className="flex flex-col gap-4">
        {live.refreshing && !mine ? <p role="status" className={cn('m-0', WIDGET_LABEL)}>Asking the agencies.</p> : null}
        {live.error && !live.refreshing && !mine ? <p role="status" className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.attention)}>That could not be checked just now. What is here still holds.</p> : null}
        {mine ? (
          b.ready ? <MyThings b={b} areas={areas}>{bought}</MyThings> : waiting
        ) : (
          <>
            {answers.length > 1 ? (
              <>
                <p className={WIDGET_LEAD}>{tallySentence(answers.map((a) => answerState(a)))}</p>
                <ThingPick answers={answers} at={now} onPick={setAt} />
              </>
            ) : null}
            <AnswerPage key={`${thingName(answer.thing)}-${answer.checkedAt}`} answer={answer} data={data} b={b} live={live} swap={swapAt(live, answers, now)} bought={live.canRefresh ? bought : null} />
          </>
        )}
      </SurfaceBody>
    </Surface>
  );
};
