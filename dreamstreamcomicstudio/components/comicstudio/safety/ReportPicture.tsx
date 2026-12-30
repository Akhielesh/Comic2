// Report this picture: the page and cover menus' way to report a drawing in your own comic (docs/ios/README.md § 2.2).
// The public report's form, sent to the creator's own route. It draws, charges and changes nothing. Part of the board and
// not fetched on the tap: a fetch that fails without a connection would take the board with it.

import React from 'react';
import type { RenderTarget } from '../../../shared/comic/doc';
import { reportPicture } from '../studioApi';
import { ReportDialog } from './ReportDialog';

export interface ReportPictureProps {
  projectId: string;
  /** The page or the cover the menu was about. */
  target: RenderTarget;
  onClose(): void;
}

export const ReportPicture: React.FC<ReportPictureProps> = ({ projectId, target, onClose }) => (
  <ReportDialog
    own
    open
    slug={projectId}
    title="Report this picture"
    onClose={onClose}
    submit={(id, { reason, note }) => reportPicture(id, { target, reason, ...(note ? { note } : {}) })}
  />
);
