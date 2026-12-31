// The pieces of the leaflet card: a boxed warning, the label's own words with what was looked for marked in them, the
// parts of a label with one open, and the pairs of medicines with the sentences that name each other. The number to call
// is in EmergencyParts.tsx, which the chat uses without any label.
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MedicineAnswer, MedicineLabel, MedicineLeafletArtifact, MedicineMention, MedicinePair, MedicinePartId, MedicineText } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { signsIn, type Sign } from '../../../../shared/medicines/emergency';
import { finder, findIn, marked, nonePart, partOf, PARTS, partName } from '../../../../shared/medicines/parts';
import { headed, ITEM } from '../../../../shared/medicines/sentences';
import { ASK_SOMEONE, byWeight, labelName, labelOf, madeAs, pairSentence, pairState, pairWords, SILENT } from '../../../../shared/medicines/words';
import { dayWords } from '../../../../shared/recalls/words';
import { Button } from '../../../ds/Button';
import { Icon } from '../../../icons';
import {
  FOCUS_RING, INK, MUTED, RADIUS_CONTROL, STATUS_EDGE, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_VALUE
} from '../../studioDesign';
import { LinkGroup, useLinked, useMeasure } from '../kit';
import { QuietLink } from '../MarketParts';
import './medicines.css';

const ROW = cn('-mx-2 min-w-0 px-2 py-2 text-left can-hover:hover:bg-[var(--ds-hover)] coarse:min-h-11', RADIUS_CONTROL, TRANSITION, FOCUS_RING, '-outline-offset-2');

// ── What the labels name ─────────────────────────────────────────────────────

const ALL_SIGNS: readonly Sign[] = ['overdose', 'breathing', 'suicide'];
/** The signs that the labels on this card name. */
export const signsOf = (d: Pick<MedicineLeafletArtifact, 'medicines' | 'urgent'>): Sign[] =>
  d.urgent ? [...ALL_SIGNS] : signsIn((d.medicines ?? []).flatMap((m) => (m.labels ?? []).flatMap((l) => (l.parts ?? []).flatMap((p) => p.texts.flatMap((t) => t.lines)))).join(' '));

// ── The label's own words ────────────────────────────────────────────────────

export const Marks: React.FC<{ text: string; find: RegExp | null }> = ({ text, find }) => (
  <>{marked(text, find).map((p, i) => (p.hit ? <mark key={i} className="rounded-[var(--ds-radius-sm)] bg-[var(--ds-active)] px-0.5 font-semibold text-[var(--ds-ink)]">{p.text}</mark> : <React.Fragment key={i}>{p.text}</React.Fragment>))}</>
);

/** One sentence, copied, with what was looked for marked in it. A numbered heading it stands under goes to the line below. */
export const Quote: React.FC<{ text: string; find: RegExp | null; meta?: React.ReactNode; lead?: boolean }> = ({ text, find, meta, lead }) => {
  const said = headed(text);
  return (
    <blockquote className="m-0 min-w-0">
      <p className={cn('m-0', lead ? WIDGET_LEAD : WIDGET_BODY, WIDGET_MEASURE)}>{'\u201c'}<Marks text={said.text} find={find} />{'\u201d'}</p>
      {meta || said.heading ? <footer className={cn('mt-0.5', WIDGET_CAPTION)}>{said.heading ? <>{said.heading}{meta ? ', ' : ''}</> : null}{meta}</footer> : null}
    </blockquote>
  );
};

const FOLD = 900;
/** What a part shows when it only follows the one that was opened. */
const FOLLOWS = 260;
/** The lines that make up the first `room` characters, never cut inside a line. */
export const firstLines = (lines: readonly string[], room: number): readonly string[] => {
  let used = 0;
  const end = lines.findIndex((l) => (used += l.length) > room);
  return end < 0 ? lines : lines.slice(0, Math.max(1, end));
};

