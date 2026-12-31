// The one bar of the reader: what is open, where in it, and the few things reached for often. Everything else is in one
// menu, so the bar looks the same for every kind of file.
import React, { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import type { OpenFile, ReaderCapabilities, ReaderPosition, ReaderZoom } from '../../services/reader/types';
import type { ReaderLook } from '../chat/artifacts/news/readerLook';
import { CLIP_TEXT, DENSITY, FIELD, FOCUS_RING, INK, MUTED, RADIUS_CONTROL, WIDGET_CAPTION, WIDGET_LABEL } from '../chat/studioDesign';
import { Button } from '../ds/Button';
import { IconButton } from '../ds/IconButton';
import { Menu, MenuCheckboxItem, MenuContent, MenuItem, MenuSeparator, MenuShortcut, MenuTrigger } from '../ds/Menu';
import { Popover, PopoverContent, PopoverTrigger } from '../ds/Popover';
import { Icon, iconForFile } from '../icons';
import { LookPanel } from './LookPanel';
import { zoomWords } from './zoom';

const BAR = 'relative flex shrink-0 items-center gap-0.5 border-b border-[var(--ds-hairline)] bg-[var(--ds-canvas)] text-[var(--ds-ink)]';

/** The line at the foot of the bar that says how far along the reading is. */
export const ProgressLine: React.FC<{ percent: number; className?: string }> = ({ percent, className }) => (
  <span aria-hidden="true" className={cn('pointer-events-none absolute inset-x-0 h-0.5 overflow-hidden', className)}>
    <span data-progress="" className="block h-full origin-left bg-[var(--ds-ink)] rtl:origin-right" style={{ transform: `scaleX(${Math.min(100, Math.max(0, percent)) / 100})` }} />
  </span>
);

/** The bar of a file that is still opening, or that could not be: its name and the way out. */
export const PlainBar: React.FC<{ name: string; onBack?: () => void; onClose: () => void; children?: React.ReactNode }> = ({ name, onBack, onClose, children }) => (
  <div className={cn(BAR, 'min-h-12 px-1.5 pt-[var(--reader-top,0px)]')}>
    {onBack ? <IconButton label="Back to the file before" onClick={onBack}><Icon name="arrow-left" className="size-4 rtl:-scale-x-100" /></IconButton> : null}
    <span className="flex min-w-0 flex-1 items-center gap-2 px-2">
      <Icon name={iconForFile(name)} className={cn('size-4 shrink-0', MUTED)} />
      <span dir="auto" className={cn('text-[length:var(--ds-text-base)] font-medium leading-5', CLIP_TEXT)}>{name}</span>
    </span>
    {children}
    <IconButton label="Close the reader" onClick={onClose}><Icon name="close" className="size-4" /></IconButton>
  </div>
);

// ── Where in the file ────────────────────────────────────────────────────────────────────────────────────────────────

interface PlaceButtonProps {
  position: ReaderPosition | null;
  capabilities: ReaderCapabilities | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStep: (step: number) => void;
  onStart: () => void;
  trigger: React.ReactElement;
}

/** Press the place to type another one. */
const PlaceButton: React.FC<PlaceButtonProps> = ({ position, capabilities, open, onOpenChange, onStep, onStart, trigger }) => {
  const steps = capabilities?.steps;
  const now = (position?.step ?? 0) + 1;
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    setText(String(now));
    const frame = requestAnimationFrame(() => input.current?.select());
    return () => cancelAnimationFrame(frame);
    // Only when it opens: typing is not written over by the page moving under it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!steps || steps.count < 2) return trigger;
  const wanted = Number(text);
  const good = Number.isInteger(wanted) && wanted >= 1 && wanted <= steps.count;
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    if (!good) return;
    onStep(wanted);
    onOpenChange(false);
  };
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent aria-label={`Go to a ${steps.one}`} className="w-60 p-3">
        <form onSubmit={go} className="space-y-3">
          <div className="flex items-center gap-2">
            <label className={cn('shrink-0', WIDGET_LABEL)} htmlFor="reader-go-to">{steps.one[0].toUpperCase() + steps.one.slice(1)}</label>
            <input
              ref={input}
              id="reader-go-to"
              inputMode="numeric"
              autoComplete="off"
              value={text}
              aria-invalid={text !== '' && !good}
              aria-describedby="reader-go-to-of"
              onChange={(e) => setText(e.target.value.replace(/[^\d]/g, '').slice(0, 7))}
              className={cn(FIELD, 'h-9 w-20 px-2 text-center text-base tabular-nums coarse:h-11 sm:text-[length:var(--ds-text-base)]')}
            />
            <span id="reader-go-to-of" className={cn('shrink-0', WIDGET_CAPTION)}>of {steps.count.toLocaleString()}</span>
            <Button type="submit" size="sm" disabled={!good} className="ms-auto">Go</Button>
          </div>
          <div className="flex gap-1.5">
            <Button type="button" size="sm" variant="outline" className="flex-1" onClick={() => { onStart(); onOpenChange(false); }}>The start</Button>
            <Button type="button" size="sm" variant="outline" className="flex-1" onClick={() => { onStep(steps.count); onOpenChange(false); }}>The end</Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
};

