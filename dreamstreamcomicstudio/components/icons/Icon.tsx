import React, { forwardRef } from 'react';
import type { IconName } from './registry';
import { inPin, layersOf, PIN_BODY, PIN_BOX, STROKE, strokeFor, TONE_OPACITY } from './svg';
import './icons.css';

export interface IconProps extends Omit<React.SVGProps<SVGSVGElement>, 'name' | 'ref' | 'children'> {
  /** Which icon. To pick one from data, use `iconFor` in ./meaning. */
  name: IconName;
  /** Pixels (16, 20, 24 or 48 look best), or any CSS length. A size class such as `h-4 w-4` wins over it. */
  size?: number | string;
  /** 'hover' moves it under the pointer or the keyboard, 'working' for as long as it is shown. Off under reduced motion. */
  motion?: 'none' | 'hover' | 'working';
  /** What a screen reader says. Leave it out when there are words beside the icon. */
  title?: string;
  /** Fills the closed shapes softly. The fill follows the text colour, or `--icon-tone` when that is set. */
  tone?: boolean;
  /** Crosses it out: no pets, no parking, sound off. */
  off?: boolean;
  /** Accepted so an icon can stand where an older icon component stood. The line here is always on the grid. */
  absoluteStrokeWidth?: boolean;
}

/** One icon from the app's own set. It takes the colour of the text around it. */
export const Icon = /* @__PURE__ */ forwardRef<SVGSVGElement, IconProps>(function Icon(
  { name, size = 24, motion = 'none', title, tone = false, off = false, strokeWidth, absoluteStrokeWidth: _unused, style, ...rest },
  ref
) {
  const layers = layersOf(name, off);
  if (!layers) return null;
  const { move } = layers;
  const moving = move && motion !== 'none' ? move : undefined;
  const line = layers.line + (move && !moving && !move.dash ? move.line : '');
  const solid = layers.solid + (move && !moving ? move.solid : '');
  const soft = (d?: string) => (tone && d ? <path d={d} fill="var(--icon-tone, currentColor)" fillOpacity={`var(--icon-tone-opacity, ${TONE_OPACITY})`} stroke="none" /> : null);
  const dashed = move?.dash ? move.dash.join(' ') : undefined;
  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth ?? strokeFor(size)}
      strokeLinecap="round"
      strokeLinejoin="round"
      data-icon={name}
      data-icon-motion={moving ? motion : undefined}
      focusable="false"
      {...(title ? { role: 'img', 'aria-label': title } : rest['aria-label'] || rest['aria-labelledby'] ? { role: 'img' } : { 'aria-hidden': true })}
      {...rest}
      style={{ flexShrink: 0, ...style }}
    >
      {title ? <title>{title}</title> : null}
      {soft(layers.fill ?? (moving ? undefined : move?.fill))}
      {line ? <path d={line} /> : null}
      {solid ? <path d={solid} fill="currentColor" stroke="none" /> : null}
      {move?.dash && !moving ? <path d={move.line} strokeDasharray={dashed} /> : null}
      {moving ? (
        <g
          className={`icon-move icon-${moving.as}`}
          strokeDasharray={dashed}
          style={
            {
              ...(moving.at ? { transformOrigin: `${moving.at[0]}px ${moving.at[1]}px` } : null),
              ...(moving.dash ? { '--icon-dash': moving.dash[0] + moving.dash[1] } : null)
            } as React.CSSProperties
          }
        >
          {soft(moving.fill)}
          {moving.line ? <path d={moving.line} pathLength={moving.as === 'trace' ? 1 : undefined} /> : null}
          {moving.solid ? <path d={moving.solid} fill="currentColor" stroke="none" /> : null}
        </g>
      ) : null}
    </svg>
  );
});

export type NamedIcon = React.ForwardRefExoticComponent<Omit<IconProps, 'name'> & React.RefAttributes<SVGSVGElement>>;
const named = /* @__PURE__ */ new Map<IconName, NamedIcon>();

/**
 * One icon as a component of its own, for the maps and props that take a component. It is the same component every time,
 * so it is safe to call while rendering, and it fits where a Lucide icon is expected.
 */
export const iconComponent = (name: IconName): NamedIcon => {
  let Named = named.get(name);
  if (!Named) {
    Named = forwardRef<SVGSVGElement, Omit<IconProps, 'name'>>((props, ref) => <Icon ref={ref} name={name} {...props} />);
    Named.displayName = `Icon(${name})`;
    named.set(name, Named);
  }
  return Named;
};

export interface PinIconProps extends Omit<React.SVGProps<SVGSVGElement>, 'name' | 'ref' | 'children'> {
  /** The icon inside the pin: `iconForPlace(category)`. */
  name: IconName;
  /** Height in pixels. The tip of the pin is the middle of its bottom edge. */
  size?: number;
  title?: string;
}

/**
 * A map pin with any icon inside it. The pin takes the text colour; the icon and the thin edge take `--icon-pin-ink`, or
 * the page colour when that is not set.
 */
export const PinIcon: React.FC<PinIconProps> = ({ name, size = 40, title, style, ...rest }) => {
  const icon = inPin(name);
  const ink = 'var(--icon-pin-ink, var(--ds-canvas))';
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={Math.round((size * PIN_BOX.width) / PIN_BOX.height)}
      height={size}
      viewBox={`0 0 ${PIN_BOX.width} ${PIN_BOX.height}`}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      data-icon={name}
      focusable="false"
      {...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}
      {...rest}
      style={{ flexShrink: 0, ...style }}
    >
      {title ? <title>{title}</title> : null}
      <path d={PIN_BODY} fill="currentColor" stroke={ink} strokeWidth={1.5} />
      {icon ? (
        <g stroke={ink} strokeWidth={STROKE}>
          <path d={icon.line} />
          {icon.solid ? <path d={icon.solid} fill={ink} stroke="none" /> : null}
        </g>
      ) : null}
    </svg>
  );
};
