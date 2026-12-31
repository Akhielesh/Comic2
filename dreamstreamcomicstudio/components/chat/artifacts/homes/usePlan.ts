import { useCallback, useMemo } from 'react';
import type { HomeFigureSource, RentOrBuyArtifact } from '../../../../apiTypes';
import { within, type HomeField, type HomeInputs, type HomeRules, type HomeTax } from '../../../../shared/homes/rentOrBuy';
import { soundFigures } from '../../../../shared/homes/start';
import { needsRate } from '../../../../shared/homes/words';
import { type OwnRow, ownRows } from '../ownRows';

// What someone set on a rent or buy card: their own money figures. Both copies of a card (in the answer and opened large)
// share it, and it stays in this browser for the account that set it (ownRows.ts). It belongs to the answer it was set on:
// a new answer opens on what was just said, not on what was dragged under an older one. The sums run in the page.

export const MOST_KEPT = 4;

export type HomeView = RentOrBuyArtifact['asks'];
export interface KeptHome {
  id: string;
  figures: HomeInputs;
  /** The ones they had set themselves. */
  set?: HomeField[];
  tax: boolean;
}
interface Plan {
  view?: HomeView;
  /** Only what they changed. */
  own: Partial<HomeInputs>;
  monthly?: number;
  cash?: number;
  tax?: Partial<HomeTax> & { on?: boolean };
  kept: KeptHome[];
}
const EMPTY: Plan = { own: {}, kept: [] };

const ROWS = ownRows<Plan>('ds.homes.v1', 30);
const rowOf = (d: RentOrBuyArtifact): string => `${d.id}@${d.readAt ?? ''}`;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Only known figures inside their limits: a saved copy in another shape is left out. */
const cleanFigures = (raw: unknown, base: HomeInputs): Partial<HomeInputs> =>
  Object.fromEntries(Object.entries((raw ?? {}) as Record<string, unknown>).filter(([k, v]) => k in base && finite(v)).map(([k, v]) => [k, within(k as HomeField, v as number)]));

const planIn = (d: RentOrBuyArtifact, row: OwnRow | null): Plan => {
  const kept = row?.value as Partial<Plan> | undefined;
  if (!kept || typeof kept !== 'object') return EMPTY;
  const base = soundFigures(d.figures, d.country);
  return {
    ...(kept.view === 'compare' || kept.view === 'afford' || kept.view === 'loan' ? { view: kept.view } : {}),
    own: cleanFigures(kept.own, base),
    ...(finite(kept.monthly) ? { monthly: kept.monthly } : {}),
    ...(finite(kept.cash) ? { cash: kept.cash } : {}),
    ...(kept.tax && typeof kept.tax === 'object' ? { tax: kept.tax } : {}),
    kept: (Array.isArray(kept.kept) ? kept.kept : [])
      .filter((k): k is KeptHome => !!k && typeof k.id === 'string' && !!k.figures)
      .map((k) => ({ id: k.id, tax: k.tax === true, set: Array.isArray(k.set) ? k.set : [], figures: { ...base, ...cleanFigures(k.figures, base) } }))
      .slice(0, MOST_KEPT)
  };
};
export const savedPlan = (d: RentOrBuyArtifact): Plan => planIn(d, ROWS.get(rowOf(d)));

const rulesOf = (d: RentOrBuyArtifact, tax: (HomeTax & { on: boolean }) | null): HomeRules => ({ compounding: d.halfYear ? 'half-year' : 'month', ...(tax?.on ? { tax } : {}) });
/** The question with what this person set laid over it, for a tile that has no card open. */
export const plannedHome = (d: RentOrBuyArtifact): { asks: HomeView; figures: HomeInputs; monthly: number; cash: number; currency: string; rules: HomeRules; needsRate: boolean } => {
  const p = savedPlan(d);
  return { asks: p.view ?? d.asks, figures: { ...soundFigures(d.figures, d.country), ...p.own }, needsRate: p.own.rate === undefined && needsRate(d.country, d.from?.rate), monthly: p.monthly ?? d.monthly, cash: p.cash ?? d.cash, currency: d.currency, rules: rulesOf(d, d.tax ? { ...d.tax, ...p.tax } : null) };
};

