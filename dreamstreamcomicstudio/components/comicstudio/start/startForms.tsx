// New comic weighs as much as My comics itself, so the list shows without it: it is fetched once the page has settled, or
// when a pointer reaches New comic, and drawn in the same frame when it is already here.

import React from 'react';
import { codeAhead } from '../../../services/lazyImportWithRetry';

type Code = typeof import('./startFormsCode');

export const startForms = codeAhead<Code>(() => import('./startFormsCode'));

export const StartComicScreen = (props: React.ComponentProps<Code['StartComicScreen']>) => React.createElement(startForms.read().StartComicScreen, props);
