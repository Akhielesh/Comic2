// One slide on the screen, drawn from the same `Scene` the PowerPoint and PDF files are written from: every box is the
// scene's box as a part of the slide, and every size is a part of the slide's width, so a slide looks the same at the
// size of a stamp and on a wall. The slide's own colours and faces are its content, not the app's chrome.
import React from 'react';
import { chartMarks, weightOf, writeNumber, type Box, type Scene, type SceneChart, type SceneItem, type SceneTable, type SceneText } from '../../../../packages/platform-core/src/models/deck';
import { cn } from '../../../../lib/utils';
import { FACE_CSS } from './faces';
import './deck.css';

export interface SlideEdit {
  /** The words of a field were changed. */
  onChange: (field: string, value: string) => void;
}

interface SlideViewProps {
  scene: Scene;
  width: number;
  height: number;
  /** "Slide 3 of 12: Costs fell by a third". */
  label: string;
  /** A small picture of the slide: nothing in it is read out or can be reached. */
  small?: boolean;
  edit?: SlideEdit;
  /** Bars grow and lines draw when the slide comes up. */
  plays?: boolean;
  /** A picture did not arrive. */
  onPictureMissing?: (url: string) => void;
  missing?: ReadonlySet<string>;
  className?: string;
}

const pct = (n: number, of: number): string => `${Math.round((n / of) * 1e6) / 1e4}%`;

const placed = (box: Box, W: number, H: number): React.CSSProperties => ({ position: 'absolute', left: pct(box[0], W), top: pct(box[1], H), width: pct(box[2], W), height: pct(box[3], H) });

const RADII = { tl: '0 0 100% 0', tr: '0 0 0 100%', bl: '0 100% 0 0', br: '100% 0 0 0' } as const;

const EditableWords: React.FC<{ value: string; field: string; edit: SlideEdit }> = ({ value, field, edit }) => {
  const ref = React.useRef<HTMLSpanElement>(null);
  // The browser owns the words while they are being typed; React puts them in only when they change from outside.
  React.useLayoutEffect(() => {
    if (ref.current && ref.current.textContent !== value) ref.current.textContent = value;
  }, [value]);
  return (
    <span
      ref={ref}
      role="textbox"
      aria-label={`Edit: ${value}`}
      tabIndex={0}
      contentEditable
      suppressContentEditableWarning
      spellCheck
      className="deck-edit"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.currentTarget.textContent = value;
          e.currentTarget.blur();
        }
      }}
      onPaste={(e) => {
        // Words only: nothing of where they came from.
        e.preventDefault();
        const words = e.clipboardData.getData('text/plain').replace(/\s+/g, ' ');
        const at = window.getSelection();
        if (!at || !at.rangeCount) return;
        at.deleteFromDocument();
        at.getRangeAt(0).insertNode(document.createTextNode(words));
        at.collapseToEnd();
      }}
      onBlur={(e) => {
        const next = (e.currentTarget.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (next === value) e.currentTarget.textContent = value;
        else edit.onChange(field, next);
      }}
    />
  );
};

const Words: React.FC<{ item: SceneText; W: number; H: number; edit?: SlideEdit; small?: boolean }> = ({ item, W, H, edit, small }) => {
  const u = (n: number): string => `${Math.round((n / W) * 1e6) / 1e4}cqw`;
  const words = edit && item.field ? <EditableWords value={item.text} field={item.field} edit={edit} /> : item.href && !small ? <a href={item.href} target="_blank" rel="noopener noreferrer" tabIndex={-1} className="deck-source">{item.text}</a> : item.text;
  return (
    <div
      data-item={item.id}
      dir={item.rtl ? 'rtl' : 'ltr'}
      aria-hidden={item.role === 'mark' ? true : undefined}
      style={{
        ...placed(item.box, W, H),
        fontFamily: FACE_CSS[item.face],
        fontWeight: weightOf(item.face, item.bold),
        fontSize: u(item.size),
        lineHeight: u(item.line),
        color: item.ink,
        textAlign: item.align,
        whiteSpace: 'pre-line',
        overflowWrap: 'anywhere',
        ...(item.valign === 'top' ? {} : { display: 'flex', flexDirection: 'column', justifyContent: item.valign === 'middle' ? 'center' : 'flex-end' }),
      }}
    >
      {item.valign === 'top' ? words : <span>{words}</span>}
    </div>
  );
};

