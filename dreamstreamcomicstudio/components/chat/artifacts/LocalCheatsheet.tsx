import React, { useState } from 'react';
import type { CheatsheetPhrase, LocalCheatsheetArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { LOCAL_NUMBER } from '../../../shared/medicines/callNumbers';
import { NUMBERS_CHECKED } from '../../../shared/medicines/emergency';
import { dayWords } from '../../../shared/recalls/words';
import { Button, IconButton, Input } from '../../ds';
import { Icon } from '../../icons';
import { FOCUS_RING, RADIUS_CONTROL, WIDGET_BODY, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_MEASURE, WIDGET_VALUE } from '../studioDesign';
import { useAskChat } from '../trip/askChat';
import { FactList, Glance, GlanceMeta, LongBody, Surface, SurfaceBody, SurfaceTitle, safeHref, useCompact, type GlanceFact } from './kit';
import { byTopic, caps, dialable, firstPart, numbersOf, plugWords, plugsText, type CallNumber } from './phrases/model';
import { PhraseView } from './phrases/PhraseView';
import { useSay, type Say } from './phrases/useSay';
import './phrases/phrases.css';

// What somebody needs in a place they do not know (docs/design/widgets.md).
//  - A glance: the numbers to call, two phrases to show or hear, and what the plug, the water and a tip are like.
//  - The full card: every phrase, one press from the whole screen and one from being said; the numbers; the plug against
//    the one at home; money and manners.
// The numbers come from the checked list, then from a public source, and never from the assistant: with neither, the card
// says "your local emergency number" and links an official page. Plugs and mains come from that source with a link;
// phrases and customs are the assistant's own words, and the card says so.

/** A page of a source, in the line it is named in. */
const Page: React.FC<{ href: string; children: string }> = ({ href, children }) =>
  safeHref(href) ? <a href={safeHref(href)} target="_blank" rel="noopener noreferrer" className={cn('underline decoration-[color:var(--ds-faint)] underline-offset-4', RADIUS_CONTROL, FOCUS_RING)}>{children}</a> : <>{children}</>;

/** A number to tap on a phone. */
const Numbers: React.FC<{ list: readonly CallNumber[] }> = ({ list }) => (
  <dl className="ph-numbers">
    {list.map((n) => {
      const tel = dialable(n.number);
      return (
        <div key={n.number} className="min-w-0">
          <dt className={WIDGET_LABEL}>{n.who}</dt>
          <dd className={cn('m-0', WIDGET_FIGURE)}>
            {tel ? <a href={`tel:${tel}`} aria-label={`Call ${n.number}, ${n.who.toLowerCase()}`} className={cn('underline decoration-[color:var(--ds-faint)] decoration-1 underline-offset-4 can-hover:hover:decoration-[color:var(--ds-ink)]', RADIUS_CONTROL, FOCUS_RING)}>{n.number}</a> : n.number}
          </dd>
        </div>
      );
    })}
  </dl>
);

const Phrase: React.FC<{ p: CheatsheetPhrase; index: number; lang?: string; voice: Say; onOpen(index: number): void; how?: boolean }> = ({ p, index, lang, voice, onOpen, how = true }) => (
  <li className="ph-row" data-saying={voice.saying === index || undefined}>
    <button type="button" className={cn('ph-open', FOCUS_RING)} onClick={() => onOpen(index)} aria-label={`${p.meaning}: ${p.local}. Show it large`}>
      <b lang={lang}><span dir="auto">{p.local}</span></b>
      <span className={cn('block', WIDGET_LABEL)}><span className="text-[var(--ds-ink)]">{p.meaning}</span>{how && p.say ? `, ${p.say}` : ''}</span>
    </button>
    {voice.can ? <IconButton className="-me-2" label={voice.saying === index ? 'Stop' : `Say ${p.meaning}`} onClick={() => voice.say(p.local, index)}><Icon name={voice.saying === index ? 'stop' : 'volume'} size={18} /></IconButton> : null}
  </li>
);

const Points: React.FC<{ title: string; list: readonly string[] | undefined }> = ({ title, list }) =>
  list?.length ? (
    <section className="min-w-0">
      <h4 className={cn('m-0 mb-1', WIDGET_VALUE)}>{title}</h4>
      <ul className={cn('m-0 list-disc space-y-1 ps-5', WIDGET_BODY)}>{list.map((w) => <li key={w}>{w}</li>)}</ul>
    </section>
  ) : null;

export const LocalCheatsheet: React.FC<{ data: LocalCheatsheetArtifact }> = ({ data }) => {
  const compact = useCompact();
  const phrases = (data.phrases ?? []).filter((p) => p?.local && p.meaning);
  const voice = useSay(data.languageCode, phrases.map((p) => p.local).join(' '));
  const [large, setLarge] = useState<number | null>(null);
  const [wish, setWish] = useState('');
  const { ask, said } = useAskChat();
  const numbers = numbersOf(data);
  const lang = data.languageCode;
  const plugs = data.sourced?.plugs.length ? plugsText(data.sourced.plugs, compact) : data.plug;
  const mains = data.sourced?.volts.length ? data.sourced.volts.join(' or ') : data.voltage;
  const view = <PhraseView phrases={phrases} at={large} onAt={setLarge} lang={lang} voice={voice} />;

  if (compact) {
    const water = firstPart(data.tapWater);
    const tip = firstPart(data.tipping);
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <Glance>
            <SurfaceTitle>{`${data.destination}, what to know`}</SurfaceTitle>
            {numbers.list.length ? <div className="mt-1"><Numbers list={numbers.list.slice(0, 3)} /></div> : null}
            {phrases.length ? <ul className="ph-glance m-0 mt-1 list-none p-0">{phrases.slice(0, 2).map((p, i) => <Phrase key={p.local} p={p} index={i} lang={lang} voice={voice} onOpen={setLarge} how={false} />)}</ul> : null}
            <GlanceMeta className="mt-2" items={[plugs || mains ? [plugs && `Plug ${plugs}`, mains].filter(Boolean).join(', ') : null, water ? `Tap water: ${water.toLowerCase()}` : null, tip ? `Tips: ${tip.toLowerCase()}` : null, numbers.from ? null : 'Look up the emergency number before you go']} />
            {voice.notice && large === null ? <p role="status" className={cn('m-0 mt-1', WIDGET_LABEL)}>{voice.notice}</p> : null}
            {view}
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  const fits = plugWords(data.sourced, data.home);
  const facts: GlanceFact[] = (
    [['Money', data.currency], ['Cash or card', data.cashNorm], ['Tips', data.tipping], ['Tap water', data.tapWater], ['Plugs', plugs], ['Mains', mains]] as const
  ).flatMap(([label, value]) => (value ? [{ label, value }] : []));
  const groups = byTopic(phrases);
  const list = (
    <div className="grid min-w-0 gap-3">
      {groups.map((g) => (
        <div key={g.topic} className="min-w-0">
          {g.topic ? <h5 className={cn('m-0 font-normal', WIDGET_LABEL)}>{g.topic}</h5> : null}
          <ul className="ph-list">{g.list.map(({ p, index }) => <Phrase key={`${p.local}-${index}`} p={p} index={index} lang={lang} voice={voice} onOpen={setLarge} />)}</ul>
        </div>
      ))}
    </div>
  );
  const source = data.sourced?.source;
  const fromSource = [numbers.from === 'source' ? 'emergency numbers' : null, data.sourced?.plugs.length ? 'plugs' : null, data.sourced?.volts.length ? 'mains' : null].filter((x): x is string => x !== null);
  const anySource = Boolean(source && fromSource.length) || numbers.from === 'checked';
  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>
          <div className="grid min-w-0 gap-6">
            <header className="min-w-0">
              <SurfaceTitle>{`${data.destination}, what to know`}</SurfaceTitle>
              {numbers.from ? (
                <>
                  <div className="mt-2"><Numbers list={numbers.list} /></div>
                  {numbers.note ? <p className={cn('m-0 mt-1', WIDGET_LABEL)}>{numbers.note}</p> : null}
                </>
              ) : (
                <p className={cn('m-0 mt-1', WIDGET_BODY, WIDGET_MEASURE)}>
                  {`In an emergency, call ${LOCAL_NUMBER}. We have no checked one for ${data.destination}: look it up before you go`}
                  {data.official ? <>{', for example in the '}<Page href={data.official.url}>{data.official.title}</Page></> : null}.
                </p>
              )}
            </header>

            {phrases.length ? (
              <section className="min-w-0">
                <h4 className={cn('m-0', WIDGET_VALUE)}>{data.language ? `Phrases in ${data.language}` : 'Phrases'}</h4>
                <p className={cn('m-0 mb-1', WIDGET_LABEL)}>{`Press one to show it large to somebody${voice.can ? ', or have it said' : ''}.`}</p>
                {phrases.length > 12 ? <div className="-mx-[var(--widget-pad)]"><LongBody limit={460} more={`Show all ${phrases.length} phrases`} className="px-[var(--widget-pad)]">{list}</LongBody></div> : list}
                {voice.notice && large === null ? <p role="status" className={cn('m-0 mt-1.5', WIDGET_LABEL)}>{voice.notice}</p> : null}
                <form
                  className="mt-3 flex min-w-0 flex-wrap items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!wish.trim()) return;
                    ask(`How do I say "${wish.trim()}" in ${data.language ?? `the language of ${data.destination}`}? Show it with the phrases for ${data.destination}.`);
                    setWish('');
                  }}
                >
                  <Input value={wish} maxLength={160} onChange={(e) => setWish(e.target.value)} aria-label="Something else to say" placeholder="Something else to say" className="min-w-0 flex-1 basis-48" />
                  <Button type="submit" variant="outline" disabled={!wish.trim()}><Icon name="translate" size={16} />Ask for it</Button>
                </form>
                {said ? <p role="status" className={cn('m-0 mt-1.5', WIDGET_LABEL)}>{said}</p> : null}
              </section>
            ) : null}

            {facts.length ? <div className="min-w-0"><FactList facts={facts} />{fits ? <p className={cn('m-0 mt-2', WIDGET_BODY, WIDGET_MEASURE)}>{fits}</p> : null}</div> : null}
            {data.warnings?.length || data.etiquette?.length ? (
              <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] gap-x-10 gap-y-5">
                <Points title="Watch out for" list={data.warnings} />
                <Points title="Manners" list={data.etiquette} />
              </div>
            ) : null}

            <p className={cn('m-0', WIDGET_LABEL_SIZE, 'text-[var(--ds-muted)]', WIDGET_MEASURE)}>
              {numbers.from === 'checked' ? `Emergency numbers checked against official pages on ${dayWords(NUMBERS_CHECKED)}. ` : null}
              {source && fromSource.length ? <>{`${caps(fromSource.length > 1 ? `${fromSource.slice(0, -1).join(', ')} and ${fromSource[fromSource.length - 1]}` : fromSource[0])} for ${data.sourced!.country} from `}<Page href={source.url}>{source.name}</Page>. </> : null}
              {anySource ? 'The rest was written by the assistant and is not checked.' : 'Written by the assistant and not checked against a source.'}
            </p>
          </div>
          {view}
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