// ── The bar ──────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ReaderBarProps {
  file: OpenFile;
  name: string;
  /** Under 560 px: a slim bar with the place under the name. */
  narrow: boolean;
  /** Hardly any room beside the chat: full screen and the size are in the menu, and Close keeps its place. */
  slim: boolean;
  /** It lies over the whole app. */
  cover: boolean;
  fullOn: boolean;
  /** Full screen can be switched here. */
  canFull: boolean;
  position: ReaderPosition | null;
  capabilities: ReaderCapabilities | null;
  ready: boolean;
  onBack?: () => void;
  onClose: () => void;
  placeOpen: boolean;
  onPlaceOpen: (open: boolean) => void;
  onStep: (step: number) => void;
  onStart: () => void;
  onFind: () => void;
  look: ReaderLook;
  onLook: (look: ReaderLook) => void;
  zoom: ReaderZoom;
  onZoom: (zoom: ReaderZoom) => void;
  onZoomStep: (by: 1 | -1) => void;
  /** What the page is drawn at now, where the zoom only says that it fits. */
  scaleNow: () => number;
  /** Two pages stand side by side; the two are there only for a file that can. */
  two?: boolean;
  onTwo?: (two: boolean) => void;
  onTurn?: () => void;
  railOpen: boolean;
  onRail: (tab?: 'contents' | 'pages' | 'highlights') => void;
  canAsk: boolean;
  one: string;
  /** What the question would be about, in words: the marked cells, or this page. */
  asks: string;
  onAsk: () => void;
  highlights: number;
  canListen: boolean;
  onListen: () => void;
  night: boolean;
  onNight: (night: boolean) => void;
  onQuiet: () => void;
  /** For slides: one at a time over the whole screen. */
  onPresent?: () => void;
  onPrint?: () => void;
  onDownload: () => void;
  canKeep: boolean;
  /** The library has the file itself, or only its link. */
  kept: 'file' | 'link' | null;
  keeping: boolean;
  onKeep: () => void;
  onDetails: () => void;
  page?: string;
  onFull: () => void;
  onKeys: () => void;
  onOpenChat?: () => void;
}

const I: React.FC<{ name: React.ComponentProps<typeof Icon>['name'] }> = ({ name }) => <Icon name={name} className={cn('size-4', MUTED)} />;

