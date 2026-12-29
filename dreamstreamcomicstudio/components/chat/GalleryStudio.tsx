import React, { Suspense, lazy, useState } from 'react';
import { useIsAdmin } from '../../hooks/useIsAdmin';
import { Skeleton } from '../ds/Skeleton';
import { Switch } from '../ds/Switch';
import { GALLERY_DEMOS } from './ComponentGallery';
import { WidgetWall } from './gallery/WidgetWall';
import { CANVAS_BG, MUTED } from './studioDesign';

// The Gallery page: the wall of live widgets, for everyone. Admins get a switch to the developer view (sources,
// payloads and example calls), which is a chunk of its own.

const DeveloperGallery = lazy(() => import('./gallery/DeveloperGallery'));

export interface GalleryStudioProps {
  sidebarControl?: React.ReactNode;
  /** Opens a chat with this prompt in the message box. It is not sent. */
  onTry?: (prompt: string) => void;
}

export const GalleryStudio: React.FC<GalleryStudioProps> = ({ sidebarControl, onTry }) => {
  const isAdmin = useIsAdmin();
  const [developer, setDeveloper] = useState(false);
  const toggle = isAdmin ? (
    <label className={`flex shrink-0 cursor-pointer items-center gap-2 text-[13px] leading-5 coarse:min-h-11 ${MUTED}`}>
      <span className="hidden sm:inline">Developer</span>
      <Switch checked={developer} onCheckedChange={setDeveloper} aria-label="Developer view" />
    </label>
  ) : null;
  if (developer && isAdmin) {
    return (
      <Suspense fallback={<div className="p-4 sm:p-6"><Skeleton className="h-64 w-full" /></div>}>
        <DeveloperGallery sidebarControl={sidebarControl} actions={toggle} onTry={onTry} />
      </Suspense>
    );
  }
  return (
    <div className={`min-h-full w-full ${CANVAS_BG}`}>
      <WidgetWall title="Gallery" demos={GALLERY_DEMOS} onTry={onTry} lead={sidebarControl} actions={toggle} />
    </div>
  );
};

export default GalleryStudio;
