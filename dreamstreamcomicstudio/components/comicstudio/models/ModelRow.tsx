// One model in the picker (models.md §3.6 B; Pro table §3.7): name and badges (New · Default · Experimental · Current,
// plus Suggested when a chip or the outage card pointed here), what it is good at, "≈{$} per page at {res}", "Holds {k} characters per
// image", "{p} provider(s) · {u}% up (24 h)" with its source and time, the edit leaderboards, the live health dot,
// and — when it cannot be picked — the reasons, in words. Prices are worded for this user (no "$" for a governed
// user; never a number when there is no basis: the §4.6 copy instead).
//
// The row is one button (pick → the confirm) plus a Details button (the L3 sheet). A row that cannot be picked
// stays focusable (aria-disabled) so its reasons are reachable by keyboard and screen reader; the current model
// is not offered again.

import React, { useId } from 'react';
import { AlertTriangle, Ban, Info } from 'lucide-react';
import type { ModelCatalogRow } from '../../../shared/comic/modelCatalog';
import type { ModelHealth } from '../../../shared/comic/modelHealth';
import { formatUsd, PLATFORM_MARKUP } from '../../../shared/comic/models';
import { ACCENT_SOFT_BG, HAIRLINE, RADIUS_CONTROL, TONE_TEXT, TRANSITION } from '../../chat/studioDesign';
import type { CostFormat } from '../conversation/cost';
import { ModelHealthDot } from '../reliability';
import {
  BADGE,
  CURRENT_ROW_HINT,
  NOT_RANKED,
  NO_OPENROUTER_PRICE,
  PRICE_UNPUBLISHED,
  aaEdit,
  ago,
  asOfCouldntRefresh,
  detailsFor,
  holdsCharacters,
  keepsDrawings,
  leaderboardsLine,
  lmarenaEdit,
  observedLine,
  observedPlatformLine,
  perPage,
  pricesByRes,
  pricesMissingAt,
  providersLine,
  providersNoUptime,
  reliabilityLine,
  uptimeText
} from './copy';
import type { PickerRowModel } from './pickerRows';
import type { ClientPriceBook } from './priceBook';
import { BTN_ICON, Badge, cx } from './ui';
import type { Resolution } from '../../../shared/comic/doc';

export interface ModelRowProps {
  model: PickerRowModel;
  cost: CostFormat;
  byok: boolean;
  /** Pro table / "Compare all": prices per resolution, real cost, our reliability. */
  detailed: boolean;
  /** Live data could not be loaded: registry facts, no uptime, the registry's dated board citations. */
  live: boolean;
  prices: ClientPriceBook;
  health?: ModelHealth;
  now: number;
  onPick(id: string): void;
  onDetails(id: string): void;
}

const NO_LISTED_PRICE = /doesn't list a price|publishes no price/i;

/**
 * Why a resolution has no price, in the §4.6 words: OpenRouter lists no price for the model (an empty pricing
 * array — the catalog's note says so), else the per-image price is not published (billed per token, an unmapped
 * variant, or no figure at all).
 */
export const missingPriceText = (row: Pick<ModelCatalogRow, 'price'> | undefined, res: Resolution): string =>
  NO_LISTED_PRICE.test(row?.price?.[res]?.note ?? '') ? NO_OPENROUTER_PRICE : PRICE_UNPUBLISHED;

/** The price line: a worded price, or the §4.6 copy (never a "$" when there is no basis). */
export const priceText = (model: PickerRowModel, cost: CostFormat): string => {
  if (model.pageUsd === null) return missingPriceText(model.row, model.pageRes);
  return perPage(cost.badge(model.pageUsd), model.pageRes);
};

/** "1 provider · 97.7% up (24 h)" (or the §4.6 copy) — the source and time are added by the caller. */
export const uptimeLine = (model: PickerRowModel): string =>
  model.uptime1d === null ? providersNoUptime(model.providers) : providersLine(Math.max(1, model.providers), uptimeText(model.uptime1d));

export const leaderboardText = (model: PickerRowModel, live: boolean): string => {
  const parts = [...(model.lmarenaEdit?.rank ? [lmarenaEdit(model.lmarenaEdit.rank)] : []), ...(model.aaEdit?.rank ? [aaEdit(model.aaEdit.rank)] : [])];
  if (parts.length) return leaderboardsLine(parts);
  // Live data missing: the registry's own dated citation (a fact with its date), never "not ranked".
  const cited = !live ? model.spec?.gradeSources?.edit : undefined;
  return cited && /#\d/.test(cited) ? leaderboardsLine([cited]) : NOT_RANKED;
};

