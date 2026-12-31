// The name of a place, a hotel, a carrier or a festival, as it is written where it comes from. Arabic and Hebrew run
// from right to left, and in a line of English they would pull the number behind them to their other side ("2 nights"
// before the town, or the nights of one town beside the next). Set apart, a name keeps to itself.
import React from 'react';

export const PlaceName: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => <bdi className={className}>{children}</bdi>;
