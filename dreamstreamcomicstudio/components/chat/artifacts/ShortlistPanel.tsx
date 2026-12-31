import React, { useEffect, useMemo, useState } from 'react';
import { Heart, Trash2 } from 'lucide-react';
import type { PlaceResult } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { askAgain, listShortlist, onShortlistChanged, removeShortlisted, searchOf, type ShortlistItem } from '../../../services/shortlist';
import { Button } from '../../ds/Button';
import { WIDGET_CAPTION, WIDGET_LABEL, WIDGET_VALUE, WRAP_TEXT } from '../studioDesign';
import { PLACE_KIND_ICONS, PLACE_KIND_LABELS, type PlaceKind } from './placeKinds';
import { GlanceMeta } from './kit';
import { ExpandLightbox } from './kit/ExpandLightbox';
import { QuietLink } from './MarketParts';

// The shortlist's home: every place the user hearted — restaurants, hotels, sights —
// gathered in ONE place, grouped by category, each with directions and remove. Opened
// from the "Shortlist (N)" chip on any places card. A pick whose address may not be kept (services/shortlist.ts) has its
// name, its page and a press that looks the address up again, for as long as the panel is open.

const MAPS = 'https://www.google.com/maps';

const PickRow: React.FC<{ item: ShortlistItem }> = ({ item }) => {
  const [told, setTold] = useState<PlaceResult | null>(null);
  const [state, setState] = useState<'idle' | 'asking' | 'gone' | 'failed'>('idle');
  const search = searchOf(item);
  const at = typeof item.lat === 'number' && typeof item.lng === 'number' ? item : told;
  const address = item.address ?? told?.address;
  const service = item.service ?? told?.source;
  const page = item.page ?? told?.sourceUrl;
  const ask = async () => {
    setState('asking');
    try {
      const place = await askAgain(item);
      setTold(place);
      setState(place ? 'idle' : 'gone');
    } catch {
      setState('failed');
    }
  };
  const way =
    typeof at?.lat === 'number' && typeof at.lng === 'number' ? { words: 'Directions', href: `${MAPS}/dir/?api=1&destination=${at.lat},${at.lng}` }
    : search ? { words: 'Directions', href: `${MAPS}/dir/?api=1&destination=${encodeURIComponent(`${item.name}, ${search.near}`)}` }
    : { words: 'Look for it on a map', href: `${MAPS}/search/?api=1&query=${encodeURIComponent(item.name)}` };
  return (
    <li className="flex items-start gap-3 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className={cn('m-0', WIDGET_VALUE, WRAP_TEXT)}>{item.name}</p>
        {address ? <p className={cn('m-0', WIDGET_LABEL, WRAP_TEXT)}>{address}</p> : null}
        <GlanceMeta
          items={[
            item.source,
            <QuietLink key="way" href={way.href} label={`${way.words}: ${item.name}`}>{way.words}</QuietLink>,
            page && service ? <QuietLink key="page" href={page} label={`${item.name} on ${service}`}>{`On ${service}`}</QuietLink> : null
          ]}
        />
        {!at && search && state !== 'gone' ? (
          <Button size="sm" variant="ghost" className="-ms-3" loading={state === 'asking'} onClick={() => void ask()} aria-label={`Look up the address of ${item.name}`}>Look up the address</Button>
        ) : null}
        {told && !address ? <p className={cn('m-0', WIDGET_CAPTION)}>{`${told.source ?? 'The service'} does not say its address.`}</p> : null}
        {state === 'gone' ? <p className={cn('m-0', WIDGET_CAPTION)}>The same search does not bring this place now. The link shows where to look.</p> : null}
        {state === 'failed' ? <p role="status" className={cn('m-0', WIDGET_CAPTION)}>It could not be looked up just now. Try again in a moment.</p> : null}
      </div>
      <button
        type="button"
        onClick={() => removeShortlisted(item.id)}
        title="Remove from shortlist"
        aria-label={`Remove ${item.name} from your shortlist`}
        className="shrink-0 rounded-lg p-1.5 text-[var(--ds-muted)] transition-colors hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </li>
  );
};

export const ShortlistPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [items, setItems] = useState<ShortlistItem[]>(() => listShortlist());
  useEffect(() => onShortlistChanged(() => setItems(listShortlist())), []);

  const groups = useMemo(() => {
    const byKind = new Map<string, ShortlistItem[]>();
    for (const item of items) {
      const list = byKind.get(item.kind) ?? [];
      list.push(item);
      byKind.set(item.kind, list);
    }
    // Stable, meaningful order: stay → food → sights → the rest.
    const order: PlaceKind[] = ['hotel', 'food', 'cafe', 'bar', 'sight', 'park', 'activity', 'shop', 'transit', 'flight', 'other'];
    return order.filter((k) => byKind.has(k)).map((k) => ({ kind: k, items: byKind.get(k)! }));
  }, [items]);

  return (
    <ExpandLightbox title={`Shortlist · ${items.length} saved`} onClose={onClose}>
      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-14 text-center">
          <Heart className="h-7 w-7 text-[var(--ds-faint)]" />
          <p className="text-sm font-medium text-[var(--ds-ink)]">Nothing shortlisted yet</p>
          <p className="max-w-sm text-xs text-[var(--ds-muted)]">
            Tap the heart on any restaurant, hotel or sight in a places list to collect your trip picks here.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {groups.map(({ kind, items: groupItems }) => {
            const KindIcon = PLACE_KIND_ICONS[kind as PlaceKind] ?? Heart;
            return (
              <section key={kind}>
                <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--ds-muted)]">
                  <KindIcon className="h-3.5 w-3.5 text-[var(--ds-accent)]" />
                  {PLACE_KIND_LABELS[kind as PlaceKind] ?? kind}
                  <span className="font-normal normal-case">· {groupItems.length}</span>
                </h3>
                <ul className="divide-y divide-[var(--ds-hairline-soft)] overflow-hidden rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface)]">
                  {groupItems.map((item) => <PickRow key={item.id} item={item} />)}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </ExpandLightbox>
  );
};