const ZoomPanel: React.FC<Pick<ReaderBarProps, 'zoom' | 'onZoom' | 'onZoomStep' | 'scaleNow' | 'two' | 'onTwo' | 'onTurn'> & { one: string }> = ({ zoom, onZoom, onZoomStep, scaleNow, two, onTwo, onTurn, one }) => (
  <div className="space-y-3">
    <div className="flex items-center justify-between gap-2">
      <IconButton label="Smaller" size="sm" variant="outline" onClick={() => onZoomStep(-1)}><Icon name="minus" className="size-4" /></IconButton>
      <span aria-live="polite" className={cn('text-center text-[length:var(--ds-text-base)] font-medium tabular-nums', INK)}>{zoomWords(typeof zoom === 'number' ? zoom : scaleNow())}</span>
      <IconButton label="Larger" size="sm" variant="outline" onClick={() => onZoomStep(1)}><Icon name="plus" className="size-4" /></IconButton>
    </div>
    <div className="grid grid-cols-2 gap-1.5">
      <Button size="sm" variant={zoom === 'width' ? 'secondary' : 'outline'} aria-pressed={zoom === 'width'} onClick={() => onZoom('width')}>Fit width</Button>
      <Button size="sm" variant={zoom === 'page' ? 'secondary' : 'outline'} aria-pressed={zoom === 'page'} onClick={() => onZoom('page')}>{`Whole ${one}`}</Button>
      <Button size="sm" variant={zoom === 1 ? 'secondary' : 'outline'} aria-pressed={zoom === 1} onClick={() => onZoom(1)}>100%</Button>
      <Button size="sm" variant={zoom === 2 ? 'secondary' : 'outline'} aria-pressed={zoom === 2} onClick={() => onZoom(2)}>200%</Button>
    </div>
    {onTwo || onTurn ? (
      <div className="grid grid-cols-2 gap-1.5 border-t border-[var(--ds-hairline-soft)] pt-3">
        {onTwo ? <Button size="sm" variant={two ? 'secondary' : 'outline'} aria-pressed={two} onClick={() => onTwo(!two)}>{`Two ${one}s`}</Button> : null}
        {onTurn ? <Button size="sm" variant="outline" onClick={onTurn}><Icon name="redo" className="size-4" />Turn</Button> : null}
      </div>
    ) : null}
  </div>
);

/** Seen all at once, or with a line of their own that shows where one is. */
export const WHOLE = new Set<OpenFile['kind']>(['image', 'audio', 'video', 'zip', 'other']);

/** A choice may open a box that takes the focus; the menu gives it back to its button only when nothing else has it. */
const leaveFocus = (e: Event): void => {
  const at = document.activeElement;
  if (at && at !== document.body && !(e.currentTarget as HTMLElement | null)?.contains(at)) e.preventDefault();
};

