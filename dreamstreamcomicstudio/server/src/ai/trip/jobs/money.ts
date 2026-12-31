// Money: what the local currency is worth, and whether to bring cash or a card.

import type { TripBrief, TripGap, TripNote, TripRate } from '../../../../../shared/trip/types.js';
import { UK_CREDIT, ukAdvice, ukPassage } from '../../../lib/travel/advisories.js';
import { orStop } from '../../../lib/travel/wikimedia.js';
import { fetchGuide, WIKIVOYAGE_CREDIT } from '../../../lib/travel/wikivoyage.js';
import { isCurrencyCode, latestRates, type FxLatest } from '../../tools/fx.js';
import { dayWords } from '../brief.js';
import { nothing, type TripEnv, type TripJob, type TripJobResult } from '../contract.js';
import type { PullDoc } from '../pull.js';
import { countriesOf, inTime, joined, mainStop, slug } from './countries.js';

const JOB_MS = 18_000;
const SPARE_MS = 1_000;

/** The currency they think in, and every other one the trip can meet. US dollars are always there: many fares are quoted in them. */
export const currenciesOf = (brief: TripBrief): { base: string; others: string[] } => {
  const ok = (c?: string): c is string => !!c && isCurrencyCode(c);
  const base = [brief.budget?.currency, brief.origin?.currency].find(ok) ?? 'USD';
  const others = [...brief.stops.map((s) => s.currency), brief.origin?.currency, 'USD'].filter(ok);
  return { base, others: [...new Set(others)].filter((c) => c !== base) };
};

/** A rate as people read it: 3.412, 0.00614, 1,382. */
const rateWords = (n: number): string => n.toLocaleString('en-US', { maximumSignificantDigits: n >= 1_000 ? 6 : 4 });

const rateRows = (env: TripEnv, fx: FxLatest): TripRate[] =>
  Object.entries(fx.rates).map(([to, rate]) => ({
    from: fx.base,
    to,
    rate,
    date: fx.dates[to],
    src: env.book.src({
      url: fx.sources[to].url,
      title: fx.sources[to].title,
      snippet: `1 ${fx.base} = ${rateWords(rate)} ${to}, reference rate of ${fx.dates[to]}. Cards and exchange offices give a little less.`,
      credit: fx.sources[to].title.replace(/\s*\(.*\)$/, '')
    })
  }));

/** Rates for the money that prices turned out to be in, when the board has none for it yet: a rail pass in euros on a trip to Fiji. */
export const moreRates = async (env: TripEnv, currencies: string[], have: TripRate[], ms: number, ask = latestRates): Promise<TripRate[]> => {
  const { base } = currenciesOf(env.brief);
  const more = [...new Set(currencies)].filter((c) => c !== base && isCurrencyCode(c) && !have.some((r) => r.from === c || r.to === c)).slice(0, 4);
  const fx = more.length ? await inTime(ask(base, more, env.signal).catch(() => null), ms, null) : null;
  return fx ? rateRows(env, fx) : [];
};

const MONEY = /\b(?:cash|cards?|atms?|cash machines?|contactless|mobile payments?|banknotes?|bank notes?|bills|coins?|change|exchange|currency|visa|mastercard|american express|amex)\b/i;

const moneyLines = (text: string | undefined, max: number): string => {
  let size = 0;
  return (text ?? '').split('\n').filter((l) => MONEY.test(l) && (size += l.length + 1) <= max).join('\n');
};

