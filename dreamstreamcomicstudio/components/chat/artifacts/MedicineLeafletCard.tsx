import React, { useEffect, useMemo } from 'react';
import type { MedicineAnswer, MedicineLabel, MedicineLeafletArtifact, MedicinePartId } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { newRowId } from '../../../services/board/datasets';
import { addMedicine, findOwn, learnFrom, MOST_COMPARED, MOST_LISTED, ownFrom, questionOf } from '../../../shared/medicines/list';
import { readable } from '../../../shared/medicines/names';
import { finder, finderOf, findIn, KIND_NAMES, partOf } from '../../../shared/medicines/parts';
import { headed } from '../../../shared/medicines/sentences';
import { ASK_SOMEONE, byWeight, CREDIT, labelName, madeAs, missSentence, NEAR_CREDIT, NOT_ADVICE, otherSentence, pairSentence, pairsSentence, pairState, SILENT, supplySentence, US_ONLY } from '../../../shared/medicines/words';
import { dayWords, listOf } from '../../../shared/recalls/words';
import { Button } from '../../ds/Button';
import { FILTER_CHIP, FILTER_CHIP_ON } from '../../ds/FilterChips';
import { SearchField } from '../../ds/SearchField';
import { Segmented } from '../../ds/Segmented';
import { Select } from '../../ds/Select';
import { Icon } from '../../icons';
import {
  FOCUS_RING, MUTED, RADIUS_CONTROL, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_TITLE, WIDGET_VALUE, WRAP_TEXT
} from '../studioDesign';
import { GlanceMeta, LinkGroup, PeekLine, relativeTime, Surface, SurfaceBody, useCardFrame, useCompact, useLiveData, usePeek, useWidgetView } from './kit';
import { QuietLink } from './MarketParts';
import { CountryPick, EmergencyLine, useHelpAbove } from './medicines/EmergencyParts';
import { boxedOf, BoxedWarnings, firstLines, Heading, LimitRows, Lines, mentionMeta, PairDesk, PairWords, PartDesk, Quote, signsOf } from './medicines/LabelParts';
import { listSentence, MyMedicinesList, NameForm, type Ask, type Lookup } from './medicines/MyMedicines';
import { useMedicines, type MyMedicines } from './medicines/useMedicines';

// What the official US label of a medicine says, and where two to five labels name each other
// (docs/features/component-library.md).
//  - compact: the number to call, the boxed warning, then the label's own words for one part at a time, picked with a
//    press. Several medicines: one sentence, and the strongest quotes or a row for each pair.
//  - detailed: every part with one open, a word to find in the labels, both versions and other makers' labels, the pairs
//    with every sentence that names the other, the shortage list, and the person's own list on this device.
// Every word about a medicine is copied from a label (server/src/ai/medicines). A label that says nothing is never shown
// as good news, and one that could not be read is never shown as one that says nothing.

const DAILYMED = 'https://dailymed.nlm.nih.gov/dailymed/';
/** A choice among a few, in the kit's chip. */
const chipClass = (on: boolean): string => cn(FILTER_CHIP, on ? FILTER_CHIP_ON : 'border-[var(--ds-hairline)] bg-[var(--ds-canvas)] text-[var(--ds-ink)] hover:border-[var(--ds-control-border-hover)]', TRANSITION, FOCUS_RING);
/** The body size in the readable amber: something did not answer. */
const UNANSWERED = cn('text-[length:var(--ds-text-base)] leading-5', WRAP_TEXT, STATUS_INK.attention);
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const checkedWords = (at: string): string => {
  const when = relativeTime(at);
  return when ? `Checked ${when}` : '';
};
/** "Zolprofen 200 mg caplets, over the counter" */
const aboutLabel = (l: MedicineLabel): string => [madeAs(l), l.kind ? KIND_NAMES[l.kind] : 'kind not listed'].join(', ');

/** Asking for labels again with other medicines. A label somebody chose stays chosen while the others change. */
const useLookup = (data: MedicineLeafletArtifact): Lookup => {
  const live = useLiveData();
  const [chosen, setChosen] = useWidgetView<Record<string, string>>('leaflet-chosen', {});
  return {
    can: live.canRefresh,
    busy: live.refreshing,
    ask: (medicines, more) => {
      const picks = { ...chosen };
      for (const m of medicines) if (m.label) picks[m.medicine] = m.label;
      setChosen(picks);
      void live.refresh({ medicines: medicines.map((m): Ask => ({ ...m, ...(picks[m.medicine] ? { label: picks[m.medicine] } : {}) })), mine: false, shortage: data.medicines.some((m) => m.supply), ...more });
    }
  };
};
/** The same question again. The version that was asked for leads, so it is asked for again. */
const asksOf = (medicines: readonly MedicineAnswer[]): Ask[] => medicines.map((m) => ({ medicine: m.asked, ...(m.labels.length > 1 && m.labels[0].kind === 'rx' ? { version: 'rx' } : {}) }));

