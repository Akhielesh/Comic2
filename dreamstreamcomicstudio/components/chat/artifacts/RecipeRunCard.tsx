import React from 'react';
import type { RecipeRunArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { downloadTextFile } from '../../../services/chatUtils';
import { Icon } from '../../icons';
import { STATUS_INK, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_TITLE, WRAP_TEXT } from '../studioDesign';
import { Expandable, Glance, GlanceMeta, Surface, SurfaceBody, useCompact } from './kit';
import { AskButton, CardHead, WordButton } from './learn/parts';
import { joined, nameOf, past, runMessage, tookText, usesOf, type Use } from './recipeWords';

// What a saved job did: with what it was started, what it used on the way and how often, how many sources it names,
// and what it made when that is a set of facts rather than a text. The text itself is the answer above the card.

const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
const didText = (uses: readonly Use[], sources?: number): string => {
  const parts = uses.slice(0, 3).map((u) => `${past(u.say)} ${times(u.times)}`);
  const all = [...parts, sources ? `names ${sources} source${sources === 1 ? '' : 's'}` : ''].filter(Boolean);
  return all.length ? `It ${joined(all)}.` : '';
};

/** Facts as facts: names and values, lists and little groups, never a wall of brackets. */
const Facts: React.FC<{ value: unknown; depth?: number }> = ({ value, depth = 0 }) => {
  if (value === null || value === undefined || value === '') return <span className="text-[var(--ds-muted)]">nothing</span>;
  if (typeof value === 'boolean') return <>{value ? 'Yes' : 'No'}</>;
  if (typeof value !== 'object') return <>{String(value)}</>;
  if (depth > 3) return <>{JSON.stringify(value)}</>;
  if (Array.isArray(value)) {
    const plain = value.every((v) => typeof v !== 'object' || v === null);
    if (plain && value.map(String).join('').length < 60) return <>{value.map(String).join(', ')}</>;
    return <ol className="m-0 grid list-none gap-2 p-0">{value.map((v, i) => <li key={i} className="grid grid-cols-[1.25rem_minmax(0,1fr)]"><span className={cn('tabular-nums', WIDGET_LABEL)}>{i + 1}</span><div className="min-w-0"><Facts value={v} depth={depth + 1} /></div></li>)}</ol>;
  }
  return (
    <dl className="m-0 grid gap-1.5">
      {Object.entries(value).map(([k, v]) => {
        const deep = typeof v === 'object' && v !== null && !(Array.isArray(v) && v.every((x) => typeof x !== 'object'));
        return (
          <div key={k} className={cn('min-w-0', !deep && '[@container_glance_(min-width:26rem)]:grid [@container_glance_(min-width:26rem)]:grid-cols-[7.5rem_minmax(0,1fr)] [@container_glance_(min-width:26rem)]:gap-x-3')}>
            <dt className={depth === 0 && deep ? WIDGET_TITLE : WIDGET_LABEL}>{nameOf(k)}</dt>
            <dd className={cn('m-0', WRAP_TEXT, deep && 'mt-1')}><Facts value={v} depth={depth + 1} /></dd>
          </div>
        );
      })}
    </dl>
  );
};

export const RecipeRunCard: React.FC<{ data: RecipeRunArtifact }> = ({ data }) => {
  const compact = useCompact();
  if (!data?.title) return null;
  const ok = data.status === 'done';
  const params = (data.params ?? []).filter((p) => p?.value);
  const uses = usesOf(data.steps ?? []);
  const failed = uses.reduce((n, u) => n + u.failed, 0);
  const did = didText(uses, data.sources);
  const took = data.seconds ? tookText(data.seconds) : null;
  const state = (
    <p className={cn('m-0 flex items-start gap-2', WIDGET_LEAD)}>
      <Icon name={ok ? 'success' : 'error'} size={20} className={cn('mt-0.5', ok ? STATUS_INK.healthy : STATUS_INK.error)} />
      <span><span className="font-semibold">{data.title}</span> {ok ? 'is done.' : 'did not finish.'} {did}</span>
    </p>
  );
  const again = <AskButton icon="refresh" text={runMessage({ title: data.title, id: data.recipeId }, params.map((p) => [p.key, p.value] as const))}>{ok ? 'Run it again' : 'Try it again'}</AskButton>;
  const made = data.structured !== undefined && data.structured !== null;

  if (compact)
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <Glance>
            <div className="grid gap-1.5">
              {state}
              <GlanceMeta items={[...params.slice(0, 3).map((p) => `${nameOf(p.key)}: ${p.value.length > 48 ? `${p.value.slice(0, 46)}…` : p.value}`), took]} />
              <div className="flex flex-wrap items-center gap-x-5">
                {again}
                {ok && data.activities?.[0] ? <AskButton icon="chat" text={data.activities[0]}>{data.activities[0]}</AskButton> : null}
              </div>
            </div>
          </Glance>
        </SurfaceBody>
      </Surface>
    );

  const most = Math.max(1, ...uses.map((u) => u.times));
  return (
    <Surface>
      <CardHead title={data.title} sub={data.description} />
      <SurfaceBody>
        <Glance>
          <div className="grid gap-4">
            <p className={cn('m-0 flex items-start gap-2', WIDGET_LEAD)}>
              <Icon name={ok ? 'success' : 'error'} size={20} className={cn('mt-0.5', ok ? STATUS_INK.healthy : STATUS_INK.error)} />
              <span>{ok ? 'It is done' : 'It did not finish'}{took ? `${ok ? ' and took' : ' after'} ${took}` : ''}.{data.sources ? ` The answer names ${data.sources} source${data.sources === 1 ? '' : 's'}.` : ''}</span>
            </p>
            {params.length ? (
              <dl className="m-0 grid gap-1">
                {params.map((p) => <div key={p.key} className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-baseline gap-x-3"><dt className={WIDGET_LABEL}>{nameOf(p.key)}</dt><dd className={cn('m-0', WIDGET_BODY)}>{p.value}</dd></div>)}
              </dl>
            ) : null}
            {uses.length ? (
              <div>
                <ul className="m-0 grid list-none gap-1.5 p-0" aria-label="What it did">
                  {uses.map((u) => (
                    <li key={u.say} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-2.5">
                      <Icon name={u.icon} size={18} className="text-[var(--ds-muted)]" />
                      <span className="min-w-0">
                        <span className={cn('block', WIDGET_BODY)}>{past(u.say).replace(/^./, (c) => c.toUpperCase())}</span>
                        <span aria-hidden="true" className="mt-1 block h-1 rounded-full bg-[var(--ds-chart-2)]" style={{ width: `${(100 * u.times) / most}%` }} />
                      </span>
                      <span className={cn('tabular-nums', WIDGET_LABEL)}>{times(u.times)}</span>
                    </li>
                  ))}
                </ul>
                {failed ? <p className={cn('m-0 mt-1.5', WIDGET_CAPTION)}>{failed === 1 ? 'One of them came back without an answer.' : `${failed} of them came back without an answer.`}</p> : null}
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
              {again}
              {ok ? data.activities?.map((a) => <AskButton key={a} text={a}>{a}</AskButton>) : null}
            </div>
          </div>
        </Glance>
      </SurfaceBody>
      {made ? (
        <Expandable moreLabel="What it made" lessLabel="Hide what it made">
          <Glance>
            <div className={cn('grid gap-3 px-[var(--widget-pad)] pb-[var(--widget-pad)]', WIDGET_BODY)}>
              <Facts value={data.structured} />
              <span><WordButton icon="download" onClick={() => downloadTextFile(`${(data.recipeId ?? 'result').replace(/[^\w-]+/g, '-')}.json`, JSON.stringify(data.structured, null, 2), 'application/json')}>Save it as a file</WordButton></span>
            </div>
          </Glance>
        </Expandable>
      ) : null}
    </Surface>
  );
};
