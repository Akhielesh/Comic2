// "Who can read it?" (PUB-1; docs/features/publishing-releases.md): the Publish sheet's first choice, two picture tiles
// over the Share sheet's own visibility values, so a publish sends exactly the request it always did.
//   - 'unlisted': "Anyone with the link" — "Family & friends" for a kid, a handmade book or a young creator, where it is
//     already chosen when the sheet opens;
//   - 'public': "Everyone", listed in the Library once its PG-13 check passes (a young creator's grown-up check first).
// A kid's tiles say what happens in their own words ("Share with my family", "Put it in the Library"), never "visibility"
// or "unlisted". The tiles are a radiogroup (ds PresetGrid): arrow keys move and choose, mirrored right to left.

import React from 'react';
import { Globe2, Link2, Users } from 'lucide-react';
import { PresetGrid } from '../../ds/PresetGrid';

export type Who = 'unlisted' | 'public';

export interface WhoTilesProps {
  value: Who | null;
  onChange(value: Who): void;
  /** The link reads as a family link (a kid, a handmade book, a young creator). */
  family: boolean;
  /** A kid's words (caps.simple or a young creator). */
  kid: boolean;
  /** A grown-up checks before the Library (a young creator). */
  grownUpFirst: boolean;
  disabled?: boolean;
}

/** The tiles' words, by who is publishing (exported for the tests and the Gallery). */
export const whoWords = (family: boolean, kid: boolean, grownUpFirst: boolean): Record<Who, { label: string; hint: string }> =>
  kid
    ? {
        unlisted: { label: 'Share with my family', hint: 'Only the people you send it to can read it.' },
        public: { label: 'Put it in the Library', hint: grownUpFirst ? 'Everyone can find it. A grown-up checks first.' : 'Everyone can find it in the Library.' }
      }
    : {
        unlisted: { label: family ? 'Family & friends' : 'Anyone with the link', hint: 'Anyone with the link can read it; it isn’t listed or searchable.' },
        public: { label: 'Everyone', hint: 'Listed in the Library, with a link to share. Checked for PG-13 before it’s listed.' }
      };

const TileArt: React.FC<{ icon: React.ReactNode }> = ({ icon }) => (
  <span className="flex h-full w-full items-center justify-center bg-[var(--ds-surface-soft)] text-[var(--ds-ink)] [&_svg]:size-7">{icon}</span>
);

export const WhoTiles: React.FC<WhoTilesProps> = ({ value, onChange, family, kid, grownUpFirst, disabled }) => {
  const words = whoWords(family, kid, grownUpFirst);
  return (
    <PresetGrid<Who>
      label="Who can read it"
      columns={2}
      aspect="16 / 7"
      wrapLabels
      value={value}
      onChange={onChange}
      options={[
        { value: 'unlisted', label: words.unlisted.label, hint: words.unlisted.hint, disabled, art: <TileArt icon={family || kid ? <Users aria-hidden /> : <Link2 aria-hidden />} /> },
        { value: 'public', label: words.public.label, hint: words.public.hint, disabled, art: <TileArt icon={<Globe2 aria-hidden />} /> }
      ]}
    />
  );
};

export default WhoTiles;
