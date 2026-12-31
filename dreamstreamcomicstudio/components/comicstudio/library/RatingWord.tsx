import React from 'react';
import { RATING_LABEL, type ContentRating } from '../../../shared/comic/safety';

/** A comic's rating as the first word of a shelf's quiet line ("PG · 15 pages"); nothing for an unrated comic. */
export const RatingWord: React.FC<{ rating?: ContentRating }> = ({ rating }) =>
  rating ? <><span data-rating={rating} title={RATING_LABEL[rating].blurb}><span className="sr-only">Rated</span> {rating}</span>{' · '}</> : null;
