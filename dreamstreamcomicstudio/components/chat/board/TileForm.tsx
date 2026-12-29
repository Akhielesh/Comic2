// The questions a tile asks, shared by adding and editing. A tool the catalog does not know gets its plain settings.
import React, { useState } from 'react';
import type { BoardOp, BoardTile } from '../../../shared/board/types';
import { PERSONAL_TILE_KINDS } from '../../../shared/board/tileKinds';
import { defaultDataset, useDatasets } from '../../../services/board/datasets';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Field, Input, Select, Textarea } from '../../ds';
import { WIDGET_BY_TOOL, buildTileFromFields, type WidgetDef } from '../widgetCatalog';
import { personalTool, personalView } from './data/personalTiles';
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
  onSave: (change: Omit<Extract<BoardOp, { op: 'update' }>, 'op' | 'tileId'>) => void;
  onClose: () => void;
}

/** One of the person's own tiles: what it shows, from which of their trips or ledgers, and its name. */
const OwnTileDialog: React.FC<TileEditDialogProps> = ({ tile, onSave, onClose }) => {
  const own = personalTool(tile.tool)!;
  const sets = useDatasets(own.kind ?? 'pad');
  const [view, setView] = useState(personalView(tile));
  const [data, setData] = useState(() => tile.datasetId ?? (own.kind ? defaultDataset(own.kind)?.id : undefined) ?? '');
  const views = PERSONAL_TILE_KINDS[tile.tool].views;
  const typed = tile.label && tile.label !== views[personalView(tile)].label ? tile.label : '';
  const [label, setLabel] = useState(typed);
  const save = (event: React.FormEvent) => {
    event.preventDefault();
    const moved = data && data !== (tile.datasetId ?? (own.kind ? defaultDataset(own.kind)?.id : undefined));
    onSave({ view, label: label.trim() || views[view].label, ...(moved ? { datasetId: data } : {}) });
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={save} className="flex min-h-0 flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Edit {tileName(tile)}</DialogTitle>
            <DialogDescription>{views[view].blurb}</DialogDescription>
          </DialogHeader>
          {own.views.length > 1 && (
            <Field label="Show">
              <Select value={view} options={own.views.map((v) => ({ value: v.view, label: v.label }))} onChange={(event) => setView(event.target.value)} />
            </Field>
          )}
          {own.kind && sets.length > 1 && (
            <Field label="From" description="Every tile that shows the same one stays in step.">
              <Select value={data} options={sets.map((d) => ({ value: d.id, label: d.title }))} onChange={(event) => setData(event.target.value)} />
            </Field>
          )}
          <Field label="Name" description="Leave empty to name it after what it shows.">
            <Input value={label} maxLength={60} placeholder={views[view].label} onChange={(event) => setLabel(event.target.value)} />
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export const TileEditDialog: React.FC<TileEditDialogProps> = (props) => (personalTool(props.tile.tool) ? <OwnTileDialog {...props} /> : <LiveTileDialog {...props} />);

const LiveTileDialog: React.FC<TileEditDialogProps> = ({ tile, onSave, onClose }) => {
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
      if (draft) onSave({ args: draft.args, label: label.trim() || draft.label || null });
      return;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('shape');
      onSave({ args: parsed as Record<string, unknown>, label: label.trim() || null });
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
