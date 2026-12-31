// Changing who answers and pays in Chat, from the list of sources (docs/features/credit-safety.md § 5). Each change is
// one the app already had a setting for; this only picks the right one, so the list can offer a single button:
//
//   another key of the same provider   the key in use on this device, mirrored to the account as Settings does
//   DreamStream                        chat requests leave the person's key at home, and included usage is switched on
//   a key saved to the account         included usage is switched off, or, once it is used up, handed over with consent

import { reconcileProviderMirror } from './byokSync';
import { setActiveKey } from './apiKeys';
import { setChatPaysWith } from './chatPayWith';
import type { SourceCredential } from './sourceBalances';
import { patchBillingPrefs, type AllowanceStatus } from './usageAllowance';

/** Answer on DreamStream usage. False when it could not be switched. */
export async function answerWithDreamStream(allowance: AllowanceStatus | null, hasDeviceKey: boolean): Promise<boolean> {
  if (!allowance?.enabled) return false;
  if (!allowance.usePlatformAllowance && !(await patchBillingPrefs({ usePlatformAllowance: true }))) return false;
  return hasDeviceKey ? setChatPaysWith('dreamstream') : true;
}

/** Answer on one of the person's own keys. False when it could not be switched. */
export async function answerWithKey(ownerId: string, credential: SourceCredential, allowance: AllowanceStatus | null): Promise<boolean> {
  if (credential.off) return false;
  if (credential.where === 'device') {
    setChatPaysWith('own');
    if (!credential.inUse) {
      if (!credential.keyId) return false;
      setActiveKey(credential.keyId);
      // The account's copy follows, so other devices use the same key. This device has switched either way.
      void reconcileProviderMirror(ownerId, credential.provider);
    }
    return true;
  }
  if (credential.where !== 'account') return false;
  setChatPaysWith('own');
  if (!allowance?.enabled || !allowance.usePlatformAllowance) return true;
  const usedUp = allowance.governed && allowance.exhausted;
  return (await patchBillingPrefs(usedUp ? { byokFallbackMode: 'auto' } : { usePlatformAllowance: false })) !== null;
}