/** What the travel guide and GOV.UK say about paying, copied. */
const payingNotes = async (env: TripEnv, left: () => number): Promise<{ notes: TripNote[]; read: number }> => {
  const main = mainStop(env.brief);
  const countries = countriesOf(env.brief).filter((c) => !env.brief.origin?.countryCode || c.code !== env.brief.origin.countryCode).slice(0, 2);
  if (!main || !countries.length) return { notes: [], read: 0 };
  const read = await Promise.all(
    countries.map(async (c) => {
      const town = c.stops.includes(main) ? main : c.stops[0];
      const [uk, whole, local] = await Promise.all([
        c.code ? orStop(ukAdvice({ code: c.code, name: c.name }), env.signal, null) : null,
        fetchGuide({ name: c.name }, env.signal),
        town.name === c.name ? null : fetchGuide(town, env.signal)
      ]);
      const official = uk && ukPassage(uk, /safety|summary|help|money/i, /\bmoney\b/i, 900);
      const docs: PullDoc[] = official ? [{ url: official.url, title: official.title, text: official.text, credit: UK_CREDIT, ...(uk.updatedAt ? { publishedAt: uk.updatedAt } : {}) }] : [];
      for (const g of [whole, local]) {
        const text = g && moneyLines(g.sections.Buy, 4_000);
        if (g && text) docs.push({ url: g.url, title: `${g.title}, travel guide`, text, credit: WIKIVOYAGE_CREDIT, ...(g.revisedAt ? { publishedAt: g.revisedAt } : {}) });
      }
      return { c, docs };
    })
  );
  const notes = await Promise.all(
    read.filter((r) => r.docs.length).map(async ({ c, docs }) => {
      const found = await inTime(
        env.pull<{ text: string }>(
          {
            what: `How a visitor pays in ${c.name}: where cards are taken, where only cash works, cash machines and their fees, which notes are refused, where to change money.`,
            example: { text: 'Small shops and markets take cash only.' },
            rules: ['"text" is one full sentence from the page, copied word for word, 5 to 40 words. It must make sense alone.', 'Leave out exchange rates, prices and shopping tips. The most useful first.'],
            copied: ['text'],
            max: 4,
            keep: (item) => {
              const text = item.text.trim();
              return MONEY.test(text) && text.length >= 20 && text.length <= 300 ? { text: /[.!?]$/.test(text) ? text : `${text}.` } : null;
            }
          },
          docs
        ),
        left(),
        []
      );
      return found.slice(0, 3).map((f, i): TripNote => ({ key: `money-${slug(c.name)}-${i + 1}`, topic: 'money', text: read.length > 1 ? `${c.name}: ${f.text}` : f.text, src: f.src }));
    })
  );
  return { notes: notes.flat(), read: read.reduce((n, r) => n + r.docs.length, 0) };
};

const run = async (env: TripEnv): Promise<TripJobResult> => {
  const began = Date.now();
  const left = () => JOB_MS - SPARE_MS - (Date.now() - began);
  if (!env.brief.stops.length) return nothing('No place to look up');
  const { base, others } = currenciesOf(env.brief);
  const [fx, paying] = await Promise.all([
    others.length ? inTime(latestRates(base, others, env.signal).catch(() => null), left(), null) : null,
    inTime(payingNotes(env, left), left(), { notes: [], read: 0 })
  ]);
  const rates = fx ? rateRows(env, fx) : [];
  const missing = others.filter((c) => !rates.some((r) => r.to === c));
  const gaps: TripGap[] = missing.length
    ? [{
        key: 'rates', section: 'money',
        text: fx ? `No source we use publishes a rate from ${base} to ${joined(missing)}.` : 'The exchange rates could not be read just now.',
        links: [{ label: 'Currency converter', provider: 'Xe', template: `https://www.xe.com/currencyconverter/convert/?Amount=1&From=${base}&To=${missing[0]}` }]
      }]
    : [];
  const { notes } = paying;
  if (!rates.length && !notes.length) return others.length ? nothing('No exchange rate answered', gaps) : { patch: { gaps }, state: 'ready', note: 'The whole trip is in one currency' };
  const oldest = rates.map((r) => r.date).filter(Boolean).sort()[0];
  const said = [
    ...(rates.length ? [`rates for ${joined(rates.map((r) => r.to))}${oldest ? `, ${dayWords(oldest)}` : ''}`] : []),
    ...(notes.length ? [`${notes.length} ${notes.length === 1 ? 'note' : 'notes'} on paying`] : [])
  ];
  const text = joined(said);
  return { patch: { rates, notes, gaps }, state: gaps.length ? 'partial' : 'ready', note: `${text[0].toUpperCase()}${text.slice(1)}` };
};

export const moneyJob: TripJob = {
  section: 'money',
  step: 'trip_money',
  ms: JOB_MS,
  key: (brief) => {
    const { base, others } = currenciesOf(brief);
    return ['money', base, others.join(','), brief.origin?.countryCode ?? '', ...brief.stops.map((s) => s.key), mainStop(brief)?.key ?? ''].join('|');
  },
  run
};
