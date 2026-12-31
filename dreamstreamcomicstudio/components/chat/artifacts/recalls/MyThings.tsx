// The list of things a person owns: what is new first, one press to check it all, and each thing with its notices.
import React, { useMemo, useState } from 'react';
import type { RecallArea, RecallKind, RecallNotice, RecallThing } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { newRowId } from '../../../../services/board/datasets';
import type { NoticeMark, OwnedThing } from '../../../../shared/board/data/types';
import { asVehicle, kindOf, thingName, withKind } from '../../../../shared/recalls/match';
import { addThing, checkedSince, editThing, findThing, markNotice, markOf, MOST_THINGS, removeThing, thingViews, watchLine, withoutVin, type ThingView } from '../../../../shared/recalls/things';
import { answerSentence } from '../../../../shared/recalls/words';
import { Button } from '../../../ds/Button';
import { Collapse } from '../../../ds/Collapse';
import { Input } from '../../../ds/Input';
import { Progress } from '../../../ds/Progress';
import { Select } from '../../../ds/Select';
import { Icon, iconForProduct } from '../../../icons';
import { FOCUS_RING, RADIUS_CONTROL, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_VALUE } from '../../studioDesign';
import { GlanceMeta, useWidgetView } from '../kit';
import { checkedWords, MissedLine, NoticeDesk, StateWords, type NoticeActions } from './RecallParts';
import type { Belongings } from './useBelongings';

export const KIND_WORDS: Record<RecallKind, string> = { product: 'Household item', vehicle: 'Car or motorcycle', food: 'Food', medicine: 'Medicine', device: 'Medical device' };
const THIS_YEAR = new Date().getFullYear();
export const MODEL_YEARS = Array.from({ length: 40 }, (_, i) => THIS_YEAR + 1 - i);

/** A picture of what it is, from our own set. The words choose it, and a thing the set does not know gets none. */
export const ThingIcon: React.FC<{ thing: RecallThing; size?: 20 | 24 }> = ({ thing, size = 20 }) => (
  <Icon name={kindOf(thing) === 'vehicle' ? 'car' : iconForProduct(thing.product)} size={size} className="shrink-0 text-[var(--ds-muted)]" />
);

export const detailWords = (t: RecallThing): string => [t.model ? `Model ${t.model}` : '', t.lot ? `Lot ${t.lot}` : ''].filter(Boolean).join(', ');

// ── Adding and changing a thing ──────────────────────────────────────────────

const Labelled: React.FC<{ name: string; className?: string; children: React.ReactNode }> = ({ name, className, children }) => (
  <label className={cn('flex min-w-0 flex-col gap-1', WIDGET_LABEL, className)}>
    {name}
    {children}
  </label>
);

