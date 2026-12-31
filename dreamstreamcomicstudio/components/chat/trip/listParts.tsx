// The pieces the lists of the Trip Board share: the section head, a priced figure, pros and cons with where they were
// read, dated links, the marks a person makes (pick, put away, a note) and one item laid out for a narrow chat column
// and for a wide board.
//
// Nothing here draws a box. The board decides what a section sits on; items are separated by a hairline, the item in
// focus (shared with the map) has a quiet ground and a picked item an ink edge.
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Check, Ellipsis, EyeOff, MessageSquare, PencilLine, Plus } from 'lucide-react';
import type { TripBoardData, TripBrief, TripGap, TripImage, TripPoint, TripPrice, TripRating, TripSource, TripWhen } from '../../../shared/trip/types';
import { cn } from '../../../lib/utils';
import { Button, IconButton, Input, Menu, MenuContent, MenuItem, MenuTrigger, motionEase, motionMs, prefersReducedMotion } from '../../ds';
import { safeHref, useWidgetView } from '../artifacts/kit';
import { DENSITY, FOCUS_RING, HEADING, WRAP_TEXT } from '../studioDesign';
import { pagesOf, SourceLink, SourcesButton, TileStack } from '../SourceLink';
import { siteOf } from '../sourceText';
import { formatKm } from '../map/geo';
import { useAskChat } from './askChat';
import { readPhoto } from './boardPhotos';
import type { TripEdits, TripSectionProps } from './contract';
import { BASIS_WORDS, formatDay, formatRange, isQuoted, keepDates, NOT_YOUR_DATES, PER_WORDS, seenFor } from './format';
import { fairFew, gapLinks, inHomeMoney, rateFor, type Away, type DatedLink, type SortKey } from './listModel';
import { PlaceName } from './PlaceName';
import { PhotoCredit, PlacePhoto } from './PlacePhoto';

export const BODY = 'text-[13px] leading-5 text-[var(--ds-ink)]';
/** The same size for what is not known or not chosen. */
export const BODY_QUIET = 'text-[13px] leading-5 text-[var(--ds-muted)]';
export const QUIET = 'text-[12px] leading-[1.125rem] text-[var(--ds-muted)]';
/** The small heading of a group or a column: a word, not a shout. */
export const SMALL_HEAD = 'm-0 text-[12px] font-medium leading-[1.125rem] text-[var(--ds-muted)]';

/** The same for a group of lines: a kind of rule. */
export const GROUP_HEAD = 'm-0 text-[12px] font-medium leading-[1.125rem] text-[var(--ds-ink)]';

/** Where an item can be linked to from the day plan and the map. */
export const itemAnchor = (key: string): string => `trip-item-${key}`;

// -------------------------------------------------------------- section ------

/** What a trip is decided on. Where there is a page's width their headings are larger than those of the parts beside them. */
const LEADS = new Set(['legs', 'stays', 'food', 'sights', 'days']);

export const Section: React.FC<{
  /** Names the section for links on the board: "stays" is #trip-stays. */
  name: string;
  title: string;
  /** What this section found, in one sentence. */
  said?: React.ReactNode;
  tools?: React.ReactNode;
  children?: React.ReactNode;
}> = ({ name, title, said, tools, children }) => {
  const id = useId();
  return (
    <section data-trip-section={name} aria-labelledby={id} className="min-w-0 [container-type:inline-size]">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <h3 id={id} className={cn(HEADING, 'm-0 text-[length:var(--ds-text-lg)] leading-6', LEADS.has(name) && '[@container(min-width:38rem)]:text-[length:var(--ds-text-2xl)] [@container(min-width:38rem)]:leading-8')}>{title}</h3>
          {said ? <p className={cn(BODY_QUIET, WRAP_TEXT, 'm-0 mt-0.5 max-w-[68ch]')}>{said}</p> : null}
        </div>
        {tools ? <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{tools}</div> : null}
      </header>
      <div className="mt-2.5 empty:hidden">{children}</div>
    </section>
  );
};

/** A section that has nothing yet: the reason in one line, never an empty frame. */
export const quietNote = (props: Pick<TripSectionProps, 'board'>, key: TripBoardData['status'][number]['key'], none: string): string | null => {
  const status = props.board.status.find((s) => s.key === key);
  // While it is being looked for, the board itself says so.
  if (status?.state === 'waiting' || status?.state === 'working') return null;
  return status?.note ?? none;
};

