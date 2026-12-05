// The origins a link in mail the backend renders itself may open: the admin Email Console
// preview and product updates (Postmark). Same rule as the email Worker's /send
// (shared/email/links.ts), with this backend's origins in place of the Worker's vars: the
// product's own hosts, APP_PUBLIC_URL's, EMAIL_PUBLIC_BASE_URL's and the exact AUTH_LINK_ORIGINS.
import { linkOrigins } from '../../../shared/email/index.js';
import { APP_PUBLIC_URL, AUTH_LINK_ORIGINS, EMAIL_PUBLIC_BASE_URL } from '../config.js';

export const backendLinkOrigins = (): string[] =>
  linkOrigins([APP_PUBLIC_URL, EMAIL_PUBLIC_BASE_URL, ...AUTH_LINK_ORIGINS]);
