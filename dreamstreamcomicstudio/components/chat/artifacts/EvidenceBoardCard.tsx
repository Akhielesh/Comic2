import React, { useId, useMemo, useState } from 'react';
import type { EvidenceBoardArtifact, EvidenceFinding, EvidenceSide } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { wholeBoard } from '../../../shared/evidence/whole';
import { applyMoves, gapsOf, inOrder, LEVEL_NAMES, passes, SIDE_NAMES, strengthLine, summarize, TIER_NAMES, tierOf, wouldChange, type Filter, type Summary } from '../../../shared/evidence/strength';
import { Button } from '../../ds/Button';
import { useReducedMotion } from '../../ds/useReducedMotion';
import { WIDGET_BODY, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_VALUE } from '../studioDesign';
import { GlanceMeta, LinkGroup, PeekLine, Surface, SurfaceBody, SurfaceTitle, useCardFrame, useCompact, useWidgetView } from './kit';
import { QuietLink } from './MarketParts';
import { BalanceStrip } from './evidence/BalanceStrip';
import { answerLine, changedWords, emptySide, isFiltered, papersChecked, personNote, readWords } from './evidence/evidenceWords';
import { Controls, FactChecks, LeftOut, Notice, PagesRead, Quote, QuoteRow, Side, Withdrawn } from './evidence/EvidenceParts';
import { useMoves, type MoveApi } from './evidence/useMoves';
import { checkedWords } from '../sourceText';
import './evidence/evidence.css';

// What was found for a claim, against it, and what settles nothing (docs/features/component-library.md).
//  - compact: the answer in a sentence, one mark for every separate source on its side, and the strongest quote of each.
//  - detailed: every quote on the spine, strongest first, with who said it, when, what kind of source it is and why it
//    carries that much; which ones count can be narrowed down, and a quote the person reads differently can be moved.
// The answer, the strength and the order are plain sums (shared/evidence/strength.ts), done again at once when someone
// narrows, moves or leaves out. When nothing of weight stands on the other side the card says so and does not hold up
// an empty half as if it were one.

const ALL: Filter = { kinds: [], least: 1 };

/**
 * The strongest quote on each side that has one. What settles nothing is only shown when nothing else is there, and a
 * paper that was taken back is never held up as a quote.
 */
const strongest = (sum: Summary, findings: readonly EvidenceFinding[], about: EvidenceBoardArtifact['about']): EvidenceFinding[] => {
  const { for: up, against: down, unclear } = sum.sides;
  if (sum.lean === 'none') return inOrder(findings.filter((f) => f.notice?.kind !== 'retracted'), about).slice(0, 2);
  if (sum.settled) return (sum.lean === 'for' ? up : down).lead.slice(0, 2);
  const each = (sum.lean === 'against' ? [down, up] : [up, down]).flatMap((s) => s.lead.slice(0, 1));
  return each.length ? each : unclear.lead.slice(0, 2);
};

