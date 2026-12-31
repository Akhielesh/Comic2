import React, { useEffect, useState } from 'react';
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../../ds/Menu';
import { IconButton } from '../../../ds/IconButton';
import { announce } from '../../../ds/announce';
import { Icon } from '../../../icons';
import { copyText, saveCsv, takePicture, toTsv, type Grid, type PictureWords } from './saveData';

/** Copy or save what the card shows: the numbers for a sheet, a file, and a picture where there is a drawing. */
export const TakeAway: React.FC<{
  grid: () => Grid;
  stem: string;
  /** The drawing as it stands now, when the card has one. */
  picture?: () => { svg: SVGSVGElement | null; words: PictureWords };
}> = ({ grid, stem, picture }) => {
  const [said, setSaid] = useState<string | null>(null);
  useEffect(() => {
    if (!said) return;
    const timer = window.setTimeout(() => setSaid(null), 2400);
    return () => window.clearTimeout(timer);
  }, [said]);
  const tell = (words: string) => {
    setSaid(words);
    announce(words);
  };
  const asPicture = async () => {
    const { svg, words } = picture!();
    const result = svg ? await takePicture(svg, words, stem) : 'failed';
    tell(result === 'copied' ? 'Picture copied' : result === 'saved' ? 'Picture saved' : 'The picture could not be made');
  };
  return (
    <span className="-my-1.5 inline-flex shrink-0 items-center gap-1.5">
      {said ? <span aria-hidden="true" className="ds-fade-in text-xs leading-4 text-[var(--ds-muted)]">{said}</span> : null}
      <Menu>
        <MenuTrigger asChild>
          <IconButton label="Copy or save" variant="ghost" size="default">
            <Icon name={said ? 'check' : 'download'} size={16} />
          </IconButton>
        </MenuTrigger>
        <MenuContent align="end">
          {picture ? (
            <MenuItem onSelect={() => void asPicture()}>
              <Icon name="image" size={16} />
              Copy as a picture
            </MenuItem>
          ) : null}
          <MenuItem onSelect={() => void copyText(toTsv(grid())).then((ok) => tell(ok ? 'Numbers copied' : 'This browser did not allow copying'))}>
            <Icon name="copy" size={16} />
            Copy the numbers
          </MenuItem>
          <MenuItem
            onSelect={() => {
              saveCsv(grid(), stem);
              tell('File saved');
            }}
          >
            <Icon name="table" size={16} />
            Save as CSV
          </MenuItem>
        </MenuContent>
      </Menu>
    </span>
  );
};
