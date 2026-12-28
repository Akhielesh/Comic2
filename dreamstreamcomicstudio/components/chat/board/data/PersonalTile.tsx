import React from 'react';
import type { PersonalTileProps } from '../slots';

/** Tools drawn by PersonalTile instead of a live read. */
export const PERSONAL_TOOLS: ReadonlySet<string> = new Set(['my_money', 'my_trip', 'my_holdings', 'my_kitchen', 'my_study', 'my_habits', 'my_pad', 'important_mail']);

export const PersonalTile: React.FC<PersonalTileProps> = () => null;
