// Client feature module "confidence" (pro plan §10 Wave 3; C4 CHECKS): what lets the owner trust a page before paying for
// it. Its first part is "Read the plan" (dr-storyboard): the reader's Storyboard mode, planned pages read before they
// are drawn (storyboardModel, StoryboardPage, StoryboardReader; docs/features/comic-reader.md § Storyboard).
//
// Nothing here registers: the storyboard needs no card, tab, header slot or admin section of its own. Its ways in are
// one client action, `open_reader { storyboard: true }`, offered by the plan card, the Pages tab and the Read tab, and
// the Read tab loads StoryboardReader on first use. So features.ts still leaves this module out of featureModules().
// Later parts (checks, What happens, the redraw tray, status copy; pro plan §4.6) add their registrations here.

import type { FeatureModule } from '../extensions';

export const feature: FeatureModule = {};
