import React, { useState } from 'react';
import type { LoyaltyCard, LoyaltyWalletArtifact, PointsOffer } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { addDays } from '../../../shared/clocks/trip';
import { money } from '../../../shared/board/data/money';
import { Button, Field, IconButton, Input, Select, announce } from '../../ds';
import { Icon } from '../../icons';
import { FOCUS_RING, TONE_TEXT, WIDGET_BODY, WIDGET_FIGURE, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD, WIDGET_MEASURE, WIDGET_VALUE } from '../studioDesign';
import { todayHere } from './budget/model';
import { readAmount } from './currency/model';
import { Glance, LinkGroup, Surface, SurfaceBody, SurfaceTitle, useCardFrame, useCompact, useLinked } from './kit';
import { useNow } from './liveWords';
import { amount, awayText, centsPerPoint, centsText, expiries, leadOf, maskOf, paceWords, tierOf, tierWords, unitOf, type Expiry } from './loyalty/model';
import { keptName, useKept } from './road/useKept';
import { WordButton } from './road/WordButton';
import './loyalty/loyalty.css';

// Loyalty programs (docs/design/widgets.md).
//  - A glance: what needs attention first (points about to go, a tier within reach), then every balance with its way to
//    the next tier.
//  - The full card: tiers on one scale with what they take a week, a year of expiry dates, and what a point is worth for
//    a booking that has a price in points and in money.
// Every figure is one somebody gave. The card knows no "usual" value of a point and says so.

const dayText = (iso: string): string => new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const isOffer = (o: unknown): o is PointsOffer => {
  const x = o as PointsOffer;
  return typeof x?.label === 'string' && typeof x.program === 'string' && typeof x.currency === 'string' && centsPerPoint(x) !== null;
};
const parseOffers = (raw: unknown): PointsOffer[] | undefined => (Array.isArray(raw) ? raw.filter(isOffer).slice(0, 24) : undefined);

const Balance: React.FC<{ card: LoyaltyCard; today: string }> = ({ card, today }) => {
  const tier = tierOf(card, today);
  return (
    <li className="min-w-0">
      <div className="flex min-w-0 items-baseline justify-between gap-3">
        <span className={cn('min-w-0 [overflow-wrap:anywhere]', WIDGET_BODY)}>{card.program}</span>
        {typeof card.points === 'number' ? <span className={cn('shrink-0 tabular-nums', WIDGET_VALUE)}>{amount(card.points)} <span className="font-normal text-[var(--ds-muted)]">{unitOf(card)}</span></span> : null}
      </div>
      {tier ? <div className="ly-way" aria-hidden="true"><i style={{ width: `${tier.share * 100}%` }} /></div> : null}
      {card.tier || tier ? <p className={cn('m-0', WIDGET_LABEL)}>{[card.tier, tier ? tierWords(tier) : null].filter(Boolean).join(', ')}</p> : null}
    </li>
  );
};

const keyOf = (e: Expiry): string => `${e.card.program}:${e.date}`;
const Dot: React.FC<{ e: Expiry; words: string }> = ({ e, words }) => {
  const { on, bind } = useLinked(keyOf(e));
  return <button type="button" {...bind} className={FOCUS_RING} data-on={on || undefined} data-soon={e.days <= 60 || undefined} style={{ insetInlineStart: `calc(${(e.days / 365) * 100}% + ${0.75 - (e.days / 365) * 1.5}rem)` }} aria-label={words}><i /></button>;
};
const ExpiryRow: React.FC<{ e: Expiry }> = ({ e }) => {
  const { dim, bind } = useLinked(keyOf(e));
  return (
    <li {...bind} className={cn('flex min-w-0 items-baseline gap-3 py-1', dim && 'opacity-55')}>
      <span className={cn('w-14 shrink-0', WIDGET_LABEL, 'tabular-nums')}>{dayText(e.date)}</span>
      <span className={cn('min-w-0 flex-1 [overflow-wrap:anywhere]', WIDGET_BODY)}>{e.points !== undefined ? `${amount(e.points)} ${unitOf(e.card)} with ${e.card.program}` : `${e.card.program}, how many was not said`}</span>
      <span className={cn('shrink-0', WIDGET_LABEL_SIZE, e.days <= 60 ? TONE_TEXT.warning : 'text-[var(--ds-muted)]')}>{awayText(e.days)}</span>
    </li>
  );
};

