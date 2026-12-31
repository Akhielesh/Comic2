import React from 'react';
import { BrandMark } from '../brand/BrandMark';
import { PLACE_ICON } from './placeIcons';
import { isStudioPlace, STUDIO_MARK, type PlaceId } from './places';

/**
 * What stands before a place's name in the studio menu: a studio's own mark, or a line icon. One 20 px column in the
 * row's ink, the line icon a pixel smaller all round, so solid and outline weigh the same.
 */
export function PlaceIcon({ place }: { place: PlaceId }): React.ReactElement {
  if (isStudioPlace(place)) return <BrandMark mark={STUDIO_MARK[place]} size={20} className="size-5 shrink-0" />;
  const Icon = PLACE_ICON[place];
  return <Icon aria-hidden="true" className="size-5 shrink-0 p-px" />;
}
