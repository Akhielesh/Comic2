// Client-patch sanitizer for a page's pins (VIS-3; docs/features/direct.md § Point and say). The `page` op carries the
// whole list (Page.pins); this keeps exactly what may be stored:
//   - at most PIN_LIMITS.perPage pins, each id a safe id, once;
//   - the centre clamped onto the page (0..1) and the radius into PIN_LIMITS' bounds;
//   - the words on one line, at most PIN_LIMITS.text characters (the safety patch screen then reads them with every
//     other op's text, and the prompt passes them through safeText when a fix sends them);
//   - a panel only when it is on this page; a doodle only when it is one of this page's guides (guides arrive only
//     through the refs route, never in a patch).
// Anything else in a pin is dropped. A list that is not a list is refused; an empty list clears the pins.

import { normalizePagePins, PIN_LIMITS, type Page, type PagePin } from '../../../../shared/comic/doc.js';

/** The pins to store, [] to clear them, or undefined when the value is not a list of pins at all (refused). */
export function sanitizePins(raw: unknown, page: Pick<Page, 'panels' | 'guides'>): PagePin[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  if (raw.length > PIN_LIMITS.perPage * 4) return undefined;
  const pins = normalizePagePins(raw, page.panels.map((p) => p.id)) ?? [];
  const guides = new Set((page.guides ?? []).map((g) => g.path));
  return pins.map((p) => {
    if (!p.guide || guides.has(p.guide)) return p;
    const rest = { ...p };
    delete rest.guide;
    return rest;
  });
}