const point = (n: number): string => String(Math.round(n * 100) / 100);

/** A slice of a ring, clockwise from the top; `from` and `to` are parts of the whole. */
export const ringPath = (x: number, y: number, r: number, hole: number, from: number, to: number): string => {
  const end = to - from >= 1 ? from + 0.99999 : to;
  const at = (t: number, radius: number): string => `${point(x + Math.sin(t * 2 * Math.PI) * radius)} ${point(y - Math.cos(t * 2 * Math.PI) * radius)}`;
  const large = end - from > 0.5 ? 1 : 0;
  return `M${at(from, r)}A${point(r)} ${point(r)} 0 ${large} 1 ${at(end, r)}L${at(end, r * hole)}A${point(r * hole)} ${point(r * hole)} 0 ${large} 0 ${at(from, r * hole)}Z`;
};

const chartWords = (c: SceneChart): string =>
  c.series.map((s) => `${c.series.length > 1 ? `${s.name}: ` : ''}${c.labels.map((l, i) => `${l} ${writeNumber(s.values[i], c.number)}`).join(', ')}`).join('. ');

const ChartItem: React.FC<{ item: SceneChart; W: number; H: number; small?: boolean }> = ({ item, W, H, small }) => {
  const [x, y, w, h] = item.box;
  const [over, setOver] = React.useState<string | null>(null);
  const marks = React.useMemo(() => chartMarks(item), [item]);
  const name = (of: [number, number]): string => {
    const s = item.series[of[0]];
    return `${item.labels[of[1]]}${item.series.length > 1 ? `, ${s.name}` : ''}: ${writeNumber(s.values[of[1]], item.number)}`;
  };
  const tell = (of: [number, number]): React.SVGProps<SVGElement> => (small ? {} : { onPointerEnter: () => setOver(name(of)), onPointerLeave: () => setOver(null) });
  const dim = (of: [number, number]): number => (over && over !== name(of) ? 0.45 : 1);
  return (
    <div data-item={item.id} style={placed(item.box, W, H)}>
      <svg viewBox={`${x} ${y} ${w} ${h}`} className={cn('deck-chart', item.across && 'deck-chart-across')} role="img" aria-label={chartWords(item)} style={{ display: 'block', width: '100%', height: '100%', overflow: 'visible', fontFamily: FACE_CSS[item.face] }}>
        {marks.map((m, i) => {
          switch (m.mark) {
            case 'rect':
              return <rect key={i} className="deck-bar" x={point(m.x)} y={point(m.y)} width={point(Math.max(0, m.w))} height={point(Math.max(0, m.h))} fill={m.ink} opacity={dim(m.of)} style={{ '--i': m.of[1] } as React.CSSProperties} {...(tell(m.of) as React.SVGProps<SVGRectElement>)} />;
            case 'rule':
              return <line key={i} x1={point(m.x1)} y1={point(m.y1)} x2={point(m.x2)} y2={point(m.y2)} stroke={m.ink} strokeWidth={m.wide} />;
            case 'path':
              return <polyline key={i} className="deck-line" points={m.points.map((p) => p.map(point).join(',')).join(' ')} fill="none" stroke={m.ink} strokeWidth={m.wide} strokeLinejoin="round" strokeLinecap="round" pathLength={1} />;
            case 'dot':
              return <circle key={i} className="deck-dot" cx={point(m.x)} cy={point(m.y)} r={over === name(m.of) ? m.r * 1.7 : m.r} fill={m.ink} stroke={m.rim} strokeWidth={1.25} {...(tell(m.of) as React.SVGProps<SVGCircleElement>)} />;
            case 'arc':
              return <path key={i} className="deck-arc" d={ringPath(m.x, m.y, m.r, m.hole, m.from, m.to)} fill={m.ink} stroke={m.rim} strokeWidth={1.5} opacity={dim(m.of)} style={{ '--i': m.of[1] } as React.CSSProperties} {...(tell(m.of) as React.SVGProps<SVGPathElement>)} />;
            default:
              return <text key={i} x={point(m.x)} y={point(m.y)} fontSize={item.size} fontWeight={weightOf(item.face, m.bold)} fill={m.ink} textAnchor={m.anchor} style={{ pointerEvents: 'none' }}>{m.text}</text>;
          }
        })}
        {over && item.type === 'share' && (
          <text x={point(x + item.plot[0] + item.plot[2] / 2)} y={point(y + item.plot[1] + item.plot[3] / 2 + 5)} fontSize={14} fontWeight={weightOf(item.face, true)} fill={item.ink} textAnchor="middle" style={{ pointerEvents: 'none' }}>{over.split(': ').pop()}</text>
        )}
      </svg>
      {over && item.type !== 'share' && !item.showValues && <div className="deck-tip" style={{ color: item.ink, background: item.paper, borderColor: item.rule, fontFamily: FACE_CSS[item.face] }}>{over}</div>}
    </div>
  );
};

