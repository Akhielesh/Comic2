// The pieces of the evidence board: a quote with where it comes from, a side of the spine, the filters, the published
// fact checks and the pages that were read.
import React, { useId } from 'react';
import type { EvidenceBoardArtifact, EvidenceFactCheck, EvidenceFinding, EvidenceKind, EvidenceSide } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { mustBeWhole } from '../../../../shared/evidence/quotes';
import { EVIDENCE_KINDS, inOrder, KIND_NAMES, plural, SIDE_NAMES, TIER_NAMES, tierOf, tierWhy, unchecked, type About, type Filter, type Move, type SideSum, type Tier } from '../../../../shared/evidence/strength';
import { Button } from '../../../ds/Button';
import { Collapse } from '../../../ds/Collapse';
import { CHIP_VARIANT } from '../../../ds/recipes';
import { FILTER_CHIP, FILTER_CHIP_ON } from '../../../ds/FilterChips';
import { IconButton } from '../../../ds/IconButton';
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '../../../ds/Menu';
import { Segmented } from '../../../ds/Segmented';
import { Icon } from '../../../icons';
import { SourceLink, SourcesButton } from '../../SourceLink';
import { siteOf } from '../../sourceText';
import { FOCUS_RING, STATUS_INK, TRANSITION, WIDGET_BODY, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_VALUE } from '../../studioDesign';
import { useLinked, useWidgetView } from '../kit';
import { QuietLink } from '../MarketParts';
import { SIDE_MARK } from './BalanceStrip';
import { bylineOf, dateText, factCheckLine, NOTICE_WORDS, placeOf, readWords, sourceOf, wholeDay } from './evidenceWords';
import type { MoveApi } from './useMoves';

const SIDES: readonly EvidenceSide[] = ['for', 'against', 'unclear'];
const MOVE_WORDS: Record<EvidenceSide, string> = { for: 'Count it for', against: 'Count it against', unclear: 'Count it as unclear' };
/** Rows a side shows before it is asked for the rest. */
const ROWS = 4;

/**
 * The words of the page, and the page behind them. The quote is the link: resting on it opens what the page says.
 * `clamp` shortens a long one, but never one that holds a "not" or a "but": cut there it could say the opposite.
 */
export const Quote: React.FC<{ f: EvidenceFinding; claim: string; clamp?: boolean }> = ({ f, claim, clamp }) => (
  <p className={cn('m-0', WIDGET_BODY, clamp && !mustBeWhole(f.quote) && 'line-clamp-4')}>
    <SourceLink source={sourceOf(f)} fact={claim} className="group/quote no-underline">
      <span className="decoration-[color:var(--ds-faint)] underline-offset-[3px] group-data-[state=open]/quote:underline can-hover:group-hover/quote:underline">{`\u201c${f.quote}\u201d`}</span>
      <br />
      <span className={cn(WIDGET_LABEL_SIZE, 'font-medium underline decoration-[color:var(--ds-faint)] underline-offset-[3px]')}>{placeOf(f)}</span>
    </SourceLink>
    <span className={WIDGET_LABEL}>{`, ${bylineOf(f)}`}</span>
  </p>
);

/** What the publisher later said about a paper, or that nobody could look it up. */
export const Notice: React.FC<{ f: EvidenceFinding }> = ({ f }) =>
  unchecked(f) ? (
    <p className={cn('m-0', WIDGET_CAPTION)}>Not checked for withdrawal: the page gives no paper number to look up.</p>
  ) : f.notice ? (
    <p className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK[f.notice.kind === 'retracted' ? 'error' : f.notice.kind === 'concern' ? 'attention' : 'active'])}>
      <QuietLink href={f.notice.url} className="text-current">{NOTICE_WORDS[f.notice.kind]}</QuietLink>
      {f.notice.date ? `, ${dateText(f.notice.date)}` : ''}
    </p>
  ) : null;

const MoveMenu: React.FC<{ f: EvidenceFinding; api: MoveApi }> = ({ f, api }) => {
  const moved = Object.hasOwn(api.moves, f.id);
  return (
    <Menu>
      <MenuTrigger asChild>
        <IconButton size="sm" label={`Move the quote from ${placeOf(f)}`} title="Move or leave out" className="evidence-more -my-1 -me-1 shrink-0 coarse:-my-3 coarse:-me-3"><Icon name="more" size={16} /></IconButton>
      </MenuTrigger>
      <MenuContent align="end">
        <MenuLabel>If you read it differently</MenuLabel>
        {SIDES.filter((s) => s !== f.side).map((s) => <MenuItem key={s} onSelect={() => api.move(f.id, s)}>{MOVE_WORDS[s]}</MenuItem>)}
        <MenuItem onSelect={() => api.move(f.id, 'out')}>Leave it out</MenuItem>
        {moved ? <MenuItem onSelect={() => api.move(f.id, undefined)}>Back where it was</MenuItem> : null}
      </MenuContent>
    </Menu>
  );
};