export interface HomePlan {
  view: HomeView;
  setView: (view: HomeView) => void;
  /** As the card came. */
  start: HomeInputs;
  figures: HomeInputs;
  rules: HomeRules;
  /** Interest is worked out this way; the tax is on or off. */
  tax: (HomeTax & { on: boolean }) | null;
  setTax: (change: Partial<HomeTax> & { on?: boolean }) => void;
  monthly: number;
  cash: number;
  set: (field: HomeField | 'monthly' | 'cash', value: number) => void;
  /** No loan rate that means anything here yet: no year is named until there is one. */
  needsRate: boolean;
  /** Where a figure came from: what they set is theirs. */
  from: (field: HomeField | 'monthly' | 'cash') => HomeFigureSource;
  changed: boolean;
  reset: () => void;
  kept: readonly KeptHome[];
  keep: () => void;
  drop: (id: string) => void;
  use: (k: KeptHome) => void;
}

const THEIRS: HomeFigureSource = { from: 'person' };

export const usePlan = (d: RentOrBuyArtifact): HomePlan => {
  const row = ROWS.use(rowOf(d));
  const plan = useMemo(() => planIn(d, row), [d, row]);
  // A made-up card in the gallery holds what was tried on it while the page is open, and leaves nothing behind.
  const change = useCallback((next: (p: Plan) => Plan) => ROWS.put(rowOf(d), next(savedPlan(d)), { here: d.example === true }), [d]);
  const start = useMemo(() => soundFigures(d.figures, d.country), [d.figures, d.country]);
  const figures = useMemo<HomeInputs>(() => ({ ...start, ...plan.own }), [start, plan.own]);
  const tax = useMemo(() => (d.tax ? { ...d.tax, ...plan.tax } : null), [d.tax, plan.tax]);
  const rules = useMemo<HomeRules>(() => rulesOf(d, tax), [d, tax]);
  const set = useCallback<HomePlan['set']>(
    (field, value) => {
      if (!Number.isFinite(value)) return;
      if (field === 'monthly' || field === 'cash') change((p) => ({ ...p, [field]: Math.max(0, value) }));
      else change((p) => ({ ...p, own: { ...p.own, [field]: within(field, value) } }));
    },
    [change]
  );
  const theirs = (field: HomeField | 'monthly' | 'cash'): boolean => (field === 'monthly' || field === 'cash' ? plan[field] !== undefined : plan.own[field] !== undefined);
  return {
    view: plan.view ?? d.asks,
    setView: (view) => change((p) => ({ ...p, view })),
    start,
    figures,
    rules,
    tax,
    setTax: (next) => change((p) => ({ ...p, tax: { ...p.tax, ...next } })),
    monthly: plan.monthly ?? d.monthly,
    cash: plan.cash ?? d.cash,
    set,
    needsRate: plan.own.rate === undefined && needsRate(d.country, d.from?.rate),
    from: (field) => (theirs(field) ? THEIRS : d.from?.[field] ?? { from: 'guess' }),
    changed: Object.keys(plan.own).length > 0 || plan.monthly !== undefined || plan.cash !== undefined || plan.tax !== undefined,
    reset: () => change((p) => ({ view: p.view, own: {}, kept: p.kept })),
    kept: plan.kept,
    keep: () =>
      change((p) => ({ ...p, kept: [{ id: `${Date.now().toString(36)}${p.kept.length}`, figures: { ...start, ...p.own }, set: Object.keys(p.own) as HomeField[], tax: Boolean(p.tax?.on ?? d.tax?.on) }, ...p.kept].slice(0, MOST_KEPT) })),
    drop: (id) => change((p) => ({ ...p, kept: p.kept.filter((k) => k.id !== id) })),
    use: (k) => change((p) => ({ ...p, own: Object.fromEntries((Object.keys(k.figures) as HomeField[]).filter((f) => k.figures[f] !== start[f] || k.set?.includes(f)).map((f) => [f, k.figures[f]])), ...(d.tax ? { tax: { ...p.tax, on: k.tax } } : {}) }))
  };
};
