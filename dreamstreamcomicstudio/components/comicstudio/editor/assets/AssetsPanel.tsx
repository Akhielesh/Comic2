// The Pro workspace's Assets panel (PE-ASSETS; fn-effects): the same Effects picker the easy editor's drawer shows, on the
// page being edited. Mounted lazily by the shell (useProEditor partModule → loadPanel); every edit is free.

import React from 'react';
import type { ProPanelProps } from '../useProEditor';
import { languageSpec } from '../../../../shared/comic/languages';
import { EffectsPicker } from './EffectsPicker';

export const Panel: React.FC<ProPanelProps> = ({ studio, sourceDoc, sourcePage, editionLang, selectLayers }) => (
  <EffectsPicker
    studio={studio}
    doc={sourceDoc}
    page={sourcePage}
    {...(editionLang ? { editionLang, sourceName: languageSpec(sourceDoc.format.language)?.english || sourceDoc.format.language } : {})}
    onSelectLayer={(id) => selectLayers([id])}
    testId="pro-assets-panel"
  />
);

export default Panel;
