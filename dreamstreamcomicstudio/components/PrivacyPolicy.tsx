import React from 'react';
import { cn } from '../lib/utils';
import { SUPPORT_EMAIL } from './legal/contacts';
import { CANVAS_BG, DISPLAY_SECTION, LEGAL_PROSE, OVERLINE, OVERLINE_DISPLAY, SECTION_CARD } from './chat/studioDesign';

// On the Atlas tokens (Atlas LegalDocumentPage's values: the "Legal" eyebrow, the display title, the date, the text in
// a reading column on a card). No Back button: the header's lockup goes home on both hosts. `onBack` stays in the
// props for the callers that still pass it.
export const PrivacyPolicy: React.FC<{ onBack?: () => void }> = () => {
    return (
        <div className={cn(CANVAS_BG, 'min-h-screen font-sans text-[var(--ds-ink)]')}>
            <main className="mx-auto w-full max-w-3xl px-4 pb-16 pt-12 medium:px-6 sm:pb-24 sm:pt-16">
                <header className="mb-8 sm:mb-10">
                    <p className={OVERLINE_DISPLAY}>Legal</p>
                    <h1 className={cn(DISPLAY_SECTION, 'mt-4 text-[var(--ds-ink)]')}>Privacy Policy</h1>
                    <p className={cn(OVERLINE, 'mt-5')}>Last updated: December 31, 2026</p>
                </header>
                <div className={cn(SECTION_CARD, 'p-6 sm:p-8')}>
                <div className={LEGAL_PROSE}>
                    <p>DreamStream Studio ("DreamStream", "we", "our", or "us") provides tools for private Stream Studio live events and AI-assisted creative workflows. This Privacy Policy explains what data we process, why we process it, how it moves through our APIs and providers, and what controls you have.</p>

                    <h3>1. Information We Collect</h3>
                    <ul className="list-disc pl-5 space-y-2">
                        <li><strong>Account and Profile Data:</strong> Your email address and sign-in data (Supabase Auth), your username, first name and date of birth, and, if you add them, your last name, phone number, profile picture, bio and website.</li>
                        <li><strong>Consent Data:</strong> Terms acceptance and optional marketing consent values provided during signup.</li>
                        <li><strong>Creative and Project Data:</strong> Stories, prompts, comics, characters, pictures, your messages to the Director, reviews and comments, and the photos and drawings you add, such as photos of a handmade book.</li>
                        <li><strong>Chat and Memory:</strong> Your messages, the files you attach, the answers, and short facts the assistant keeps from your chats to help you better later. Memory is on until you turn it off; you can see and delete these facts in Chat settings.</li>
                        <li><strong>Connected Accounts:</strong> Only if you connect them: a copy of some details from the parts you allow, such as the sender, subject and short preview of an email, file names and calendar events. Disconnecting ends the access and deletes these copies.</li>
                        <li><strong>Stream Studio Live-Event Data:</strong> Event titles, schedules, host and viewer display names, RSVP/lobby status, chat messages, reactions, moderation actions, stream status, recording metadata, replay segment references, and private host/guest capability-link state needed to run the event.</li>
                        <li><strong>Calls, Baby Monitor and Baby Tracker:</strong> Who called whom and when; a monitor's alerts, sound and movement readings, sleep records and who may watch; and what you enter in the tracker. The sound and picture of a call or a monitor are never stored.</li>
                        <li><strong>Community Data:</strong> Public profile data, follows, likes, views, notifications, and other social interactions tied to your account.</li>
                        <li><strong>Support Data:</strong> Contact/support messages you submit (for example, email and message body).</li>
                        <li><strong>Interest registration.</strong> We store the address and optional answers you submit, the registration page, time and updates preference. We use these details to handle your request, send a receipt when enabled and plan access. You can ask us to remove your registration. Product updates require your permission and an email confirmation. You can unsubscribe from an update at any time.</li>
                        <li><strong>Email activity.</strong> For eligible service messages, we can record the first time a mail app requests a receipt image. Some apps fetch images automatically or block them. If you follow an optional acknowledgement link and confirm on the following page, we record that choice separately. Sign-in, verification and password reset messages use neither receipt.</li>
                        <li><strong>Operational and Debug Data:</strong> Token ledger events, pricing snapshot metadata, provider/model timing metrics, error logs, and stored generation artifacts (which can include prompts and model responses).</li>
                        <li><strong>Billing Lifecycle Data:</strong> If paid billing is enabled for your account, subscription status, cancel-at-period-end flags, billing-period timestamps, webhook processing records, and overage capture metadata.</li>
                        <li><strong>Device-Stored Data:</strong> Browser local storage and IndexedDB records used for saved keys, guest projects, test runs/images, reader state, and learning progress.</li>
                    </ul>

                    <h3>2. How We Use Data</h3>
                    <ul className="list-disc pl-5 space-y-2">
                        <li>To authenticate users, manage accounts, and provide profile/community features.</li>
                        <li>To run text/image/vision generation workflows you request and return results.</li>
                        <li>To operate Stream Studio live sessions, including event setup, viewer admission, chat/reactions, guest access, stream state, recordings, and replay windows.</li>
                        <li>To store projects, images, artifacts, and support interactions.</li>
                        <li>To enforce plan/usage limits, fraud-abuse controls, and operational safeguards.</li>
                        <li>To monitor reliability, troubleshoot issues, and improve core product behavior.</li>
                        <li>To send account, legal, billing, and support-related communications.</li>
                    </ul>

                    <h3>3. AI Processing and Third Parties</h3>
                    <p>When you use an AI feature, we send the AI company what it needs for the job: your words, earlier messages, and the pictures you add or that belong to the comic. We do not add your email address or date of birth, but personal details inside your words or pictures are sent with them.</p>
                    <p>In Comic Studio, stories, messages, translations and checks go to text models made by Google, Anthropic and OpenAI. Picture descriptions and their reference pictures go to the maker of the picture model you use: Google, OpenAI, Black Forest Labs or ByteDance. Finished pages, drawings used for a comic's look, and the photos of a handmade book you ask us to read go to a model that looks at them. The lines of a Table read go to Google, which makes the voices. Messages, stories, uploaded pictures, drawings and comics you publish can also go to a model that checks them for unsafe content.</p>
                    <ul className="list-disc pl-5 space-y-2">
                        <li><strong>Supabase:</strong> Authentication, database tables, and cloud storage.</li>
                        <li><strong>Cloudflare Workers, Durable Objects, and R2:</strong> Transactional email delivery, Stream Studio live-event routing, room state, chat/lobby state, replay segment storage, and optional recording storage/retention.</li>
                        <li><strong>Artwork backup (Cloudflare R2):</strong> A private backup copy of Comic Studio artwork, including your drafts and the reference photos you add to a comic, with each file's storage name and a checksum, kept in our Cloudflare account so we can recover lost files. It does not copy images while they are held for safety review, or Image Studio pictures, and it is never public.</li>
                        <li><strong>Postmark.</strong> When enabled for product updates, Postmark processes recipient addresses, campaign messages and unsubscribe requests.</li>
                        <li><strong>Google Gemini APIs:</strong> Text, pictures, looking at pictures, Table read voices, and finding the memories that match a chat.</li>
                        <li><strong>OpenRouter:</strong> Passes text and picture requests from Comic Studio, most of Chat and part of Image Studio to the company that makes the model.</li>
                        <li><strong>Other AI companies in Chat:</strong> Your message, earlier messages and files go to the company that runs the model you pick, such as NVIDIA, OpenAI, Anthropic, DeepSeek, Z.ai, MiniMax, Tencent, xAI or another company behind OpenRouter.</li>
                        <li><strong>Pixazo and Ideogram:</strong> Picture requests, when you use a feature or key that calls them.</li>
                        <li><strong>Sarvam AI:</strong> Single comic lines to translate, only if you add your own Sarvam key.</li>
                        <li><strong>Stripe:</strong> Payment processing and tokenized payment-method storage for subscriptions, credit packs, and overage flows.</li>
                        <li><strong>Google Fonts:</strong> Our pages load fonts from Google, which receives your IP address and browser details.</li>
                        <li><strong>Person check (Cloudflare):</strong> At sign-up and sign-in, Cloudflare can check that you are a person. It receives your IP address for this.</li>
                        <li><strong>Password check:</strong> When you choose a password, we check whether it is in a public list of leaked passwords. Only a small part of a scrambled code made from it is sent, never the password.</li>
                        <li><strong>Dictation:</strong> Works on your device; the speech model is downloaded from Hugging Face the first time. If you choose your browser's online dictation, the company behind your browser receives the sound.</li>
                        <li><strong>Content from other sites in Chat:</strong> Maps, videos, logos and pictures can load from other companies' sites, which then see your IP address.</li>
                        <li><strong>Research in Comic Studio:</strong> When you search, or when the Director looks up a known story, place or period for your comic, only the short search words (up to 120 characters) go to Wikipedia and Wikimedia Commons, not your pages or script. Picture previews in the results load from Wikimedia.</li>
                        <li><strong>Live data in Chat:</strong> Your question, and for local answers your approximate city, go to the data service that answers it: MET Norway and Open-Meteo (weather), OpenStreetMap services and Foursquare (maps and places), Yahoo Finance, Stooq, Alpaca and CoinGecko (markets), Google News (news), Amadeus and aviationstack (travel), Wikipedia (facts), and the other public data services Chat uses for topics such as web search, books and papers, and public holidays.</li>
                        <li><strong>Approximate location in Chat:</strong> When your browser does not share your location, we use the approximate city that our network provider, Cloudflare, attaches to each request. It goes to the assistant and to the services that answer you, such as weather, maps and places, and news or web search when you ask about your area. Your IP address is not sent to them.</li>
                    </ul>
                    <p>These providers process data under their own terms and policies. We do not sell personal data.</p>

                    <h3>4. Keys and Security</h3>
                    <ul className="list-disc pl-5 space-y-2">
                        <li>Data is transmitted over encrypted channels.</li>
                        <li><strong>Your own API keys:</strong> A key you add is kept in this browser's local storage and sent to our servers over an encrypted connection with your requests.</li>
                        <li><strong>Keys saved to your account:</strong> When you are signed in, the keys you add are also saved to your account so your other devices can use them. Our servers encrypt each key before it is stored, and use it on our servers to call that provider for you. Deleting a key in Settings on a device that holds it also removes it from your account.</li>
                        <li>Payment methods are stored as Stripe token references; DreamStream does not store raw card numbers.</li>
                        <li>Billing policy actions (for example cancellation scheduling, reactivation, credit checkout completion, and overage charge events) are logged for accounting/security auditability.</li>
                        <li>No client-side storage method is perfect. You are responsible for securing your device, rotating keys, and protecting account credentials.</li>
                    </ul>

                    <h3>5. Public vs Private Content</h3>
                    <p>Projects are not shown to other people until you publish or share them. Anyone who has a share link can open that comic, and a comic published to the Library can be read by everyone. Public projects, profile identifiers, comments, and engagement data (likes/views/follows) can be visible to other users. If a comic is reported, or a safety check holds a picture back, our moderators can look at it.</p>
                    <p>When you add a photo to a comic or as your profile picture, its location and other hidden data are removed before it is saved.</p>
                    <p>Stream Studio viewer links are intended for people with the link. Private studio, guest, and recap links may grant control or private access; treat them like passwords and share them only with trusted collaborators.</p>

                    <h3>6. Cookies, Local Storage, and Device Data</h3>
                    <p>The current app code relies on browser storage (localStorage/IndexedDB) for key settings, local caches, guest-mode data, and session-related client state. The codebase does not include third-party advertising trackers.</p>
                    <p>The main site also sets a first-party cookie, <code>ds_member</code>, with a fixed value and no identifier, only while you are signed in on dreamstreamstudio.ai (it is removed when you sign out there and otherwise expires after a year). It is used only to decide which front page to show your browser, and it gives no access to anything.</p>
                    <p>When you choose Light, Dark, Paper or System, we keep that choice in a second first-party cookie, <code>ds_look</code>, so it also holds on our other addresses, such as comics.dreamstreamstudio.ai. It contains only the look you chose and when, with no identifier. It is set only after you choose a look, or for a look you had already chosen, is renewed when you visit, and expires at most a year after your last visit.</p>

                    <h3>7. Retention and Deletion</h3>
                    <p>We keep account and project data while needed to operate the service and satisfy legal/security obligations. You can delete projects and some user content from the app, and delete your whole account in Settings › Profile › Delete my account (or ask support to do it for you). Deleting your account signs you out everywhere, hides your public comics and share links, and stops a paid plan from renewing, all at once; signing back in within 30 days lets you keep it (a classic comic it made private stays private); after that the account and everything in it are permanently deleted, including its artwork, photos, uploads, profile photo, chats, usage history and any images held for a safety review, and any plan still running ends. We keep only what the law or payments require: payment records held by our payment processor, safety records that no longer name you, and your email address if you unsubscribed from our emails, so that we never write to it again; none of it holds your comics or anything you wrote. When artwork is deleted from Comic Studio, its backup copies are removed about 30 days later; the backup is checked four times a day, so a file deleted within hours of its upload may never be copied. Images held for safety review are not copied; a copy made before an image was held is removed about 30 days after the hold, like deleted artwork. Photos you add to a comic, including the photos of a handmade book and the pages straightened from them, leave the backup sooner: at the first check after the one that finds them deleted or held, usually within a day. Stream Studio replay segments are designed to expire after about 24 hours, and server-side recordings are designed to expire after about 7 days unless a newer product flow explicitly states otherwise. Certain logs may be retained where required for abuse prevention, accounting, or legal compliance.</p>

                    <h3>8. Children</h3>
                    <p>The service is not intended for children under applicable legal age requirements. If you believe a child submitted personal data, contact support for review/removal.</p>

                    <h3>9. International Processing</h3>
                    <p>Depending on your location and selected providers, data may be processed in multiple countries where DreamStream and its processors operate infrastructure.</p>

                    <h3>10. Policy Updates</h3>
                    <p>We may update this policy when features, processors, data flows, or legal requirements change. Material updates may be announced in-product.</p>

                    <h3>11. Contact</h3>
                    <p>For privacy questions, write to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> or use the contact form in Account Settings.</p>

                    <h3>Privacy FAQs</h3>
                    <ul className="list-disc pl-5 space-y-2">
                        <li><strong>Do you sell my personal data?</strong> No.</li>
                        <li><strong>Do you train your own model on my private projects?</strong> Not by default in this product flow. Third-party model providers may process requests under their own terms.</li>
                        <li><strong>What is sent to AI providers?</strong> What is needed for the job: your words, earlier messages, and the pictures or photos you add. Finished pages and uploads in Comic Studio are also sent for checks.</li>
                        <li><strong>Where are my API keys stored?</strong> In this browser's local storage and, when you are signed in, encrypted on our servers with your account, where each key is used to call its provider for you.</li>
                        <li><strong>What billing data is stored?</strong> If paid billing is enabled for your account, DreamStream may store wallet balances, token usage events, subscription lifecycle state, and Stripe payment-method references required for billing operations.</li>
                        <li><strong>Can other users see my drafts?</strong> No, unless you publish them or share a link. Our moderators can see a picture that was reported or held back by a safety check.</li>
                        <li><strong>What data stays on my device?</strong> Local caches including key settings, guest projects, test runs/images, and reader/learning state can be stored in localStorage/IndexedDB.</li>
                        <li><strong>How do I delete my data?</strong> Delete content in-app where available. To delete your account and everything in it, use Settings › Profile › Delete my account, or contact support; you have 30 days to change your mind.</li>
                        <li><strong>Do you send marketing emails automatically?</strong> Marketing communication is optional and based on your signup consent choices.</li>
                    </ul>
                </div>
                </div>
            </main>
        </div>
    );
};
