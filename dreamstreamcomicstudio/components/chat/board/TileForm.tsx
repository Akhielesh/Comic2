// The questions a tile asks, shared by adding and editing. A tool the catalog does not know gets its plain settings.
import React, { useState } from 'react';
import type { BoardTile } from '../../../shared/board/types';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, Select, Textarea } from '../../ds';
import { WIDGET_BY_TOOL, buildTileFromFields, type WidgetDef } from '../widgetCatalog';
import { kindName, tileName } from './tileWords';

export type FieldValues = Record<string, string>;

export const defaultsOf = (def: WidgetDef): FieldValues => Object.fromEntries(def.fields.filter((f) => f.default).map((f) => [f.key, f.default ?? '']));

const valuesOf = (def: WidgetDef, args: Record<string, unknown>): FieldValues =>
  Object.fromEntries(
    def.fields.map((f) => {
      const v = args[f.key];
      if (f.list && Array.isArray(v)) return [f.key, v.map((item) => (item && typeof item === 'object' && 'symbol' in item ? String(item.symbol) : String(item))).join(', ')];
      return [f.key, typeof v === 'string' || typeof v === 'number' ? String(v) : f.default ?? ''];
    })
  );

export const TileFields: React.FC<{ def: WidgetDef; values: FieldValues; onChange: (values: FieldValues) => void }> = ({ def, values, onChange }) => (
  <div className="grid gap-3 sm:grid-cols-2">
    {def.fields.map((f, i) => (
      <Field key={f.key} label={f.label} required={!f.optional} description={f.list ? 'Separate several with commas.' : undefined} className={def.fields.length === 1 ? 'sm:col-span-2' : undefined}>
        {f.select ? (
          <Select value={values[f.key] ?? f.default ?? ''} options={f.select} onChange={(event) => onChange({ ...values, [f.key]: event.target.value })} />
        ) : (
          <Input autoFocus={i === 0} value={values[f.key] ?? ''} placeholder={f.placeholder} onChange={(event) => onChange({ ...values, [f.key]: event.target.value })} />
        )}
      </Field>
    ))}
  </div>
);

export interface TileEditDialogProps {
  tile: BoardTile;
  onSave: (args: Record<string, unknown>, label: string | null) => void;
  onClose: () => void;
}

export const TileEditDialog: React.FC<TileEditDialogProps> = ({ tile, onSave, onClose }) => {
  const known = WIDGET_BY_TOOL[tile.tool];
  const def = known?.fields.length ? known : undefined;
  const [values, setValues] = useState<FieldValues>(() => (def ? valuesOf(def, tile.args) : {}));
  // A name the person typed stays; one that came from the settings follows them.
  const made = def ? buildTileFromFields(def, valuesOf(def, tile.args), tile.density)?.label : undefined;
  const [label, setLabel] = useState(tile.label && tile.label !== made ? tile.label : '');
  const [raw, setRaw] = useState(() => JSON.stringify(tile.args, null, 2));
  const [problem, setProblem] = useState<string | null>(null);
  const draft = def ? buildTileFromFields(def, values, tile.density) : null;

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (def) {
      if (draft) onSave(draft.args, label.trim() || draft.label || null);
      return;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('shape');
      onSave(parsed as Record<string, unknown>, label.trim() || null);
    } catch {
      setProblem('These settings have a typing mistake. Check the quotes and commas.');
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={save} className="flex min-h-0 flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Edit {tileName(tile)}</DialogTitle>
            <DialogDescription>{known?.blurb ?? kindName(tile.tool)}</DialogDescription>
          </DialogHeader>
          {def ? (
            <TileFields def={def} values={values} onChange={setValues} />
          ) : (
            Object.keys(tile.args).length > 0 && (
              <Field label="Settings" error={problem ?? undefined}>
                <Textarea rows={6} value={raw} onChange={(event) => setRaw(event.target.value)} className="font-mono text-xs" />
              </Field>
            )
          )}
          <Field label="Name" description="Leave empty to name it after what it shows.">
            <Input value={label} maxLength={60} placeholder={draft?.label || tileName(tile)} onChange={(event) => setLabel(event.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!!def && !draft}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
