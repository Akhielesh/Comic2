// Stream Studio's mark, from the one source of all four DreamStream marks (shared/brand/marks.ts, docs/design/brand.md).
// Drawn in the ink of whatever it sits in, never the accent, so it follows light and dark by itself. The splash in
// live.html, painted before any script, holds a copy (liveHtml.unit.test.ts).
import React from 'react';
import { BrandMark } from '@/components/brand/BrandMark';

export function StreamStudioMark({ size = 28, className }: { size?: number; className?: string }) {
  return <BrandMark mark="stream" title="Stream Studio" size={size} className={className} />;
}

/** Mark + wordmark, the standard lockup for top bars and the side rail. */
export function StreamStudioLogo({ size = 28, wordmark = true, className }: { size?: number; wordmark?: boolean; className?: string }) {
  return (
    <span className={className} style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      <StreamStudioMark size={size} />
      {wordmark && (
        <span className="logo-text" style={{ whiteSpace: 'nowrap' }}>
          Stream <span className="sub">Studio</span>
        </span>
      )}
    </span>
  );
}