/** Nobody has sorted this one yet: the person can, right on the row. */
const SortButtons: React.FC<{ f: EvidenceFinding; onSort: (to: Move) => void }> = ({ f, onSort }) => (
  <div role="group" aria-label={`Where the quote from ${placeOf(f)} belongs`} className="mt-1.5 flex flex-wrap gap-1.5">
    {SIDES.map((s) => <Button key={s} size="sm" variant="outline" onClick={() => onSort(s)}>{SIDE_NAMES[s]}</Button>)}
    <Button size="sm" variant="ghost" onClick={() => onSort('out')}>Leave out</Button>
  </div>
);

export const QuoteRow: React.FC<{ f: EvidenceFinding; about: About; claim: string; rowId: string; api: MoveApi; onPoint: (id: string | null) => void }> = ({ f, about, claim, rowId, api, onPoint }) => {
  // Its mark points here, and this row lights its mark. The sentence above stays: the quote is already under the pointer.
  const { on } = useLinked(f.id);
  const tier = tierOf(f, about);
  const moved = Object.hasOwn(api.moves, f.id);
  const told = `The same ${f.kind === 'study' ? 'study' : 'story'} on ${plural(f.copies?.length ?? 0, 'other site')}`;
  return (
    <li
      id={rowId}
      data-on={on || undefined}
      onPointerEnter={(e) => e.pointerType !== 'touch' && onPoint(f.id)}
      onPointerLeave={(e) => e.pointerType !== 'touch' && onPoint(null)}
      onFocus={() => onPoint(f.id)}
      onBlur={() => onPoint(null)}
      className={cn('evidence-row can-hover:hover:bg-[var(--ds-hover)] data-[on]:bg-[var(--ds-hover)]', TRANSITION)}
    >
      {tier ? (
        <>
          <span aria-hidden="true" data-tier={tier} className={cn('evidence-node', SIDE_MARK[f.side ?? 'unclear'])} />
          <div className="flex items-start justify-between gap-2">
            <p className={cn('m-0 min-w-0', WIDGET_LABEL)}>
              <span className={cn(WIDGET_LABEL_SIZE, 'font-semibold text-[var(--ds-ink)]')}>{TIER_NAMES[tier]}</span>
              {` \u00b7 ${tierWhy(f, about)}`}
            </p>
            {f.side ? <MoveMenu f={f} api={api} /> : null}
          </div>
        </>
      ) : null}
      <div className="mt-0.5 flex flex-col gap-1">
        <Quote f={f} claim={claim} />
        <Notice f={f} />
        {f.copies?.length ? (
          <p className={cn('m-0', WIDGET_CAPTION)}>
            <SourcesButton sources={f.copies.map((c) => ({ url: c.url, site: c.site, ...(c.title ? { title: c.title } : {}) }))} fact={claim} name={`${told}: ${f.copies.map((c) => c.site).join(', ')}`} className="underline decoration-[color:var(--ds-faint)] underline-offset-2">
              {told}
            </SourcesButton>
            , counted once
          </p>
        ) : null}
        {moved && f.side ? (
          <p className={cn('m-0', WIDGET_CAPTION)}>
            You put it here.{' '}
            <button type="button" onClick={() => api.move(f.id, undefined)} className={cn('rounded-[var(--ds-radius-sm)] underline decoration-[color:var(--ds-faint)] underline-offset-2 can-hover:hover:text-[var(--ds-ink)] coarse:min-h-11', FOCUS_RING)}>Put it back</button>
          </p>
        ) : null}
        {!f.side && tier ? <SortButtons f={f} onSort={(to) => api.move(f.id, to)} /> : null}
      </div>
    </li>
  );
};

/** "5 separate sources, 2 strong". */
const sideWords = (sum: SideSum): string =>
  [plural(sum.origins, 'separate source'), sum.strong ? (sum.strong === sum.origins ? 'strong' : `${sum.strong} strong`) : sum.fair ? '' : 'weak'].filter(Boolean).join(', ');

export interface RowsProps { about: About; claim: string; idOf: (id: string) => string; api: MoveApi; onPoint: (id: string | null) => void }

