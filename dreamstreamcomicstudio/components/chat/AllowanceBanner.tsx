import React, { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import {
  dismissThreshold,
  highestCrossedThreshold,
  isThresholdDismissed,
  patchBillingPrefs,
  resetsLabel,
  showsUsageMeter,
  type AllowanceStatus
} from '../../services/usageAllowance';
import { requestAccountSettings } from '../account/accountNav';
import { useUsageAllowance } from '../usage/useUsageAllowance';
import { Button } from '../ds/Button';
import { IconButton } from '../ds/IconButton';
import { STATUS_INK, STATUS_SURFACE } from './studioDesign';

// The usage alert across the top of Chat. The usage chip by the model is the one place that shows how much is left, all the
// time; this strip is only for the two moments that need a decision: nearly used up (under 15 % left) and used up. It
// says what happens next and the ways forward, never the number again, and never money. At zero it is the honest stop:
// nothing more is spent, and with a personal key on file (and the setting on "ask") it asks before using that key.
// Each of the two can be dismissed once per period. Hidden for accounts with no limit and while the server can't
// answer. Read on mount and when the person comes back, never on a timer.

/** Under this share left, the strip appears (above it the chip by the model is enough). */
export const LOW_USAGE_PCT = 15;

/** Which of the two moments this is: 100 (used up), 90 (nearly), or null. Also the key its dismissal is kept under. */
export const usageAlertOf = (status: AllowanceStatus): 90 | 100 | null => {
  if (highestCrossedThreshold(status) === 100) return 100;
  return status.pctLeft < LOW_USAGE_PCT ? 90 : null;
};

export const AllowanceBanner: React.FC = () => {
  // The shared store, so a change made in Settings shows here at once.
  const status = useUsageAllowance();
  const [saving, setSaving] = useState(false);
  const [, bump] = useState(0); // re-render after a dismissal is stored

  if (!showsUsageMeter(status) || !status.usePlatformAllowance) return null;
  const alert = usageAlertOf(status);
  if (!alert || isThresholdDismissed(alert, status.resetsAt)) return null;

  const usedUp = alert === 100;
  const reset = resetsLabel(status.resetsAt);
  const asksForKey = usedUp && status.byokAvailable && status.byokFallbackMode === 'ask';
  const onOwnKey = usedUp && status.byokAvailable && status.byokFallbackMode === 'auto';

  const dismiss = () => {
    dismissThreshold(alert, status.resetsAt);
    bump((n) => n + 1);
  };

  const consent = async () => {
    if (saving) return;
    setSaving(true);
    // Published to the shared store, so the usage panel changes with it.
    const next = await patchBillingPrefs({ byokFallbackMode: 'auto' });
    if (next) dismiss();
    setSaving(false);
  };

  const headline = usedUp ? "You've used all of your DreamStream usage." : 'Your DreamStream usage is nearly used up.';
  const next = asksForKey
    ? "Continue with your own key? Your key's own limits still apply."
    : onOwnKey
      ? 'Answers now run on your own key.'
      : usedUp
        ? reset
          ? `Nothing more is spent. It comes back ${reset}, or add your own key to keep going.`
          : 'Nothing more is spent. Please ask us for a top-up, or add your own key.'
        : reset
          ? `It comes back ${reset}. Your own key keeps you going if it runs out.`
          : 'Your own key keeps you going if it runs out.';

  return (
    <div
      role="status"
      data-usage-alert={usedUp ? 'used-up' : 'low'}
      // Wraps on a phone: the sentence is read in full, and its actions drop to a second line when the row is narrow.
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5 text-[13px] leading-5 text-[var(--ds-ink)] sm:px-4 ${usedUp ? STATUS_SURFACE.error : STATUS_SURFACE.attention}`}
    >
      <AlertTriangle aria-hidden className={`size-4 shrink-0 ${usedUp ? STATUS_INK.error : STATUS_INK.attention}`} />
      <p className="m-0 min-w-[11rem] flex-1">
        <span className="font-semibold">{headline}</span> <span className="text-[var(--ds-muted)]">{next}</span>
      </p>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {asksForKey && (
          <Button size="sm" onClick={() => void consent()} disabled={saving}>
            Continue with my key
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => requestAccountSettings('settings')}>
          API keys
        </Button>
        <IconButton label="Dismiss usage alert" size="sm" onClick={dismiss}>
          <X className="size-4" />
        </IconButton>
      </div>
    </div>
  );
};
