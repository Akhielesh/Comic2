import React, { useId, useState } from 'react';
import type { CarItem } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { Button } from '../../../ds/Button';
import { Input } from '../../../ds/Input';
import { STATUS_INK, WIDGET_CAPTION, WIDGET_CAPTION_SIZE, WIDGET_LABEL } from '../../studioDesign';
import { useLiveData } from '../kit';
import { carArgs, readAdded } from './carArgs';

export const MOST_CARS = 4;

/** One more car, by its name or by a VIN. The VIN is cut before it leaves the page, and the field is emptied at once. */
export const AddCar: React.FC<{ cars: readonly CarItem[] }> = ({ cars }) => {
  const live = useLiveData();
  const id = useId();
  const [text, setText] = useState('');
  const [why, setWhy] = useState('');
  if (!live.canRefresh) return null;
  if (cars.length >= MOST_CARS) return <p className={cn('m-0', WIDGET_CAPTION)}>{`${MOST_CARS} cars fit side by side. Take one off to add another.`}</p>;
  const send = (e: React.FormEvent) => {
    e.preventDefault();
    const read = readAdded(text);
    if (!read) return;
    if ('why' in read) {
      setWhy(read.why);
      return;
    }
    setWhy('');
    setText('');
    const now = cars.map(carArgs);
    void live.refresh('vin' in read ? { cars: now, vin: read.vin } : { cars: [...now, read.car] });
  };
  return (
    <form onSubmit={send} className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className={WIDGET_LABEL}>Add a car, or check one by its VIN</label>
      <div className="flex min-w-0 max-w-md gap-2">
        <Input id={id} value={text} onChange={(e) => { setText(e.target.value); setWhy(''); }} placeholder="2022 Mazda CX-5" autoComplete="off" spellCheck={false} aria-invalid={why ? true : undefined} aria-describedby={`${id}-note`} className="h-9" />
        <Button type="submit" variant="outline" disabled={!text.trim() || live.refreshing}>Add</Button>
      </div>
      <p id={`${id}-note`} role={why ? 'alert' : undefined} className={cn('m-0', why ? cn(WIDGET_CAPTION_SIZE, STATUS_INK.error) : WIDGET_CAPTION)}>{why || 'Of a VIN, only the part that names the model is sent, once. It is not kept.'}</p>
    </form>
  );
};