/** One side of the spine: strongest first, the rest one press away, or folded whole when there is nothing of weight in it. */
export const Side: React.FC<RowsProps & { side: EvidenceSide; list: readonly EvidenceFinding[]; sum: SideSum; empty?: string; folded?: boolean; whole: boolean; onWhole: () => void }> = ({ side, list, sum, empty, folded = false, whole: all, onWhole, idOf, ...row }) => {
  const id = useId();
  const rows = inOrder(list, row.about);
  const shown = folded ? (all ? rows : []) : all ? rows : rows.slice(0, rows.length === ROWS + 1 ? ROWS + 1 : ROWS);
  const left = rows.length - shown.length;
  return (
    <section data-side={side} aria-labelledby={id} className="evidence-side">
      <div data-part="head" className="flex flex-wrap items-baseline gap-x-2">
        <h4 id={id} className={cn('m-0', WIDGET_VALUE)}>{SIDE_NAMES[side]}</h4>
        {rows.length ? <span className={WIDGET_LABEL}>{sideWords(sum)}</span> : null}
      </div>
      {rows.length ? null : <p data-part="head" className={cn('m-0 mt-1', WIDGET_LABEL)}>{empty}</p>}
      {shown.length ? <ul className="m-0 mt-1 list-none p-0">{shown.map((f) => <QuoteRow key={f.id} f={f} rowId={idOf(f.id)} {...row} />)}</ul> : null}
      {left ? (
        <div data-part="head" className="mt-1.5">
          <Button size="sm" variant="outline" onClick={onWhole}>{folded ? (left === 1 ? 'Show it' : 'Show them') : `Show ${left} more`}</Button>
        </div>
      ) : null}
    </section>
  );
};

/** Papers their publisher took back: on the board so nobody quotes them unknowing, and never counted. */
export const Withdrawn: React.FC<RowsProps & { list: readonly EvidenceFinding[] }> = ({ list, idOf, ...row }) => {
  const one = list.length === 1;
  return (
    <section className="evidence-side">
      <h4 data-part="head" className={cn('m-0', WIDGET_VALUE)}>Withdrawn</h4>
      <p data-part="head" className={cn('m-0', WIDGET_LABEL)}>{`${one ? 'This paper was' : 'These papers were'} taken back by the publisher and ${one ? 'does' : 'do'} not count.`}</p>
      <ul className="m-0 mt-1 list-none p-0">{list.map((f) => <QuoteRow key={f.id} f={f} rowId={idOf(f.id)} {...row} />)}</ul>
    </section>
  );
};

/** Which findings count. The sentence and the marks above follow at once. */
export const Controls: React.FC<{ findings: readonly EvidenceFinding[]; filter: Filter; onChange: (filter: Filter) => void }> = ({ findings, filter, onChange }) => {
  const kinds = EVIDENCE_KINDS.map((kind) => ({ kind, n: findings.filter((f) => f.kind === kind).length })).filter((k) => k.n || filter.kinds.includes(k.kind));
  const toggle = (kind: EvidenceKind) => onChange({ ...filter, kinds: filter.kinds.includes(kind) ? filter.kinds.filter((k) => k !== kind) : [...filter.kinds, kind] });
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      {kinds.length > 1 ? (
        <div role="group" aria-label="Count only these kinds" className="evidence-kinds ds-fade-edge-x">
          {kinds.map(({ kind, n }) => (
            <button
              key={kind}
              type="button"
              aria-pressed={filter.kinds.includes(kind)}
              onClick={() => toggle(kind)}
              className={cn(FILTER_CHIP, filter.kinds.includes(kind) ? FILTER_CHIP_ON : cn(CHIP_VARIANT.outline, 'can-hover:hover:border-[var(--ds-control-border-hover)] can-hover:hover:text-[var(--ds-ink)]'), FOCUS_RING, '-outline-offset-2')}
            >
              <span>{KIND_NAMES[kind].many}</span> <span className="font-normal tabular-nums">{n}</span>
            </button>
          ))}
        </div>
      ) : null}
      <Segmented<'1' | '2' | '3'>
        label="How strong a source must be to count"
        size="sm"
        value={String(filter.least) as '1' | '2' | '3'}
        onChange={(v) => onChange({ ...filter, least: Number(v) as Tier })}
        options={[{ value: '1', label: 'Any strength' }, { value: '2', label: 'Fair or strong' }, { value: '3', label: 'Strong' }]}
      />
    </div>
  );
};

