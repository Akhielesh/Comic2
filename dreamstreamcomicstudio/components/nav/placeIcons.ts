// One icon per place, the same wherever the place is listed (the studio menu, the panel inside a comic).
import { BookOpen, Cpu, Image as ImageIcon, LibraryBig, MessageSquare, Radio, type LucideIcon } from 'lucide-react';
import type { PlaceId } from './places';

export const PLACE_ICON: Readonly<Record<PlaceId, LucideIcon>> = {
  comics: BookOpen,
  images: ImageIcon,
  chat: MessageSquare,
  stream: Radio,
  library: LibraryBig,
  models: Cpu
};
