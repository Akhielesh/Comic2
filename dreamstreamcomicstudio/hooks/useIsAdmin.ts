// Whether the signed-in user is a platform admin. Admins are NEVER feature-gated —
// every product/flag ("Run live", coming-soon surfaces, admin tools) is always available
// to them — so this is the single signal the UI checks before hiding anything.
//
// Backed by /api/admin/me, asked once per account (services/adminAccess.ts). No answer means no.

import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { adminAccessFor, knownAdminAccess } from '../services/adminAccess';

export const useIsAdmin = (): boolean => {
  const { user } = useAuth();
  const [isAdmin, setIsAdmin] = useState<boolean>(() => !!user && knownAdminAccess(user.id)?.isAdmin === true);

  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setIsAdmin(false);
      return;
    }
    const settle = (value: boolean) => {
      if (active) setIsAdmin(value);
    };
    adminAccessFor(user.id).then((access) => settle(!!access?.isAdmin), () => settle(false));
    return () => {
      active = false;
    };
  }, [user?.id]);

  return isAdmin;
};
