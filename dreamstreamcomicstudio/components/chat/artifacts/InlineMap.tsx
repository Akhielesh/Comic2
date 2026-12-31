import React, { useState } from 'react';
import type { MapArtifact } from '../../../apiTypes';
import type { MapView } from '../map/MapCanvas';
import MapPanel, { type MapPanelProps } from '../MapPanel';
import { ExpandLightbox } from './kit/ExpandLightbox';

/**
 * A map in an answer or a card. It opens larger over the page it is on, on the same spot, and only one of the two is a
 * live map at a time. `radar` puts live rain over it (the weather card).
 */
export const InlineMap: React.FC<{ data: MapArtifact; height?: number; radar?: boolean } & Pick<MapPanelProps, 'open' | 'onOpen' | 'focused' | 'onFocus' | 'quiet'>> = ({ data, height = 220, ...rest }) => {
  const [expanded, setExpanded] = useState(false);
  const [view, setView] = useState<MapView | null>(null);
  if (!data?.markers?.length) return null;
  return (
    <>
      <MapPanel data={data} height={height} {...rest} view={view} onView={setView} paused={expanded} onExpand={() => setExpanded(true)} />
      {expanded && (
        <ExpandLightbox title={data.title || 'Map'} onClose={() => setExpanded(false)}>
          <div className="h-[78vh] overflow-hidden rounded-[var(--ds-radius-panel)] border border-[var(--ds-hairline)]">
            <MapPanel data={data} {...rest} quiet={false} whole view={view} onView={setView} />
          </div>
        </ExpandLightbox>
      )}
    </>
  );
};
