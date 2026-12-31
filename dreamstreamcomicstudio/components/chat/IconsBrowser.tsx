import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { announce, Button, Chip, EmptyState, FILTER_CHIP, FILTER_CHIP_ON, FilterChips, IconButton, SearchField, Segmented } from '../ds';
import {
  categoryOf,
  Icon,
  ICON_CATEGORIES,
  ICON_NAMES,
  ICON_SETS,
  iconFor,
  ICONS,
  iconSvg,
  PinIcon,
  searchIcons,
  wordsFor,
  type IconCategory,
  type IconName
} from '../icons';
import { CHIP_VARIANT, FOCUS_RING, FOCUS_RING_FLUSH, HEADING, MUTED, OVERLINE, RADIUS_CONTROL, TRANSITION, WRAP_TEXT } from './studioDesign';

// The icon browser, a section of the admin gallery: every icon the app has, found by what it means, seen at the sizes it
// is drawn at, copied as a name, as code or as SVG, and where it is used. The set itself is components/icons.

const SIZES = ['16', '20', '24', '48'] as const;
type Size = (typeof SIZES)[number];
type Usage = { counted: string; files: string[]; direct: Record<string, number[]>; older: Record<string, number[]>; byMeaning: number[] };

const CATEGORY_OPTIONS = [
  { value: 'all' as const, label: 'All', count: ICON_NAMES.length },
  ...ICON_CATEGORIES.map((category) => ({ value: category, label: category, count: Object.keys(ICON_SETS[category]).length }))
];

/** What was asked for first, when the app itself would pick it, then everything else that matches. */
const find = (query: string, category: IconCategory | null): IconName[] => {
  const found = searchIcons(query, category);
  const pick = query.trim() ? iconFor(query) : null;
  return pick && !found.includes(pick) && (!category || categoryOf(pick) === category) ? [pick, ...found] : found;
};

const code = (name: IconName, size: Size, tone: boolean, off: boolean): string =>
  `<Icon name="${name}" size={${size}}${tone ? ' tone' : ''}${off ? ' off' : ''} />`;

const Toggle: React.FC<{ on: boolean; onChange: (on: boolean) => void; children: React.ReactNode }> = ({ on, onChange, children }) => (
  <button type="button" aria-pressed={on} onClick={() => onChange(!on)} className={cn(FILTER_CHIP, TRANSITION, on ? FILTER_CHIP_ON : CHIP_VARIANT.outline, FOCUS_RING)}>
    {children}
  </button>
);

const CopyButton: React.FC<{ label: string; text: string; said: string }> = ({ label, text, said }) => {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const timer = window.setTimeout(() => setState('idle'), 1600);
    return () => window.clearTimeout(timer);
  }, [state]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('done');
      announce(`${said} copied`);
    } catch {
      setState('failed');
      announce('Could not copy');
    }
  };
  return (
    <Button size="sm" variant="outline" className="gap-1.5 px-2.5" onClick={copy}>
      <Icon name={state === 'done' ? 'check' : state === 'failed' ? 'warning' : 'copy'} size={16} />
      {state === 'done' ? 'Copied' : state === 'failed' ? 'Could not copy' : label}
    </Button>
  );
};

const FileList: React.FC<{ title: string; files: string[] }> = ({ title, files }) => {
  const [all, setAll] = useState(false);
  if (!files.length) return null;
  const shown = all ? files : files.slice(0, 5);
  return (
    <div className="flex flex-col gap-1">
      <p className="text-[13px] leading-5 text-[var(--ds-ink)]">{title}</p>
      <ul className="flex flex-col gap-0.5">
        {shown.map((file) => (
          <li key={file} className={cn('font-mono text-[11px] leading-4', MUTED, WRAP_TEXT)}>
            {file}
          </li>
        ))}
      </ul>
      {files.length > shown.length ? (
        <Button size="sm" variant="link" className="self-start px-0" onClick={() => setAll(true)}>
          Show all {files.length}
        </Button>
      ) : null}
    </div>
  );
};

const inFiles = (count: number) => (count === 1 ? '1 file' : `${count} files`);