/** What newsrooms that check claims have published on it. Their own words, their own link, and no colour of ours. */
export const FactChecks: React.FC<{ d: EvidenceBoardArtifact }> = ({ d }) => {
  const list: readonly EvidenceFactCheck[] = d.checks.factChecks === 'read' ? d.factChecks ?? [] : [];
  if (!list.length) {
    return (
      <p className={cn('m-0', WIDGET_LABEL)}>
        {factCheckLine(d)}
        {d.checks.factChecks === 'off' || d.checks.factChecks === 'missed' ? <>{' '}<QuietLink href={`https://toolbox.google.com/factcheck/explorer/search/${encodeURIComponent(d.claim)}`}>Search for them</QuietLink></> : null}
      </p>
    );
  }
  return (
    <section>
      <h4 className={cn('m-0', WIDGET_VALUE)}>Published fact checks</h4>
      <ul className="m-0 mt-1.5 flex list-none flex-col gap-2.5 p-0">
        {list.map((c) => (
          <li key={c.url}>
            <p className={cn('m-0', WIDGET_BODY)}>
              <SourceLink source={{ url: c.url, site: c.publisher, ...(c.title ? { title: c.title } : {}), ...wholeDay(c.date) }} fact={d.claim} className="font-medium">{c.publisher}</SourceLink>
              {` rated it \u201c${c.rating}\u201d`}
              <span className={WIDGET_LABEL}>{c.date ? `, ${dateText(c.date)}` : ''}</span>
            </p>
            <p className={cn('m-0', WIDGET_LABEL)}>{`The claim they checked${c.claimant ? `, from ${c.claimant}` : ''}: \u201c${c.claim}\u201d`}</p>
          </li>
        ))}
      </ul>
      <p className={cn('m-0 mt-2', WIDGET_CAPTION)}>The ratings are theirs and are not counted above. Found through <QuietLink href="https://toolbox.google.com/factcheck/explorer">Google Fact Check Explorer</QuietLink>.</p>
    </section>
  );
};

/** What was read, so that it is plain how wide the search went. */
export const PagesRead: React.FC<{ d: EvidenceBoardArtifact }> = ({ d }) => {
  const [open, setOpen] = useWidgetView<boolean>('evidence-pages', false);
  const id = useId();
  const { line } = readWords(d);
  const groups = [
    { name: 'Nothing on this in them', list: d.pages.filter((p) => p.state === 'nothing') },
    { name: 'Could not be read', list: d.pages.filter((p) => p.state === 'unread') }
  ].filter((g) => g.list.length);
  if (!groups.length) return <p className={cn('m-0', WIDGET_LABEL)}>{line}</p>;
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className={cn('flex items-center gap-1 text-start can-hover:hover:text-[var(--ds-ink)] coarse:min-h-11', 'rounded-[var(--ds-radius-sm)]', WIDGET_LABEL, TRANSITION, FOCUS_RING)}>
        {line}
        <Icon name="chevron-down" size={16} className={cn('shrink-0 transition-transform duration-[var(--ds-motion-medium)] motion-reduce:transition-none', open && 'rotate-180')} />
      </button>
      <Collapse open={open} id={id}>
        <div className="grid gap-x-8 gap-y-2 pt-2">
          {groups.map((g) => (
            <div key={g.name}>
              <p className={cn('m-0', WIDGET_LABEL_SIZE, 'font-medium text-[var(--ds-ink)]')}>{g.name}</p>
              <ul className="m-0 mt-0.5 list-none p-0">
                {g.list.map((p) => <li key={p.url} className={cn('truncate', WIDGET_CAPTION_SIZE, 'leading-5 coarse:leading-9')}><QuietLink href={p.url}>{p.title}</QuietLink><span className={WIDGET_CAPTION}>{`, ${siteOf(p)}`}</span></li>)}
              </ul>
            </div>
          ))}
        </div>
      </Collapse>
    </div>
  );
};

/** The ones a person left out, each with a way back. */
export const LeftOut: React.FC<{ d: EvidenceBoardArtifact; api: MoveApi }> = ({ d, api }) => {
  const out = d.findings.filter((f) => Object.hasOwn(api.moves, f.id) && api.moves[f.id] === 'out');
  if (!out.length) return null;
  return (
    <section>
      <h4 className={cn('m-0', WIDGET_VALUE)}>Left out by you</h4>
      <ul className="m-0 mt-1 list-none p-0">
        {out.map((f) => (
          <li key={f.id} className="flex min-w-0 items-center justify-between gap-3">
            <span className={cn('min-w-0 truncate', WIDGET_LABEL)}>{`${placeOf(f)}: \u201c${f.quote}\u201d`}</span>
            <Button size="sm" variant="ghost" className="-me-2.5" onClick={() => api.move(f.id, undefined)}>Put back</Button>
          </li>
        ))}
      </ul>
    </section>
  );
};
