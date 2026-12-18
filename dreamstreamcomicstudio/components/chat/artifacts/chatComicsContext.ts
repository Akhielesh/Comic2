// dr-chatlink: the person's own project list, as Chat already has it (AIChatPlatform's `projects`), so a comic status
// card shows the cover and the freshest status of the same comic without a request of its own. Absent outside the
// chat (the Gallery): cards fall back to their snapshot.
import { createContext } from 'react';
import type { Project } from '../../../types';

export const ChatComicsContext = createContext<readonly Project[] | null>(null);