/** On top of a label for another strength or form than was asked about, before anything else it says. */
const NotTheOne: React.FC<{ label: MedicineLabel }> = ({ label }) => {
  const said = otherSentence(label);
  return said ? <p className={cn('m-0 flex items-start gap-2 font-semibold', WIDGET_BODY, WIDGET_MEASURE)}><Icon name="warning" size={16} className={cn('mt-0.5 shrink-0', STATUS_INK.attention)} /><span>{said}</span></p> : null;
};

const LookupError: React.FC = () => {
  const live = useLiveData();
  if (!live.error) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <p role="status" className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.attention)}>The labels could not be read again just now. What is here is from before.</p>
      {live.retry ? <Button size="sm" variant="outline" loading={live.refreshing} onClick={() => void live.retry?.()}>Try again</Button> : null}
    </div>
  );
};

/** A medicine without a label: said in words, with what to try. */
const Missing: React.FC<{ medicines: readonly MedicineAnswer[]; index: number; look: Lookup }> = ({ medicines, index, look }) => {
  const m = medicines[index];
  const near = look.can && m.state === 'none' ? (m.near ?? []).slice(0, 4) : [];
  const swap = (name: string) => look.ask(asksOf(medicines).map((a, i) => (i === index ? { medicine: name } : a)));
  // Labels for another form than was asked for: one of them can still be opened, by the person who chooses it.
  const forms = look.can && m.state === 'none' && m.otherForm !== undefined ? (m.choices ?? []).slice(0, 4) : [];
  const open = (c: (typeof forms)[number]) => look.ask(asksOf(medicines).map((a, i) => (i === index ? { ...a, label: c.id, ...(c.kind ? { version: c.kind } : {}) } : a)));
  return (
    <div className="flex flex-col gap-2">
      <p className={cn('m-0', WIDGET_MEASURE, m.state === 'missed' ? UNANSWERED : WIDGET_BODY)}>{missSentence(near.length ? { ...m, near: undefined } : m)}</p>
      <div className="flex flex-wrap items-center gap-2">
        {near.length ? <span className={WIDGET_LABEL}>Spelled like it:</span> : null}
        {near.map((n) => <Button key={n} size="sm" variant="outline" disabled={look.busy} onClick={() => swap(n)}>{capital(readable(n))}</Button>)}
        {forms.map((c) => <Button key={c.id} size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal py-1" disabled={look.busy} onClick={() => open(c)}>{[c.brand ? readable(c.brand) : m.name, c.form].filter(Boolean).join(', ')}</Button>)}
        {look.can && m.state === 'missed' ? <Button size="sm" variant="outline" loading={look.busy} onClick={() => look.ask(asksOf(medicines))}>Ask again</Button> : null}
        <QuietLink href={DAILYMED} className={WIDGET_LABEL}>Search DailyMed yourself</QuietLink>
      </div>
      {near.length ? <p className={cn('m-0', WIDGET_CAPTION)}>{NEAR_CREDIT}.</p> : null}
    </div>
  );
};

const KeepButton: React.FC<{ m: MedicineAnswer; mine: MyMedicines; variant?: 'outline' | 'ghost' }> = ({ m, mine, variant = 'outline' }) => {
  if (!mine.ready || !m.labels.length || mine.data.medicines.length >= MOST_LISTED) return null;
  if (findOwn(mine.data, ownFrom(m))) return <span className={cn('px-3', WIDGET_LABEL)}>On your list</span>;
  return <Button size="sm" variant={variant} onClick={() => mine.edit((d) => addMedicine(d, ownFrom(m), newRowId('med'), mine.today), 'Put a medicine on the list', 'On your list, on this device only')}>Keep on my list</Button>;
};

// ── Compact ──────────────────────────────────────────────────────────────────

/** The parts a person can turn to on a small card, in the words of a chip. */
const CHIPS: readonly { id: MedicinePartId; say: string }[] = [
  { id: 'avoid', say: 'Do not take if' }, { id: 'mixing', say: 'Mixing' }, { id: 'how', say: 'How to take' }, { id: 'side_effects', say: 'Side effects' }, { id: 'pregnancy', say: 'Pregnancy' },
  { id: 'warnings', say: 'Warnings' }, { id: 'uses', say: 'What it is for' }, { id: 'overdose', say: 'Too much' }, { id: 'storing', say: 'Storing' }, { id: 'contents', say: 'Inside' }
];
const FOUND = 'found';

const LabelGlimpse: React.FC<{ m: MedicineAnswer; data: MedicineLeafletArtifact; showAll?: () => void }> = ({ m, data, showAll }) => {
  const [, setPart] = useWidgetView<MedicinePartId | null>('leaflet-part', null);
  const label = m.labels[0];
  const look = data.look ?? [];
  const find = useMemo(() => finderOf(look), [look]);
  const hits = useMemo(() => findIn(label, find), [label, find]);
  const there = CHIPS.filter((c) => partOf(label, c.id));
  // The part that was asked about is always among the few that fit.
  const asked = there.find((c) => c.id === data.about);
  const chips = [...(asked ? [asked] : []), ...there.filter((c) => c !== asked)].slice(0, 5);
  const [open, setOpen] = useWidgetView<string>('leaflet-glance', look.length ? FOUND : chips[0]?.id ?? '');
  const part = chips.find((c) => c.id === open);
  const text = part ? partOf(label, part.id)?.texts[0] : undefined;
  const limits = part?.id === 'how' ? label.limits?.rows : undefined;
  const some = text ? firstLines(text.lines, 300).slice(0, 4) : [];
  const chip = (id: string, say: React.ReactNode) => (
    <button key={id} type="button" aria-pressed={open === id} onClick={() => setOpen(id)} className={chipClass(open === id)}>{say}</button>
  );
  return (
    <div className="flex flex-col gap-2.5">
      <div>
        <h3 className={WIDGET_TITLE}>{m.name}</h3>
        <p className={cn('m-0', WIDGET_LABEL)}>{aboutLabel(label)}</p>
      </div>
      <NotTheOne label={label} />
      <BoxedWarnings boxed={partOf(label, 'boxed') ? [{ label }] : []} short />
      <div role="group" aria-label="Parts of the label" className="flex flex-wrap gap-1.5">
        {look.length ? chip(FOUND, `\u201c${look[0]}\u201d`) : null}
        {chips.map((c) => chip(c.id, c.say))}
      </div>
      <div aria-live="polite" className="min-h-12"><div className="ds-fade-in flex flex-col gap-2" key={open}>
        {open === FOUND ? (
          hits.hits.length ? (
            <>
              {hits.hits.slice(0, 2).map((h, i) => <Quote key={i} text={h.text} find={find} meta={h.from} lead={!i} />)}
              {hits.total > 2 ? <p className={cn('m-0', WIDGET_LABEL)}>{`${hits.total - 2} more in this label.`}</p> : null}
            </>
          ) : <p className={cn('m-0', WIDGET_BODY)}>{`The parts of the label shown here do not mention ${listOf(look, 'or')}. ${SILENT}`}</p>
        ) : limits ? (
          <>
            <LimitRows rows={limits} find={null} />
            <p className={cn('m-0', WIDGET_LABEL)}>{`The label\u2019s own limits for ${madeAs(label)}, not a dose for you.`}</p>
          </>
        ) : text && part ? (
          <div className="flex flex-col gap-1">
            <p className={cn('m-0', WIDGET_LABEL)}>{text.from}</p>
            <Lines lines={some} find={find} />
            {showAll && (some.length < text.lines.length || text.cut) ? <div><Button size="sm" variant="ghost" className="-mx-3" onClick={() => { setPart(part.id); showAll(); }}>Read the rest of this part</Button></div> : null}
          </div>
        ) : null}
      </div></div>
      <BoxedWarnings boxed={boxedOf([m], false, label)} short />
    </div>
  );
};

/** One pair among several; pointing at it says its sentence where the card's own was. */
const PairGlance: React.FC<{ id: string; say: string; names: string; children: React.ReactNode; onOpen?: () => void }> = ({ id, say, names, children, onOpen }) => {
  const peek = usePeek(id, say);
  return (
    <li>
      <button
        {...peek.button}
        onClick={onOpen ?? peek.button.onClick}
        data-on={peek.on || undefined}
        className={cn('-mx-2 w-[calc(100%+1rem)] px-2 py-1.5 text-left can-hover:hover:bg-[var(--ds-hover)] data-[on]:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, TRANSITION, FOCUS_RING, '-outline-offset-2')}
      >
        <span className="leaflet-pair"><span className={WIDGET_BODY}>{names}</span>{children}</span>
      </button>
    </li>
  );
};

const PairsGlimpse: React.FC<{ data: MedicineLeafletArtifact; look: Lookup; showAll?: () => void }> = ({ data, look, showAll }) => {
  const [, setPair] = useWidgetView<string>('leaflet-pair', '');
  const { medicines, pairs } = data;
  const ranked = byWeight(pairs);
  const lost = medicines.filter((m) => !m.labels.length);
  return (
    <div className="flex flex-col gap-2.5">
      <LinkGroup>
        <PeekLine>{pairsSentence(pairs, medicines)}</PeekLine>
        {pairs.length > 1 ? (
          <ul className="m-0 mt-1 list-none p-0">
            {ranked.slice(0, 6).map((p) => (
              <PairGlance key={`${p.a}-${p.b}`} id={`${p.a}-${p.b}`} say={p.mentions[0] ? `\u201c${headed(p.mentions[0].text).text}\u201d` : pairSentence(p, medicines)} names={`${medicines[p.a].name} and ${medicines[p.b].name}`} onOpen={showAll ? () => { setPair(`${p.a}-${p.b}`); showAll(); } : undefined}>
                <PairWords pair={p} />
              </PairGlance>
            ))}
          </ul>
        ) : null}
      </LinkGroup>
      {pairs.length > 6 ? <p className={cn('m-0', WIDGET_LABEL)}>{`${pairs.length - 6} more pairs in the full card.`}</p> : null}
      {pairs.length === 1 ? (
        // One sentence from each label, before a second one from the same.
        [0, 1].flatMap((side) => pairs[0].mentions.filter((x) => x.by === (side ? pairs[0].b : pairs[0].a)).slice(0, 1)).map((x, i) => <Quote key={i} text={x.text} find={finder(x.word)} meta={mentionMeta(medicines, x)} />)
      ) : null}
      <BoxedWarnings boxed={boxedOf(medicines, true)} short />
      {lost.length && pairState(ranked[0]) !== 'unread' ? <p className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.attention)}>{lost.map(missSentence).join(' ')}</p> : null}
      {look.can && medicines.some((m) => m.state === 'missed' || m.unread?.length) ? <div><Button size="sm" variant="outline" loading={look.busy} onClick={() => look.ask(asksOf(medicines))}>Ask again</Button></div> : null}
    </div>
  );
};

const ListGlimpse: React.FC<{ mine: MyMedicines; look: Lookup; showAll?: () => void }> = ({ mine, look, showAll }) => {
  const list = mine.data.medicines;
  const some = list.slice(0, MOST_COMPARED);
  return (
    <div className="flex flex-col gap-2.5">
      <p className={WIDGET_LEAD}>{listSentence(mine)}</p>
      {list.length ? <p className={cn('m-0', WIDGET_BODY)}>{listOf(list.slice(0, 8).map((m) => m.name))}{list.length > 8 ? ` and ${list.length - 8} more` : ''}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        {look.can && some.length > 1 ? <Button size="sm" loading={look.busy} onClick={() => look.ask(some.map(questionOf))}>{`Compare ${some.length} labels`}</Button> : null}
        {showAll ? <Button size="sm" variant="outline" onClick={showAll}>{list.length ? 'Open my list' : 'Start my list'}</Button> : null}
      </div>
      <GlanceMeta items={['Kept on this device only']} />
    </div>
  );
};

// ── Detailed ─────────────────────────────────────────────────────────────────

const Supply: React.FC<{ m: MedicineAnswer; medicines: readonly MedicineAnswer[]; look: Lookup }> = ({ m, medicines, look }) => {
  if (!m.supply) return look.can ? <Button size="sm" variant="ghost" className="-mx-3" loading={look.busy} onClick={() => look.ask(asksOf(medicines), { shortage: true })}>Is it in short supply?</Button> : null;
  return (
    <section aria-label="Supply" className="flex w-full flex-col gap-1.5">
      <p className={cn('m-0', m.supply.state === 'missed' ? UNANSWERED : WIDGET_BODY)}>{supplySentence(m.supply, m.name)} <QuietLink href="https://dps.fda.gov/drugshortages">FDA shortage list</QuietLink></p>
      {m.supply.rows.length ? (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {m.supply.rows.slice(0, 4).map((r, i) => (
            <li key={i} className={WIDGET_LABEL}>
              <span className="text-[var(--ds-ink)]">{r.what ?? m.name}</span>
              {`. ${[r.company, r.status, r.reason, r.updated ? `updated ${dayWords(r.updated)}` : ''].filter(Boolean).join(', ')}.`}
            </li>
          ))}
          {m.supply.rows.length > 4 ? <li className={WIDGET_LABEL}>{`${m.supply.rows.length - 4} more on the list.`}</li> : null}
        </ul>
      ) : null}
    </section>
  );
};

/** One medicine: which label this is, its versions, its boxed warning and every part. */
const LabelPage: React.FC<{ index: number; data: MedicineLeafletArtifact; look: Lookup; mine: MyMedicines; find: RegExp | null; children?: React.ReactNode }> = ({ index, data, look, mine, find, children }) => {
  const m = data.medicines[index];
  const [shown, setShown] = useWidgetView<string>(`leaflet-label-${index}`, '');
  const [part, setPart] = useWidgetView<MedicinePartId | null>('leaflet-part', data.about && data.about !== 'boxed' ? data.about : 'avoid');
  const label = m.labels.find((l) => l.id === shown) ?? m.labels[0];
  const several = data.medicines.length > 1;
  if (!label) return <Missing medicines={data.medicines} index={index} look={look} />;
  const other = (id: string) => look.ask(asksOf(data.medicines).map((a, i) => (i === index ? { ...a, label: id, ...(m.choices?.find((c) => c.id === id)?.kind ? { version: m.choices.find((c) => c.id === id)!.kind } : {}) } : a)));
  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-56">
            {several ? null : <h3 className={WIDGET_TITLE}>{m.name}</h3>}
            <p className={cn('m-0', several ? WIDGET_BODY : WIDGET_LABEL)}>
              {[aboutLabel(label), label.brand && label.brand.toLowerCase() !== m.name.toLowerCase() ? `sold as ${readable(label.brand)}` : '', label.maker ? readable(label.maker) : 'maker not listed'].filter(Boolean).join(', ')}
            </p>
            <GlanceMeta className="mt-0.5" items={[label.date ? `Label from ${dayWords(label.date)}` : 'No date listed', <QuietLink key="l" href={label.url}>Full label at DailyMed</QuietLink>]} />
          </div>
          <KeepButton m={m} mine={mine} />
        </div>
        {m.usName ? <p className={cn('m-0', WIDGET_LABEL)}>{`US labels call ${m.name.toLowerCase()} ${m.usName}.`}</p> : null}
        {m.labels.length > 1 || m.choices?.length ? (
          <div className="flex flex-wrap items-center gap-2">
            {m.labels.length > 1 ? <Segmented<string> size="sm" label="Version" value={label.id} onChange={setShown} options={m.labels.map((l) => ({ value: l.id, label: l.kind === 'rx' ? 'Prescription' : l.kind === 'otc' ? 'Over the counter' : 'Other' }))} /> : null}
            {m.choices?.length && look.can ? (
              <Select size="sm" aria-label="Another label" wrapperClassName="w-52" value="" placeholder="Another maker’s label" disabled={look.busy} onChange={(e) => other(e.target.value)} options={m.choices.map((c) => ({ value: c.id, label: [c.brand ? readable(c.brand) : m.name, c.strength ?? '', c.form ?? '', c.maker ? readable(c.maker) : '', c.kind ? KIND_NAMES[c.kind] : '', c.date?.slice(0, 4)].filter(Boolean).join(', ') }))} />
            ) : null}
          </div>
        ) : null}
        <NotTheOne label={label} />
        {m.unread?.length ? <p className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.attention)}>{`Its ${listOf(m.unread.map((k) => KIND_NAMES[k]))} label could not be read just now.`}</p> : null}
        {m.siblings?.length ? <p className={cn('m-0', WIDGET_LABEL, WIDGET_MEASURE)}>{`Other products called ${m.name} hold something else: ${m.siblings.slice(0, 3).map((s) => s.map(readable).join(' with ')).join('; ')}. Compare the active ingredients on your pack.`}</p> : null}
      </header>
      {several ? null : <BoxedWarnings boxed={[...(partOf(label, 'boxed') ? [{ label }] : []), ...boxedOf([m], false, label)]} find={find} />}
      {children}
      <PartDesk label={label} open={part} onOpen={setPart} find={find} />
      <div className="-mt-1"><Supply m={m} medicines={data.medicines} look={look} /></div>
    </div>
  );
};