/** Paragraphs and lists as the label has them. */
export const Lines: React.FC<{ lines: readonly string[]; find: RegExp | null }> = ({ lines, find }) => {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const line of lines) {
    const list = line.startsWith(ITEM);
    const last = blocks[blocks.length - 1];
    const words = list ? line.slice(ITEM.length) : line;
    if (last && list && last.list) last.lines.push(words);
    else blocks.push({ list, lines: [words] });
  }
  return (
    <div className={cn('flex flex-col gap-1.5', WIDGET_BODY, WIDGET_MEASURE)}>
      {blocks.map((b, i) => (b.list
        ? <ul key={i} className="m-0 flex list-disc flex-col gap-1 pl-4 marker:text-[var(--ds-muted)]">{b.lines.map((l, j) => <li key={j}><Marks text={l} find={find} /></li>)}</ul>
        : <Paragraph key={i} line={b.lines[0]} find={find} />))}
    </div>
  );
};
const Paragraph: React.FC<{ line: string; find: RegExp | null }> = ({ line, find }) => {
  const { heading, text } = headed(line);
  return <p className="m-0">{heading ? <span className="block font-semibold"><Marks text={heading} find={find} /></span> : null}<Marks text={text} find={find} /></p>;
};

/** The most a label allows, each line under the people the label says it for. A limit without them is never shown. */
export const LimitRows: React.FC<{ rows: readonly { who?: string; text: string }[]; find: RegExp | null }> = ({ rows, find }) => (
  <dl className="m-0 flex flex-col gap-2">
    {rows.map((r, i) => (
      <div key={i}>
        <dt className={WIDGET_LABEL}>{r.who ? r.who.replace(/^./, (c) => c.toUpperCase()) : 'The label names no age or group for this'}</dt>
        <dd className={cn('m-0 font-semibold', WIDGET_BODY, WIDGET_MEASURE)}>{'\u201c'}<Marks text={headed(r.text).text} find={find} />{'\u201d'}</dd>
      </div>
    ))}
  </dl>
);

const TextView: React.FC<{ text: MedicineText; find: RegExp | null; url: string; room: number; /** The name that stands above it already. */ under: string }> = ({ text: t, find, url, room, under }) => {
  const [all, setAll] = useState(false);
  const shown = all ? t.lines : firstLines(t.lines, room);
  const folded = shown.length < t.lines.length;
  return (
    <div className="flex flex-col gap-1.5">
      <h5 className={cn('m-0 font-normal', t.from.toLowerCase() === under.toLowerCase() ? 'sr-only' : WIDGET_LABEL)}>{t.from}</h5>
      {t.rows?.length ? (
        <table className={cn('leaflet-table', WIDGET_BODY, WIDGET_MEASURE)}>
          <tbody>{t.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j ? undefined : MUTED}><Marks text={c} find={find} /></td>)}</tr>)}</tbody>
        </table>
      ) : null}
      <Lines lines={shown} find={find} />
      {folded ? <div><Button size="sm" variant="ghost" className="-mx-3" onClick={() => setAll(true)}>Show the rest of this part</Button></div> : null}
      {t.cut && !folded ? <p className={cn('m-0', WIDGET_LABEL)}>This part goes on in <QuietLink href={url}>the full label</QuietLink>.</p> : null}
    </div>
  );
};

/** One part of a label: what was written for people first, what doctors read one press away. */
export const PartPage: React.FC<{ label: MedicineLabel; id: MedicinePartId; find: RegExp | null; room?: number }> = ({ label, id, find, room = FOLD }) => {
  const [pro, setPro] = useState(false);
  const texts = partOf(label, id)?.texts ?? [];
  const people = texts.filter((t) => t.reader === 'people');
  const doctors = texts.filter((t) => t.reader !== 'people');
  if (id === 'how' && label.other?.withheld) return <p className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE)}>{`Left out here, because this label is for ${madeAs(label)}.`} <QuietLink href={label.url}>See them in the full label</QuietLink></p>;
  if (!texts.length) return <p className={cn('m-0', WIDGET_BODY, WIDGET_MEASURE)}>{nonePart(id)} <QuietLink href={label.url}>Look in the full label</QuietLink></p>;
  const limits = id === 'how' ? label.limits?.rows : undefined;
  const open = pro || !people.length;
  return (
    <div className="flex flex-col gap-4">
      {limits ? (
        <div className="flex flex-col gap-2">
          <h5 className={cn('m-0 font-normal', WIDGET_LABEL)}>{`The most, in the label\u2019s words. Only for ${madeAs(label)}`}</h5>
          <LimitRows rows={limits} find={find} />
          <p className={cn('m-0', WIDGET_LABEL)}>These are the label&rsquo;s own limits, not a dose for you. Ask your doctor or pharmacist.</p>
        </div>
      ) : null}
      {people.map((t, i) => <TextView key={i} text={t} find={find} url={label.url} room={room} under={partName(id)} />)}
      {doctors.length && people.length ? (
        <div><Button size="sm" variant="ghost" className="-mx-3" aria-expanded={pro} onClick={() => setPro((v) => !v)}>{pro ? 'Hide what doctors read' : 'Show what doctors read'}<Icon name="chevron-down" size={16} className={cn('transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', pro && 'rotate-180')} /></Button></div>
      ) : null}
      {open && doctors.length ? (
        <>
          {people.length ? null : <p className={cn('m-0', WIDGET_LABEL)}>This label has this part only as it is written for doctors and pharmacists.</p>}
          {doctors.map((t, i) => <TextView key={i} text={t} find={find} url={label.url} room={room} under={partName(id)} />)}
        </>
      ) : null}
    </div>
  );
};