export const ThingForm: React.FC<{ was?: RecallThing; action: string; onSave: (thing: RecallThing) => void; onCancel?: () => void; short?: boolean; problem?: (thing: RecallThing) => string | null; autoFocus?: boolean }> = ({ was, action, onSave, onCancel, short = false, problem, autoFocus }) => {
  const [t, setT] = useState({ product: was?.product ?? '', brand: was?.brand ?? '', model: was?.model ?? '', lot: was?.lot ?? '', year: was?.year ? String(was.year) : '' });
  const [picked, setPicked] = useState<RecallKind | ''>(was?.also ? '' : (was?.kind ?? ''));
  const [said, setSaid] = useState<string | null>(null);
  const set = (key: keyof typeof t) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setSaid(null);
    setT((v) => ({ ...v, [key]: e.target.value }));
  };
  const words: RecallThing = { product: t.product.trim(), ...(t.brand.trim() ? { brand: t.brand.trim() } : {}), ...(t.year ? { year: Number(t.year) } : {}) };
  // Picked by hand, or read from the words: then what else they fit is looked up too.
  const { kind, also } = picked ? { kind: picked, also: undefined } : words.product || words.brand ? withKind(words) : { kind: 'product' as const, also: undefined };
  const car = kind === 'vehicle';
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const full: RecallThing = { ...words, kind, ...(also ? { also } : {}), ...(!car && t.model.trim() ? { model: t.model.trim() } : {}), ...(!car && t.lot.trim() ? { lot: t.lot.trim() } : {}) };
    const thing = car ? asVehicle(full) : full;
    const wrong = withoutVin(full) !== full ? 'Leave the VIN out. Recalls are listed by make, model and year, and a VIN belongs to one car.' : !thing.product ? (car ? 'Say which model it is.' : 'Say what it is.') : problem?.(thing) ?? null;
    if (wrong) return setSaid(wrong);
    onSave(thing);
    if (!was) setT({ product: '', brand: '', model: '', lot: '', year: '' });
    setPicked(was ? kind : '');
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2.5">
      <div className="grid gap-x-3 gap-y-2.5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,8.5rem),1fr))]">
        <Labelled name={car ? 'Make' : 'Brand'}><Input className="h-9" value={t.brand} onChange={set('brand')} maxLength={60} autoComplete="off" autoFocus={autoFocus} /></Labelled>
        <Labelled name={car ? 'Model' : 'What it is'}><Input className="h-9" value={t.product} onChange={set('product')} maxLength={100} autoComplete="off" placeholder={car ? undefined : 'crib, heater, kettle'} /></Labelled>
        {car ? (
          <Labelled name="Model year"><Select value={t.year} onChange={set('year')} placeholder="Pick a year" options={MODEL_YEARS.map((y) => ({ value: String(y), label: String(y) }))} /></Labelled>
        ) : short ? null : (
          <>
            <Labelled name="Model, if you know it"><Input className="h-9" value={t.model} onChange={set('model')} maxLength={60} autoComplete="off" /></Labelled>
            <Labelled name="Lot or batch, if it has one"><Input className="h-9" value={t.lot} onChange={set('lot')} maxLength={60} autoComplete="off" /></Labelled>
          </>
        )}
        {short ? null : (
          <Labelled name="Kind" className="col-span-full max-w-56"><Select value={kind} onChange={(e) => setPicked(e.target.value as RecallKind)} options={(Object.keys(KIND_WORDS) as RecallKind[]).map((k) => ({ value: k, label: KIND_WORDS[k] }))} /></Labelled>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" variant="outline">{action}</Button>
        {onCancel ? <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button> : null}
        {said ? <p role="alert" className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.error)}>{said}</p> : null}
      </div>
    </form>
  );
};

// ── Marks on a listed thing ──────────────────────────────────────────────────

const SAID: Record<Exclude<NoticeMark, 'seen'>, string> = { not_mine: 'Marked as not yours', done: 'Marked as dealt with' };
export const listedActions = (b: Belongings, thing: OwnedThing): NoticeActions => ({
  canFinish: true,
  markOf: (n) => markOf(b.data, thing.id, n.id),
  mark: (n, as) => b.edit((d) => markNotice(d, thing.id, n.id, as, b.today), 'Marked a recall', as && as !== 'seen' ? SAID[as] : undefined)
});
/** Opening a notice makes it no longer new. Quietly: there is nothing to undo. */
export const readNotice = (b: Belongings, thing: OwnedThing, n: RecallNotice): void => {
  if (!markOf(b.data, thing.id, n.id)) b.edit((d) => markNotice(d, thing.id, n.id, 'seen', b.today), 'Read a recall');
};

// ── One press for all of it ──────────────────────────────────────────────────

export const CheckAll: React.FC<{ b: Belongings; areas: readonly RecallArea[]; things?: readonly OwnedThing[] }> = ({ b, areas, things = b.data.things }) => {
  const { running, start } = b.checking;
  if (!things.length) return null;
  const label = things.length === 1 ? 'Check it now' : `Check all ${things.length}`;
  return (
    <Button size="sm" loading={!!running} onClick={() => start(things, areas)}>
      {running ? 'Checking' : label}
    </Button>
  );
};

