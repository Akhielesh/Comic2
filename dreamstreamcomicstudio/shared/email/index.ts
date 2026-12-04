// Public surface of the shared email module — imported by the Cloudflare email-worker,
// the backend mailer (for typing), and the preview script. Pure & dependency-free.

export type { BrandConfig } from './theme.js';
export { DEFAULT_BRAND, resolveBrand, COLORS } from './theme.js';
export {
  renderEmail,
  isEmailTemplateName,
  isMarketing,
  EMAIL_TEMPLATE_NAMES,
  RECEIPT_TEMPLATES,
  TEMPLATE_KIND,
  SENDER_ROLE,
  senderRoleFor,
  isNoReply,
  isStudioInviteId,
  STUDIO_INVITE_IDS,
  parseStudioIds
} from './templates.js';
export type { EmailTemplateName, EmailKind, EmailParams, RenderedEmail, SenderRole, StudioInviteId } from './templates.js';
export { PRODUCT_ORIGINS, isLinkParam, linkOrigins, parseOrigins, pinLinkParams } from './links.js';
export type { PinnedLinks } from './links.js';
