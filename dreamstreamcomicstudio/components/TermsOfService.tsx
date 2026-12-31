import React from 'react';
import { cn } from '../lib/utils';
import { CANVAS_BG, DISPLAY_SECTION, FOCUS_RING, INK, LEGAL_PROSE, OVERLINE, OVERLINE_DISPLAY, SECTION_CARD } from './chat/studioDesign';

// On the Atlas tokens (Atlas LegalDocumentPage's values: the "Legal" eyebrow, the display title, the date, the text in
// a reading column on a card). No Back button: the header's lockup goes home on both hosts. `onBack` stays in the
// props for the callers that still pass it.
export const TermsOfService: React.FC<{ onBack?: () => void }> = () => {
    return (
        <div className={cn(CANVAS_BG, 'min-h-screen font-sans text-[var(--ds-ink)]')}>
            <main className="mx-auto w-full max-w-3xl px-4 pb-16 pt-12 medium:px-6 sm:pb-24 sm:pt-16">
                <header className="mb-8 sm:mb-10">
                    <p className={OVERLINE_DISPLAY}>Legal</p>
                    <h1 className={cn(DISPLAY_SECTION, 'mt-4 text-[var(--ds-ink)]')}>Terms of Service</h1>
                    <p className={cn(OVERLINE, 'mt-5')}>Effective date: June 24, 2026</p>
                </header>
                <div className={cn(SECTION_CARD, 'p-6 sm:p-8')}>
                <div className={LEGAL_PROSE}>
                    <p>These Terms of Service ("Terms") govern your use of DreamStream Studio, including Stream Studio live events and AI-assisted creative workflows. By accessing or using the service, you agree to these Terms.</p>

                    <h3>1. Eligibility and Acceptance</h3>
                    <ul className="list-disc pl-5 space-y-2">
                        <li>You must be legally able to enter these Terms and use the service in your jurisdiction.</li>
                        <li>You agree to provide accurate account information and keep it current.</li>
                        <li>You must comply with applicable laws, third-party provider terms, and platform rules.</li>
                    </ul>

                    <h3>2. Account and Key Responsibility</h3>
                    <ul className="list-disc pl-5 space-y-2">
                        <li>You are responsible for activity under your account.</li>
                        <li>You are responsible for securing account credentials and any API keys you provide.</li>
                        <li>If your key is compromised, you should rotate it immediately through your provider.</li>
                    </ul>

                    <h3>3. License to Use the Service</h3>
                    <p>We grant you a limited, revocable, non-exclusive, non-transferable license to use DreamStream under these Terms. This does not transfer ownership of DreamStream software, marks, or infrastructure.</p>

                    <h3>4. Content and Intellectual Property</h3>
                    <ul className="list-disc pl-5 space-y-2">
                        <li>You retain rights in content you submit, subject to third-party provider terms and applicable law.</li>
                        <li>You represent that your prompts/uploads do not violate copyright, trademark, privacy, or other rights.</li>
                        <li>You grant DreamStream a limited license to host/process your content only as needed to operate and maintain the service.</li>
                        <li>If you make content public, you permit us to display and distribute that content within product features.</li>
                    </ul>

                    <h3>5. AI and Third-Party Providers</h3>
                    <ul className="list-disc pl-5 space-y-2">
                        <li>DreamStream relies on third-party services such as Supabase, Google Gemini APIs, Pixazo Flux APIs, and optionally Stripe when billing is enabled.</li>
                        <li>Your use of provider-backed features is also subject to those providers&apos; terms and policies.</li>
                        <li>Provider availability, pricing, latency, and behavior may change outside our control.</li>
                    </ul>

                    <h3>6. Stream Studio Live Events</h3>
                    <ul className="list-disc pl-5 space-y-2">
                        <li>Stream Studio is intended for private creator sessions, workshops, classes, and small-to-medium live events; it is not a high-scale webinar, gaming, or emergency broadcast service.</li>
                        <li>Private studio, guest, admin, or recap links are bearer capability links: anyone with one may gain control or private access. Keep private control links off public pages and share viewer links instead.</li>
                        <li>During the controlled beta, browser support, viewer caps, guest seats, recording, and replay may change as reliability work continues.</li>
                        <li>Recording and replay availability are not guaranteed; local browser permissions, network quality, codecs, retention windows, or storage errors can affect capture and playback.</li>
                    </ul>

                    <h3>7. Plans, Usage Limits, and Payments</h3>
                    <ul className="list-disc pl-5 space-y-2">
                        <li>Free, beta, invite-only, or account-gated access may be used while DreamStream validates Stream Studio reliability and launch readiness.</li>
                        <li>Subscriptions, paid plans, credit packs, or overage billing are not active unless DreamStream presents an explicit checkout/payment flow and published pricing terms for your account.</li>
                        <li>If paid billing is enabled later, direct credit purchases and subscriptions are processed through Stripe checkout/payment flows, and any cancellation, refund, credit, or overage rules shown at checkout or in a billing policy will apply.</li>
                        <li>You are responsible for charges from third-party providers tied to keys you supply.</li>
                    </ul>

                    <h3>8. Acceptable Use Restrictions</h3>
                    <p>You may not use DreamStream for unlawful, abusive, deceptive, infringing, or harmful activity, including attempts to bypass safeguards, attack infrastructure, scrape or exfiltrate data improperly, or generate/distribute prohibited content.</p>

                    <h3>9. Enforcement and Suspension</h3>
                    <p>We may monitor for abuse and may remove content, restrict features, suspend, or terminate access for Terms violations, legal risk, security concerns, or platform integrity needs.</p>

                    <h3>10. Service Availability and Changes</h3>
                    <p>Features, models, integrations, and limits may be added, removed, or changed at any time. We do not guarantee uninterrupted availability.</p>

                    <h3>11. Disclaimers</h3>
                    <ul className="list-disc pl-5 space-y-2">
                        <li>The service is provided "as is" and "as available".</li>
                        <li>AI outputs may be inaccurate, incomplete, offensive, or infringing; you are responsible for review before use or publication.</li>
                        <li>We do not guarantee uninterrupted service, error-free output, or legal suitability for your specific use case.</li>
                    </ul>

                    <h3>12. Liability Limits</h3>
                    <p>To the maximum extent permitted by law, DreamStream is not liable for indirect, incidental, special, consequential, or punitive damages, or for loss of profits, revenue, data, or goodwill arising from service use.</p>

                    <h3>13. Indemnity</h3>
                    <p>You agree to defend and indemnify DreamStream from claims arising out of your content, misuse, or violation of these Terms.</p>

                    <h3>14. Termination</h3>
                    <p>You may stop using the service at any time. We may terminate or suspend access in accordance with these Terms.</p>

                    <h3>15. Changes to Terms</h3>
                    <p>We may update these Terms. Continued use after updates means you accept the revised Terms.</p>

                    <h3>16. Contact</h3>
                    <p>For legal or terms-related questions, use the in-app support/contact flow in Account Settings.</p>

                    <h3>Software and data credits</h3>
                    <p>DreamStream is built with open-source software and shows data that others share. Cards in Chat name their source beside what they show. Every package with its licence text, and every data source that asks for a credit, is in the <a href="/THIRD-PARTY-NOTICES.txt" target="_blank" rel="noopener noreferrer" className={cn(INK, FOCUS_RING, 'underline underline-offset-2')}>third-party notices</a>.</p>
                    <ul className="list-disc pl-5 space-y-2">
                        <li>Maps, places, opening hours and ways between places: © OpenStreetMap contributors, ODbL.</li>
                        <li>Passages from Wikipedia and Wikivoyage, series from TVmaze and public holidays from date-holidays: CC BY-SA 4.0.</li>
                        <li>City positions from GeoNames, past weather from Meteostat and its data providers, forecasts from MET Norway: CC BY 4.0.</li>
                        <li>Airports from OurAirports, which is in the public domain.</li>
                        <li>This product uses the FRED® API but is not endorsed or certified by the Federal Reserve Bank of St. Louis.</li>
                    </ul>

                    <h3>Terms FAQs</h3>
                    <ul className="list-disc pl-5 space-y-2">
                        <li><strong>Can I use generated comics commercially?</strong> Often yes, but you must confirm provider terms, rights clearance, and local law for each use case.</li>
                        <li><strong>Who pays provider API charges for BYOK?</strong> You do. Keys you provide are your responsibility, including provider-side charges.</li>
                        <li><strong>What happens when limits are reached?</strong> You may be asked to wait, request access, reduce usage, or use a paid option only if DreamStream has presented published pricing and checkout for your account.</li>
                        <li><strong>Can DreamStream remove content or suspend accounts?</strong> Yes, for policy/legal/security reasons or Terms violations.</li>
                        <li><strong>Are AI outputs guaranteed to be original or accurate?</strong> No. You must review output for quality, rights, and compliance before publishing.</li>
                        <li><strong>Will features always stay the same?</strong> No. Integrations, models, and limits may change over time.</li>
                        <li><strong>Who is responsible for final legal review?</strong> You are responsible for final review and release decisions for your content.</li>
                    </ul>
                </div>
                </div>
            </main>
        </div>
    );
};