const TableItem: React.FC<{ item: SceneTable; W: number; H: number; edit?: SlideEdit; small?: boolean }> = ({ item, W, H, edit }) => {
  const u = (n: number): string => `${Math.round((n / W) * 1e6) / 1e4}cqw`;
  const total = item.cols.reduce((a, b) => a + b, 0);
  return (
    <div data-item={item.id} style={{ ...placed(item.box, W, H), fontFamily: FACE_CSS[item.face], fontSize: u(item.size), lineHeight: u(item.line) }}>
      <table className="deck-table" style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
        <colgroup>{item.cols.map((c, i) => <col key={i} style={{ width: pct(c, total) }} />)}</colgroup>
        <tbody>
          {item.rows.map((row, ri) => (
            <tr key={ri} style={{ height: u(item.heights[ri]) }}>
              {row.map((cell, ci) => {
                const Tag = cell.field?.startsWith('table.head') ? 'th' : 'td';
                const isHead = Tag === 'th';
                return (
                  <Tag key={ci} dir={cell.rtl ? 'rtl' : 'ltr'} style={{ padding: `0 ${u(item.pad[1])}`, verticalAlign: 'middle', textAlign: cell.align, color: cell.ink, fontWeight: weightOf(item.face, cell.bold), overflowWrap: 'anywhere', boxShadow: `inset 0 -${u(isHead ? 1.5 : 0.75)} 0 ${isHead ? item.headRule : item.rule}` }}>
                    {edit && cell.field ? <EditableWords value={cell.text} field={cell.field} edit={edit} /> : cell.text}
                  </Tag>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export const SlideView: React.FC<SlideViewProps> = ({ scene, width: W, height: H, label, small, edit, plays, onPictureMissing, missing, className }) => {
  const draw = (item: SceneItem): React.ReactNode => {
    switch (item.kind) {
      case 'shape':
        return (
          <div
            key={item.id}
            data-item={item.id}
            aria-hidden="true"
            style={{ ...placed(item.box, W, H), background: item.fill, ...(item.shape === 'ellipse' ? { borderRadius: '50%' } : item.shape === 'quarter' && item.corner ? { borderRadius: RADII[item.corner] } : item.shape === 'round' ? { borderRadius: `${((item.radius ?? 6) / W) * 100}cqw` } : {}) }}
          />
        );
      case 'picture':
        return (
          <div key={item.id} data-item={item.id} style={{ ...placed(item.box, W, H), background: scene.paper }}>
            {!missing?.has(item.url) && <img src={small && item.thumb ? item.thumb : item.url} alt={small ? '' : item.alt} draggable={false} loading="lazy" decoding="async" onError={() => onPictureMissing?.(item.url)} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
          </div>
        );
      case 'chart':
        return <ChartItem key={item.id} item={item} W={W} H={H} small={small} />;
      case 'table':
        return <TableItem key={item.id} item={item} W={W} H={H} edit={edit} small={small} />;
      default:
        return <Words key={item.id} item={item} W={W} H={H} edit={edit} small={small} />;
    }
  };
  const back = scene.items.filter((i) => i.layer === 'back');
  const front = scene.items.filter((i) => i.layer === 'front');
  return (
    <div
      className={cn('deck-slide', plays && 'deck-plays', edit && 'deck-editing', className)}
      style={{ aspectRatio: `${W} / ${H}`, background: scene.paper }}
      {...(small ? { 'aria-hidden': true } : { role: 'group', 'aria-roledescription': 'slide', 'aria-label': label })}
    >
      {back.map(draw)}
      {front.map(draw)}
    </div>
  );
};
