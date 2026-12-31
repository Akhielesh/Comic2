// The person's driving on one card: what they move here answers at once, and is kept a moment later with their other
// lists, so the next card starts from it. In the gallery it is a sample that never touches what is saved. Nothing of it
// is sent anywhere: the sums are made on the page.
import { useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import type { CarChooserArtifact, CarItem } from '../../../../apiTypes';
import { dayOf } from '../../../../shared/board/data/dates';
import { blankData } from '../../../../shared/board/data/shapes';
import type { DrivingData } from '../../../../shared/board/data/types';
import { byCost, type Runner, type Typed } from '../../../../shared/cars/cost';
import { pickedIn, saveCar, saveDriving, setupFor, typedFor, type Moved, type Setup } from '../../../../shared/cars/own';
import { unitsFor, type Units } from '../../../../shared/cars/units';
import { costWords, fullName, namesOf, runnersOf, type Lead } from '../../../../shared/cars/words';
import { useDataset, useDatasetEdit } from '../../../../services/board/datasets';
import { DatasetPreviewContext, useNow } from '../../board/data/parts';
import { useWidgetView } from '../kit';

export interface Drive {
  u: Units;
  setup: Setup;
  now: Date;
  runners: Runner[];
  /** What a year costs, by car. A car without one is not in it. */
  costs: ReadonlyMap<string, number>;
  lead: Lead;
  names: Record<string, string>;
  typed: Record<string, Typed>;
  pick?: string;
  /** This browser would not keep the last change. */
  unsaved: boolean;
  move: (change: Moved) => void;
  setCar: (car: CarItem, change: Typed & { pick?: boolean }) => void;
}

const KEEP_AFTER_MS = 600;

export const useDriving = (d: CarChooserArtifact): Drive => {
  const preview = useContext(DatasetPreviewContext);
  const saved = useDataset('driving');
  const patch = useDatasetEdit('driving', saved.dataset);
  const now = useNow();
  const today = dayOf(now);
  const kept = preview ? preview.read('driving') : saved.dataset;
  const data = useMemo(() => (kept?.data as DrivingData | undefined) ?? blankData('driving'), [kept]);
  const [moved, setMoved] = useWidgetView<Moved>(`driving-${d.id}`, {});
  const u = useMemo(() => unitsFor(d), [d]);
  const setup = useMemo(() => setupFor(d, data, moved, today), [d, data, moved, today]);
  const typed = useMemo(() => typedFor(data, u), [data, u]);

  const edit = useCallback(
    (change: (x: DrivingData) => DrivingData, label: string) => {
      if (preview) preview.write('driving', change((preview.read('driving')?.data as DrivingData | undefined) ?? blankData('driving')));
      else patch(change, label);
    },
    [preview, patch]
  );

  // A slider moves many times a second; it is kept once it rests, and when the card goes away before that.
  const waiting = useRef<{ timer: number; save: () => void } | null>(null);
  const latest = useRef({ edit, d, u });
  latest.current = { edit, d, u };
  useEffect(
    () => () => {
      if (!waiting.current) return;
      window.clearTimeout(waiting.current.timer);
      waiting.current.save();
      waiting.current = null;
    },
    []
  );
  const move = useCallback(
    (change: Moved) => {
      setMoved((was) => {
        const next = { ...was, ...change };
        if (waiting.current) window.clearTimeout(waiting.current.timer);
        const save = () => {
          waiting.current = null;
          const { edit: write, d: card, u: units } = latest.current;
          const at = new Date();
          write((x) => saveDriving(x, next, setupFor(card, x, next, dayOf(at)), units, at, dayOf(at)), 'Your driving');
        };
        waiting.current = { save, timer: window.setTimeout(save, KEEP_AFTER_MS) };
        return next;
      });
    },
    [setMoved]
  );
  const setCar = useCallback((car: CarItem, change: Typed & { pick?: boolean }) => edit((x) => saveCar(change.pick ? { ...x, cars: x.cars.map((c) => ({ ...c, pick: undefined })) } : x, { id: car.id, name: fullName(car) }, change, u, dayOf(new Date())), 'Your figures for a car'), [edit, u]);

  return useMemo(() => {
    const runners = runnersOf(d.cars, typed);
    return {
      u, setup, now, runners, typed, move, setCar,
      costs: new Map(byCost(runners, setup.driving).map((c) => [c.id, c.cost])),
      lead: costWords(d.cars, setup.driving, Object.fromEntries(d.cars.map((c) => [c.id, typed[c.id]])), u),
      names: namesOf(d.cars),
      pick: pickedIn(data, d.cars.map((c) => c.id)),
      unsaved: !preview && saved.unsaved
    };
  }, [d, u, setup, now, typed, data, move, setCar, preview, saved.unsaved]);
};
