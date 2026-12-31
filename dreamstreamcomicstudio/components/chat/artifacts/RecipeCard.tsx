import React, { useMemo } from 'react';
import type { RecipeCardArtifact, RecipeParameterView } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { Button } from '../../ds/Button';
import { Checkbox } from '../../ds/Checkbox';
import { Field } from '../../ds/Field';
import { Input } from '../../ds/Input';
import { Segmented } from '../../ds/Segmented';
import { Select } from '../../ds/Select';
import { Icon } from '../../icons';
import { FADE_IN, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD } from '../studioDesign';
import { useAskChat } from '../trip/askChat';
import { Expandable, Glance, Surface, SurfaceBody, useCompact, useWidgetView } from './kit';
import { CardHead, WordButton } from './learn/parts';
import { choiceName, hintOf, joined, missingOf, nameOf, runMessage, startValues, toldParts, usesOf, type Values } from './recipeWords';

// A saved job: something the chat was taught to do once and can do again. The card says what it does, asks for what it
// needs, says what it uses and what that means for the cost, and starts it as a message in the chat.
// `runnable` false draws it without the form, for a list that has its own buttons.

const ParamField: React.FC<{ p: RecipeParameterView; value: string; onChange: (v: string) => void }> = ({ p, value, onChange }) => {
  const name = nameOf(p.key);
  if (p.input_type === 'boolean') return <Checkbox checked={value === 'true'} onCheckedChange={(on) => onChange(String(!!on))} label={p.description || name} />;
  const label = p.requirement === 'required' ? name : `${name}, if you like`;
  if (p.options?.length) {
    const short = p.options.length <= 4 && p.options.join('').length <= 30;
    return (
      <Field label={label} description={p.description}>
        {short ? <Segmented label={name} value={value} onChange={onChange} options={p.options.map((o) => ({ value: o, label: choiceName(o) }))} /> : <Select value={value} onChange={(e) => onChange(e.target.value)} placeholder="Choose one" options={p.options.map((o) => ({ value: o, label: choiceName(o) }))} />}
      </Field>
    );
  }
  return (
    <Field label={label} description={p.description}>
      <Input type="text" inputMode={p.input_type === 'number' ? 'decimal' : undefined} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
};

export const RecipeCard: React.FC<{ data: RecipeCardArtifact; runnable?: boolean }> = ({ data, runnable = true }) => {
  const compact = useCompact();
  const { ask, said } = useAskChat();
  const params = useMemo(() => (data?.parameters ?? []).filter((p) => p?.key), [data?.parameters]);
  const [values, setValues] = useWidgetView<Values>('values', useMemo(() => startValues(params), [params]));
  const [filling, setFilling] = useWidgetView<boolean>('filling', false);
  if (!data?.title) return null;

  const several = !!(data.swarm || data.agents?.length);
  const atOnce = 'works on several parts at once';
  const uses = usesOf((data.tools ?? []).map((tool) => ({ tool }))).filter((u) => !several || u.say !== atOnce);
  const needs = params.filter((p) => p.requirement === 'required');
  const missing = missingOf(params, values);
  const run = () => {
    if (missing.length) {
      setFilling(true);
      return;
    }
    ask(runMessage(data, params.map((p) => [p.key, values[p.key] ?? ''] as const)));
  };
  const asks = needs.length ? `Needs from you: ${joined(needs.map((p) => nameOf(p.key).toLowerCase()))}.` : 'It needs nothing from you.';
  // One blank to fill is filled right in the answer; more of them open a form.
  const only = needs.length === 1 && needs[0].input_type !== 'boolean' && !needs[0].options?.length ? needs[0] : null;
  const does = uses.length ? ` It ${joined(uses.map((u) => u.say))}.` : '';
  const cost = several ? 'There is no fixed price. It works on several parts at once, so it counts more than a normal message.' : 'There is no fixed price. It counts like a message in this chat, and a long job counts more.';
  const form = params.length ? (
    <form
      className="grid gap-3 [@container_glance_(min-width:34rem)]:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        run();
      }}
    >
      {params.map((p) => <ParamField key={p.key} p={p} value={values[p.key] ?? ''} onChange={(v) => setValues((all) => ({ ...all, [p.key]: v }))} />)}
      <button type="submit" hidden />
    </form>
  ) : null;
  const start = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button size="sm" onClick={run} disabled={filling && missing.length > 0}>{said ?? 'Run it'}</Button>
      <span className={cn('min-w-0 flex-1 basis-48', WIDGET_CAPTION)}>{filling && missing.length ? `Still missing: ${joined(missing)}.` : cost}</span>
    </div>
  );

  if (compact)
    return (
      <Surface tone="plain">
        <SurfaceBody className="pt-[var(--widget-pad)]">
          <Glance>
            <div className="grid gap-2.5">
              <div>
                <p className={cn('m-0', WIDGET_LEAD)}><span className="font-semibold">{data.title}.</span> {data.description}</p>
                <p className={cn('m-0', WIDGET_LABEL)}>{runnable && only ? does.trim() : `${asks}${does}`}</p>
              </div>
              {runnable && only ? (
                <form
                  className="grid gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!missing.length) run();
                  }}
                >
                  <div className="flex gap-2">
                    <Input type="text" className="min-w-0 flex-1" aria-label={only.description ? `${nameOf(only.key)}. ${only.description}` : nameOf(only.key)} placeholder={hintOf(only)} value={values[only.key] ?? ''} onChange={(e) => setValues((all) => ({ ...all, [only.key]: e.target.value }))} />
                    <Button type="submit" className="h-auto shrink-0" disabled={missing.length > 0}>{said ?? 'Run it'}</Button>
                  </div>
                  <p className={cn('m-0', WIDGET_CAPTION)}>{cost}</p>
                </form>
              ) : null}
              {runnable && !only && filling && form ? <div className={FADE_IN}>{form}</div> : null}
              {runnable && !only ? start : null}
            </div>
          </Glance>
        </SurfaceBody>
      </Surface>
    );

  return (
    <Surface>
      <CardHead title={data.title} sub={data.description} />
      <SurfaceBody>
        <Glance>
          <div className="grid gap-4">
            {uses.length || several ? (
              <ul className={cn('m-0 flex list-none flex-wrap gap-x-5 gap-y-1.5 p-0', WIDGET_BODY)} aria-label="What it does">
                {uses.map((u) => <li key={u.say} className="inline-flex items-center gap-1.5"><Icon name={u.icon} size={18} className="text-[var(--ds-muted)]" />{u.say.charAt(0).toUpperCase() + u.say.slice(1)}</li>)}
                {several ? <li className="inline-flex items-center gap-1.5"><Icon name="people" size={18} className="text-[var(--ds-muted)]" />{atOnce.charAt(0).toUpperCase() + atOnce.slice(1)}</li> : null}
              </ul>
            ) : null}
            {runnable ? form ?? <p className={cn('m-0', WIDGET_BODY)}>{asks}</p> : params.length ? <p className={cn('m-0', WIDGET_LABEL)}>Asks for {joined(params.map((p) => nameOf(p.key).toLowerCase()))}</p> : null}
            {runnable ? start : null}
          </div>
        </Glance>
      </SurfaceBody>
      {data.instructions || data.activities?.length ? (
        <Expandable moreLabel="What it was told to do" lessLabel="Hide what it was told">
          <div className="grid gap-3 px-[var(--widget-pad)] pb-[var(--widget-pad)]">
            {data.instructions ? <Told text={data.instructions} /> : null}
            {data.activities?.length ? (
              <div>
                <p className={cn('m-0', WIDGET_LABEL)}>Afterwards you can ask</p>
                <ul className="m-0 mt-1 grid list-none gap-0.5 p-0">{data.activities.map((a) => <li key={a} className={WIDGET_BODY}>{a}</li>)}</ul>
              </div>
            ) : null}
            {runnable ? <span><WordButton icon="pencil" onClick={() => ask(`Change my saved job “${data.title}”${data.slug ?? data.id ? ` (${data.slug ?? data.id})` : ''}. First tell me what can be changed.`)}>Change it</WordButton></span> : null}
          </div>
        </Expandable>
      ) : null}
    </Surface>
  );
};

const Told: React.FC<{ text: string }> = ({ text }) => (
  <p className={cn('m-0 whitespace-pre-wrap', WIDGET_BODY)}>
    {toldParts(text).map((part, i) => (part.blank ? <span key={i} className="font-semibold">{part.text}</span> : part.text))}
  </p>
);
