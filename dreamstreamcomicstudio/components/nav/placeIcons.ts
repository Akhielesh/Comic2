// One line icon per place that is no studio, the same wherever the place is listed (the studio menu, the panel inside a
// comic). The studios show their own marks instead (STUDIO_MARK in places.ts).
import { Cpu, Image as ImageIcon, LibraryBig, type LucideIcon } from 'lucide-react';
import type { PlaceId, StudioPlace } from './places';

export const PLACE_ICON: Readonly<Record<Exclude<PlaceId, StudioPlace>, LucideIcon>> = {
  images: ImageIcon,
  library: LibraryBig,
  models: Cpu
};