/** Words worth looking for, shown only when a label has them. */
const COMMON = ['food', 'alcohol', 'driving', 'children', 'kidney', 'liver', 'heart', 'sleep'];

const WordSearch: React.FC<{ data: MedicineLeafletArtifact; typed: string; onType: (word: string) => void }> = ({ data, typed, onType }) => {
  const read = data.medicines.filter((m) => m.labels.length);
  const find = useMemo(() => finder(typed), [typed]);
  const chips = useMemo(() => [...new Set([...(data.look ?? []), ...COMMON])].filter((w) => read.some((m) => m.labels.some((l) => findIn(l, finder(w), 1).total))).slice(0, 6), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const [all, setAll] = useWidgetView<boolean>('leaflet-all-hits', false);
  const found = useMemo(() => read.flatMap((m) => m.labels.map((l) => ({ m, l, ...findIn(l, find, 60) }))), [data, find]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = found.reduce((n, f) => n + f.total, 0);
  const several = found.length > 1;
  const each = all ? 60 : several ? 2 : 4;
  return (
    <section aria-label="Find a word" className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <SearchField className="min-w-0 max-w-72 flex-1 basis-52" label={read.length > 1 ? 'Find a word in these labels' : 'Find a word in this label'} placeholder={read.length > 1 ? 'Find a word in these labels' : 'Find a word in this label'} value={typed} onChange={onType} resultText={find ? `${total} found` : undefined} />
        {chips.length ? <div role="group" aria-label="Words people look for" className="flex min-w-0 flex-1 basis-[26rem] flex-wrap gap-2">{chips.map((w) => <button key={w} type="button" aria-pressed={typed.trim().toLowerCase() === w} onClick={() => onType(typed.trim().toLowerCase() === w ? '' : w)} className={chipClass(typed.trim().toLowerCase() === w)}>{w}</button>)}</div> : null}
      </div>
      {find ? (
        <div aria-live="polite" className="flex flex-col gap-3">
          {found.map(({ m, l, hits, total: n }) => (
            <div key={l.id} className="flex flex-col gap-2">
              {several ? <p className={cn('m-0', WIDGET_VALUE)}>{labelName(l)}{m.labels.length > 1 && l.kind ? `, ${KIND_NAMES[l.kind]}` : ''}</p> : null}
              {hits.slice(0, each).map((h, i) => <Quote key={i} text={h.text} find={find} meta={<>{h.from}{h.reader === 'professionals' ? ', written for doctors' : ''}</>} />)}
              {n ? null : <p className={cn('m-0', WIDGET_LABEL)}>{`Not in the parts of the label we get. ${SILENT}`} <QuietLink href={l.url}>Full label</QuietLink></p>}
            </div>
          ))}
          {!all && found.some((f) => f.hits.length > each) ? <div><Button size="sm" variant="ghost" className="-mx-3" onClick={() => setAll(true)}>{`Show all ${total}`}</Button></div> : null}
        </div>
      ) : null}
    </section>
  );
};

/** Several medicines: each with what it is, one of them open. Pointing at one leaves only its pairs in full ink. */
const MedicinePick: React.FC<{ medicines: readonly MedicineAnswer[]; at: number; onPick: (i: number) => void; onOver: (i: number | null) => void }> = ({ medicines, at, onPick, onOver }) => (
  <div role="group" aria-label="Medicines" className="grid gap-x-2 gap-y-1 [grid-template-columns:repeat(auto-fit,minmax(min(100%,8rem),1fr))]">
    {medicines.map((m, i) => (
      <button key={i} type="button" aria-pressed={i === at} onClick={() => onPick(i)} onPointerEnter={(e) => e.pointerType !== 'touch' && onOver(i)} onPointerLeave={() => onOver(null)} onFocus={() => onOver(i)} onBlur={() => onOver(null)} className={cn('min-w-0 px-2.5 py-2 text-left can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', i === at && 'bg-[var(--ds-active)]', RADIUS_CONTROL, TRANSITION, FOCUS_RING, '-outline-offset-2')}>
        <span className={cn('block', WIDGET_VALUE)}>{m.name}</span>
        <span className={cn('block', WIDGET_LABEL_SIZE, m.state === 'missed' ? STATUS_INK.attention : MUTED)}>{m.labels.length ? readable(listOf(m.labels[0].ingredients)) : m.state === 'missed' ? 'Did not answer' : 'No US label found'}</span>
      </button>
    ))}
  </div>
);

const Detailed: React.FC<{ data: MedicineLeafletArtifact; look: Lookup; mine: MyMedicines; country: string; onCountry: (c: string) => void; above: boolean }> = ({ data, look, mine, country, onCountry, above }) => {
  const { medicines, pairs } = data;
  const [picked, setPicked] = useWidgetView<number>('leaflet-at', 0);
  const [pair, setPair] = useWidgetView<string>('leaflet-pair', '');
  const [typed, setTyped] = useWidgetView<string>('leaflet-word', data.look?.[0] ?? '');
  const [over, setOver] = React.useState<number | null>(null);
  const [listing, setListing] = useWidgetView<boolean>('leaflet-list', !!data.mine);
  const at = Math.min(picked, Math.max(0, medicines.length - 1));
  const several = medicines.length > 1;
  const read = medicines.filter((m) => m.labels.length);
  const find = useMemo(() => finder(typed), [typed]);
  const search = <WordSearch data={data} typed={typed} onType={setTyped} />;
  const add = (name: string): string | null => {
    if (medicines.some((m) => m.asked.toLowerCase() === name.toLowerCase())) return 'It is here already.';
    look.ask([...asksOf(medicines), { medicine: name }]);
    return null;
  };
  return (
    <div className="flex flex-col gap-5">
      <EmergencyLine signs={signsOf(data)} urgent={data.urgent && !above} country={country} />
      {onlyHelp(data) ? <HaveReady /> : null}
      <LookupError />
      {several ? (
        <section aria-label="What the labels say about each other" className="flex flex-col gap-3">
          <p aria-live="polite" className={cn(WIDGET_LEAD, WIDGET_MEASURE)}>{pairsSentence(pairs, medicines)}</p>
          <PairDesk pairs={pairs} medicines={medicines} open={pair} onOpen={setPair} over={over} />
        </section>
      ) : null}
      {several ? <BoxedWarnings boxed={boxedOf(medicines, true)} short /> : null}
      {several && read.length ? search : null}
      {several ? (
        <div className="flex flex-col gap-2 border-t border-[var(--ds-hairline-soft)] pt-4">
          <Heading>Read each label</Heading>
          <MedicinePick medicines={medicines} at={at} onPick={setPicked} onOver={setOver} />
        </div>
      ) : null}
      {medicines.length ? <LabelPage key={at} index={at} data={data} look={look} mine={mine} find={find}>{several ? null : search}</LabelPage> : null}
      {look.can && medicines.length ? (
        <div className="flex flex-wrap items-end justify-between gap-3 border-t border-[var(--ds-hairline-soft)] pt-4">
          {!several && !read.length ? <NameForm label="Look up another name" action="Look it up" busy={look.busy} onSave={(name) => { look.ask([{ medicine: name }]); return null; }} /> : medicines.length < MOST_COMPARED ? <NameForm label={several ? 'Add another to compare' : 'Do you take something else with it?'} action={several ? 'Add it' : 'Compare'} busy={look.busy} onSave={add} /> : <p className={cn('m-0', WIDGET_LABEL)}>Five labels fit side by side.</p>}
          {several ? <Button size="sm" variant="ghost" disabled={look.busy} onClick={() => { setPicked(0); look.ask(asksOf(medicines).filter((_, i) => i !== at)); }}>{`Take ${medicines[at].name} out`}</Button> : null}
        </div>
      ) : null}
      {medicines.length ? (
        <section aria-label="My medicines" className="border-t border-[var(--ds-hairline-soft)] pt-3">
          <Button size="sm" variant="ghost" className="-mx-3" aria-expanded={listing} onClick={() => setListing((v) => !v)}>
            {`My medicines${mine.data.medicines.length ? `, ${mine.data.medicines.length}` : ''}`}
            <Icon name="chevron-down" size={16} className={cn('transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', listing && 'rotate-180')} />
          </Button>
          {listing ? <div className="ds-fade-in pt-2"><MyMedicinesList mine={mine} look={look} /></div> : null}
        </section>
      ) : onlyHelp(data) ? null : <MyMedicinesList mine={mine} look={look} />}
      <footer className="flex flex-col gap-2 border-t border-[var(--ds-hairline-soft)] pt-3">
        {above ? null : <CountryPick country={country} onChange={onCountry} />}
        <p className={cn('m-0', WIDGET_LABEL, WIDGET_MEASURE)}>{`${US_ONLY} ${NOT_ADVICE}`}</p>
        <GlanceMeta items={[read.length ? checkedWords(data.checkedAt) : null, data.asOf ? `FDA list updated ${dayWords(data.asOf)}` : null, <QuietLink key="c" href="https://open.fda.gov/">{CREDIT}</QuietLink>]} />
      </footer>
    </div>
  );
};

/** A card that is only there for the numbers to call: nobody is offered a list to fill in then. */
const onlyHelp = (d: MedicineLeafletArtifact): boolean => !!d.urgent && !d.mine && !d.medicines.length;
const HaveReady: React.FC = () => <p className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE)}>They will ask what was taken, how much and when. Have the pack ready if you can. Do not wait for signs of illness.</p>;