export const LoyaltyWallet: React.FC<{ data: LoyaltyWalletArtifact }> = ({ data }) => {
  const compact = useCompact();
  const { showAll } = useCardFrame();
  const today = todayHere(useNow(3_600_000));
  const cards = (data.cards ?? []).filter((c) => c?.program);
  const [own, setOwn] = useKept<PointsOffer[]>(keptName('points', data.title, ...cards.map((c) => c.program)), [], parseOffers);
  const [form, setForm] = useState({ program: '', label: '', points: '', cash: '', fees: '' });
  if (!cards.length) return null;

  const title = data.title ?? 'Your programs';
  const lead = leadOf(cards, today);
  if (compact) {
    const shown = cards.length > 4 ? cards.slice(0, 4) : cards;
    return (
      <Surface tone="plain">
        <SurfaceBody>
          <Glance>
            <SurfaceTitle>{title}</SurfaceTitle>
            <p className={cn('m-0 mb-2.5', WIDGET_LABEL)}>{lead}</p>
            <ul className="ly-programs">{shown.map((c, i) => <Balance key={`${c.program}-${i}`} card={c} today={today} />)}</ul>
            {cards.length > shown.length ? (showAll ? <WordButton className="mt-2" onClick={showAll}>{`All ${cards.length} programs`}</WordButton> : <p className={cn('m-0 mt-2', WIDGET_LABEL)}>{`And ${cards.length - shown.length} more.`}</p>) : null}
          </Glance>
        </SurfaceBody>
      </Surface>
    );
  }

  const tiers = cards.flatMap((c) => tierOf(c, today) ?? []).sort((a, b) => b.share - a.share);
  const dated = expiries(cards, today);
  const wordsOnly = cards.filter((c) => c.expiry && !dated.some((e) => e.card === c));
  const unknown = cards.filter((c) => !c.expiry);
  const offers = [...(data.offers ?? []).filter(isOffer), ...own];
  const best = Math.max(...offers.map((o) => centsPerPoint(o)!), 0);

  const card = cards.find((c) => c.program === form.program) ?? cards[0];
  const currency = data.offers?.[0]?.currency ?? own[0]?.currency ?? 'USD';
  const [points, cash, fees] = [readAmount(form.points), readAmount(form.cash), form.fees.trim() ? readAmount(form.fees) : 0];
  const now = points > 0 && cash > 0 && Number.isFinite(fees) ? centsPerPoint({ points, cash, fees }) : null;
  const left = typeof card.points === 'number' && points > 0 ? card.points - points : null;
  const answer = now === null
    ? null
    : `${now <= 0 ? 'With what is still to pay, points save nothing here.' : `Each of the ${unitOf(card)} saves ${centsText(now, currency)}${best > 0 && offers.length ? (now >= best ? ', the most of what you compared' : `, less than the ${centsText(best, currency)} of your best one`) : ''}.`}${left === null ? '' : left >= 0 ? ` You would have ${amount(left)} left.` : ` You are ${amount(-left)} short.`}`;
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [key]: e.target.value });

  return (
    <Surface tone="plain">
      <SurfaceBody>
        <Glance>
          <div className="grid min-w-0 gap-6">
            <header className="min-w-0">
              <SurfaceTitle>{title}</SurfaceTitle>
              <p className={cn(WIDGET_LEAD, WIDGET_MEASURE)}>{lead}</p>
              <ul className="ly-balances">
                {cards.map((c, i) => (
                  <li key={`${c.program}-${i}`} className="min-w-0">
                    <p className={cn('m-0', WIDGET_LABEL)}>{[c.program, c.tier].filter(Boolean).join(', ')}</p>
                    {typeof c.points === 'number' ? <p className={cn('m-0', WIDGET_FIGURE)}>{amount(c.points)} <span className={cn('font-normal tracking-normal', WIDGET_LABEL)}>{unitOf(c)}</span></p> : <p className={cn('m-0', WIDGET_BODY)}>No balance was given</p>}
                    {c.member || c.number ? <p className={cn('m-0', WIDGET_LABEL)}>{[c.member, maskOf(c.number)].filter(Boolean).join(', ')}</p> : null}
                    {c.note ? <p className={cn('m-0 mt-0.5', WIDGET_BODY)}>{c.note}</p> : null}
                  </li>
                ))}
              </ul>
            </header>

            {tiers.length ? (
              <section className="min-w-0">
                <h4 className={cn('m-0 mb-1', WIDGET_VALUE)}>The next tier</h4>
                <ul className="m-0 list-none divide-y divide-[var(--ds-hairline-soft)] p-0">
                  {tiers.map((t) => (
                    <li key={t.card.program} className="ly-tier">
                      <span className={cn('min-w-0 [overflow-wrap:anywhere]', WIDGET_BODY)}>{t.card.program}</span>
                      <span className="ly-way" role="img" aria-label={`${amount(t.card.tierProgress!.value)} of ${amount(t.card.tierProgress!.max)} ${t.unit}`}><i style={{ width: `${t.share * 100}%` }} /></span>
                      <span className="min-w-0">
                        <span className={cn('block', WIDGET_VALUE)}>{tierWords(t)}</span>
                        <span className={cn('block', WIDGET_LABEL)}>{paceWords(t, dayText) ?? `${amount(t.card.tierProgress!.value)} of ${amount(t.card.tierProgress!.max)}`}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <LinkGroup>
              <section className="min-w-0">
                <h4 className={cn('m-0', WIDGET_VALUE)}>What expires</h4>
                {dated.length ? (
                  <>
                    {dated.some((e) => e.days <= 365) ? (
                      <>
                        <div className="ly-year mt-1"><hr />{dated.filter((e) => e.days <= 365).map((e) => <Dot key={keyOf(e)} e={e} words={`${dayText(e.date)}: ${e.card.program}`} />)}</div>
                        <p className={cn('m-0 mb-1 flex justify-between', WIDGET_LABEL)} aria-hidden="true"><span>Today</span><span>{dayText(addDays(today, 182))}</span><span>{dayText(addDays(today, 365))}</span></p>
                      </>
                    ) : null}
                    <ul className="m-0 list-none p-0">{dated.map((e) => <ExpiryRow key={keyOf(e)} e={e} />)}</ul>
                  </>
                ) : null}
                <p className={cn('m-0 mt-0.5', WIDGET_LABEL)}>
                  {[...wordsOnly.map((c) => `${c.program}: ${c.expiry}.`), unknown.length === cards.length ? 'No dates were given.' : unknown.length ? `No date was given for ${unknown.map((c) => c.program).join(', ')}.` : ''].filter(Boolean).join(' ')}
                </p>
              </section>
            </LinkGroup>

            <form
              className="min-w-0"
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                if (now === null) return;
                setOwn([...own, { label: form.label.trim() || `${amount(points)} ${unitOf(card)}`, program: card.program, points, cash, ...(fees ? { fees } : {}), currency }]);
                setForm({ program: form.program, label: '', points: '', cash: '', fees: '' });
                announce('Kept to compare');
              }}
            >
              <h4 className={cn('m-0', WIDGET_VALUE)}>Points or money?</h4>
              <p className={cn('m-0 mb-2', WIDGET_LABEL)}>Type both prices of the same booking. No usual value of a point is assumed.</p>
              <div className="ly-form">
                <Field label="Program"><Select className="h-10" value={card.program} onChange={set('program')} options={[...new Set(cards.map((c) => c.program))].map((p) => ({ value: p, label: p }))} /></Field>
                <Field label={`In ${unitOf(card)}`}><Input inputMode="numeric" value={form.points} onChange={set('points')} placeholder="24,000" /></Field>
                <Field label={`In ${currency}`}><Input inputMode="decimal" value={form.cash} onChange={set('cash')} placeholder="640" /></Field>
                <Field label="Taxes with points"><Input inputMode="decimal" value={form.fees} onChange={set('fees')} placeholder="0" /></Field>
              </div>
              {answer ? (
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <p className={cn('m-0 min-w-0 flex-1 basis-60', WIDGET_BODY)} aria-live="polite">{answer}</p>
                  <Input value={form.label} maxLength={60} onChange={set('label')} aria-label="Name it" placeholder="Name it, e.g. Kyoto" className="w-44" />
                  <Button type="submit" size="sm" variant="outline"><Icon name="plus" size={16} />Keep to compare</Button>
                </div>
              ) : null}
              {offers.length ? (
                <ul className="m-0 mt-3 list-none p-0">
                  {offers.map((o, i) => {
                    const cents = centsPerPoint(o)!;
                    const mine = i - (offers.length - own.length);
                    return (
                      <li key={`${o.label}-${i}`} className="ly-worth" data-own={own.length ? '' : undefined}>
                        <span className="min-w-0 [overflow-wrap:anywhere]"><span className={cn('block', WIDGET_BODY)}>{o.label}</span><span className={cn('block', WIDGET_LABEL)}>{`${amount(o.points)} ${unitOf(cards.find((c) => c.program === o.program) ?? { program: '' })} or ${money(o.cash, o.currency, { whole: Number.isInteger(o.cash) })}`}</span></span>
                        <span className="ly-way" aria-hidden="true"><i style={{ width: `${best > 0 ? Math.max(0, cents / best) * 100 : 0}%` }} /></span>
                        <span className={cn('text-end tabular-nums', WIDGET_VALUE)}>{centsText(cents, o.currency)} <span className={cn('font-normal', WIDGET_LABEL)}>a point</span></span>
                        {mine >= 0 ? <IconButton size="sm" className="-me-1.5" label={`Remove ${o.label}`} onClick={() => { setOwn(own.filter((_, n) => n !== mine)); announce(`${o.label} removed`); }}><Icon name="close" size={16} /></IconButton> : own.length ? <span /> : null}
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </form>

            <p className={cn('m-0', WIDGET_LABEL, WIDGET_MEASURE)}>Balances are the ones given in this chat, not read from your accounts. What you compare here stays in this browser.</p>
          </div>
        </Glance>
      </SurfaceBody>
    </Surface>
  );
};
