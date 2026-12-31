import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, Download, Loader2, Presentation, StickyNote } from 'lucide-react';
import type { DeckDraftArtifact } from '../../../apiTypes';
import type { DeckChart, DeckElement, DeckImage, DeckSpec, DeckTable, DeckText, Slide } from '../../../packages/platform-core/src/contract/deck';
import type { Run } from '../../../packages/platform-core/src/contract/schema';
import { hasRightToLeft, mostlyFromTheRight } from '../../../packages/platform-render/src/style';
import { DREAMSTREAM_BRAND } from '../../../packages/platform-core/src/brand/brandKit';
import { downloadPlatformFile, exportPptx } from '../../../services/platformExport';
import { friendlyExportError } from '../../comicstudio/export/errors';
import { IconButton } from '../../ds/IconButton';
import { Surface, SurfaceSubtitle, SurfaceTitle, useCompact } from './kit';
import { CHIP, CHIP_VARIANT, CONTROL_BTN, FOCUS_RING, OVERLINE, PRESS, PRIMARY_BTN, RADIUS_CONTROL, STATUS_INK, STATUS_SURFACE } from '../studioDesign';

// A slide deck the chat model drafted with `deck_create` (server: ai/tools/platformTools.ts). The card previews every
// slide from the DeckSpec itself (rects as fractions of the slide, so the preview lays out like the file), flags
// overlapping content (the export refuses it), and downloads a real PowerPoint file built in the browser
// (services/platformExport: the pptx renderer is a lazy chunk, loaded on the first download). Nothing is uploaded.
// No amount is shown: the deck is made of the chat turn's own output, already counted in this chat's usage (plan §5.5),
// so the usage line names no price, and governed people never see '$' here.

/** The colours the .pptx renderer uses (packages/platform-render/src/pptx.ts themeOf), so the preview matches the file. */
const PRESET = { light: { background: '#FFFFFF', text: '#1A1915' }, dark: { background: '#1A1915', text: '#F5F4EF' } } as const;
const PALETTE = ['#2F6F9F', '#E0A43A', '#5B8C5A', '#8C5A8C', '#C2554B', '#4F9C9C', '#7A6A58', '#A3A847'];
/** Points per role when an element names no size (pptx.ts ROLE_SIZE); a slide is 10 in (720 pt) wide. */
const ROLE_SIZE = { title: 36, subtitle: 22, body: 18, caption: 12, quote: 24 } as const;
const SLIDE_PT = 720;

const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v);

export interface DeckPreviewTheme {
  background: string;
  text: string;
  accent: string;
}

export const deckPreviewTheme = (deck: Pick<DeckSpec, 'theme'>): DeckPreviewTheme => {
  const t = deck.theme && typeof deck.theme === 'object' ? deck.theme : { preset: 'light' as const };
  const kit = DREAMSTREAM_BRAND.deckTheme.theme;
  const base =
    t.preset === 'brand'
      ? { background: isHex(kit.background) ? kit.background : '#FFFFFF', text: isHex(kit.text) ? kit.text : '#1A1915' }
      : PRESET[t.preset === 'dark' ? 'dark' : 'light'];
  return {
    background: isHex(t.background) ? t.background : base.background,
    text: isHex(t.text) ? t.text : base.text,
    accent: isHex(t.accent) ? t.accent : isHex(kit.accent) ? kit.accent : '#D97757'
  };
};

/** Dark or white words on a fill, by the .pptx renderer's own rule (packages/platform-render/src/style.ts textOn). */
const inkOn = (fill: string): string => {
  const ch = (i: number): number => {
    const x = parseInt(fill.slice(i, i + 2), 16) / 255;
    return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5) > 0.4 ? '#1A1915' : '#FFFFFF';
};

const pct = (n: number): string => `${Math.max(0, Math.min(1, Number(n) || 0)) * 100}%`;
/** A size in points as a share of the slide's width (container query units): the preview scales like the file. */
const ptToCqw = (pt: number): string => `${(pt / SLIDE_PT) * 100}cqw`;
const runsText = (runs: { text?: string }[] | undefined): string => (runs || []).map((r) => (typeof r?.text === 'string' ? r.text : '')).join('');