export interface Boxed { label: MedicineLabel; /** Whose it is: "Corvanta", "Zolprin on prescription". Left out when the card is about nothing else. */ name?: string }
/** The boxed warnings of some medicines, each named by the version whose label has it. */
export const boxedOf = (medicines: readonly MedicineAnswer[], named: boolean, shown?: MedicineLabel): Boxed[] =>
  medicines.flatMap((m) => m.labels.filter((l) => l !== shown && partOf(l, 'boxed')).map((label) => {
    const version = m.labels.length > 1 && label.kind ? (label.kind === 'rx' ? ' on prescription' : ' over the counter') : '';
    return { label, ...(named || version ? { name: `${m.name}${version}` } : {}) };
  }));

const BoxedOne: React.FC<Boxed & { find: RegExp | null; short: boolean }> = ({ label, name, find, short }) => {
  const [all, setAll] = useState(false);
  const [cut, setCut] = useState(false);
  const room = useRef<HTMLDivElement>(null);
  const texts = partOf(label, 'boxed')!.texts;
  const words = texts.flatMap((t) => t.lines);
  /** Longer than the card holds: the rest is at the label, and that is said. */
  const goesOn = texts.some((t) => t.cut) ? <p className={cn('m-0 mt-1', WIDGET_LABEL)}>The warning goes on in <QuietLink href={label.url}>the full label</QuietLink>.</p> : null;
  // "Read all of it" is only there when something is cut, at the width the card has now.
  const [attach, size] = useMeasure<HTMLDivElement>();
  useLayoutEffect(() => {
    const el = room.current;
    if (el && !all) setCut(el.scrollHeight > el.clientHeight + 1);
  }, [size.width, all]);
  const title = <span className={cn('font-semibold', STATUS_INK.error)}>{`Boxed warning${name ? `, ${name}` : ''}. `}</span>;
  return (
    <div ref={attach} className="px-3 py-2.5">
      <div ref={room} className={cn(!all && (short ? 'line-clamp-3' : 'line-clamp-6'), WIDGET_BODY, WIDGET_MEASURE)}>
        {all ? <><p className="m-0">{title}</p><Lines lines={words} find={find} /></> : <>{title}<Marks text={words.map((w) => w.replace(ITEM, '')).join(' ')} find={find} /></>}
      </div>
      {cut || all ? <Button size="sm" variant="ghost" className="-mx-3 -mb-1.5" aria-expanded={all} aria-label={`${all ? 'Show less of' : 'Read all of'} the boxed warning${name ? ` of ${name}` : ''}`} onClick={() => setAll((v) => !v)}>{all ? 'Show less' : 'Read all of it'}</Button> : null}
      {all || !cut ? goesOn : null}
    </div>
  );
};

/** The strongest warning the FDA asks for. Printed labels draw a box around it, and so does the card: one box for all. */
export const BoxedWarnings: React.FC<{ boxed: readonly Boxed[]; find?: RegExp | null; short?: boolean }> = ({ boxed, find = null, short = false }) =>
  boxed.length ? (
    <section aria-label={boxed.length > 1 ? 'Boxed warnings' : 'Boxed warning'} className={cn('divide-y divide-[var(--ds-hairline-soft)] border', RADIUS_CONTROL, STATUS_EDGE.error)}>
      {boxed.map((b) => <BoxedOne key={b.label.id} {...b} find={find} short={short} />)}
    </section>
  ) : null;

// ── The parts, one of them open ──────────────────────────────────────────────

/** Always named, because what is missing here matters. */
const ALWAYS: ReadonlySet<MedicinePartId> = new Set(['avoid', 'mixing', 'pregnancy', 'overdose']);