export const MedicineLeafletCard: React.FC<{ data: MedicineLeafletArtifact }> = ({ data: saved }) => {
  // A card saved by an older version can lack one of its lists.
  const data = useMemo<MedicineLeafletArtifact>(() => ({ ...saved, medicines: (saved.medicines ?? []).map((m) => ({ ...m, labels: (m.labels ?? []).map((l) => ({ ...l, parts: l.parts ?? [], ingredients: l.ingredients ?? [] })) })), pairs: (saved.pairs ?? []).map((p) => ({ ...p, mentions: p.mentions ?? [], shared: p.shared ?? [] })) }), [saved]);
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const mine = useMedicines();
  const look = useLookup(data);
  const [chosen, setCountry] = useWidgetView<string>('leaflet-country', data.country ?? '');
  // The question already has the numbers under it (HelpNow.tsx): here they are one quiet line, for the same country.
  const helped = useHelpAbove();
  const above = helped !== null;
  const country = helped || chosen;
  const { ready, edit, data: kept } = mine;
  const { medicines } = data;
  // A listed medicine learns what is in it from a label that was read, so the same ingredient twice is noticed.
  const learned = useMemo(() => learnFrom(kept, medicines), [kept, medicines]);
  useEffect(() => {
    if (ready && learned !== kept) edit((d) => learnFrom(d, medicines), 'Added what is in a medicine');
  }, [ready, learned, kept, edit, medicines]);

  if (!compact) {
    return (
      <Surface>
        <SurfaceBody className="pt-[var(--widget-pad)]"><Detailed data={data} look={look} mine={mine} country={country} onCountry={setCountry} above={above} /></SurfaceBody>
      </Surface>
    );
  }
  if (above && onlyHelp(data)) return <p className={cn('m-0', WIDGET_LABEL)}>The numbers to call are above.</p>;
  const [first] = medicines;
  const read = medicines.filter((m) => m.labels.length);
  return (
    <Surface tone="plain">
      <SurfaceBody className="flex flex-col gap-3 pt-[var(--widget-pad)]">
        <EmergencyLine signs={signsOf(data)} urgent={data.urgent && !above} country={country} />
        {onlyHelp(data) ? <HaveReady /> : !first ? <ListGlimpse mine={mine} look={look} showAll={showAll} /> : medicines.length > 1 ? <PairsGlimpse data={data} look={look} showAll={showAll} /> : first.labels.length ? <LabelGlimpse m={first} data={data} showAll={showAll} /> : <Missing medicines={medicines} index={0} look={look} />}
        {first ? (
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <GlanceMeta items={[
              read.length === 1 && medicines.length === 1 ? <QuietLink key="l" href={read[0].labels[0].url}>{`US label${read[0].labels[0].date ? `, ${dayWords(read[0].labels[0].date)}` : ', no date listed'}`}</QuietLink> : read.length ? 'From US labels' : null,
              ASK_SOMEONE.replace(/\.$/, '')
            ]} />
            <span className="-mx-3 flex flex-wrap items-center">
              {medicines.length === 1 ? <KeepButton m={first} mine={mine} variant="ghost" /> : null}
              {showAll ? <Button size="sm" variant="ghost" onClick={showAll}>{medicines.length > 1 ? 'Read the labels' : read.length ? 'All of the label' : 'More'}</Button> : null}
            </span>
          </div>
        ) : null}
      </SurfaceBody>
    </Surface>
  );
};
