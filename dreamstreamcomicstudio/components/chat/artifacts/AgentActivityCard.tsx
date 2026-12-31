// The lookups behind an answer while it is being made, and after: what is being checked now, what came back, how long.
import React, { useCallback } from 'react';
import type { AgentActivityArtifact } from '../../../apiTypes';
import { WorkCard } from './data/WorkCard';
import { readSteps } from './data/workModel';

export const AgentActivityCard: React.FC<{ data: AgentActivityArtifact }> = ({ data }) => <WorkCard read={useCallback((now: number) => readSteps(data, now), [data])} />;
