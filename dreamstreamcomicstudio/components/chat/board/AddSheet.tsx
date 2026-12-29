// Add to the board: say what you want, take a suggestion, bring your own data, or browse everything.
import React, { useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, ClipboardPaste, Plus, Search } from 'lucide-react';
import type { NewTile, TileSize } from '../../../shared/board/types';
import type { SmartPick } from '../../../services/smartPicks';
import { quickPickSuggestions, resolveWidgetIntent, type WidgetSuggestion } from '../../../services/widgetIntent';
import { cn } from '../../../lib/utils';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, IconButton, Segmented } from '../../ds';
import { BottomSheet } from '../../ds/sheet';
import { CLIP_TEXT, FIELD_EMBEDDED, FIELD_GROUP, FOCUS_RING, HEADING, MUTED, OVERLINE, RADIUS_CONTROL, TWO_LINE_TEXT, WRAP_TEXT } from '../studioDesign';
import { DictationButton } from '../DictationButton';
import { WIDGET_CATEGORIES, buildTileFromFields, searchWidgets, type WidgetDef } from '../widgetCatalog';
import { TileFields, defaultsOf, type FieldValues } from './TileForm';
import { defaultSizeOf, densityFor } from './tileSizes';
import { tileIcon } from './tileWords';

export interface AddPanelProps {
  /** Put the cursor in the box straight away. */
  focus: boolean;
  picks: readonly SmartPick[];
  initialText?: string;
  onAdd: (tile: NewTile) => void;
  onImport: () => void;
}

export interface AddSheetProps extends Omit<AddPanelProps, 'focus'> {
  /** Phones get a bottom sheet. */
  phone: boolean;
  onClose: () => void;
}

const ROW = cn('flex w-full min-w-0 items-center gap-3 border border-[var(--ds-hairline)] bg-[var(--ds-surface)] px-3 py-2.5 text-left transition-colors duration-[var(--ds-motion-fast)] hover:bg-[var(--ds-hover)]', RADIUS_CONTROL, FOCUS_RING);

const Choice: React.FC<{ tool: string; title: string; text?: string; onClick: () => void; more?: boolean }> = ({ tool, title, text, onClick, more }) => {
  const Icon = tileIcon(tool);
  return (
    <button type="button" onClick={onClick} className={ROW}>
      <Icon className={cn('size-4 shrink-0', MUTED)} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className={cn('block text-[13px] font-medium leading-5 text-[var(--ds-ink)]', CLIP_TEXT)}>{title}</span>
        {text && <span className={cn('block text-xs leading-4', TWO_LINE_TEXT, MUTED)}>{text}</span>}
      </span>
      {more ? <ChevronRight className={cn('size-4 shrink-0', MUTED)} aria-hidden="true" /> : <Plus className={cn('size-4 shrink-0', MUTED)} aria-hidden="true" />}
    </button>
  );
};

const Group: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section>
    <h3 className={cn('m-0 mb-2', OVERLINE)}>{title}</h3>
    <div className="grid gap-2 sm:grid-cols-2">{children}</div>
  </section>
);

const Configure: React.FC<{ def: WidgetDef; start: FieldValues; onAdd: (tile: NewTile) => void }> = ({ def, start, onAdd }) => {
  const [values, setValues] = useState<FieldValues>({ ...defaultsOf(def), ...start });
  const [picked, setSize] = useState<TileSize | null>(null);
  // Until someone picks a size it follows what is chosen: a countdown is small, a whole trip is not.
  const sizeFor = (args: Record<string, unknown>) => picked ?? defaultSizeOf({ tool: def.tool, args });
  const size = sizeFor(values);
  const draft = buildTileFromFields(def, values, densityFor(size));
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (draft) onAdd({ ...draft, size, density: densityFor(size) });
      }}
    >
      <p className={cn('m-0 text-[13px] leading-5', MUTED, WRAP_TEXT)}>{def.note ?? def.blurb}</p>
      {def.presets && def.presets.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {def.presets.map((preset) => (
            <Choice key={preset.label} tool={def.tool} title={preset.label} onClick={() => onAdd({ tool: def.tool, args: preset.args, label: preset.tileLabel ?? preset.label, size: sizeFor(preset.args), density: densityFor(sizeFor(preset.args)) })} />
          ))}
        </div>
      )}
      {def.fields.length > 0 && <TileFields def={def} values={values} onChange={setValues} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<TileSize>
          label="Size"
          value={size}
          onChange={setSize}
          options={[
            { value: 's', label: 'S' },
            { value: 'm', label: 'M' },
            { value: 'l', label: 'L' },
            { value: 'xl', label: 'XL' }
          ]}
        />
        <Button type="submit" disabled={!draft}>
          Add to board
        </Button>
      </div>
    </form>
  );
};