// ---------------------------------------------------------------- facts ------

const FACT = 'decoration-[color:color-mix(in_srgb,currentColor_24%,transparent)]';

/**
 * Words that came from a page. They are the link themselves: resting on them shows what the page says, so no site name
 * has to stand after every line. With several pages behind them the first one with words of its own opens; the item's one
 * Sources mark has them all.
 */
export const Fact: React.FC<{ src: readonly string[]; sources: readonly TripSource[]; children: React.ReactNode; className?: string; fact?: string }> = ({ src, sources, children, className, fact }) => {
  const pages = useMemo(() => pagesOf(src, sources), [src, sources]);
  const best = pages.find((p) => p.snippet) ?? pages[0];
  return best ? <SourceLink source={best} fact={fact} className={cn(FACT, className)}>{children}</SourceLink> : <span className={className}>{children}</span>;
};

/** Every page behind one item, in one mark. `small`: on a phone the mark stands without its words; `narrow`: in a column of a table too. */
export const Sources: React.FC<{ src: readonly string[]; sources: readonly TripSource[]; fact?: string; small?: boolean | 'narrow'; className?: string }> = ({ src, sources, fact, small, className }) => {
  const pages = useMemo(() => pagesOf(src, sources), [src, sources]);
  if (!pages.length) return null;
  const look = cn('inline-flex items-center gap-1.5 text-[12px] font-normal leading-5 text-[var(--ds-muted)] hover:text-[var(--ds-ink)] data-[state=open]:text-[var(--ds-ink)]', DENSITY.coarse, className);
  const sites = [...new Set(pages.map(siteOf))];
  const words = small === 'narrow' ? 'sr-only [@container(min-width:84rem)]:not-sr-only' : small ? 'sr-only [@container(min-width:30rem)]:not-sr-only' : undefined;
  if (pages.length === 1) return <SourceLink source={pages[0]} fact={fact} mark className={cn(look, 'no-underline hover:underline')}><TileStack sites={sites} /><span className={words}>{sites[0]}</span></SourceLink>;
  return <SourcesButton sources={pages} fact={fact} className={look}><TileStack sites={sites} /><span className={cn('tabular-nums', words)}>{`${pages.length} sources`}</span></SourcesButton>;
};

/** What a price is for and how it is known: "reported, double room, in April". `stale`: it was seen for other dates. */
export const priceNotes = (price: TripPrice, stale = false): string =>
  [
    stale && isQuoted(price.basis) ? null : BASIS_WORDS[price.basis], stale ? seenFor(price) : null, stale ? NOT_YOUR_DATES : null, price.covers, stale ? null : seenFor(price), price.how ? `from ${price.how}` : null
  ].filter(Boolean).join(', ');

type Money = Pick<TripBoardData, 'brief' | 'rates'>;
/** The same amount in the money the person thinks in, after a price in another one. */
export const HomeMoney: React.FC<{ price: Pick<TripPrice, 'low' | 'high' | 'currency'>; board: Money; /** On a line of its own, not in the middle of a sentence. */ alone?: boolean; className?: string }> = ({ price, board, alone = false, className }) => {
  const home = inHomeMoney(price, board);
  return home ? <span className={cn(alone && 'block', className)}>{`${alone ? 'About' : ', about'} ${formatRange(home)}`}</span> : null;
};

/** The day of the rate behind those amounts, once for a list. */
export const RateNote: React.FC<{ prices: readonly (TripPrice | undefined)[]; board: Money & Pick<TripBoardData, 'sources'>; className?: string }> = ({ prices, board, className }) => {
  const rate = rateFor(prices, board);
  return rate ? <span className={cn(QUIET, WRAP_TEXT, 'leading-5', className)}>Amounts after “about” use the <Fact src={rate.src} sources={board.sources}>exchange rate{rate.date ? ` of ${formatDay(rate.date, 'full')}` : ''}</Fact>.</span> : null;
};

