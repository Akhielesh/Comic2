// The table card (docs/design/widgets.md): in a glance the rows that tell the story of its main column, in full a table that
// sorts, filters, adds up what can be added, holds its first column when it is narrow and can be taken away.
import React, { useDeferredValue, useMemo } from 'react';
import type { DataTableArtifact } from '../../../apiTypes';
import { cn } from '../../../lib/utils';
import { announce } from '../../ds/announce';
import { Button } from '../../ds/Button';
import { SearchField } from '../../ds/SearchField';
import { Select } from '../../ds/Select';
import { Icon } from '../../icons';
import { MUTED, WIDGET_BODY, WIDGET_CAPTION, WIDGET_LABEL, WIDGET_LEAD, WIDGET_MEASURE, WRAP_TEXT } from '../studioDesign';
import { Surface, SurfaceBody, SurfaceTitle, useCompact, useWidgetView } from './kit';
import { WidgetViewProvider } from './kit/viewState';
import { useCardFrame } from './kit/flow';
import { BarRows } from './data/BarRows';
import { midSentence } from './data/figures';
import { OriginLine } from './data/Origin';
import { fileStem } from './data/saveData';
import { TableView } from './data/TableView';
import { TakeAway } from './data/TakeAway';
import { choicesOf, gridOf, nameOfLine, narrow, readTable, sortLines, tellTable, type Line, type Sort, type TableModel } from './data/tableModel';

const GLANCE = 4;
/** So many rows show whole; a longer table shows FIRST and says how many there are. */
const WHOLE = 12;
const FIRST = 10;

/** What the other cells of a row of words say, in the order of their columns. */
const restOf = (table: TableModel, line: Line): string =>
  table.cols.filter((c) => c.index !== table.name && c.kind !== 'spark' && !line.cells[c.index].missing).slice(0, 3).map((c) => line.cells[c.index].text).join(', ');

/** The rows that carry the sentence: the ends of the main column, in its order. */
const tellingLines = (table: TableModel): Line[] => {
  const rows = table.lines.filter((l) => !l.total);
  if (table.tells === null) return rows.slice(0, GLANCE);
  const sorted = sortLines(table, rows, { column: table.tells, dir: 'desc' }).filter((l) => l.cells[table.tells!].num !== null);
  if (sorted.length <= GLANCE + 1) return sorted;
  // For what moved, both ends matter; for a size, the largest.
  return table.cols[table.tells].reads.kind === 'change' ? [...sorted.slice(0, 2), ...sorted.slice(-2)] : sorted.slice(0, GLANCE);
};

const Glance: React.FC<{ data: DataTableArtifact; table: TableModel }> = ({ data, table }) => {
  const rows = table.lines.filter((l) => !l.total);
  const shown = tellingLines(table);
  const say = tellTable(table, table.lines);
  const col = table.tells === null ? null : table.cols[table.tells];
  const more = rows.length - shown.length;
  const count = rows.length.toLocaleString();
  const which = !more ? '' : col?.reads.kind === 'change' ? `The ends of ${count} rows` : col ? `The ${shown.length} highest of ${count} rows` : `The first ${shown.length} of ${count} rows`;
  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        {data.title ? <SurfaceTitle>{data.title}</SurfaceTitle> : null}
        {say ? <p className={cn(data.title ? cn('m-0', WIDGET_BODY) : WIDGET_LEAD, WIDGET_MEASURE)}>{say}</p> : data.subtitle ? <p className={cn('m-0', WIDGET_LABEL)}>{data.subtitle}</p> : null}
        {col ? (
          <BarRows
            className="mt-2.5"
            label={col.label}
            low={col.reads.low}
            high={col.reads.high}
            rows={shown.map((l) => ({ id: l.id, name: nameOfLine(table, l), value: l.cells[col.index].num, text: l.cells[col.index].text, tone: col.reads.kind === 'change' ? 'moved' : undefined, color: col.reads.kind === 'change' || col.kind === 'currency' ? undefined : 'var(--ds-hue-1)' }))}
          />
        ) : (
          <ul className="m-0 mt-2 list-none p-0">
            {shown.map((l) => (
              <li key={l.id} className={cn('border-0 border-t border-solid border-[var(--ds-hairline-soft)] py-1.5 first:border-t-0', WIDGET_BODY)}>
                <span className="font-semibold">{nameOfLine(table, l)}</span>
                {restOf(table, l) ? <span className={MUTED}>{`  ${restOf(table, l)}`}</span> : null}
              </li>
            ))}
          </ul>
        )}
        <OriginLine className="mt-2" origin={data.source} caption={data.caption} notes={[which && (col ? `${which}, by ${midSentence(col.label)}` : which)]} />
      </SurfaceBody>
    </Surface>
  );
};

