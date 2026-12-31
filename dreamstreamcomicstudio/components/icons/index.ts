// The app's icon set. How to use it and how to add an icon: docs/design/icons.md.
//
// Drawing an icon costs the drawings; asking for one by meaning adds the words. Import from './meaning' and './svg'
// directly where only one of them is needed.

export { Icon, iconComponent, PinIcon, type IconProps, type NamedIcon, type PinIconProps } from './Icon';
export { ICON_NAMES, ICON_SETS, ICONS, isIconName, type IconName } from './registry';
export { ICON_CATEGORIES, type IconCategory, type IconDrawing, type IconMotion } from './types';
export { iconSvg, pinSvg, STROKE, strokeFor, type IconSvgOptions, type PinSvgOptions } from './svg';
export {
  categoryOf,
  iconFor,
  iconForFile,
  iconForMode,
  iconForPlace,
  iconForProduct,
  iconForWeather,
  iconForWords,
  searchIcons,
  wordsFor,
  type Meaning
} from './meaning';
