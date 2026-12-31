// The medicines a person keeps, on their own device: pick up to five and put their labels side by side, note what is
// yours to remember, and copy the list for a pharmacist.
import React, { useMemo, useState } from 'react';
import type { MedicineKind } from '../../../../apiTypes';
import { cn } from '../../../../lib/utils';
import { newRowId } from '../../../../services/board/datasets';
import type { OwnMedicine } from '../../../../shared/board/data/types';
import { addMedicine, doubled, findOwn, listText, MOST_COMPARED, MOST_LISTED, noteMedicine, questionOf, removeMedicine } from '../../../../shared/medicines/list';
import { readable, readName } from '../../../../shared/medicines/names';
import { KIND_NAMES } from '../../../../shared/medicines/parts';
import { ASK_SOMEONE } from '../../../../shared/medicines/words';
import { listOf } from '../../../../shared/recalls/words';
import { Button } from '../../../ds/Button';
import { Checkbox } from '../../../ds/Checkbox';
import { Input } from '../../../ds/Input';
import { Select } from '../../../ds/Select';
import { STATUS_INK, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LABEL_SIZE, WIDGET_LEAD } from '../../studioDesign';
import { toast } from '../../board/accountToast';
import { GlanceMeta, useWidgetView } from '../kit';
import type { MyMedicines as Mine } from './useMedicines';

export interface Ask { medicine: string; version?: MedicineKind; label?: string }
/** Looking labels up again, from the card. */
export interface Lookup { can: boolean; busy: boolean; ask: (medicines: readonly Ask[], more?: Record<string, unknown>) => void }

const NOT_A_NAME = 'Type a name only: a brand or an active ingredient.';

/** One name, checked before it goes anywhere. */
export const NameForm: React.FC<{ label: string; action: string; busy?: boolean; kinds?: boolean; onSave: (name: string, kind?: MedicineKind) => string | null | void; hint?: string }> = ({ label, action, busy, kinds, onSave, hint }) => {
  const [typed, setTyped] = useState('');
  const [kind, setKind] = useState('');
  const [said, setSaid] = useState<string | null>(null);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = readName(typed);
    const wrong = name ? onSave(name, (kind || undefined) as MedicineKind | undefined) : NOT_A_NAME;
    if (wrong) return setSaid(wrong);
    setTyped('');
    setKind('');
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-end gap-2">
        <label className={cn('flex min-w-0 max-w-64 flex-1 basis-40 flex-col gap-1', WIDGET_LABEL)}>
          {label}
          <Input className="h-9" value={typed} maxLength={80} autoComplete="off" spellCheck={false} onChange={(e) => { setSaid(null); setTyped(e.target.value); }} />
        </label>
        {kinds ? (
          <label className={cn('flex min-w-0 max-w-48 flex-1 basis-36 flex-col gap-1', WIDGET_LABEL)}>
            How you got it
            <Select value={kind} onChange={(e) => setKind(e.target.value)} options={[{ value: '', label: 'Not sure' }, { value: 'otc', label: 'Over the counter' }, { value: 'rx', label: 'Prescription' }]} />
          </label>
        ) : null}
        <Button type="submit" variant="outline" loading={busy}>{action}</Button>
      </div>
      {said ? <p role="alert" className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.error)}>{said}</p> : hint ? <p className={cn('m-0', WIDGET_LABEL)}>{hint}</p> : null}
    </form>
  );
};

const insideWords = (m: OwnMedicine): string => {
  const inside = listOf((m.ingredients ?? []).map(readable));
  return [inside && inside.toLowerCase() !== m.name.toLowerCase() ? inside : '', m.kind ? KIND_NAMES[m.kind] : ''].filter(Boolean).join(', ');
};

const Medicine: React.FC<{ m: OwnMedicine; mine: Mine; on: boolean; canPick: boolean; onPick: (on: boolean) => void; onRead?: () => void }> = ({ m, mine, on, canPick, onPick, onRead }) => {
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState(m.note ?? '');
  return (
    <li className="flex flex-col gap-2 py-2.5">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1 basis-44">
          <Checkbox
            checked={on}
            disabled={!on && !canPick}
            onCheckedChange={(v) => onPick(v === true)}
            label={m.name}
            description={insideWords(m) || m.note ? <>{insideWords(m) ? <span className="block">{insideWords(m)}</span> : null}{m.note ? <span className="block text-[var(--ds-ink)]">{m.note}</span> : null}</> : undefined}
          />
        </div>
        <span className="-mx-3 flex flex-wrap items-center">
          {onRead ? <Button size="sm" variant="ghost" onClick={onRead}>Read its label</Button> : null}
          <Button size="sm" variant="ghost" aria-expanded={noting} aria-label={`${m.note ? 'Change the note for' : 'Add a note to'} ${m.name}`} onClick={() => setNoting((v) => !v)}>{m.note ? 'Change note' : 'Add a note'}</Button>
          <Button size="sm" variant="ghost" aria-label={`Take ${m.name} off your list`} onClick={() => mine.edit((d) => removeMedicine(d, m.id), 'Took a medicine off the list', 'Taken off your list')}>Remove</Button>
        </span>
      </div>
      {noting ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            mine.edit((d) => noteMedicine(d, m.id, note), 'Changed a note');
            setNoting(false);
          }}
        >
          <label className={cn('flex min-w-0 max-w-80 flex-1 basis-48 flex-col gap-1', WIDGET_LABEL)}>
            Your own note
            <Input className="h-9" value={note} maxLength={120} autoFocus autoComplete="off" placeholder="mornings, with breakfast" onChange={(e) => setNote(e.target.value)} />
          </label>
          <Button type="submit" variant="outline">Save</Button>
        </form>
      ) : null}
    </li>
  );
};