const Runs: React.FC<{ runs: Run[] | undefined }> = ({ runs }) => (
  <>
    {(runs || []).map((r, i) => (
      <span
        key={i}
        // No line height of its own: another face beside the words would make the line taller than in the file.
        className={r.marks?.includes('code') ? 'whitespace-pre-wrap font-mono leading-none' : undefined}
        style={{ fontWeight: r.marks?.includes('b') ? 700 : undefined, fontStyle: r.marks?.includes('i') ? 'italic' : undefined, textDecoration: r.link || r.marks?.includes('u') ? 'underline' : undefined }}
      >
        {r.text}
      </span>
    ))}
  </>
);

const TextBox: React.FC<{ el: DeckText; theme: DeckPreviewTheme }> = ({ el, theme }) => {
  const role = el.role || 'body';
  const size = typeof el.fontSize === 'number' ? el.fontSize : ROLE_SIZE[role] || 18;
  // Set to the right, the whole text runs from there, also a point that begins with a Latin word.
  const atTheRight = el.align === 'right';
  const rtl = atTheRight && (el.paragraphs || []).some((p) => hasRightToLeft(runsText(p.runs)));
  return (
    <div
      className={`flex h-full w-full flex-col overflow-hidden ${role === 'body' || role === 'caption' ? 'justify-start' : 'justify-center'}`}
      style={{ padding: `${ptToCqw(2)} ${ptToCqw(4)}`, lineHeight: 1.2, fontSize: ptToCqw(size), color: isHex(el.color) ? el.color : role === 'caption' ? `color-mix(in srgb, ${theme.text} 65%, ${theme.background})` : theme.text, textAlign: el.align && el.align !== 'left' ? el.align : 'start', fontWeight: role === 'title' ? 700 : 400, fontStyle: role === 'quote' ? 'italic' : undefined }}
    >
      {(el.paragraphs || []).map((p, i) => (
        <div
          key={i}
          dir={rtl ? 'rtl' : 'auto'}
          className={`[overflow-wrap:anywhere] ${p.bullet ? `flex ${atTheRight && !rtl ? 'justify-end' : ''}` : ''}`}
          style={{ marginInlineStart: p.indent ? ptToCqw(p.indent * 27) : undefined, marginBottom: el.spaceAfter && i < el.paragraphs.length - 1 ? ptToCqw(el.spaceAfter) : undefined }}
        >
          {p.bullet && (
            <span className="shrink-0 text-start" style={{ width: ptToCqw(27) }}>
              •
            </span>
          )}
          <span className="min-w-0">
            <Runs runs={p.runs} />
          </span>
        </div>
      ))}
    </div>
  );
};