/** A detail line's shape; LINE is the muted line. A line in another ink starts from LINE_SHAPE (`cx` does not merge). */
const LINE_SHAPE = 'block min-w-0 text-[12px] leading-snug [overflow-wrap:anywhere]';
const LINE = `${LINE_SHAPE} text-[var(--ds-muted)]`;

export const ModelRow: React.FC<ModelRowProps> = ({ model, cost, byok, detailed, live, prices, health, now, onPick, onDetails }) => {
  const linesId = useId();
  const reasonsId = useId();
  const actionable = !model.disabled && !model.current;
  const markup = byok ? 1 : PLATFORM_MARKUP;
  // When the price line's basis differs from the footer's (OpenRouter), say which one it is.
  const basisNote = model.pageUsd !== null && (model.quote.source === 'observed' || model.quote.source === 'registry') ? model.quote.label : '';
  const uptimeAt = model.row.fetchedAt?.uptime;
  const uptimeSource =
    model.uptime1d === null || !live ? '' : model.row.stale ? `OpenRouter ${asOfCouldntRefresh(ago(uptimeAt, now))}` : `OpenRouter, ${ago(uptimeAt, now)}`;
  // §4.6: an unpublished price is said once (the price line), not again as a warning.
  const warns = model.warns.filter((w) => !(model.pageUsd === null && w.code === 'price_unverified'));
  // The current model keeps its blocking reasons too (§3.9: a free plan with a legacy Nano Banana Pro lock reads
  // "Needs a paid plan or your own key"), so the picker says why its jobs fail and why another model is needed.
  // modelFit never marks the comic's own model 'hidden', so only real blockers (plan, page shape, transport) show.
  const reasons = [...model.blocks, ...warns];

  // Pro table: one cell per resolution with a price; the resolutions without one are named with the §4.6 copy
  // for why (only next to priced ones — when none is priced the price line above already says so).
  const perRes: string[] = [];
  const missingByReason = new Map<string, string[]>();
  if (detailed && model.spec) {
    for (const res of (model.spec.resolutions.length ? model.spec.resolutions : ['1K']) as Resolution[]) {
      const usd = prices.pagePrice(model.id, res, byok);
      if (usd !== null) perRes.push(`${res} ${cost.badge(usd)}`);
      else {
        const why = missingPriceText(model.row, res);
        missingByReason.set(why, [...(missingByReason.get(why) ?? []), res]);
      }
    }
  }
  const perResMissing = perRes.length ? [...missingByReason].map(([why, list]) => pricesMissingAt(list, why)) : [];
  const obs = detailed ? model.quote.observed : undefined;
  const obsText = obs
    ? (obs.scope === 'you' ? observedLine : observedPlatformLine)(
        obs.n,
        obs.kind,
        cost.badge(obs.medianUsd * markup),
        cost.governed ? undefined : `${formatUsd(obs.minUsd * markup)}–${formatUsd(obs.maxUsd * markup)}`
      )
    : '';
  const rel = detailed ? model.row.reliability : undefined;

  return (
    <li
      className="min-w-0"
      data-model={model.id}
      data-disabled={model.disabled || undefined}
      data-current={model.current || undefined}
      data-suggested={model.suggested || undefined}
    >
      {/* The card is one click target (the name button's ::after stretches over it, so its accessible name stays the
          visible name + badges); the lines describe it; Details and the health dot sit above the stretch. */}
      <div
        className={cx(
          'relative min-w-0',
          RADIUS_CONTROL,
          HAIRLINE,
          TRANSITION,
          model.current ? ACCENT_SOFT_BG : 'bg-[var(--ds-surface-soft)]',
          model.suggested && 'ring-2 ring-[var(--ds-ring)]',
          // Only an actionable row gains a hover border. Every row keeps its metadata and Details readable.
          actionable && 'hover:border-[var(--ds-muted)]'
        )}
      >
        <div className="min-w-0 px-3 py-1.5">
          {/* Only the name line leaves room for Details: the lines under it use the card's whole width. */}
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 pr-9">
            <button
              type="button"
              aria-describedby={`${linesId}${reasons.length || model.current ? ` ${reasonsId}` : ''}`}
              aria-disabled={actionable ? undefined : true}
              data-autofocus={model.suggested || undefined}
              data-row-pick
              onClick={() => {
                if (actionable) onPick(model.id);
              }}
              className={cx(
                "inline-flex min-h-11 min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1 py-1.5 text-left focus-visible:outline-none after:absolute after:inset-0 after:rounded-[var(--ds-radius-control)] after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-[var(--ds-ring)]",
                actionable ? 'cursor-pointer after:cursor-pointer' : 'cursor-default after:cursor-default'
              )}
            >
              <span className="min-w-0 text-[13.5px] font-semibold text-[var(--ds-ink)] [overflow-wrap:anywhere]">{model.nickname}</span>
              {/* The spaces keep the accessible name readable ("Nano Banana Pro Suggested"); flex layout ignores them. */}
              {model.isNew && <> <Badge tone="new">{BADGE.isNew}</Badge></>}
              {model.current && <> <Badge tone="current">{BADGE.current}</Badge></>}
              {model.isDefault && <> <Badge tone="default">{BADGE.default}</Badge></>}
              {model.experimental && <> <Badge tone="experimental">{BADGE.experimental}</Badge></>}
              {model.suggested && <> <Badge tone="suggested">{BADGE.suggested}</Badge></>}
            </button>
            {health && (
              <ModelHealthDot health={health} label={model.nickname} hideLabel={health.state === 'ok' || health.state === 'unknown'} now={now} className="relative z-[1] ml-auto" />
            )}
          </div>
          <div id={linesId} className="min-w-0 space-y-0.5 pb-1">
            {model.spec?.blurb && (
              <span className={cx(LINE_SHAPE, 'text-[var(--ds-ink)]')} data-line="blurb">
                {model.spec.blurb}
              </span>
            )}
            {model.retiring && (
              <span className={cx(LINE_SHAPE, TONE_TEXT.warning)} data-line="retiring">
                {model.retiring}
              </span>
            )}
            <span className={cx(LINE_SHAPE, 'text-[12.5px] font-medium tabular-nums text-[var(--ds-ink)]')} data-line="price">
              {priceText(model, cost)}
              {basisNote && <span className="font-normal text-[var(--ds-muted)]"> · {basisNote}</span>}
            </span>
            {perRes.length > 0 && (
              <span className={cx(LINE, 'tabular-nums')} data-line="prices">
                {pricesByRes(perRes)}
              </span>
            )}
            {perResMissing.map((line) => (
              <span key={line} className={LINE} data-line="prices-missing">
                {line}
              </span>
            ))}
            {model.characters > 0 && (
              <span className={LINE} data-line="characters">
                {holdsCharacters(model.characters)}
              </span>
            )}
            {typeof model.drawings === 'number' && (
              <span className={cx(LINE_SHAPE, 'text-[var(--ds-ink)]')} data-line="drawings">
                {keepsDrawings(model.drawings)}
              </span>
            )}
            <span className={cx(LINE, 'tabular-nums')} data-line="uptime">
              {uptimeLine(model)}
              {uptimeSource && <span> · {uptimeSource}</span>}
            </span>
            <span className={LINE} data-line="leaderboards">
              {leaderboardText(model, live)}
            </span>
            {obsText && (
              <span className={cx(LINE, 'tabular-nums')} data-line="observed">
                {obsText}
              </span>
            )}
            {rel && (
              <span className={cx(LINE, 'tabular-nums')} data-line="reliability">
                {reliabilityLine(rel.calls, rel.failed, rel.rateLimited, rel.scope)}
              </span>
            )}
          </div>
        </div>
        <button type="button" onClick={() => onDetails(model.id)} aria-label={detailsFor(model.nickname)} className={cx(BTN_ICON, 'absolute right-0.5 top-0.5 z-[1]')}>
          <Info className="h-4 w-4" aria-hidden />
        </button>
      </div>
      {(reasons.length > 0 || model.current) && (
        <ul id={reasonsId} className="mt-1 min-w-0 space-y-0.5 px-3" data-reasons>
          {model.current && <li className={LINE}>{CURRENT_ROW_HINT}</li>}
          {reasons.map((r, i) => (
            <li
              key={`${r.code}-${i}`}
              data-reason={r.code}
              data-severity={r.severity}
              className={cx('flex min-w-0 items-start gap-1.5 text-[12px] leading-snug [overflow-wrap:anywhere]', r.severity === 'block' ? TONE_TEXT.warning : 'text-[var(--ds-muted)]')}
            >
              {r.severity === 'block' ? <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />}
              <span className="min-w-0">{r.text}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
};

export default ModelRow;
