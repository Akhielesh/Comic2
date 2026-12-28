// New comic's two start forms weigh as much as My comics itself, so the list shows without them: they are fetched once
// the page has settled, or when a pointer reaches New comic, and drawn in the same frame when they are already here.

import React from 'react';
import { codeAhead } from '../../../services/lazyImportWithRetry';

type Code = typeof import('./startFormsCode');

export const startForms = codeAhead<Code>(() => import('./startFormsCode'));

export const SimpleStart = (props: React.ComponentProps<Code['SimpleStart']>) => React.createElement(startForms.read().SimpleStart, props);
export const ComicIdeaForm = (props: React.ComponentProps<Code['ComicIdeaForm']>) => React.createElement(startForms.read().ComicIdeaForm, props);