/** An amount, what it pays for and how it is known. The amount leads to where it was read. No colour, ever. */
export const PriceLine: React.FC<{ price: TripPrice; sources: readonly TripSource[]; /** To say it in the person's own money too. */ board?: Money; prefix?: string; stale?: boolean; className?: string }> = ({ price, sources, board, prefix, stale = false, className }) => (
  <span className={cn(stale ? BODY_QUIET : BODY, 'tabular-nums', className)} data-stale={stale || undefined}>
    {prefix ? `${prefix} ` : null}
    <Fact src={price.src} sources={sources} fact={`${formatRange(price)} ${PER_WORDS[price.per]}`} className="text-[length:var(--ds-text-base)] font-semibold">{formatRange(price)}</Fact>{' '}
    {PER_WORDS[price.per]}
    {board ? <HomeMoney price={price} board={board} /> : null}
    <span className={QUIET}>{`, ${priceNotes(price, stale)}`}</span>
  </span>
);

/** The same as a figure to compare: the amount on its own line, what it covers under it. */
export const PriceFigure: React.FC<{ price: TripPrice; sources: readonly TripSource[]; /** To say it in the person's own money too. */ board?: Money; stale?: boolean; /** What the list says once over all its prices is not said again here. */ notes?: string; children?: React.ReactNode }> = ({ price, sources, board, stale = false, notes = priceNotes(price, stale), children }) => (
  <div className={cn('tabular-nums', stale && 'text-[var(--ds-muted)]')} data-stale={stale || undefined}>
    <Fact src={price.src} sources={sources} fact={`${formatRange(price)} ${PER_WORDS[price.per]}`} className={FIGURE}>{oneLine(formatRange(price))}</Fact>{' '}
    {oneLine(PER_WORDS[price.per])}
    {board ? <HomeMoney alone price={price} board={board} /> : null}
    {children}
    {notes ? <span className={cn(QUIET, 'block')}>{notes.replace(/^./, (c) => c.toUpperCase())}</span> : null}
  </div>
);
const FIGURE = 'text-[length:var(--ds-text-base)] font-semibold';
/** "€110 to €160" is one figure: it goes to the next line as a whole while there is room for it. */
const oneLine = (text: string): string => text.replace(/ /g, '\u00a0');

/** Nobody says it. In words, in the place where the figure would stand. */
export const NotFound: React.FC<{ children?: React.ReactNode }> = ({ children = 'Not found' }) => <span className="text-[var(--ds-muted)]">{children}</span>;

/** What people gave it, on the scale of the site it was given on. */
export const RatingLine: React.FC<{ rating: TripRating; sources: readonly TripSource[] }> = ({ rating, sources }) => (
  <span className={cn(BODY, 'tabular-nums')}>
    <Fact src={rating.src} sources={sources} fact={`${rating.value} of ${rating.outOf} on ${rating.platform}`}><span className={FIGURE}>{rating.value}</span> of {rating.outOf}</Fact>
    <span className={cn(QUIET, 'block')}>{rating.count ? `${rating.count.toLocaleString()} ${rating.count === 1 ? 'review' : 'reviews'} on ` : 'on '}{rating.platform}</span>
  </span>
);

/** A straight line: nobody measured the way there. The foot of the list says so once, for all of them. */
export const AwayLine: React.FC<{ away: Away }> = ({ away }) => (
  <span className={cn(BODY, WRAP_TEXT, 'tabular-nums')} title={`In a straight line from ${away.from}`}><span className={FIGURE}>{formatKm(away.km)}</span><span className={cn(QUIET, 'block')}>{`from ${away.from}`}</span></span>
);

/**
 * The figures of an item beside each other, every one under its own word and in the same place in each item of the
 * list, so the eye runs down a column and compares. On a wide page the columns have one width for the whole list.
 */