/** The sizes and cell margins of the .pptx renderer: 14 pt, 11 pt in a long table. */
const TableBox: React.FC<{ el: DeckTable; theme: DeckPreviewTheme }> = ({ el, theme }) => {
  // The columns of a table in Arabic or Hebrew begin at the right; a number in it is written as anywhere.
  const rtl = mostlyFromTheRight((el.rows || []).map((row) => (row.cells || []).map((c) => runsText(c.runs)).join(' ')).join(' '));
  return (
    <table dir={rtl ? 'rtl' : 'ltr'} className="!my-0 !table h-full w-full table-fixed border-collapse" style={{ lineHeight: 1.2, fontSize: ptToCqw((el.rows || []).length > 10 ? 11 : 14), color: theme.text }}>
      <tbody>
        {(el.rows || []).map((row, r) => (
          <tr key={r} style={{ fontWeight: el.header && r === 0 ? 700 : 400 }}>
            {(row.cells || []).map((cell, c) => (
              <td
                key={c}
                dir={!rtl ? 'auto' : hasRightToLeft(runsText(cell.runs)) ? 'rtl' : 'ltr'}
                className="[overflow-wrap:anywhere]"
                style={{
                  border: `1px solid color-mix(in srgb, ${theme.text} 65%, ${theme.background})`,
                  padding: `${ptToCqw(3)} ${ptToCqw(7)}`,
                  verticalAlign: 'middle',
                  textAlign: rtl ? 'right' : 'start',
                  ...(el.header && r === 0 ? { background: theme.accent, color: inkOn(theme.accent) } : { background: 'transparent' })
                }}
              >
                <Runs runs={cell.runs} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
};

const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** The renderer's order: the accent, then the palette with the colours close to the accent last. */
const chartColors = (accent: string): string[] => {
  const near = (c: string): boolean => Math.hypot(...rgb(c).map((v, i) => v - rgb(accent)[i])) < 90;
  return [accent, ...PALETTE.filter((c) => !near(c)), ...PALETTE.filter(near)];
};

/** Round steps that cover the values, zero included. */
const ticksOf = (values: number[]): number[] => {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const rough = (high - low || 1) / 5;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = power * ([1, 2, 5, 10].find((n) => n * power >= rough) ?? 10);
  const from = Math.floor(low / step);
  return Array.from({ length: Math.max(1, Math.ceil(high / step - 1e-9) - from) + 1 }, (_, i) => Number(((from + i) * step).toPrecision(12)));
};

/** How many Latin letters stand in the room of this one: an East Asian letter takes that of two. */
const roomOf = (letter: string): number => (/[ᄀ-ᇿ⺀-鿿가-힯豈-﫿＀-｠]/.test(letter) ? 2 : 1);
const lettersIn = (text: string): number => [...text].reduce((n, c) => n + roomOf(c), 0);
const shorten = (text: string, max: number): string => {
  if (lettersIn(text) <= max) return text;
  let out = '';
  let used = 1;
  for (const c of text) {
    used += roomOf(c);
    if (out && used > max) break;
    out += c;
  }
  return `${out}…`;
};

/** The chart, drawn in points like the slide, so its words are as large as in the file. */
const ChartBox: React.FC<{ el: DeckChart; theme: DeckPreviewTheme; width: number; height: number }> = ({ el, theme, width: W, height: H }) => {
  const colors = chartColors(theme.accent);
  const pie = el.chart === 'pie';
  const series = (el.series || []).slice(0, pie ? 1 : 8);
  const cats = (el.categories || []).slice(0, 50);
  const values = series.flatMap((s) => cats.map((_, i) => (Number.isFinite(s.values?.[i]) ? s.values[i] : 0)));
  const label = `${el.chart} chart${el.title ? `: ${el.title}` : ''}`;
  const legend = pie ? cats : series.length > 1 ? series.map((s) => s.name) : [];
  const top = el.title ? 30 : 10;
  const bottom = H - (legend.length ? 24 : 6);
  // About as wide as the words are: a letter is half its size.
  const legendAt = legend.map((l) => shorten(l, 18)).reduce<{ x: number; text: string }[]>((all, text) => [...all, { text, x: all.length ? all[all.length - 1].x + lettersIn(all[all.length - 1].text) * 5.5 + 26 : 0 }], []);
  const legendWide = legendAt.length ? legendAt[legendAt.length - 1].x + lettersIn(legendAt[legendAt.length - 1].text) * 5.5 + 12 : 0;
  const words = { fill: theme.text, fontSize: 10 };
  let marks: React.ReactNode = null;
  if (pie) {
    const parts = values.map((v) => Math.max(0, v));
    const total = parts.reduce((a, b) => a + b, 0) || 1;
    const r = Math.max(4, Math.min(W / 2 - 40, (bottom - top) / 2 - 16));
    const at = (angle: number, far: number) => [W / 2 + far * Math.cos(angle), (top + bottom) / 2 + far * Math.sin(angle)];
    let angle = -Math.PI / 2;
    marks = parts.map((v, i) => {
      if (!v) return null;
      const from = angle;
      angle += (v / total) * Math.PI * 2;
      const [x, y] = at((from + angle) / 2, r + 14);
      const fill = colors[i % colors.length];
      return (
        <g key={i}>
          {v === total ? <circle cx={W / 2} cy={(top + bottom) / 2} r={r} fill={fill} /> : <path d={`M${at(from, 0)} L${at(from, r)} A${r},${r} 0 ${angle - from > Math.PI ? 1 : 0} 1 ${at(angle, r)} Z`} fill={fill} />}
          <text x={x} y={y + 4} textAnchor="middle" {...words}>{`${Math.round((v / total) * 100)}%`}</text>
        </g>
      );
    });
  } else {
    const ticks = ticksOf(values);
    const named = ticks.map((t) => t.toLocaleString('en-US'));
    const left = Math.max(...named.map((t) => t.length)) * 5.8 + 8;
    const floor = bottom - 18;
    const y = (v: number) => floor - ((v - ticks[0]) / (ticks[ticks.length - 1] - ticks[0])) * (floor - top);
    const slot = (W - left - 4) / Math.max(1, cats.length);
    const every = Math.max(1, Math.ceil(24 / slot));
    const x = (i: number) => left + slot * (i + 0.5);
    const bar = slot / (series.length + 0.9);
    marks = (
      <>
        {ticks.map((t, i) => (
          <g key={t}>
            <line x1={left} x2={W - 4} y1={y(t)} y2={y(t)} stroke={theme.text} strokeOpacity={t === 0 ? 0.55 : 0.18} strokeWidth={0.75} />
            <text x={left - 5} y={y(t) + 3.5} textAnchor="end" {...words}>{named[i]}</text>
          </g>
        ))}
        {cats.map((c, i) => (i % every ? null : <text key={i} x={x(i)} y={floor + 14} textAnchor="middle" {...words}>{shorten(c, Math.max(3, Math.floor((slot * every) / 5.5)))}</text>))}
        {series.map((s, si) => {
          const points = cats.map((_, i) => values[si * cats.length + i]);
          const color = colors[si % colors.length];
          return el.chart === 'line' ? (
            <g key={si}>
              <polyline fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" points={points.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
              {points.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r={3} fill={color} />)}
            </g>
          ) : (
            points.map((v, i) => <rect key={`${si}-${i}`} x={x(i) + (si - series.length / 2) * bar} y={Math.min(y(v), y(0))} width={bar} height={Math.abs(y(v) - y(0))} fill={color} />)
          );
        })}
      </>
    );
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" role="img" aria-label={label}>
      {el.title && <text x={W / 2} y={18} textAnchor="middle" fill={theme.text} fontSize={14}>{shorten(el.title, Math.floor(W / 7))}</text>}
      {marks}
      {legendAt.map(({ x, text }, i) => (
        <g key={i} transform={`translate(${Math.max(0, (W - legendWide) / 2) + x},${H - 13})`}>
          <rect width={7} height={7} fill={colors[i % colors.length]} />
          <text x={11} y={7} {...words}>{text}</text>
        </g>
      ))}
    </svg>
  );
};

const ElementBox: React.FC<{ el: DeckElement; theme: DeckPreviewTheme; flagged: boolean; slideHeight: number }> = ({ el, theme, flagged, slideHeight }) => {
  const [x, y, w, h] = Array.isArray(el.rect) ? el.rect : [0, 0, 0, 0];
  const style: React.CSSProperties = { left: pct(x), top: pct(y), width: pct(w), height: pct(h) };
  let body: React.ReactNode = null;
  if (el.kind === 'text') body = <TextBox el={el} theme={theme} />;
  else if (el.kind === 'table') body = <TableBox el={el} theme={theme} />;
  else if (el.kind === 'chart') body = <ChartBox el={el} theme={theme} width={Math.max(60, w * SLIDE_PT)} height={Math.max(60, h * slideHeight)} />;
  else if (el.kind === 'shape') {
    const line = el.shape === 'line';
    style.background = line ? undefined : el.fill || theme.accent;
    style.borderRadius = el.shape === 'ellipse' ? '50%' : el.shape === 'roundRect' ? '8%' : undefined;
    if (line) style.borderTop = `1px solid ${el.stroke || theme.text}`;
    else if (el.stroke) style.border = `1px solid ${el.stroke}`;
  } else if (el.kind === 'image' && el.ref?.kind === 'data' && el.ref.dataUri.startsWith('data:image/')) {
    body = <img src={el.ref.dataUri} alt={el.alt || 'Picture'} draggable={false} className={`!my-0 !rounded-none ${el.fit === 'cover' ? 'object-cover' : 'object-contain'}`} style={{ width: '100%', height: '100%', maxWidth: 'none' }} />;
  } else if (el.kind === 'image') {
    body = (
      <div className="flex h-full w-full items-center justify-center overflow-hidden text-center" style={{ fontSize: ptToCqw(10), color: theme.text, background: `${theme.text}14` }}>
        {el.alt || 'Picture'}
      </div>
    );
  }
  return (
    <div className="absolute" style={{ ...style, outline: flagged ? '2px dashed var(--ds-danger-mark)' : undefined, outlineOffset: flagged ? '-2px' : undefined }} data-element={el.id}>
      {body}
    </div>
  );
};

/** One slide drawn from its DeckSpec: every element at its rect, scaled with the slide's width. */
export const SlidePreview: React.FC<{ slide: Slide; deck: DeckSpec; flaggedIds?: readonly string[]; label: string; decorative?: boolean }> = ({
  slide,
  deck,
  flaggedIds = [],
  label,
  decorative = false
}) => {
  const theme = deckPreviewTheme(deck);
  const elements = (slide.elements || []).slice().sort((a, b) => (a.layer === b.layer ? 0 : a.layer === 'background' ? -1 : 1));
  return (
    <div
      {...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
      className={`relative w-full overflow-hidden border border-[var(--ds-hairline)] ${RADIUS_CONTROL}`}
      style={{ aspectRatio: deck.size === '4:3' ? '4 / 3' : '16 / 9', background: theme.background, containerType: 'inline-size' }}
    >
      {elements.map((el) => (
        <ElementBox key={el.id} el={el} theme={theme} flagged={flaggedIds.includes(el.id)} slideHeight={deck.size === '4:3' ? 540 : 405} />
      ))}
    </div>
  );
};

const slideTitle = (slide: Slide, i: number): string => {
  const texts = (slide.elements || []).filter((e): e is DeckText => e.kind === 'text');
  const title = texts.find((e) => e.role === 'title') ?? texts.find((e) => e.role === 'quote');
  const text = title ? title.paragraphs.map((p) => runsText(p.runs)).join(' ').trim() : '';
  const picture = (slide.elements || []).find((e): e is DeckImage => e.kind === 'image');
  return text || picture?.alt || `Slide ${i + 1}`;
};

const ACTION = `inline-flex min-h-[44px] items-center justify-center gap-1.5 px-3 text-[13px] font-medium ${RADIUS_CONTROL} ${FOCUS_RING} ${PRESS}`;

/** The usage line: no amount (see the file comment). */
const DECK_USAGE = "Included in this chat's usage — no extra model call. The file is built on your device.";

export const DeckDraftCard: React.FC<{ data: DeckDraftArtifact }> = ({ data }) => {
  const compact = useCompact();
  const deck = data.deck;
  const slides = deck?.slides || [];
  const [selected, setSelected] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const overlaps = data.overlaps || [];
  const pairs = overlaps.reduce((n, o) => n + (o.pairs || []).length, 0);
  const flaggedBySlide = useMemo(() => {
    const m: Record<string, string[]> = {};
    for (const o of overlaps) m[o.slideId] = (o.pairs || []).flatMap((p) => [p.a, p.b]);
    return m;
  }, [overlaps]);
  const at = Math.min(selected, Math.max(0, slides.length - 1));
  const current = slides[at];
  const strip = useRef<HTMLOListElement>(null);
  /** One slide on or back; the strip follows, the page does not move. */
  const show = (i: number) => {
    setSelected(i);
    const thumb = strip.current?.children[i] as HTMLElement | undefined;
    if (thumb) strip.current?.scrollTo?.({ left: thumb.offsetLeft - strip.current.offsetLeft - thumb.offsetWidth });
  };

  const download = async () => {
    if (busy || pairs > 0 || !deck) return;
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      const file = await exportPptx(deck, { fileName: deck.title });
      downloadPlatformFile(file);
      setDone(true);
    } catch (err) {
      setError(friendlyExportError(err));
    } finally {
      setBusy(false);
    }
  };

  // A card inside an answer (SlidesCard) stands under .message-body, whose headings are larger: hence the ! and the sizes set below.
  const header = (
    <span className="flex min-w-0 items-center gap-2">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--ds-well-strong)] text-[var(--ds-ink)]">
        <Presentation className="h-4 w-4" aria-hidden />
      </span>
      <span className="min-w-0">
        <SurfaceTitle className="!my-0" style={{ fontSize: 14, lineHeight: '20px' }}>Slide deck</SurfaceTitle>
        <SurfaceSubtitle className="!my-0">{deck?.title || 'Untitled deck'}</SurfaceSubtitle>
      </span>
    </span>
  );
  const meta = (
    <span className={`${CHIP} ${CHIP_VARIANT.outline}`}>
      {slides.length} slide{slides.length === 1 ? '' : 's'} · {deck?.size || '16:9'}
    </span>
  );
  const downloadButton = (
    <button type="button" onClick={download} disabled={busy || pairs > 0 || !deck} aria-busy={busy} className={`${ACTION} ${PRIMARY_BTN} disabled:cursor-not-allowed disabled:opacity-50`}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
      {busy ? 'Building…' : 'Download .pptx'}
    </button>
  );
  const status = (
    <>
      {pairs > 0 && (
        <p className={`flex items-start gap-1.5 border px-2.5 py-1.5 text-[12px] leading-5 ${RADIUS_CONTROL} ${STATUS_SURFACE.attention} ${STATUS_INK.attention}`}>
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span className="min-w-0">
            {pairs} pair{pairs === 1 ? '' : 's'} of elements overlap (outlined), so the download is blocked until they are fixed. Ask the assistant to fix the layout.
          </span>
        </p>
      )}
      {error && (
        <p role="alert" className={`border px-2.5 py-1.5 text-[12px] leading-5 ${RADIUS_CONTROL} ${STATUS_SURFACE.error} ${STATUS_INK.error} [overflow-wrap:anywhere]`}>
          {error}
        </p>
      )}
      {done && !error && <p className={`text-[12px] leading-5 ${STATUS_INK.healthy}`}>Downloaded. Open it in PowerPoint, Keynote, Google Slides or LibreOffice.</p>}
    </>
  );

  if (compact) {
    return (
      <Surface header={header} right={meta}>
        <div className="min-w-0 space-y-2 border-t border-[var(--ds-hairline-soft)] px-3 py-2">
          {slides[0] && <SlidePreview slide={slides[0]} deck={deck} flaggedIds={flaggedBySlide[slides[0].id]} label={`Slide 1 of ${slides.length}: ${slideTitle(slides[0], 0)}`} />}
          {status}
          {downloadButton}
        </div>
      </Surface>
    );
  }

  return (
    <Surface
      header={header}
      right={meta}
      footer={<p className="text-[11px] leading-4 text-[var(--ds-muted)]">{DECK_USAGE}</p>}
    >
      <div className="min-w-0 space-y-3 border-t border-[var(--ds-hairline-soft)] px-3 py-3">
        {current ? (
          <section aria-label="Selected slide" className="min-w-0 space-y-1.5">
            <SlidePreview
              slide={current}
              deck={deck}
              flaggedIds={flaggedBySlide[current.id]}
              label={`Slide ${at + 1} of ${slides.length}: ${slideTitle(current, at)}`}
            />
            {current.notes && (
              <p className="flex items-start gap-1.5 text-[12px] leading-5 text-[var(--ds-muted)]">
                <StickyNote className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="min-w-0 line-clamp-3 [overflow-wrap:anywhere]">{current.notes}</span>
              </p>
            )}
          </section>
        ) : (
          <p className="text-[12px] text-[var(--ds-muted)]">This deck has no slides yet.</p>
        )}

        {slides.length > 1 && (
          <section aria-label="Slides" className="min-w-0">
            <div className="mb-1 flex items-center gap-1">
              <h4 className={`${OVERLINE} !my-0 min-w-0 flex-1`} style={{ fontSize: 11 }}>Slides</h4>
              <IconButton size="sm" label="Previous slide" disabled={at === 0} onClick={() => show(at - 1)}>
                <ChevronLeft />
              </IconButton>
              <span className="min-w-[3.5rem] text-center text-[11px] tabular-nums text-[var(--ds-muted)]" aria-live="polite">
                {at + 1} of {slides.length}
              </span>
              <IconButton size="sm" label="Next slide" disabled={at === slides.length - 1} onClick={() => show(at + 1)}>
                <ChevronRight />
              </IconButton>
            </div>
            <ol ref={strip} className="!my-0 flex min-w-0 snap-x gap-2 overflow-x-auto pb-1" style={{ listStyle: 'none', paddingInline: 0 }}>
              {slides.map((slide, i) => (
                <li key={slide.id} className="!my-0 w-[120px] shrink-0 snap-start">
                  <button
                    type="button"
                    onClick={() => setSelected(i)}
                    aria-current={i === at ? 'true' : undefined}
                    aria-label={`Show slide ${i + 1}: ${slideTitle(slide, i)}${flaggedBySlide[slide.id] ? ' (overlapping elements)' : ''}`}
                    className={`block min-h-[44px] w-full p-1 text-left ${RADIUS_CONTROL} ${FOCUS_RING} ${i === at ? 'border border-[var(--ds-ink)] bg-[var(--ds-well-strong)]' : CONTROL_BTN}`}
                  >
                    <SlidePreview slide={slide} deck={deck} flaggedIds={flaggedBySlide[slide.id]} label={`Slide ${i + 1}`} decorative />
                    <span className="mt-1 block truncate text-[11px] text-[var(--ds-muted)]">
                      {i + 1}. {slideTitle(slide, i)}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
        )}

        {status}
        <div className="flex flex-wrap items-center gap-2">{downloadButton}</div>
      </div>
    </Surface>
  );
};