/** What the last press did, for the eye and for a screen reader. */
export const CheckStatus: React.FC<{ b: Belongings }> = ({ b }) => {
  const { running, failed } = b.checking;
  return (
    <div role="status" className="contents">
      {running ? (
        <div className="flex max-w-80 flex-col gap-1">
          <Progress size="sm" value={running.done} max={running.total} label="Checking your things" valueText={`${running.done} of ${running.total}`} />
          <span className={WIDGET_CAPTION}>{`${running.done} of ${running.total} checked`}</span>
        </div>
      ) : failed ? (
        <p className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.attention)}>{`${failed} thing${failed === 1 ? '' : 's'} could not be checked just now. What was found before still stands.`}</p>
      ) : null}
    </div>
  );
};

// ── The list ─────────────────────────────────────────────────────────────────

const Thing: React.FC<{ b: Belongings; view: ThingView; areas: readonly RecallArea[]; open: boolean; onPress: () => void }> = ({ b, view: v, areas, open, onPress }) => {
  const [editing, setEditing] = useState(false);
  const id = React.useId();
  const busy = !!b.checking.running?.ids.includes(v.thing.id);
  const all = [...v.open, ...v.handled];
  const answer = v.check ? { thing: v.thing, kind: kindOf(v.thing), notices: v.open, found: v.check.found, checks: v.check.checks, checkedAt: v.check.at } : null;
  return (
    <li>
      <button
        type="button"
        onClick={onPress}
        aria-expanded={open}
        aria-controls={id}
        className={cn('-mx-2 flex w-[calc(100%+1rem)] items-start gap-3 px-2 py-2.5 text-left can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, TRANSITION, FOCUS_RING, '-outline-offset-2')}
      >
        <ThingIcon thing={v.thing} />
        <span className="min-w-0 flex-1">
          <span className="recall-row">
            <span className={WIDGET_VALUE}>{v.name}</span>
            <StateWords state={v.state} fresh={v.fresh.length > 0} kind={v.thing.kind} />
          </span>
          {!open && v.open[0] ? <span className={cn('block truncate', WIDGET_LABEL)}>{v.open[0].title}</span> : null}
          <span className={cn('block', WIDGET_CAPTION)}>{[detailWords(v.thing) || KIND_WORDS[kindOf(v.thing)], busy ? 'checking now' : v.check ? checkedWords(v.check.at).replace(/^C/, 'c') : ''].filter(Boolean).join(', ')}</span>
        </span>
        <Icon name="chevron-down" size={16} className={cn('mt-0.5 shrink-0 text-[var(--ds-muted)] transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', open && 'rotate-180')} />
      </button>
      <Collapse open={open} id={id}>
        <div className="flex flex-col gap-3 pb-4 pt-1">
          <p className={cn('m-0', WIDGET_BODY, v.state === 'match' && 'sr-only')}>
            {!answer ? 'Not checked yet.' : v.state === 'handled' ? `Every recall found for ${v.name} is marked as dealt with or not yours.` : answerSentence(answer)}
          </p>
          {answer ? <MissedLine answers={[answer]} busy={busy} said={v.state === 'unsure'} onRetry={() => b.checking.start([v.thing], areas)} /> : null}
          {all.length ? <NoticeDesk id={v.thing.id} thing={v.thing} notices={all} actions={listedActions(b, v.thing)} onOpened={(n) => readNotice(b, v.thing, n)} /> : null}
          {editing ? (
            <ThingForm
              was={v.thing}
              action="Save"
              problem={(t) => (findThing(b.data, t) && findThing(b.data, t)?.id !== v.thing.id ? 'That is on your list already.' : null)}
              onCancel={() => setEditing(false)}
              onSave={(t) => {
                b.edit((d) => editThing(d, v.thing.id, t), 'Changed a thing', `Changed: ${thingName(t)}`);
                setEditing(false);
              }}
            />
          ) : (
            <div className="-mx-3 flex flex-wrap gap-x-1">
              <Button size="sm" variant="ghost" disabled={!!b.checking.running} onClick={() => b.checking.start([v.thing], areas)}>{v.check ? 'Check this again' : 'Check this one'}</Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>{!v.thing.model && kindOf(v.thing) !== 'vehicle' ? 'Add its model or lot' : 'Change its details'}</Button>
              <Button size="sm" variant="ghost" onClick={() => b.edit((d) => removeThing(d, v.thing.id), 'Took a thing off the list', `Off your list: ${v.name}`)}>Take it off the list</Button>
            </div>
          )}
        </div>
      </Collapse>
    </li>
  );
};

export const MyThings: React.FC<{ b: Belongings; areas: readonly RecallArea[]; children?: React.ReactNode }> = ({ b, areas, children }) => {
  const [open, setOpen] = useWidgetView<string>('recall-thing', '');
  const [adding, setAdding] = useWidgetView<boolean>('recall-adding', false);
  const views = useMemo(() => thingViews(b.data), [b.data]);
  // The order holds still while a notice is read: it only changes when a thing comes, goes or is checked.
  const stamp = `${b.data.things.map((t) => t.id).join()}|${b.data.checks.map((c) => c.at).join()}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const order = useMemo(() => views.map((v) => v.thing.id), [stamp]);
  const shown = [...views].sort((x, y) => order.indexOf(x.thing.id) - order.indexOf(y.thing.id));
  const empty = !views.length;
  const full = views.length >= MOST_THINGS;
  const press = (v: ThingView) => {
    const next = open === v.thing.id ? '' : v.thing.id;
    setOpen(next);
    // The first notice is on the page as soon as the thing opens.
    if (next && v.open[0]) readNotice(b, v.thing, v.open[0]);
  };
  const add = (t: RecallThing) => {
    const id = newRowId('own');
    b.edit((d) => addThing(d, t, id, b.today), 'Put a thing on the list', `On your list: ${thingName(t)}`);
    if (!b.sample) b.checking.start([{ ...t, id, added: b.today }], areas);
  };
  const since = views.every((v) => v.check) ? checkedSince(b.data) : undefined;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <p className={WIDGET_LEAD}>{empty ? 'Put the things you own on this list, and check them all for recalls with one press.' : watchLine(b.data, views).say}</p>
        {empty ? null : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <CheckAll b={b} areas={areas} />
            <Button size="sm" variant="ghost" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>
              <Icon name="plus" size={16} />
              Add something
            </Button>
            {since ? <span className={WIDGET_LABEL}>{checkedWords(since)}</span> : null}
          </div>
        )}
        <CheckStatus b={b} />
        {b.unsaved ? <p role="status" className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.error)}>Not saved. This browser&rsquo;s storage is full or blocked.</p> : null}
      </div>
      {empty || adding ? (
        full ? <p className={cn('m-0', WIDGET_LABEL)}>{`Your list is full at ${MOST_THINGS} things. Take one off to add another.`}</p> : (
          <section aria-label="Add something you own" className={cn(!empty && 'border-y border-[var(--ds-hairline-soft)] py-3')}>
            <ThingForm action={b.sample ? 'Add it' : 'Add and check it'} onSave={add} problem={(t) => (findThing(b.data, t) ? 'That is on your list already.' : null)} />
          </section>
        )
      ) : null}
      {empty ? null : (
        <ul className="m-0 list-none divide-y divide-[var(--ds-hairline-soft)] p-0">
          {shown.map((v) => <Thing key={v.thing.id} b={b} view={v} areas={areas} open={open === v.thing.id} onPress={() => press(v)} />)}
        </ul>
      )}
      {children}
      <GlanceMeta items={['Kept on this device only', 'The agencies never see your model or lot numbers']} />
    </div>
  );
};