/** Search, suggestions, the person's own data and the whole list. In a sheet, or in place on an empty board. */
export const AddPanel: React.FC<AddPanelProps> = ({ focus, picks, initialText = '', onAdd, onImport }) => {
  const [text, setText] = useState(initialText);
  const [chosen, setChosen] = useState<{ def: WidgetDef; values: FieldValues } | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const spokenAfter = useRef('');
  const asked = text.trim();
  const answers = useMemo<WidgetSuggestion[]>(() => (asked ? resolveWidgetIntent(asked) : quickPickSuggestions()), [asked]);
  const all = useMemo(() => searchWidgets(browsing ? asked : ''), [asked, browsing]);

  const take = (s: WidgetSuggestion) => {
    if (s.ready) onAdd({ tool: s.def.tool, args: s.args, label: s.label, density: s.density, ...(s.view ? { view: s.view } : {}) });
    else setChosen({ def: s.def, values: s.values ?? {} });
  };
  const speak = (words: string) => setText(spokenAfter.current ? `${spokenAfter.current} ${words}`.trim() : words);
  if (chosen)
    return (
      <div className="flex flex-col gap-4">
        <div className="flex min-w-0 items-center gap-2">
          <IconButton size="sm" label="Back" onClick={() => setChosen(null)}>
            <ArrowLeft />
          </IconButton>
          <h3 className={cn('m-0 text-[15px] leading-6', CLIP_TEXT, HEADING)}>{chosen.def.label}</h3>
        </div>
        <Configure key={chosen.def.tool} def={chosen.def} start={chosen.values} onAdd={onAdd} />
      </div>
    );
  return (
    <div className="flex flex-col gap-5">
      <div className={cn(FIELD_GROUP, 'h-11 pl-3 pr-1 coarse:h-14')}>
        <Search className={cn('size-4 shrink-0', MUTED)} aria-hidden="true" />
        <input
          autoFocus={focus}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !asked || !answers[0]) return;
            event.preventDefault();
            take(answers[0]);
          }}
          aria-label="What to add"
          placeholder="Rivian stock, weather in Tokyo, AI news"
          className={cn(FIELD_EMBEDDED, 'h-full text-base text-[var(--ds-ink)] placeholder:text-[var(--ds-muted)] sm:text-sm')}
        />
        <DictationButton onStart={() => { spokenAfter.current = text; }} onPartial={speak} onFinal={speak} />
      </div>
      {!asked && picks.length > 0 && (
        <Group title="For this board">
          {picks.slice(0, 4).map((pick) => (
            <Choice key={pick.label} tool={pick.tile.tool} title={pick.label} text={pick.reason.charAt(0).toUpperCase() + pick.reason.slice(1)} onClick={() => onAdd({ ...pick.tile, why: pick.reason })} />
          ))}
        </Group>
      )}
      {asked && answers.length === 0 ? (
        <p className={cn('m-0 text-[13px] leading-5', MUTED, WRAP_TEXT)}>Nothing matches “{asked}”. Try a company, a city or a topic.</p>
      ) : (
        <Group title={asked ? 'Matches' : 'Popular'}>
          {answers.map((s) => (
            <Choice key={s.key} tool={s.def.tool} title={s.title} text={s.subtitle} more={!s.ready} onClick={() => take(s)} />
          ))}
        </Group>
      )}
      <Group title="Your own">
        <button type="button" onClick={onImport} className={cn(ROW, 'border-dashed sm:col-span-2')}>
          <ClipboardPaste className={cn('size-4 shrink-0', MUTED)} aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-medium leading-5 text-[var(--ds-ink)]">Paste or drop a file</span>
            <span className={cn('block text-xs leading-4', MUTED)}>Spending, a trip, holdings, a recipe, a course</span>
          </span>
          <ChevronRight className={cn('size-4 shrink-0', MUTED)} aria-hidden="true" />
        </button>
      </Group>
      {browsing ? (
        WIDGET_CATEGORIES.map((category) => {
          const defs = all.filter((d) => d.category === category);
          return defs.length ? (
            <Group key={category} title={category}>
              {defs.map((def) => (
                <Choice key={def.tool} tool={def.tool} title={def.label} text={def.blurb} more onClick={() => setChosen({ def, values: {} })} />
              ))}
            </Group>
          ) : null;
        })
      ) : (
        <Button variant="outline" onClick={() => setBrowsing(true)} className="self-center">
          Show everything
        </Button>
      )}
    </div>
  );
};

export const AddSheet: React.FC<AddSheetProps> = ({ phone, onClose, ...panel }) => {
  const title = 'Add to this board';
  if (phone)
    return (
      <BottomSheet open onClose={onClose} label={title} title={title} detents={['full']}>
        <div className="px-4 pb-6">
          <AddPanel focus={false} {...panel} />
        </div>
      </BottomSheet>
    );
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="lg" aria-describedby={undefined} className="max-h-[min(44rem,calc(100dvh-4rem))] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <AddPanel focus {...panel} />
      </DialogContent>
    </Dialog>
  );
};