export const ReaderBar: React.FC<ReaderBarProps> = (p) => {
  const { narrow, capabilities: c, position, one } = p;
  // "Page 1 of 1" tells nobody anything.
  const paged = c?.steps?.one === 'page' || c?.steps?.one === 'slide';
  const counted = c?.steps && position?.step !== undefined ? `${(position.step + 1).toLocaleString()} of ${c.steps.count.toLocaleString()}` : '';
  const named = position?.label || (counted && c?.steps ? `${c.steps.one[0].toUpperCase()}${c.steps.one.slice(1)} ${counted}` : '');
  const place = paged && c?.steps?.count === 1 ? '' : named;
  // The long form is for a wide bar: "Page 12 of 240" is "12 of 240" where there is no room.
  const short = paged && counted ? counted : place;
  const canPlace = Boolean(c?.steps && c.steps.count > 1);
  const sized = p.zoom === 'page' && (p.file.kind === 'image' || p.file.kind === 'slides') ? (p.file.kind === 'image' ? 'Whole picture' : 'Whole slide') : zoomWords(p.zoom);
  const name = (
    <span className="flex min-w-0 max-w-full items-center gap-2">
      {narrow ? null : <Icon name={iconForFile(p.file.name)} className={cn('size-4 shrink-0', MUTED)} />}
      <span dir="auto" title={p.name} className={cn('text-[length:var(--ds-text-base)] font-medium leading-5', CLIP_TEXT)}>{p.name}</span>
    </span>
  );
  return (
    <div data-reader-bar="" className={cn(BAR, narrow ? 'min-h-12 px-1' : 'min-h-12 px-2', 'pt-[var(--reader-top,0px)]')}>
      {p.onBack ? (
        <IconButton label="Back to the file before" onClick={p.onBack}><Icon name="arrow-left" className="size-4 rtl:-scale-x-100" /></IconButton>
      ) : narrow && p.cover ? (
        <IconButton label="Close the reader" onClick={p.onClose}><Icon name="close" className="size-4" /></IconButton>
      ) : null}

      {narrow ? (
        <PlaceButton
          position={position}
          capabilities={c}
          open={p.placeOpen}
          onOpenChange={p.onPlaceOpen}
          onStep={p.onStep}
          onStart={p.onStart}
          trigger={
            canPlace ? (
              <button type="button" aria-label={`${p.name}, ${place}. Go to a ${one}`} className={cn('flex min-w-0 flex-1 flex-col items-start justify-center px-2 py-1 text-start', RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING)}>
                {name}
                <span className={cn('max-w-full', CLIP_TEXT, WIDGET_CAPTION)}>{short}</span>
              </button>
            ) : (
              <span className="flex min-w-0 flex-1 flex-col justify-center px-2">
                {name}
                {place ? <span className={cn('max-w-full', CLIP_TEXT, WIDGET_CAPTION)}>{place}</span> : null}
              </span>
            )
          }
        />
      ) : (
        <>
          {c?.outline || c?.thumbs || c?.highlight ? (
            <IconButton label={p.railOpen ? 'Hide contents and highlights' : 'Contents and highlights'} aria-pressed={p.railOpen} onClick={() => p.onRail()} className="aria-pressed:bg-[var(--ds-well-strong)]"><Icon name="sidebar" className="size-4 rtl:-scale-x-100" /></IconButton>
          ) : null}
          <span className="min-w-0 flex-1 px-2">{name}</span>
          {place ? (
            <PlaceButton
              position={position}
              capabilities={c}
              open={p.placeOpen}
              onOpenChange={p.onPlaceOpen}
              onStep={p.onStep}
              onStart={p.onStart}
              trigger={
                canPlace ? (
                  <button type="button" aria-label={`${place}. Go to a ${one}`} className={cn('max-w-[40%] shrink-0 px-2 py-1 text-[length:var(--ds-text-sm)] leading-5 tabular-nums hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]', CLIP_TEXT, MUTED, RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING)}>{place}</button>
                ) : (
                  <span className={cn('max-w-[40%] shrink-0 px-2 text-[length:var(--ds-text-sm)] leading-5 tabular-nums', CLIP_TEXT, MUTED)}>{place}</span>
                )
              }
            />
          ) : null}
        </>
      )}

      <span className="flex shrink-0 items-center gap-0.5">
        {c?.find ? <IconButton label="Find" onClick={p.onFind}><Icon name="search" className="size-4" /></IconButton> : null}
        {c?.type ? (
          <Popover>
            <PopoverTrigger asChild>
              <IconButton label="Text and page"><Icon name="letters" className="size-4" /></IconButton>
            </PopoverTrigger>
            <PopoverContent align="end" aria-label="Text and page"><LookPanel look={p.look} paged={c?.paged} even={p.file.kind === 'code'} onChange={p.onLook} /></PopoverContent>
          </Popover>
        ) : c?.zoom && !p.slim ? (
          <Popover>
            <PopoverTrigger asChild>
              {narrow ? (
                <IconButton label={`Size, ${sized}`}><Icon name="sliders" className="size-4" /></IconButton>
              ) : (
                <button type="button" aria-label={`Size, ${sized}`} className={cn('h-8 shrink-0 px-2 text-[length:var(--ds-text-sm)] tabular-nums hover:bg-[var(--ds-hover)] hover:text-[var(--ds-ink)]', CLIP_TEXT, MUTED, RADIUS_CONTROL, DENSITY.coarse, FOCUS_RING)}>{sized}</button>
              )}
            </PopoverTrigger>
            <PopoverContent align="end" aria-label="Size" className="w-64 p-3"><ZoomPanel zoom={p.zoom} onZoom={p.onZoom} onZoomStep={p.onZoomStep} scaleNow={p.scaleNow} two={p.two} onTwo={p.onTwo} onTurn={p.onTurn} one={c.steps?.one === 'slide' ? 'slide' : p.file.kind === 'image' ? 'picture' : 'page'} /></PopoverContent>
          </Popover>
        ) : null}
        {narrow || !p.onPresent ? null : <IconButton label="Present" onClick={p.onPresent}><Icon name="presentation" className="size-4" /></IconButton>}
        {narrow || !p.canAsk ? null : <IconButton label={p.asks} onClick={p.onAsk}><Icon name="chat" className="size-4" /></IconButton>}

        <Menu>
          <MenuTrigger asChild>
            <IconButton label="More"><Icon name="more" className="size-4" /></IconButton>
          </MenuTrigger>
          <MenuContent align="end" className="w-60" onCloseAutoFocus={leaveFocus}>
            {/* Opened once the menu holds the focus no more, so that its box can take it. */}
            {p.canAsk ? <MenuItem onSelect={() => void setTimeout(p.onAsk)}><I name="chat" />{p.asks}{narrow ? null : <MenuShortcut>A</MenuShortcut>}</MenuItem> : null}
            {p.onPresent ? <MenuItem onSelect={p.onPresent}><I name="presentation" />Present{narrow ? null : <MenuShortcut>P</MenuShortcut>}</MenuItem> : null}
            {c?.outline ? <MenuItem onSelect={() => p.onRail('contents')}><I name="list" />Contents</MenuItem> : null}
            {c?.thumbs ? <MenuItem onSelect={() => p.onRail('pages')}><I name="grid" />{`All ${c.steps?.many ?? 'pages'}`}</MenuItem> : null}
            {c?.highlight ? <MenuItem onSelect={() => p.onRail('highlights')}><I name="brush" />Highlights{p.highlights ? <span className={cn('ms-auto', WIDGET_CAPTION)}>{p.highlights}</span> : null}</MenuItem> : null}
            {c?.outline || c?.thumbs || c?.highlight || p.canAsk ? <MenuSeparator /> : null}
            {p.canListen ? <MenuItem onSelect={p.onListen}><I name="headphones" />Listen from here</MenuItem> : null}
            {c?.zoom && !c.type && p.slim ? <><MenuItem onSelect={() => p.onZoomStep(1)}><I name="plus" />Larger</MenuItem><MenuItem onSelect={() => p.onZoomStep(-1)}><I name="minus" />Smaller</MenuItem></> : null}
            {c?.night ? <MenuCheckboxItem checked={p.night} onCheckedChange={p.onNight}>Night page</MenuCheckboxItem> : null}
            <MenuItem onSelect={p.onQuiet} disabled={!p.ready}><I name="glasses" />Only the words</MenuItem>
            {p.canFull ? <MenuItem onSelect={p.onFull}><I name={p.fullOn ? 'shrink' : 'expand'} />{p.fullOn ? 'Leave full screen' : 'Full screen'}{narrow ? null : <MenuShortcut>F</MenuShortcut>}</MenuItem> : null}
            <MenuSeparator />
            {p.kept === 'file' || (p.kept && !p.canKeep) ? (
              <MenuItem disabled><I name="check" />{p.kept === 'link' ? 'Its link is in your library' : 'In your library'}</MenuItem>
            ) : p.canKeep ? (
              <MenuItem disabled={p.keeping} onSelect={p.onKeep}><I name="bookmark" />{p.kept === 'link' ? 'Keep the file too' : 'Keep in library'}</MenuItem>
            ) : null}
            <MenuItem onSelect={p.onDownload}><I name="download" />Download</MenuItem>
            {p.onPrint ? <MenuItem onSelect={p.onPrint}><I name="printer" />Print</MenuItem> : null}
            {p.page ? <MenuItem asChild><a href={p.page} target="_blank" rel="noopener noreferrer"><I name="open-out" />Open the web page</a></MenuItem> : null}
            <MenuItem onSelect={p.onDetails}><I name="info" />Details</MenuItem>
            {narrow ? null : <MenuItem onSelect={p.onKeys}><I name="keyboard" />Keys<MenuShortcut>?</MenuShortcut></MenuItem>}
            {p.onOpenChat ? <><MenuSeparator /><MenuItem onSelect={p.onOpenChat}><I name="chat" />Open chat</MenuItem></> : null}
          </MenuContent>
        </Menu>
        {narrow && p.cover ? (
          p.onBack ? <IconButton label="Close the reader" onClick={p.onClose}><Icon name="close" className="size-4" /></IconButton> : null
        ) : (
          <>
            {p.canFull && !p.slim ? <IconButton label={p.fullOn ? 'Leave full screen' : 'Full screen'} onClick={p.onFull}><Icon name={p.fullOn ? 'shrink' : 'expand'} className="size-4" /></IconButton> : null}
            <IconButton label="Close the reader" onClick={p.onClose}><Icon name="close" className="size-4" /></IconButton>
          </>
        )}
      </span>
      {WHOLE.has(p.file.kind) ? null : <ProgressLine percent={position?.percent ?? 0} className="-bottom-px" />}
    </div>
  );
};