/** Beside the names there is room for more than a short part: the page reads on into the next ones, as a leaflet does. */
const readsOn = (label: MedicineLabel, ids: readonly MedicinePartId[], from: MedicinePartId, room: number): MedicinePartId[] => {
  const tall = (id: MedicinePartId): number => {
    const texts = partOf(label, id)?.texts ?? [];
    const shown = texts.some((t) => t.reader === 'people') ? texts.filter((t) => t.reader === 'people') : texts;
    return 60 + shown.reduce((h, t) => h + 24 + firstLines(t.lines, FOLD).reduce((x, l) => x + 6 + Math.ceil(l.length / 52) * 20, 0) + (t.rows?.length ?? 0) * 34, 0);
  };
  const out = [from];
  let used = tall(from);
  for (const id of ids.slice(ids.indexOf(from) + 1)) {
    if (!partOf(label, id)) continue;
    // A long part still follows while half of the room is empty: its first lines, and the rest one press away.
    if (used > room * 0.6) break;
    used += tall(id);
    out.push(id);
  }
  return out;
};

export const PartDesk: React.FC<{ label: MedicineLabel; open: MedicinePartId | null; onOpen: (id: MedicinePartId | null) => void; find: RegExp | null }> = ({ label, open, onOpen, find }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const listId = React.useId();
  const beside = size.width >= 560;
  const parts = PARTS.filter((p) => p.id !== 'boxed' && (ALWAYS.has(p.id) || partOf(label, p.id) || (p.id === 'how' && label.other?.withheld)));
  const hits = useMemo(() => {
    const count = new Map<MedicinePartId, number>();
    for (const h of findIn(label, find, 200).hits) count.set(h.part, (count.get(h.part) ?? 0) + 1);
    return count;
  }, [label, find]);
  const at = parts.some((p) => p.id === open) ? open : beside ? parts[0].id : null;
  const reads = at ? (beside ? readsOn(label, parts.map((p) => p.id), at, parts.length * 36) : [at]) : [];
  const page = at ? (
    <div key="open" id={listId} className="leaflet-open ds-fade-in" role="region" aria-label={partName(at)}>
      {beside
        ? <div className="flex flex-col gap-5">{reads.map((id, i) => <section key={`${label.id}-${id}`} aria-label={partName(id)} className="flex flex-col gap-1.5"><Heading>{partName(id)}</Heading><PartPage label={label} id={id} find={find} room={i ? FOLLOWS : FOLD} /></section>)}</div>
        : <PartPage key={`${label.id}-${at}`} label={label} id={at} find={find} />}
    </div>
  ) : null;
  return (
    <div ref={attach}>
      <div className="leaflet-desk" data-beside={beside || undefined} style={{ '--rows': parts.length } as React.CSSProperties}>
        {parts.map((p) => {
          const on = p.id === at;
          const there = !!partOf(label, p.id);
          const n = hits.get(p.id);
          return (
            <React.Fragment key={p.id}>
              <button type="button" aria-expanded={on} aria-controls={listId} onClick={() => onOpen(on && !beside ? null : p.id)} className={cn('flex items-center justify-between gap-3', ROW, on && beside && 'bg-[var(--ds-active)]')}>
                <span className={cn(WIDGET_BODY, on ? 'font-semibold' : undefined, !there && !on && 'opacity-70')}>{p.name}</span>
                <span className="flex shrink-0 items-center gap-2">
                  {n ? <span className={cn(WIDGET_CAPTION)}>{n === 1 ? '1 match' : `${n} matches`}</span> : there ? null : <span className={WIDGET_CAPTION}>{p.id === 'how' && label.other?.withheld ? 'Left out' : 'Not listed'}</span>}
                  {beside ? null : <Icon name="chevron-down" size={16} className={cn('text-[var(--ds-muted)] transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', on && 'rotate-180')} />}
                </span>
              </button>
              {on ? page : null}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

// ── Pairs ────────────────────────────────────────────────────────────────────

const pairKey = (p: MedicinePair): string => `${p.a}-${p.b}`;
const pairNames = (p: MedicinePair, medicines: readonly MedicineAnswer[]): string => `${medicines[p.a]?.name} and ${medicines[p.b]?.name}`;
/** Said is ink, not said is quiet, not checked is amber. There is no green: nobody says two medicines go together. */
export const PairWords: React.FC<{ pair: MedicinePair }> = ({ pair }) => {
  const state = pairState(pair);
  return <span className={cn('shrink-0', WIDGET_LABEL_SIZE, state === 'unread' ? STATUS_INK.attention : state === 'silent' ? MUTED : cn(INK, 'font-semibold'))}>{pairWords(pair)}</span>;
};

export const mentionMeta = (medicines: readonly MedicineAnswer[], m: MedicineMention): React.ReactNode => {
  const l = labelOf(medicines, m);
  return <>{m.from}, <QuietLink href={l?.url}>{`label of ${l ? labelName(l) : medicines[m.by]?.name}`}</QuietLink>{', '}<span className="inline-block">{l?.date ? dayWords(l.date) : 'no date listed'}</span></>;
};

/** Every sentence of one pair, each label's own together. */
export const PairPage: React.FC<{ pair: MedicinePair; medicines: readonly MedicineAnswer[]; titled?: boolean; most?: number }> = ({ pair, medicines, titled = true, most }) => {
  const state = pairState(pair);
  const quotes = most ? pair.mentions.slice(0, most) : pair.mentions;
  return (
    <div className="flex flex-col gap-3">
      {titled ? <p className={cn('m-0', WIDGET_BODY, 'font-semibold')}>{pairSentence(pair, medicines)}</p> : null}
      {quotes.map((m, i) => <Quote key={i} text={m.text} find={finder(m.word)} meta={mentionMeta(medicines, m)} />)}
      {state === 'silent' && titled ? <p className={cn('m-0', WIDGET_LABEL)}>{SILENT}</p> : null}
      {state === 'same' ? <p className={cn('m-0', WIDGET_LABEL)}>{ASK_SOMEONE}</p> : null}
      {!most && pair.more ? <p className={cn('m-0', WIDGET_LABEL)}>{`${pair.more} more ${pair.more === 1 ? 'sentence is' : 'sentences are'} in the full labels.`}</p> : null}
    </div>
  );
};

const PairRow: React.FC<{ pair: MedicinePair; medicines: readonly MedicineAnswer[]; open: boolean; beside: boolean; controls: string; onPress: () => void; over: number | null }> = ({ pair, medicines, open, beside, controls, onPress, over }) => {
  const link = useLinked(pairKey(pair));
  return (
    <button type="button" {...link.bind} aria-expanded={open} aria-controls={controls} onClick={onPress} className={cn(ROW, open && beside && 'bg-[var(--ds-active)]', over !== null && over !== pair.a && over !== pair.b && 'opacity-40')}>
      <span className={beside ? 'flex flex-col' : 'leaflet-pair'}>
        <span className={cn(WIDGET_BODY, open && 'font-semibold')}>{pairNames(pair, medicines)}</span>
        <PairWords pair={pair} />
      </span>
    </button>
  );
};

/** All pairs, with the sentences of one of them. One pair needs no list. */
export const PairDesk: React.FC<{ pairs: readonly MedicinePair[]; medicines: readonly MedicineAnswer[]; open: string; onOpen: (key: string) => void; over: number | null }> = ({ pairs, medicines, open, onOpen, over }) => {
  const [attach, size] = useMeasure<HTMLDivElement>();
  const listId = React.useId();
  if (pairs.length === 1) return <PairPage pair={pairs[0]} medicines={medicines} titled={false} />;
  const beside = size.width >= 560;
  const ranked = byWeight(pairs);
  const at = open === 'none' && !beside ? undefined : ranked.find((p) => pairKey(p) === open) ?? ranked[0];
  const page = at ? <div key="open" id={listId} className="leaflet-open ds-fade-in" role="region" aria-label={pairNames(at, medicines)}><PairPage pair={at} medicines={medicines} /></div> : null;
  return (
    <LinkGroup>
      <div ref={attach}>
        <div className="leaflet-desk" data-beside={beside || undefined} style={{ '--rows': ranked.length } as React.CSSProperties}>
          {ranked.map((p) => (
            <React.Fragment key={pairKey(p)}>
              <PairRow pair={p} medicines={medicines} open={p === at} beside={beside} controls={listId} over={over} onPress={() => onOpen(p === at && !beside ? 'none' : pairKey(p))} />
              {p === at ? page : null}
            </React.Fragment>
          ))}
        </div>
      </div>
    </LinkGroup>
  );
};

/** A small heading inside the card. */
export const Heading: React.FC<{ children: React.ReactNode }> = ({ children }) => <h4 className={cn('m-0', WIDGET_VALUE)}>{children}</h4>;