const EvidenceGlance: React.FC<{ d: EvidenceBoardArtifact; api: MoveApi }> = ({ d, api }) => {
  const { showAll } = useCardFrame();
  const findings = useMemo(() => applyMoves(d.findings, api.moves), [d.findings, api.moves]);
  const sum = useMemo(() => summarize(findings, d.about), [findings, d.about]);
  const quotes = strongest(sum, findings, d.about);
  const gaps = gapsOf(d);
  const changed = Object.keys(api.moves).length;
  const sorted = sum.lean !== 'none';
  const onlyWithdrawn = !quotes.length && sum.withdrawn > 0;
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        <LinkGroup>
          <div className="glance flex flex-col gap-3">
            <div className="evidence-top" data-marks={sorted || undefined}>
              <div>
                <SurfaceTitle>{d.claim}</SurfaceTitle>
                <PeekLine className="mt-1">{answerLine(sum, ALL)}</PeekLine>
                {d.answer && !changed && sorted ? <p className={cn('m-0 mt-0.5 line-clamp-3', WIDGET_BODY)}>{d.answer}</p> : null}
              </div>
              {sorted ? <BalanceStrip sum={sum} about={d.about} /> : null}
            </div>
            {quotes.length ? (
              <ul data-two={quotes.length > 1 || undefined} className="evidence-glance m-0 list-none p-0">
                {quotes.map((f) => {
                  const tier = tierOf(f, d.about);
                  return (
                    <li key={f.id} className="min-w-0">
                      {f.side ? <p className={cn('m-0', WIDGET_LABEL)}><span className={cn(WIDGET_LABEL_SIZE, 'font-semibold text-[var(--ds-ink)]')}>{SIDE_NAMES[f.side]}</span>{tier ? ` \u00b7 ${TIER_NAMES[tier]}` : ''}</p> : null}
                      <Quote f={f} claim={d.claim} clamp />
                      <Notice f={f} />
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {onlyWithdrawn ? <p className={cn('m-0', WIDGET_BODY)}>{strengthLine(sum)}</p> : null}
            {d.person || gaps.length ? <p className={cn('m-0', WIDGET_LABEL)}>{[d.person ? personNote(d.person) : '', gaps[0] ?? ''].filter(Boolean).join(' ')}</p> : null}
          </div>
        </LinkGroup>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <GlanceMeta items={[changedWords(d, api.moves), `${readWords(d).read} pages read`, d.example ? 'Made-up example' : checkedWords(d.checkedAt)]} />
          {showAll && (d.findings.length > quotes.length || d.pages.length) ? <Button size="sm" variant="ghost" className="-mx-3" onClick={showAll}>{sum.unsorted ? 'Sort the quotes' : d.findings.length ? `All ${d.findings.length} quotes` : 'What was read'}</Button> : null}
        </div>
      </SurfaceBody>
    </Surface>
  );
};

export const EvidenceBoardCard: React.FC<{ data: EvidenceBoardArtifact }> = ({ data }) => {
  const compact = useCompact();
  const d = useMemo(() => wholeBoard(data), [data]);
  const api = useMoves(d);
  if (!d.claim) return null;
  return compact ? <EvidenceGlance d={d} api={api} /> : <EvidenceBoard d={d} api={api} />;
};

const EvidenceBoard: React.FC<{ d: EvidenceBoardArtifact; api: MoveApi }> = ({ d, api }) => {
  const [filter, setFilter] = useWidgetView<Filter>('evidence-filter', ALL);
  const reduced = useReducedMotion();
  const prefix = useId();
  const idOf = (id: string) => `${prefix}${id}`;
  const mine = useMemo(() => applyMoves(d.findings, api.moves), [d.findings, api.moves]);
  const live = useMemo(() => mine.filter((f) => f.notice?.kind !== 'retracted'), [mine]);
  const withdrawn = mine.filter((f) => f.notice?.kind === 'retracted');
  const shown = useMemo(() => live.filter((f) => passes(f, filter, d.about)), [live, filter, d.about]);
  const sum = useMemo(() => summarize(shown, d.about), [shown, d.about]);
  const [whole, setWhole] = useWidgetView<readonly EvidenceSide[]>('evidence-whole', []);
  const showWhole = (side: EvidenceSide) => setWhole((now) => (now.includes(side) ? now : [...now, side]));

  const narrowed = isFiltered(filter);
  const changed = Object.keys(api.moves).length;
  const own = !narrowed && !changed;
  const of = (side: EvidenceFinding['side']) => shown.filter((f) => f.side === side);
  const unsorted = of(undefined);
  const [lit, setLit] = useState<string | null>(null);
  const rows = { about: d.about, claim: d.claim, idOf, api, onPoint: setLit };
  const gaps = gapsOf(d);
  const papers = papersChecked(d);
  const lean = sum.lean === 'for' || sum.lean === 'against' ? sum.lean : undefined;
  const why = strengthLine(sum);
  const folded = sum.settled && sum.sides[lean === 'for' ? 'against' : 'for'].origins > 0;

  // A mark goes to its quote. The row may wait behind "Show more", so its side opens first.
  const goTo = (id: string) => {
    const from = mine.find((f) => f.id === id)?.side;
    if (from && !document.getElementById(idOf(id))) showWhole(from);
    requestAnimationFrame(() => document.getElementById(idOf(id))?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' }));
  };

  const other = lean === 'for' ? 'against' : 'for';
  const side = (name: 'for' | 'against') => (
    <Side side={name} list={of(name)} sum={sum.sides[name]} empty={emptySide(name, d, narrowed)} folded={folded && name === other} whole={whole.includes(name)} onWhole={() => showWhole(name)} {...rows} />
  );
  const reasons = (column?: 'for' | 'against') =>
    sum.lean !== 'none' || (own && !sum.unsorted) ? (
      <div data-column={column} className="evidence-why">
        {why ? (
          <div data-part="head">
            <p className={cn('m-0', WIDGET_LABEL)}>How strong it is</p>
            <p className={cn('m-0', WIDGET_BODY)}>{lean ? <><span className={WIDGET_VALUE}>{LEVEL_NAMES[sum.level]}.</span> {why}</> : why}</p>
          </div>
        ) : null}
        <div data-part="head">
          <p className={cn('m-0', WIDGET_LABEL)}>{lean ? 'What would change this' : 'What would settle this'}</p>
          <p className={cn('m-0', WIDGET_BODY)}>{(own && d.wouldChange) || wouldChange(sum, d.about)}</p>
        </div>
      </div>
    ) : null;
  const unclear = of('unclear');
  const more = unclear.length || withdrawn.length ? (
    <>
      {unclear.length ? <Side side="unclear" list={unclear} sum={sum.sides.unclear} whole={whole.includes('unclear')} onWhole={() => showWhole('unclear')} {...rows} /> : null}
      {withdrawn.length ? <Withdrawn list={withdrawn} {...rows} /> : null}
    </>
  ) : null;
  // What settles nothing stands beside the leading side as long as that column is the longer one, and under both when not.
  const beside = Boolean(lean) && of(lean).length >= 1 + (folded ? 0 : of(other).length) + unclear.length + withdrawn.length;

  return (
    <Surface
      header={<SurfaceTitle>{d.claim}</SurfaceTitle>}
      footer={
        <GlanceMeta
          items={[
            d.example ? 'Made-up example' : checkedWords(d.checkedAt),
            papers === 'none' ? null : <>{papers === 'all' ? 'Papers' : 'The other papers were'} checked for withdrawals and corrections at <QuietLink href="https://www.crossref.org/">Crossref</QuietLink></>
          ]}
        />
      }
    >
      <SurfaceBody>
        <LinkGroup>
          <div className="glance flex flex-col gap-5">
            <div className="evidence-top" data-marks={sum.lean !== 'none' || undefined}>
              <div className="flex flex-col gap-1">
                <PeekLine>{answerLine(sum, filter)}</PeekLine>
                {d.answer && own && sum.lean !== 'none' ? <p className={cn('m-0', WIDGET_BODY)}>{d.answer}</p> : null}
                {d.person ? <p className={cn('m-0', WIDGET_LABEL)}>{personNote(d.person)}</p> : null}
                {gaps.map((g) => <p key={g} className={cn('m-0', WIDGET_LABEL)}>{g}</p>)}
                {changed ? (
                  <p role="status" className={cn('m-0 flex flex-wrap items-center gap-x-2', WIDGET_LABEL)}>
                    {`${changedWords(d, api.moves)}, so this is your own reading of it.`}
                    <Button size="sm" variant="outline" onClick={api.reset}>Undo all</Button>
                  </p>
                ) : null}
              </div>
              {sum.lean !== 'none' ? <BalanceStrip sum={sum} about={d.about} lit={lit} onPick={goTo} /> : null}
            </div>
            {live.length > 3 || narrowed ? <Controls findings={live} filter={filter} onChange={setFilter} /> : null}
            {unsorted.length ? (
              <section>
                {sum.lean !== 'none' ? <h4 className={cn('m-0', WIDGET_VALUE)}>Not sorted yet</h4> : null}
                <ul aria-label="Quotes that are not sorted yet" className="m-0 mt-1 list-none p-0">{inOrder(unsorted, d.about).map((f) => <QuoteRow key={f.id} f={f} rowId={idOf(f.id)} about={d.about} claim={d.claim} api={api} onPoint={setLit} />)}</ul>
              </section>
            ) : null}
            {lean ? (
              <div data-lean={lean} className="evidence-sides">
                {reasons(other)}
                <div data-column={lean} data-lead="">{side(lean)}</div>
                <div data-column={other} className="evidence-rest">{side(other)}{beside ? more : null}</div>
              </div>
            ) : (
              <>
                {reasons()}
                {of('for').length || of('against').length ? (
                  <div className="evidence-sides">
                    <div data-column="for" data-lead="">{side('for')}</div>
                    <div data-column="against">{side('against')}</div>
                  </div>
                ) : null}
              </>
            )}
            {more && !beside ? <div className="evidence-below">{more}</div> : null}
            {!shown.length && narrowed ? (
              <div><Button size="sm" variant="outline" onClick={() => setFilter(ALL)}>Count all of them again</Button></div>
            ) : null}
            {sum.lean !== 'none' ? <p className={cn('m-0', WIDGET_LABEL)}>If you read a quote differently, its menu moves it to another side or leaves it out.</p> : null}
            <LeftOut d={d} api={api} />
            <div className="flex flex-col gap-3 border-t border-[var(--ds-hairline-soft)] pt-3">
              <FactChecks d={d} />
              <PagesRead d={d} />
            </div>
          </div>
        </LinkGroup>
      </SurfaceBody>
    </Surface>
  );
};
