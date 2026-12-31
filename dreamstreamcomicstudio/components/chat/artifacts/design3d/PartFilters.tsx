import React from 'react';
import { ChevronDown, CircleAlert, Diff, FilterX } from 'lucide-react';
import { cn } from '../../../../lib/utils';
import { Button, FILTER_CHIP, FILTER_CHIP_ON, MENU_SHORTCUT, Menu, MenuCheckboxItem, MenuContent, MenuTrigger, SearchField, Segmented } from '../../../ds';
import { CHIP_VARIANT, FOCUS_RING } from '../../studioDesign';
import { NO_FILTER, filterOn, toggled, type Facet, type PartFilter, type PartOrder } from './uiModel';
import { SMALL_ACTION } from './uiRecipes';

// What the part list and the 3D view show: by group, by material, only the parts a check names, only what this
// version changed, and by words in the name. Kinds of filter narrow each other; the count says how many parts
// are left and one control clears them all. Parts that do not match stay where they are, drawn faint.

const ORDERS: { value: PartOrder; label: string }[] = [
  { value: 'design', label: 'As designed' },
  { value: 'mass', label: 'Mass' },
  { value: 'name', label: 'Name' }
];

const chip = (on: boolean): string => `${cn(FILTER_CHIP, on ? FILTER_CHIP_ON : cn(CHIP_VARIANT.outline, 'hover:border-[var(--ds-control-border-hover)] hover:text-[var(--ds-ink)]'))} ${FOCUS_RING}`;

/** The figure in a chip is set apart by its weight. Never by fading it: the chip's words are muted already. */
const COUNT = 'font-normal tabular-nums';

/** One kind of filter with several choices: a chip that opens a list to tick. */
const FacetMenu: React.FC<{ label: string; noun: string; facets: Facet[]; chosen: readonly string[]; onChange: (next: string[]) => void }> = ({ label, noun, facets, chosen, onChange }) => {
  const count = chosen.length;
  return (
    <Menu>
      <MenuTrigger asChild>
        <button type="button" className={chip(count > 0)}>
          {/* Read from one sentence that starts with the word on screen; the figure beside it is for the eye. */}
          <span className="sr-only">{count ? `${label}: ${count} chosen` : `${label}: every ${noun}`}</span>
          <span aria-hidden>{label}</span>
          {count > 0 && (
            <span aria-hidden className={COUNT}>
              {count}
            </span>
          )}
          <ChevronDown className="size-3.5 shrink-0" aria-hidden />
        </button>
      </MenuTrigger>
      <MenuContent align="start">
        {facets.map((f) => (
          // The list stays open while boxes are ticked: choosing several is the point.
          <MenuCheckboxItem key={f.value} checked={chosen.includes(f.value)} onCheckedChange={() => onChange(toggled(chosen, f.value))} onSelect={(e) => e.preventDefault()}>
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{f.label}</span>
            <span className={cn(MENU_SHORTCUT, 'tabular-nums tracking-normal')}>{f.count}</span>
          </MenuCheckboxItem>
        ))}
      </MenuContent>
    </Menu>
  );
};

const Toggle: React.FC<{ on: boolean; label: string; spoken: string; count: number; icon: React.ReactNode; onChange: (on: boolean) => void }> = ({ on, label, spoken, count, icon, onChange }) => (
  <button type="button" aria-pressed={on} title={spoken} onClick={() => onChange(!on)} className={chip(on)}>
    <span aria-hidden className="inline-flex shrink-0 [&_svg]:size-3.5">
      {icon}
    </span>
    <span aria-hidden>{label}</span>
    <span aria-hidden className={COUNT}>
      {count}
    </span>
    <span className="sr-only">{`${spoken}, ${count} ${count === 1 ? 'part' : 'parts'}`}</span>
  </button>
);

interface PartFiltersProps {
  filter: PartFilter;
  onFilter: (next: PartFilter) => void;
  groups: Facet[];
  materials: Facet[];
  /** Parts a check names, and parts this version changed. */
  namedCount: number;
  changedCount: number;
  shown: number;
  total: number;
  order: PartOrder;
  onOrder: (order: PartOrder) => void;
}

export const PartFilters: React.FC<PartFiltersProps> = ({ filter, onFilter, groups, materials, namedCount, changedCount, shown, total, order, onOrder }) => {
  const on = filterOn(filter);
  const count = on ? `${shown} of ${total} shown` : `${total} ${total === 1 ? 'part' : 'parts'}`;
  return (
    <div className="min-w-0 space-y-2">
      <SearchField value={filter.query} onChange={(query) => onFilter({ ...filter, query })} label="Search the parts by name" placeholder="Search parts" resultText={count} />
      <div className="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label="Show parts">
        {groups.length > 1 && <FacetMenu label="Group" noun="group" facets={groups} chosen={filter.groups} onChange={(next) => onFilter({ ...filter, groups: next })} />}
        {materials.length > 1 && <FacetMenu label="Material" noun="material" facets={materials} chosen={filter.materials} onChange={(next) => onFilter({ ...filter, materials: next })} />}
        {(namedCount > 0 || filter.named) && (
          <Toggle on={filter.named} label="Named by a check" spoken="Named by a check" count={namedCount} icon={<CircleAlert />} onChange={(named) => onFilter({ ...filter, named })} />
        )}
        {(changedCount > 0 || filter.changed) && (
          <Toggle on={filter.changed} label="Changed" spoken="Changed in this version" count={changedCount} icon={<Diff />} onChange={(changed) => onFilter({ ...filter, changed })} />
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
        <p className="flex min-w-0 items-center gap-1 text-[12px] leading-5 tabular-nums text-[var(--ds-muted)] [overflow-wrap:anywhere]" aria-live="polite" data-part-count>
          {count}
          {on && shown === 0 && <span>: no part matches</span>}
        </p>
        {on && (
          <Button size="sm" variant="ghost" className={SMALL_ACTION} onClick={() => onFilter(NO_FILTER)}>
            <FilterX aria-hidden /> Clear
          </Button>
        )}
        <Segmented value={order} onChange={onOrder} options={ORDERS} label="Order of the part list" size="sm" className="ml-auto" />
      </div>
    </div>
  );
};
