// Rich-output Primitive Kit — the shared building blocks every artifact card (and
// any AI-authored component) composes. Import from '@/components/chat/artifacts/kit'
// to get the house style, charts, and formatters for free.

export { Surface, SurfaceTitle, SurfaceSubtitle, Expandable } from './Surface';
export { DensityProvider, useDensity, useCompact } from './density';
export type { WidgetDensity } from './density';
export { LiveDataContext, useLiveData } from './liveData';
export type { LiveDataApi } from './liveData';
export { Chart } from './Chart';
export type { ChartPoint, Candle, ChartVariant, ChartReading } from './Chart';
export { Sparkline } from './Sparkline';
export type { SparkReading } from './Sparkline';
export { MultiLineChart } from './MultiLineChart';
export type { PlotLine } from './MultiLineChart';
export { BarPlot } from './BarPlot';
export { ScatterPlot } from './ScatterPlot';
export { PiePlot } from './PiePlot';
export { SeriesLegend } from './SeriesLegend';
export { spreadMarks } from './plot';
export { ChartTooltip } from './ChartTooltip';
export type { TooltipRow } from './ChartTooltip';
export { NumberRoll } from './NumberRoll';
export { useScrub } from './useScrub';
export { useChartMorph } from './useChartMorph';
export { timeLabel, timeTicks, parseDate } from './timeAxis';
export type { AxisTick } from './timeAxis';
export { useWidgetView } from './viewState';
export { useMeasure } from './measure';
export { useCoarsePointer } from './useCoarsePointer';
export { RadialGauge, LinearGauge, Compass, SunArc } from './Gauges';
export { RangeTabs } from './RangeTabs';
export { SymbolLogo, symbolLogoSources } from './SymbolLogo';
export type { SymbolLogoProps } from './SymbolLogo';
export { WeatherIcon, weatherKind } from './WeatherIcon';
export type { WeatherIconProps, WeatherKind } from './WeatherIcon';
export { DOMAIN_ICONS } from './DomainIcons';
export type { DomainIconDef, IconProps } from './DomainIcons';
export { useCountUp, useMountFlag } from './motion';
export { TrendPill, Badge, Chip } from './Pills';
export { resolveTheme, withAlpha, PALETTES, BULL, BEAR, NEUTRAL } from './theme';
export type { PaletteName, Palette, ThemeInput, ResolvedTheme } from './theme';
export { compactNumber, formatPrice, formatPriceCompact, formatPercent, formatSigned, relativeTime, shortDate } from './format';
export { safeHref } from './format';
export { DetailPopover, anchorFromEvent } from './DetailPopover';
export type { PopoverAnchor } from './DetailPopover';
