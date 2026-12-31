// Per-account product access: what an account may open (allowedProducts.ts, re-exported here) and the admin calls that
// change it. Admin management of grants goes through the backend server (service-role writes):
//   POST /api/admin/product-access  · GET /api/admin/product-access?email=…
import { del, get, post } from './apiClient';
import { invalidateProductAccess, type ProductId } from './allowedProducts';

export * from './allowedProducts';

// ── Admin endpoints (requireAdmin on the server) ───────────────────────────────
export interface ProductAccessGrant {
  product: ProductId;
  active: boolean;
  note?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface ProductAccessLookup {
  userId: string;
  email: string;
  grants: ProductAccessGrant[];
}

/** Admin: look up a user's per-studio grants by email. */
export const adminGetProductAccess = (email: string): Promise<ProductAccessLookup> =>
  get(`/api/admin/product-access?email=${encodeURIComponent(email)}`);

export interface SetProductAccessInput {
  email: string;
  product: ProductId;
  active: boolean;
  note?: string;
  /** When granting: also send the branded studio-invite email. */
  sendInvite?: boolean;
  inviterName?: string;
  personalNote?: string;
}

export interface SetProductAccessResult {
  success: boolean;
  /** True when the user already had an active grant — the server made no change and sent no email. */
  alreadyGranted?: boolean;
  userId: string;
  product: ProductId;
  active: boolean;
  emailed: boolean;
}

/** Admin: grant/revoke one studio for a user (optionally emailing the studio invite). */
export const adminSetProductAccess = (input: SetProductAccessInput): Promise<SetProductAccessResult> =>
  post('/api/admin/product-access', input);

/** Admin: delete every grant row, returning the account to default full access ("all studios"). */
export const adminResetProductAccess = (email: string): Promise<{ success: boolean; userId: string; cleared: number }> =>
  del(`/api/admin/product-access?email=${encodeURIComponent(email)}`);
