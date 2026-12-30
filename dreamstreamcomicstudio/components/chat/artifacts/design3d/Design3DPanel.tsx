import React, { useMemo } from 'react';
import type { Design3DArtifact } from '../../../../apiTypes';
import { normalizeDesignData } from '../../../../shared/design3d/normalize';
import { Design3DWorkspace } from './Design3DWorkspace';
import { useDesignSummary } from './useDesignSummary';

// The design beside the chat: the same workspace as the card, filling the chat's side panel and live from the
// start. The panel shows the newest version, so the model keeps changing in front of the person while they talk.

const Workspace: React.FC<{ data: Design3DArtifact }> = ({ data }) => {
  const summary = useDesignSummary(data);
  return <Design3DWorkspace data={data} summary={summary} layout="panel" />;
};

const Design3DPanel: React.FC<{ data: Design3DArtifact }> = ({ data: raw }) => {
  const data = useMemo(() => normalizeDesignData(raw), [raw]);
  if (!data) return <p className="p-4 text-[13px] text-[var(--ds-muted)]">This design has no parts to show.</p>;
  return <Workspace data={data} />;
};

export default Design3DPanel;