export const Facts: React.FC<{ rows: readonly { label: string; value: React.ReactNode }[] }> = ({ rows }) => {
  const shown = rows.filter((r) => r.value !== null && r.value !== undefined && r.value !== false);
  if (!shown.length) return null;
  return (
    <dl className={cn('m-0 grid min-w-0 gap-x-4 gap-y-2 [@container(min-width:40rem)]:gap-x-5', FACT_COLS[Math.min(shown.length, 3) as 1 | 2 | 3])}>
      {shown.map((r) => (
        <div key={r.label} className="min-w-0">
          <dt className={QUIET}>{r.label}</dt>
          <dd className={cn(BODY, WRAP_TEXT, 'm-0 min-w-0')}>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
};
const FACT_COLS = {
  1: '[@container(min-width:72rem)]:grid-cols-[9rem]',
  2: 'grid-cols-2 [@container(min-width:72rem)]:grid-cols-[repeat(2,9rem)]',
  3: 'grid-cols-2 [@container(min-width:20rem)]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)] [@container(min-width:72rem)]:grid-cols-[11.5rem_8.5rem_8.5rem]'
} as const;

/** What no source gives for a whole list, said once under it instead of on every item. */
export const missingWords = (whats: readonly (string | false | null | undefined)[]): string | null => {
  const none = whats.filter((w): w is string => !!w);
  return none.length ? `No ${none.length < 3 ? none.join(' or ') : `${none.slice(0, -1).join(', ')} or ${none[none.length - 1]}`} was found.` : null;
};

/** Is a figure known for enough of a list to give it a column? */
export const mostHave = <T,>(items: readonly T[], has: (item: T) => unknown): boolean => items.length > 0 && items.filter(has).length * 2 >= items.length;

/**
 * What a list has no column for, because most of it lacks the figure: "No price or rating was found for 4 of these."
 * A figure nobody gives at all is said without a number.
 */
export const lackWords = <T,>(items: readonly T[], whats: readonly { what: string; has(item: T): unknown }[]): string | null => {
  const lacking = whats.map((w) => ({ what: w.what, n: items.filter((i) => !w.has(i)).length })).filter((w) => w.n * 2 > items.length);
  const groups = [...new Set(lacking.map((w) => w.n))].sort((a, b) => b - a).map((n) => ({ n, list: lacking.filter((w) => w.n === n).map((w) => w.what) }));
  const said = groups.map((g) => (g.n === items.length ? missingWords(g.list) : missingWords(g.list)!.replace(/\.$/, ` for ${g.n} of these.`)));
  return said.length ? said.join(' ') : null;
};

const FEW = 3;
/** One side of what people say. Every line leads to the review it was read in. */
const PointColumn: React.FC<{ head: string; points: readonly TripPoint[]; none?: string; sources: readonly TripSource[] }> = ({ head, points, none, sources }) => {
  const [all, setAll] = useState(false);
  if (!points.length && !none) return null;
  // One line more is not worth a button.
  const cut = !all && points.length > FEW + 1;
  return (
    <div className="min-w-0">
      <h5 className={SMALL_HEAD}>{head}</h5>
      {points.length ? (
        <ul className="m-0 mt-0.5 list-none space-y-0.5 p-0">
          {(cut ? points.slice(0, FEW) : points).map((p, i) => <li key={i} className={cn(BODY, WRAP_TEXT)}><Fact src={p.src} sources={sources} fact={p.text}>{p.text}</Fact></li>)}
        </ul>
      ) : <p className={cn(QUIET, 'm-0 mt-0.5')}>{none}</p>}
      {cut ? <TextButton onClick={() => setAll(true)}>{`${points.length - FEW} more`}</TextButton> : null}
    </div>
  );
};

/** Whether a wheelchair gets in, as the map marks it. */
export const DoorLine: React.FC<{ door: readonly TripPoint[]; sources: readonly TripSource[] }> = ({ door, sources }) => (
  <>{door.map((d, i) => <p key={i} className={cn(BODY, WRAP_TEXT, 'm-0 max-w-[60ch]')}><Fact src={d.src} sources={sources} fact={d.text}>{d.text}</Fact></p>)}</>
);

/** Pros and cons beside each other: two columns as soon as each has room for a sentence. */
export const Points: React.FC<{
  pros: readonly TripPoint[];
  cons: readonly TripPoint[];
  heads: { pros: string; cons: string };
  /** Said when one side has something and the other has not. */
  none?: { pros: string; cons?: string };
  sources: readonly TripSource[];
  className?: string;
}> = ({ pros, cons, heads, none, sources, className }) => {
  if (!pros.length && !cons.length) return null;
  return (
    <div className={cn('grid min-w-0 gap-x-5 gap-y-2', (pros.length || none?.pros) && (cons.length || none?.cons) && 'grid-cols-2', className)}>
      <PointColumn head={heads.pros} points={pros} none={none?.pros} sources={sources} />
      <PointColumn head={heads.cons} points={cons} none={none?.cons} sources={sources} />
    </div>
  );
};

/** What was not found for one town, under what was. The rest of the gaps stand at the end of the board. */
export const GapLines: React.FC<{ gaps: readonly TripGap[]; brief: TripBrief; when: TripWhen }> = ({ gaps, brief, when }) =>
  gaps.length ? (
    <ul className="m-0 mt-2 list-none space-y-1.5 p-0" aria-label="What was not found here">
      {gaps.map((g) => (
        <li key={g.key} data-gap={g.key}>
          <p className={cn(QUIET, WRAP_TEXT, 'm-0 max-w-[72ch]')}>{g.text}</p>
          <Links links={gapLinks(brief, g, when)} />
        </li>
      ))}
    </ul>
  ) : null;

/** The next thing to do in a section, as a request the chat can answer. */
export const AskMore: React.FC<{ words: string; text: string }> = ({ words, text }) => {
  const { ask, said } = useAskChat();
  return said ? <span role="status" className="inline-flex items-center gap-1 text-[12px] leading-5 text-[var(--ds-ink)]"><Check aria-hidden="true" className="size-3.5" />{said}</span> : <TextButton onClick={() => ask(text)}><MessageSquare aria-hidden="true" className="size-3.5" />{words}</TextButton>;
};

// ------------------------------------------------------------- controls ------

/** A quiet press inside a line of text. */
export const TextButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement>> = ({ className, children, ...rest }) => (
  <button
    type="button"
    data-press=""
    {...rest}
    className={`${cn('inline-flex items-center gap-1 rounded-[var(--ds-radius-sm)] text-[12px] font-medium leading-5 text-[var(--ds-muted)] underline-offset-4 hover:text-[var(--ds-ink)] hover:underline', DENSITY.coarse, className)} ${FOCUS_RING}`}
  >
    {children}
  </button>
);

/** Links out, with the chosen dates in their words. The words are never cut: what opens is the fact that matters. */
export const Links: React.FC<{ links: readonly DatedLink[]; className?: string }> = ({ links, className }) => {
  if (!links.length) return null;
  return (
    <ul className={cn('m-0 flex list-none flex-wrap gap-x-4 gap-y-0.5 p-0', className)}>
      {links.map((l) => {
        const href = safeHref(l.href);
        if (!href) return null;
        return (
          <li key={l.href} className="min-w-0">
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              title={l.note}
              className={`${cn(BODY, WRAP_TEXT, 'group/out inline-flex items-center gap-1 rounded-[var(--ds-radius-sm)] py-0.5 no-underline', DENSITY.coarse)} ${FOCUS_RING}`}
            >
              <span className="min-w-0">
                <span className="font-medium underline decoration-[var(--ds-control-border)] underline-offset-4 transition-[text-decoration-color] duration-[var(--ds-motion-medium)] group-hover/out:decoration-[var(--ds-ink)]">{keepDates(l.words)}</span>
                {l.words.toLowerCase().includes(l.provider.toLowerCase()) ? null : <span className="text-[var(--ds-muted)]"> {l.provider}</span>}
                {/* Inside the text, so it stays with the last word when the link takes two lines. */}
                <ArrowUpRight aria-hidden="true" className="ms-0.5 inline size-3.5 align-[-0.15em] text-[var(--ds-muted)] group-hover/out:text-[var(--ds-ink)]" />
              </span>
              <span className="sr-only">, opens in a new tab</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
};

/**
 * Pick, put away and note: only on a board the person can change. Pick is the one press that is always in sight; the
 * two others wait in a menu, so a long list is not a wall of icons.
 */
export const ItemMarks: React.FC<{ itemKey: string; name: string; edits: TripEdits; className?: string; children?: React.ReactNode }> = ({ itemKey, name, edits, className, children }) => {
  const picked = edits.picked.has(itemKey);
  const [writing, setWriting] = useState(false);
  const toWrite = useRef(false);
  const note = edits.notes[itemKey];
  if (!edits.pick && !edits.hide && !edits.note && !note && !children) return null;
  return (
    <>
      <div className={cn('flex shrink-0 items-center gap-1', className)}>
        {children}
        {edits.hide || edits.note ? (
          <Menu>
            <MenuTrigger asChild><IconButton label={`More for ${name}`} title="Note or put away"><Ellipsis /></IconButton></MenuTrigger>
            <MenuContent
              align="end"
              onCloseAutoFocus={(e) => {
                // The note's own field takes the focus, not the button that opened the menu.
                if (!toWrite.current) return;
                toWrite.current = false;
                e.preventDefault();
                setWriting(true);
              }}
            >
              {edits.note ? <MenuItem onSelect={() => (toWrite.current = true)}><PencilLine aria-hidden="true" />{note ? 'Change your note' : 'Add a note'}</MenuItem> : null}
              {edits.hide ? <MenuItem onSelect={() => edits.hide!(itemKey)}><EyeOff aria-hidden="true" />Put away</MenuItem> : null}
            </MenuContent>
          </Menu>
        ) : null}
        {edits.pick ? (
          <Button size="sm" variant={picked ? 'default' : 'outline'} aria-pressed={picked} aria-label={`${picked ? 'Picked' : 'Pick'}: ${name}`} onClick={() => edits.pick!(itemKey)}>
            {picked ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
            {picked ? 'Picked' : 'Pick'}
          </Button>
        ) : null}
      </div>
      {writing || note ? <OwnNote name={name} note={note} writing={writing} onWrite={edits.note ? setWriting : undefined} onSave={(text) => edits.note?.(itemKey, text)} /> : null}
    </>
  );
};

const OwnNote: React.FC<{ name: string; note?: string; writing: boolean; onWrite?(on: boolean): void; onSave(text: string): void }> = ({ name, note, writing, onWrite, onSave }) => {
  const [text, setText] = useState(note ?? '');
  useEffect(() => setText(note ?? ''), [note]);
  if (!writing) {
    return (
      <p className={cn(BODY, WRAP_TEXT, 'm-0 basis-full')}>
        <span className="text-[var(--ds-muted)]">Your note: </span>
        {note}
      </p>
    );
  }
  const save = () => {
    onSave(text.trim());
    onWrite?.(false);
  };
  return (
    <form
      className="flex min-w-0 basis-full items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        setText(note ?? '');
        onWrite?.(false);
      }}
    >
      <Input autoFocus aria-label={`Your note on ${name}`} value={text} maxLength={500} placeholder="What to remember" onChange={(e) => setText(e.target.value)} className="h-9" />
      <Button type="submit" size="sm" variant="outline">Save</Button>
    </form>
  );
};

/** The end of a list: what comes next (`children`), and what was put away, one press from coming back. */
export const PutAway: React.FC<{ items: readonly { key: string; name: string }[]; edits: TripEdits; children?: React.ReactNode }> = ({ items, edits, children }) => {
  const [open, setOpen] = useState(false);
  const away = items.filter((i) => edits.hidden.has(i.key));
  if (!away.length && !children) return null;
  return (
    <div className="mt-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1">
        {children}
        {away.length ? <TextButton aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Close' : `${away.length} put away. Show`}</TextButton> : null}
      </div>
      {open && away.length ? (
        <ul className="m-0 mt-1 list-none space-y-1 p-0">
          {away.map((i) => (
            <li key={i.key} className={cn(BODY, WRAP_TEXT, 'flex items-center justify-between gap-3')}>
              <span className="min-w-0 text-[var(--ds-muted)]"><PlaceName>{i.name}</PlaceName></span>
              {edits.hide ? <TextButton aria-label={`Bring back ${i.name}`} onClick={() => edits.hide!(i.key)}>Bring back</TextButton> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
};

export const SORT_WORDS: Record<SortKey, string> = { fit: 'Best fit', price: 'Price', rating: 'Rating' };

/** Show a few, then all. Kept in the view, so the opened copy of a card shows what the small one did. */
export const useFew = <T,>(name: string, items: readonly T[], few: number, groupOf?: (item: T) => string): { shown: readonly T[]; more: number; showAll(): void } => {
  const [all, setAll] = useWidgetView(`trip-${name}-all`, false);
  // One hidden item is not worth a button.
  const cut = !all && items.length > few + 1;
  return { shown: cut ? (groupOf ? fairFew(items, few, groupOf) : items.slice(0, few)) : items, more: cut ? items.length - few : 0, showAll: () => setAll(true) };
};

// --------------------------------------------------------------- motion ------

/**
 * Items glide to their new place when the order changes, so a new sort reads as the same list in another order.
 * `order` is the list of keys; children carry data-flip={key}. Nothing moves under reduced motion.
 */
export const useReorder = <T extends HTMLElement>(order: string): React.RefObject<T | null> => {
  const list = useRef<T>(null);
  const was = useRef<{ order: string; at: Map<string, { x: number; y: number }> }>({ order: '', at: new Map() });
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const base = el.getBoundingClientRect();
    const at = new Map<string, { x: number; y: number }>();
    const items = [...el.querySelectorAll<HTMLElement>('[data-flip]')];
    for (const item of items) {
      const box = item.getBoundingClientRect();
      at.set(item.dataset.flip!, { x: box.left - base.left, y: box.top - base.top });
    }
    if (was.current.order && was.current.order !== order && !prefersReducedMotion()) {
      const duration = motionMs(el, '--ds-motion-slow', 200);
      const easing = motionEase(el, '--ds-ease', 'ease');
      for (const item of items) {
        const from = was.current.at.get(item.dataset.flip!);
        const to = at.get(item.dataset.flip!)!;
        const [x, y] = from ? [from.x - to.x, from.y - to.y] : [0, 0];
        if (Math.abs(x) > 1 || Math.abs(y) > 1) item.animate?.([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration, easing });
        else if (!from) item.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration, easing });
      }
    }
    was.current = { order, at };
  });
  return list;
};

// ----------------------------------------------------------------- item ------

export interface ItemProps {
  itemKey: string;
  name: string;
  /** Kind and area, in a few words. */
  meta?: string;
  /** Why it is on the list, read first. */
  lead?: React.ReactNode;
  /** What to know about the entry itself: "Not found on the map, so its place is not checked." */
  note?: string;
  /** The figures: price, rating, distance, hours. The same rows in the same order for every item of a list. */
  facts?: React.ReactNode;
  points?: React.ReactNode;
  image?: TripImage;
  links: readonly DatedLink[];
  /** Every source of this item, for its one Sources mark. */
  src: readonly string[];
  sources: readonly TripSource[];
  edits: TripEdits;
  marks?: React.ReactNode;
  focused?: string | null;
  onFocusItem?(key: string | null): void;
}

/** A picked item: an ink edge beside it and the filled button, no ground of its own (charts sit on the page's). */
export const PICKED_EDGE = "relative before:absolute before:inset-y-3 before:start-0 before:w-0.5 before:rounded-[var(--ds-radius-pill)] before:bg-[var(--ds-ink)] before:content-['']";

const WITH_PHOTO =
  "[grid-template-areas:'photo'_'head'_'facts'_'points'_'foot'] [@container(min-width:30rem)]:grid-cols-[12rem_minmax(0,1fr)] [@container(min-width:30rem)]:grid-rows-[auto_auto_1fr] [@container(min-width:30rem)]:[grid-template-areas:'photo_head'_'photo_facts'_'photo_points'_'photo_foot'] [@container(min-width:50rem)]:grid-cols-[17rem_minmax(0,1fr)] [@container(min-width:72rem)]:grid-cols-[18rem_minmax(0,1fr)_auto] [@container(min-width:72rem)]:grid-rows-[auto_1fr_auto] [@container(min-width:72rem)]:[grid-template-areas:'photo_head_facts'_'photo_points_points'_'photo_foot_foot']";
const WITHOUT_PHOTO =
  "[grid-template-areas:'head'_'facts'_'points'_'foot'] [@container(min-width:50rem)]:grid-cols-[17rem_minmax(0,1fr)] [@container(min-width:50rem)]:[grid-template-areas:'head_facts'_'head_points'_'foot_foot'] [@container(min-width:50rem)]:grid-rows-[auto_1fr_auto] [@container(min-width:72rem)]:grid-cols-[18rem_minmax(0,1fr)_auto] [@container(min-width:72rem)]:grid-rows-[1fr_auto] [@container(min-width:72rem)]:[grid-template-areas:'head_points_facts'_'foot_foot_foot']";
/** Nothing people say: the words beside the figures have the room of both. */
const NO_POINTS = "[@container(min-width:72rem)]:[grid-template-areas:'head_head_facts'_'foot_foot_foot']";
/** The ground of the item under the pointer reaches a little past the words without moving them. */
export const LIT = 'bg-[var(--ds-hover)] shadow-[-0.5rem_0_0_0_var(--ds-hover),0.5rem_0_0_0_var(--ds-hover)]';

/**
 * One stay, kitchen or sight. With a photo it is led by it: across the page on a phone, beside the words from 30 rem.
 * Without one the name takes that place, so nothing is missing. The figures always stand in the same columns: that is
 * where a person compares. What people say and the way out fill the rest of the photo's height.
 */
export const Item: React.FC<ItemProps> = ({ itemKey, name, meta, lead, note, facts, points, image, links, src, sources, edits, marks, focused, onFocusItem }) => {
  const picked = edits.picked.has(itemKey);
  const id = useId();
  const photo = useMemo(() => readPhoto(image), [image]);
  const [gone, setGone] = useState<string | null>(null);
  const shown = photo && gone !== photo.src ? photo : null;
  return (
    <li
      id={itemAnchor(itemKey)}
      data-flip={itemKey}
      data-focused={focused === itemKey || undefined}
      data-picked={picked || undefined}
      aria-labelledby={id}
      onMouseEnter={() => onFocusItem?.(itemKey)}
      onMouseLeave={() => onFocusItem?.(null)}
      onFocus={() => onFocusItem?.(itemKey)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onFocusItem?.(null);
      }}
      className={cn(
        'relative scroll-mt-20 py-4 transition-[background-color,box-shadow] duration-[var(--ds-motion-medium)] [container-type:inline-size] motion-reduce:transition-none',
        picked && cn(PICKED_EDGE, 'before:-start-2'),
        focused === itemKey && LIT
      )}
    >
      <div data-photo={shown ? '' : undefined} className={cn('grid min-w-0 gap-x-6 gap-y-3 [@container(min-width:72rem)]:gap-x-8', shown ? WITH_PHOTO : cn(WITHOUT_PHOTO, !points && NO_POINTS))}>
        {shown ? (
          <figure className="m-0 min-w-0 [grid-area:photo]">
            <PlacePhoto key={shown.src} photo={shown} name={name} className="aspect-[16/9] [@container(min-width:30rem)]:aspect-[3/2]" onGone={() => setGone(shown.src)} />
            <figcaption className="mt-1 text-[12px] leading-4 text-[var(--ds-muted)] [overflow-wrap:anywhere]"><PhotoCredit photo={shown} /></figcaption>
          </figure>
        ) : null}
        <div className="min-w-0 space-y-1.5 [grid-area:head]">
          <div>
            <h4 id={id} className={cn(HEADING, 'm-0 text-[length:var(--ds-text-lg)] leading-6', WRAP_TEXT)}><PlaceName>{name}</PlaceName></h4>
            {meta ? <p className={cn(BODY_QUIET, WRAP_TEXT, 'm-0')}>{meta}</p> : null}
          </div>
          {lead}
          {note ? <p className={cn(QUIET, WRAP_TEXT, 'm-0 max-w-[60ch]')}>{note}</p> : null}
        </div>
        {facts ? <div className="min-w-0 [grid-area:facts] empty:hidden">{facts}</div> : null}
        {points ? <div className="min-w-0 max-w-[72ch] [grid-area:points] empty:hidden">{points}</div> : null}
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-0.5 self-end [grid-area:foot]">
          <Links links={links} />
          <Sources src={src} sources={sources} fact={name} small />
          <ItemMarks itemKey={itemKey} name={name} edits={edits} className="ms-auto">{marks}</ItemMarks>
        </div>
      </div>
    </li>
  );
};

export const LIST = 'm-0 list-none divide-y divide-[var(--ds-hairline-soft)] p-0';
/** Items under a heading of their own: a hairline over each, and two columns once a line would be too long to follow. One left
 *  alone in its row has all of it. */
export const ITEM_LIST = 'm-0 mt-1.5 grid list-none gap-x-14 p-0 [&>li]:border-t [&>li]:border-[var(--ds-hairline-soft)] [@container(min-width:104rem)]:grid-cols-2 [@container(min-width:104rem)]:[&>li:last-child:nth-child(odd)]:col-span-2';

/** The heading over a group of places: the town with the nights there, or how sure a kitchen is. */
export const ListHead: React.FC<{ name: string; children?: React.ReactNode }> = ({ name, children }) => (
  <h4 className={cn(WRAP_TEXT, 'm-0 flex flex-wrap items-baseline gap-x-3 tabular-nums')}>
    <span className={cn(HEADING, 'text-[length:var(--ds-text-md)] leading-6 [@container(min-width:48rem)]:text-[length:var(--ds-text-xl)] [@container(min-width:48rem)]:leading-7')}><PlaceName>{name}</PlaceName></span>
    {children ? <span className="text-[13px] font-normal leading-5 text-[var(--ds-muted)]">{children}</span> : null}
  </h4>
);