/** `bare`: only the table and its tools, for a card that already says what it is and where it is from. */
const Full: React.FC<{ data: DataTableArtifact; table: TableModel; bare?: boolean }> = ({ data, table, bare }) => {
  const frame = useCardFrame();
  const [asked, setSort] = useWidgetView<Sort | null>('sort', data.sort && table.cols[data.sort.column] ? data.sort : null);
  const sort = asked && table.cols[asked.column] ? asked : null;
  const [query, setQuery] = useWidgetView('query', '');
  const [picked, setPicked] = useWidgetView<Readonly<Record<number, string>>>('picked', {});
  const [all, setAll] = useWidgetView('all', false);
  const wanted = useDeferredValue(query);

  const choices = useMemo(() => choicesOf(table), [table]);
  const kept = useMemo(() => narrow(table.lines, wanted, picked), [table, wanted, picked]);
  const ordered = useMemo(() => sortLines(table, kept, sort), [table, kept, sort]);
  const rows = table.lines.filter((l) => !l.total).length;
  const matched = kept.filter((l) => !l.total).length;
  const narrowed = wanted.trim() !== '' || Object.values(picked).some(Boolean);
  const whole = all || ordered.length <= WHOLE || Boolean(frame.close);
  const lines = whole ? ordered : ordered.slice(0, FIRST);

  // The bars and the sentence follow the column that is being read.
  const reading = sort && ['measure', 'change'].includes(table.cols[sort.column].reads.kind) && table.cols[sort.column].reads.bars ? sort.column : table.tells;
  const say = tellTable(table, kept, reading);

  const onSort = (column: number) => {
    const numbers = table.cols[column].end;
    const first = numbers ? 'desc' : 'asc';
    const next: Sort | null = sort?.column !== column ? { column, dir: first } : sort.dir === first ? { column, dir: first === 'desc' ? 'asc' : 'desc' } : data.sort ? { column, dir: first } : null;
    setSort(next);
    const words = numbers ? (next?.dir === 'desc' ? 'highest first' : 'lowest first') : next?.dir === 'desc' ? 'Z to A' : 'A to Z';
    announce(next ? `Sorted by ${table.cols[column].label}, ${words}` : 'Back in the first order');
  };
  const reset = () => {
    setQuery('');
    setPicked({});
  };

  return (
    <Surface tone="plain">
      <SurfaceBody className="pt-[var(--widget-pad)]">
        {bare ? null : <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {data.title ? <SurfaceTitle>{data.title}</SurfaceTitle> : null}
            {data.subtitle ? <p className={cn('m-0', WIDGET_LABEL)}>{data.subtitle}</p> : null}
          </div>
          <TakeAway grid={() => gridOf(table, ordered)} stem={fileStem(data.title, 'table')} />
        </div>}
        {say ? <p className={cn('mt-1', WIDGET_LEAD, WIDGET_MEASURE)}>{say}</p> : null}
        {rows > 7 ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <SearchField className="min-w-0 flex-[1_1_12rem] max-w-xs" value={query} onChange={setQuery} label={`Search ${rows.toLocaleString()} rows`} placeholder={`Search ${rows.toLocaleString()} rows`} resultText={narrowed ? `${matched} of ${rows} rows` : undefined} />
            {choices.map((c) => (
              <Select
                key={c.column}
                size="default"
                wrapperClassName="w-auto min-w-36 max-w-56"
                aria-label={`Show only one ${midSentence(c.label)}`}
                value={picked[c.column] ?? ''}
                onChange={(e) => setPicked({ ...picked, [c.column]: e.target.value })}
                options={[{ value: '', label: `Any ${midSentence(c.label)}` }, ...c.values.map((v) => ({ value: v.value, label: `${v.value} (${v.count})` }))]}
              />
            ))}
            {narrowed ? <span className={WIDGET_CAPTION}>{`${matched.toLocaleString()} of ${rows.toLocaleString()}`}</span> : null}
          </div>
        ) : null}
        <div className="mt-3">
          {lines.length ? (
            <TableView table={table} lines={lines} counted={kept} sort={sort} onSort={onSort} bars={reading} label={data.title ?? 'Table'} />
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-4">
              <p className={cn('m-0', WIDGET_BODY, WRAP_TEXT)}>{rows ? 'No row fits that search.' : 'This table came without any rows.'}</p>
              {rows ? <Button size="sm" variant="outline" onClick={reset}>Show all rows</Button> : null}
            </div>
          )}
        </div>
        {!whole ? (
          <Button size="sm" variant="ghost" className="-ms-3 mt-1" onClick={() => setAll(true)}>
            Show all {matched.toLocaleString()} rows
            <Icon name="chevron-down" size={16} />
          </Button>
        ) : null}
        {bare ? null : <OriginLine className="mt-2" origin={data.source} caption={data.caption} notes={[`${rows.toLocaleString()} ${rows === 1 ? 'row' : 'rows'}`]} />}
      </SurfaceBody>
    </Surface>
  );
};

/** The table alone, inside another card. */
export const TableOnly: React.FC<{ data: DataTableArtifact }> = ({ data }) => {
  const table = useMemo(() => readTable(data), [data]);
  return table.cols.length ? <WidgetViewProvider><Full data={data} table={table} bare /></WidgetViewProvider> : null;
};

export const DataTableCard: React.FC<{ data: DataTableArtifact }> = ({ data }) => {
  const compact = useCompact();
  const table = useMemo(() => readTable(data), [data]);
  if (!table.cols.length) return null;
  return compact && table.lines.length ? <Glance data={data} table={table} /> : <Full data={data} table={table} />;
};