/** The sentence above the list, also said on the compact card. */
export const listSentence = (mine: Mine): string => {
  const n = mine.data.medicines.length;
  if (!n) return 'Keep what you take here, and put up to five labels side by side to see where one names another.';
  const twice = doubled(mine.data)[0];
  if (twice) return `${listOf(twice.names)} ${twice.names.length > 2 ? 'all' : 'both'} have ${twice.ingredient} in them. ${ASK_SOMEONE}`;
  return `${n} medicine${n === 1 ? '' : 's'} on your list.`;
};

export const MyMedicinesList: React.FC<{ mine: Mine; look: Lookup }> = ({ mine, look }) => {
  const list = mine.data.medicines;
  const [off, setOff] = useWidgetView<string[] | null>('leaflet-off', null);
  // Up to five are picked to begin with; the person's own choice after that.
  const picked = useMemo(() => {
    const skip = new Set(off ?? list.slice(MOST_COMPARED).map((m) => m.id));
    return list.filter((m) => !skip.has(m.id)).slice(0, MOST_COMPARED);
  }, [list, off]);
  const pick = (id: string, on: boolean) => {
    const now = new Set(picked.map((m) => m.id));
    if (on) now.add(id);
    else now.delete(id);
    setOff(list.filter((m) => !now.has(m.id)).map((m) => m.id));
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(listText(mine.data));
      toast({ title: 'Copied. Paste it into a message to your pharmacist' });
    } catch {
      toast({ title: 'This browser would not copy it' });
    }
  };
  const add = (name: string, kind?: MedicineKind): string | null => {
    if (findOwn(mine.data, { name, kind })) return 'That is on your list already.';
    mine.edit((d) => addMedicine(d, { name: readable(name), ...(kind ? { kind } : {}) }, newRowId('med'), mine.today), 'Put a medicine on the list', 'On your list');
    return null;
  };
  return (
    <div className="flex flex-col gap-3">
      <p aria-live="polite" className={WIDGET_LEAD}>{listSentence(mine)}</p>
      {mine.unsaved ? <p role="status" className={cn('m-0', WIDGET_LABEL_SIZE, STATUS_INK.error)}>Not saved. This browser&rsquo;s storage is full or blocked.</p> : null}
      {list.length ? (
        <ul className="m-0 list-none divide-y divide-[var(--ds-hairline-soft)] border-y border-[var(--ds-hairline-soft)] p-0">
          {list.map((m) => (
            <Medicine key={m.id} m={m} mine={mine} on={picked.includes(m)} canPick={picked.length < MOST_COMPARED} onPick={(v) => pick(m.id, v)} onRead={look.can && !look.busy ? () => look.ask([questionOf(m)]) : undefined} />
          ))}
        </ul>
      ) : null}
      {list.length ? (
        <div className="flex flex-wrap items-center gap-2">
          {look.can ? (
            <Button loading={look.busy} disabled={!picked.length} onClick={() => look.ask(picked.map(questionOf))}>
              {picked.length > 1 ? `Compare ${picked.length} labels` : 'Read its label'}
            </Button>
          ) : null}
          <Button variant="outline" onClick={() => void copy()}>Copy for a pharmacist</Button>
          {list.length > MOST_COMPARED ? <span className={WIDGET_CAPTION}>Up to five at once</span> : null}
        </div>
      ) : null}
      {list.length >= MOST_LISTED ? <p className={cn('m-0', WIDGET_BODY)}>{`Your list is full at ${MOST_LISTED}. Take one off to add another.`}</p> : <NameForm label="Add a medicine you take" action="Add" kinds onSave={add} />}
      <GlanceMeta items={['Kept on this device only', 'A name goes to the FDA when you ask for its label']} />
    </div>
  );
};
