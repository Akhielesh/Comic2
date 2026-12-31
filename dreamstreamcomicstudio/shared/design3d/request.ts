// What a page sends back with the next turn so the design can be changed, kept apart from the tool that makes
// designs: the browser needs only this, and never loads the component library.

import type { DesignScene } from './spec.js';

/** The scene alone, without the marks of the version it was shown with. A component goes back as itself: its parts are made again from it. */
export const requestDesignOf = (data: DesignScene): DesignScene => {
  const known = new Set((data.components ?? []).map((c) => c.id));
  return {
    title: data.title,
    ...(data.summary ? { summary: data.summary } : {}),
    units: 'mm',
    parts: data.parts.filter((p) => !p.of || !known.has(p.of)),
    ...(data.components?.length ? { components: data.components } : {}),
    ...(data.object ? { object: data.object } : {}),
    version: data.version,
    ...(data.environment ? { environment: data.environment } : {})
  };
};