const UsedIn: React.FC<{ name: IconName }> = ({ name }) => {
  const [usage, setUsage] = useState<Usage | 'failed' | null>(null);
  useEffect(() => {
    let live = true;
    import('../icons/usage.json').then(
      (module) => live && setUsage(module.default as unknown as Usage),
      () => live && setUsage('failed')
    );
    return () => {
      live = false;
    };
  }, []);
  if (!usage) return <p className={cn('text-[13px]', MUTED)}>Looking</p>;
  if (usage === 'failed') return <p className={cn('text-[13px]', MUTED)}>The list did not load. Reload the page to try again.</p>;
  const paths = (list?: number[]) => (list ?? []).map((index) => usage.files[index]);
  const direct = paths(usage.direct[name]);
  const older = paths(usage.older[name]);
  return (
    <div key={name} className="flex flex-col gap-3">
      {direct.length ? null : <p className={cn('text-[13px] leading-5', MUTED)}>No file asks for it by name yet.</p>}
      <FileList title={`By name in ${inFiles(direct.length)}`} files={direct} />
      <FileList title={`An older icon does this job in ${inFiles(older.length)}`} files={older} />
      <FileList title={`${inFiles(usage.byMeaning.length)} ${usage.byMeaning.length === 1 ? 'picks' : 'pick'} an icon by meaning, and may show this one`} files={paths(usage.byMeaning)} />
      <p className={cn('text-[11px] leading-4', MUTED)}>Counted on {usage.counted}.</p>
    </div>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="flex flex-col gap-2">
    <h3 className={OVERLINE}>{title}</h3>
    {children}
  </section>
);

const Detail: React.FC<{ name: IconName; size: Size; tone: boolean; off: boolean; moving: boolean; onSearch: (word: string) => void; onClose: () => void }> = ({
  name,
  size,
  tone,
  off,
  moving,
  onSearch,
  onClose
}) => {
  const canMove = !!ICONS[name].move && !off;
  const words = wordsFor(name);
  return (
    <div className="flex flex-col gap-5 p-4">
      <div className="flex items-start gap-3">
        <Icon name={name} size={64} tone={tone} off={off} motion={moving ? 'working' : 'hover'} className="text-[var(--ds-ink)]" />
        <div className="min-w-0 flex-1 pt-1">
          <h2 className={cn('text-lg leading-6', HEADING, WRAP_TEXT)}>{name}</h2>
          <p className={cn('text-[13px] leading-5', MUTED)}>
            {categoryOf(name)}
            {canMove ? ', can move' : ''}
          </p>
        </div>
        <IconButton label="Close" onClick={onClose}>
          <Icon name="close" size={16} />
        </IconButton>
      </div>

      <div className="flex flex-wrap items-end gap-x-5 gap-y-3 text-[var(--ds-ink)]">
        {SIZES.map((each) => (
          <span key={each} className="flex flex-col items-center gap-1.5">
            <Icon name={name} size={Number(each)} tone={tone} off={off} />
            <span className={cn('text-[11px] tabular-nums leading-4', MUTED)}>{each}</span>
          </span>
        ))}
        <span className="flex flex-col items-center gap-1.5">
          <PinIcon name={name} size={48} />
          <span className={cn('text-[11px] leading-4', MUTED)}>Pin</span>
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <CopyButton label="Copy name" said="Name" text={name} />
        <CopyButton label="Copy SVG" said="SVG" text={iconSvg(name, { size: Number(size), tone, off })} />
        <CopyButton label="Copy code" said="Code" text={code(name, size, tone, off)} />
      </div>

      {words.length ? (
        <Section title="Also found by">
          <div className="flex flex-wrap gap-1.5">
            {words.map((word) => (
              <button key={word} type="button" onClick={() => onSearch(word)} className={cn('max-w-full rounded-[var(--ds-radius-chip)]', FOCUS_RING)}>
                <Chip className={cn(TRANSITION, 'hover:bg-[var(--ds-hover)]')}>{word}</Chip>
              </button>
            ))}
          </div>
        </Section>
      ) : null}

      <Section title="Where it is used">
        <UsedIn key={name} name={name} />
      </Section>
    </div>
  );
};

/** The arrow keys walk the icons, so the whole grid is one stop for the Tab key. Up and down go to the nearest in the next row. */
const nextIcon = (grid: HTMLElement, from: HTMLElement, key: string): HTMLElement | undefined => {
  const all = [...grid.querySelectorAll<HTMLElement>('button[data-name]')];
  const at = all.indexOf(from);
  if (key === 'Home') return all[0];
  if (key === 'End') return all[all.length - 1];
  if (key === 'ArrowRight') return all[at + 1];
  if (key === 'ArrowLeft') return all[at - 1];
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return undefined;
  const down = key === 'ArrowDown';
  const here = from.getBoundingClientRect();
  const rest = down ? all.slice(at + 1) : all.slice(0, at).reverse();
  const row = rest.find((button) => Math.abs(button.getBoundingClientRect().top - here.top) > 2)?.getBoundingClientRect().top;
  return rest
    .filter((button) => row !== undefined && Math.abs(button.getBoundingClientRect().top - row) <= 2)
    .sort((a, b) => Math.abs(a.getBoundingClientRect().left - here.left) - Math.abs(b.getBoundingClientRect().left - here.left))[0];
};

export const IconsBrowser: React.FC = () => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<IconCategory | 'all'>('all');
  const [size, setSize] = useState<Size>('24');
  const [tone, setTone] = useState(false);
  const [off, setOff] = useState(false);
  const [moving, setMoving] = useState(false);
  const [selected, setSelected] = useState<IconName | null>(null);
  const [stop, setStop] = useState<IconName | null>(null);
  const grid = useRef<HTMLDivElement>(null);

  const asked = useDeferredValue(query);
  const found = useMemo(() => find(asked, category === 'all' ? null : category), [asked, category]);
  const pick = useMemo(() => (asked.trim() ? iconFor(asked) : null), [asked]);
  const groups = useMemo(
    () =>
      asked.trim()
        ? [{ title: null, names: found }]
        : ICON_CATEGORIES.map((title) => ({ title, names: found.filter((name) => categoryOf(name) === title) })).filter((group) => group.names.length),
    [asked, found]
  );
  const tabStop = stop && found.includes(stop) ? stop : found[0];

  // On a phone the details open under the grid: keep the icon they are about in view.
  useEffect(() => {
    if (selected) grid.current?.querySelector(`button[data-name="${selected}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);

  const search = (word: string) => {
    setCategory('all');
    setQuery(word);
  };
  const close = () => {
    const name = selected;
    setSelected(null);
    grid.current?.querySelector<HTMLElement>(`button[data-name="${name}"]`)?.focus();
  };

  const cell = (name: IconName) => (
    <button
      key={name}
      type="button"
      data-name={name}
      aria-pressed={selected === name}
      tabIndex={name === tabStop ? 0 : -1}
      onFocus={() => setStop(name)}
      onClick={() => setSelected(name)}
      className={cn(
        'flex min-w-0 flex-col items-center gap-2 border border-transparent px-1.5 pb-2 pt-3 text-[var(--ds-ink)] hover:bg-[var(--ds-hover)]',
        RADIUS_CONTROL,
        TRANSITION,
        FOCUS_RING_FLUSH,
        selected === name && 'border-[var(--ds-control-border)] bg-[var(--ds-hover)]'
      )}
    >
      <Icon name={name} size={Number(size)} tone={tone} off={off} motion={moving ? 'working' : 'hover'} />
      <span className={cn('w-full truncate text-center text-[11px] leading-4', selected === name ? 'text-[var(--ds-ink)]' : MUTED)}>{name}</span>
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex flex-col gap-2.5 border-b border-[var(--ds-hairline)] px-3 py-3 sm:px-4">
          <div className="flex flex-wrap items-center gap-2">
            <SearchField
              value={query}
              onChange={setQuery}
              label="Search icons by meaning"
              placeholder="Search by meaning: storm, sushi, xlsx"
              resultText={`${found.length} icons`}
              shortcut
              className="w-full sm:w-80"
            />
            <Segmented<Size> value={size} onChange={setSize} label="Size in pixels" size="sm" options={SIZES.map((each) => ({ value: each, label: each }))} />
            <div className="flex flex-wrap gap-1.5">
              <Toggle on={tone} onChange={setTone}>Two tone</Toggle>
              <Toggle on={off} onChange={setOff}>Crossed out</Toggle>
              <Toggle on={moving} onChange={setMoving}>Moving</Toggle>
            </div>
          </div>
          <FilterChips<IconCategory | 'all'> scroll value={category} onChange={setCategory} options={CATEGORY_OPTIONS} label="Icon categories" countNoun="icons" />
          {asked.trim() && found.length ? (
            <p className={cn('text-[13px] leading-5', MUTED, WRAP_TEXT)}>
              {found.length === 1 ? '1 icon' : `${found.length} icons`}.{' '}
              {pick ? (
                <>
                  A widget that asks for “{asked.trim()}” gets{' '}
                  <button type="button" onClick={() => setSelected(pick)} className={cn('font-medium text-[var(--ds-ink)] underline underline-offset-2', FOCUS_RING)}>
                    {pick}
                  </button>
                  .
                </>
              ) : (
                'No one icon means this, so a widget shows its own.'
              )}
            </p>
          ) : null}
        </div>

        <div
          ref={grid}
          className="min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-4"
          onKeyDown={(event) => {
            const from = (event.target as HTMLElement).closest<HTMLElement>('button[data-name]');
            const next = from && grid.current ? nextIcon(grid.current, from, event.key) : undefined;
            if (!next) return;
            event.preventDefault();
            next.focus();
          }}
        >
          {found.length === 0 ? (
            <EmptyState
              variant="bare"
              title="No icon for that yet"
              description="Try another word for the same thing. To draw a new one, see docs/design/icons.md."
              action={{ label: 'Show every icon', onClick: () => search('') }}
            />
          ) : (
            <div className="flex flex-col gap-6">
              {groups.map(({ title, names }) => (
                <section key={title ?? 'found'} aria-label={title ?? 'Icons found'}>
                  {title ? <h2 className={cn(OVERLINE, 'mb-2')}>{title}</h2> : null}
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(5.75rem,1fr))] gap-1">{names.map(cell)}</div>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>

      {selected ? (
        <aside
          aria-label={`${selected} icon`}
          className="h-[55%] shrink-0 overflow-y-auto border-t border-[var(--ds-hairline)] bg-[var(--ds-surface)] lg:h-auto lg:w-96 lg:border-l lg:border-t-0"
        >
          <Detail name={selected} size={size} tone={tone} off={off} moving={moving} onSearch={search} onClose={close} />
        </aside>
      ) : null}
    </div>
  );
};

export default IconsBrowser;
