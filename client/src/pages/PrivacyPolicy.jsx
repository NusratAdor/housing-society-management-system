// client/src/pages/PrivacyPolicy.jsx
//
// Static content page — no data fetching, matches the hero+card
// pattern used across NoticeDetail.jsx / CommitteeMemberDetail.jsx for
// visual consistency with the rest of the site.
//
// Content reflects the ACTUAL system: real data fields collected at
// registration, real third-party services in use (Clerk, MongoDB
// Atlas, Cloudinary, Supabase, Resend, Sentry, SSLCommerz), the real
// admin-confirmed payment flow and the real removal rule (records are
// kept, the membership number is retired). Update LAST_UPDATED whenever
// the text changes.

import React from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ChevronRight } from "lucide-react";
import usePageTitle from "../hooks/usePageTitle";

// A legal page shows the date its TEXT last changed, never today's date.
const LAST_UPDATED = "18 December 2026";

const Section = ({ title, children }) => (
  <div className="mb-8 last:mb-0">
    <h3 className="font-bold text-lg text-gray-900 mb-3">{title}</h3>
    <div className="text-gray-700 font-outfit text-sm leading-relaxed space-y-3">
      {children}
    </div>
  </div>
);

const PrivacyPolicy = () => {
  usePageTitle("Privacy Policy");

  return (
    <div className="w-full bg-white min-h-screen">
      {/* Hero — same pattern as NoticeDetail/CommitteeMemberDetail */}
      <div className="relative w-full overflow-hidden">
        <div className="absolute inset-0 bg-[url('/src/assets/heroImage6.webp')] bg-cover bg-center" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-black/55 to-black/75" />

        <div className="relative z-10 max-w-3xl mx-auto px-4 md:px-8 py-16 md:py-20 flex flex-col items-center text-center">
          <nav aria-label="Breadcrumb" className="mb-5">
            <ol className="flex items-center justify-center gap-1.5 text-base flex-wrap">
              <li>
                <Link to="/" className="text-white/70 hover:text-white font-outfit font-medium transition-colors">
                  Home
                </Link>
              </li>
              <li className="flex items-center gap-1.5">
                <ChevronRight className="h-3.5 w-3.5 text-white/40" strokeWidth={2} />
                <span className="text-emerald-400 font-outfit font-medium" aria-current="page">
                  Privacy Policy
                </span>
              </li>
            </ol>
          </nav>

          <motion.h1
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-3xl md:text-4xl font-bold text-white leading-tight"
          >
            Privacy <span className="text-emerald-400">Policy</span>
          </motion.h1>
        </div>
      </div>

      {/* Content card */}
      <div className="max-w-3xl mx-auto px-4 md:px-8 mt-10 md:mt-12 pb-20">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.1 }}
          className="relative bg-white border border-gray-100 rounded-2xl shadow-lg overflow-hidden"
        >
          <div className="h-1" style={{ backgroundColor: "#84A98C" }} />

          <div className="p-6 md:p-10">
            <p className="text-xs text-gray-400 mb-8">
              Last updated: {LAST_UPDATED}
            </p>

            <Section title="1. Introduction">
              <p>
                This Privacy Policy explains how the Government Officers' Housing
                Scheme ("GOHS," "the Society," "we," "us") collects, uses, and
                protects the personal information of members who use this platform
                ("the System") for membership registration, dues management, and
                community communication.
              </p>
            </Section>

            <Section title="2. Information We Collect">
              <p>When you register and use the System, we collect:</p>
              <ul className="list-disc pl-5 space-y-1">
                <li>Your name, email address, phone number, and designation</li>
                <li>Your permanent and present addresses</li>
                <li>Your membership number and plot details</li>
                <li>
                  Your nominee's name and phone number (and email address, if you
                  provide it). Please let your nominee know that you have shared
                  these details with the Society.
                </li>
                <li>Your dues, payments, receipts, and credit balance</li>
                <li>
                  Payment proofs you upload, such as bank deposit slips or mobile
                  transfer screenshots
                </li>
                <li>
                  Messages you send us through the Contact page, the question
                  feature, or service requests
                </li>
              </ul>
              <p>
                Sign-up and login are handled by our authentication provider,
                Clerk, which processes your email address, password or Google
                sign-in, profile photo, and session information. Your dues balance
                from before you joined the System is taken from the Society
                office's records.
              </p>
            </Section>

            <Section title="3. How We Use Your Information">
              <ul className="list-disc pl-5 space-y-1">
                <li>To verify your membership and create your account</li>
                <li>To calculate, track, and display your monthly dues and payment history</li>
                <li>To send you notices, payment confirmations, receipts, and due reminders</li>
                <li>To respond to questions and requests you send to the Society office</li>
                <li>To maintain accurate Society records for administrative and financial purposes</li>
                <li>To keep the System secure and to find and fix technical errors</li>
              </ul>
              <p>We do not sell your information or use it for advertising.</p>
            </Section>

            <Section title="4. Payments">
              <p>
                You can pay your dues at the Society office, or by bank or mobile
                transfer and then uploading proof of the payment in the System. An
                authorized Society Admin checks every payment before it is applied
                to your account; nothing changes your dues without this review.
              </p>
              <p>
                When online payment is available, it is processed by SSLCommerz, a
                licensed payment gateway. Your card, mobile banking, and bank
                account details are entered on SSLCommerz's secure pages; the
                Society never receives or stores them.
              </p>
            </Section>

            <Section title="5. Where Your Data Is Stored and Who Processes It">
              <p>
                We use the following service providers to run the System. Each
                one receives only the information it needs for its task:
              </p>
              <ul className="list-disc pl-5 space-y-1">
                <li><strong>Clerk</strong>: sign-up, login, and your profile photo</li>
                <li><strong>MongoDB Atlas</strong>: the database holding your membership and payment records</li>
                <li>
                  <strong>Supabase Storage</strong>: documents and payment proofs.
                  Payment proofs are stored privately and shown only to you and the
                  Society's Admins.
                </li>
                <li>
                  <strong>Cloudinary</strong>: public photos, such as the gallery,
                  events, notices, and committee pages
                </li>
                <li><strong>Resend</strong>: sending emails such as receipts and reminders</li>
                <li>
                  <strong>Sentry</strong>: technical error reports, from which email
                  addresses and phone numbers are removed
                </li>
                <li><strong>SSLCommerz</strong>: online payments, when available</li>
              </ul>
              <p>
                Some of these providers may store data on servers outside
                Bangladesh. All data sent between your device and our servers is
                encrypted.
              </p>
            </Section>

            <Section title="6. Who Can Access Your Information">
              <p>
                Access to member data is restricted by role within the System:
              </p>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  <strong>Admins</strong> can view and manage member records, dues,
                  and payments as part of Society administration.
                </li>
                <li>
                  <strong>Content Managers</strong> are Society staff who manage the
                  website's content (notices, events, gallery, committee, and
                  announcements), maintain the membership records used for
                  registration, and prepare Society reports. To do this they can
                  view membership details and dues and payment reports. They
                  cannot confirm or change payments, change fees, or edit member
                  profiles.
                </li>
                <li>
                  <strong>Other members</strong> cannot view your personal details,
                  dues, or payment history.
                </li>
              </ul>
              <p>
                Every action that affects your membership status, role, or payment
                records is permanently logged for audit and accountability purposes.
              </p>
            </Section>

            <Section title="7. Data Retention">
              <p>
                Membership and payment records are part of the Society's financial
                records. We keep them for as long as your membership is active and
                afterwards, for as long as the Society needs them for its accounts
                and audits.
              </p>
              <p>
                If your membership is removed, your account is closed and you can
                no longer sign in, but your payment history and audit records are
                kept. Your membership number is retired and is not given to anyone
                else.
              </p>
            </Section>

            <Section title="8. Your Rights and Choices">
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  You can update your name, designation, addresses, plot details,
                  and nominee details yourself from your profile.
                </li>
                <li>You can change your profile photo from your account settings.</li>
                <li>
                  You can view and download your payment history and receipts from
                  your dashboard at any time.
                </li>
                <li>
                  To correct your phone number or other fixed details, or to ask
                  how your data is used, contact the Society office. Your
                  membership number cannot be changed, to protect the integrity of
                  Society financial records.
                </li>
              </ul>
            </Section>

            <Section title="9. Cookies and Local Storage">
              <p>
                The System uses only what it needs to work: sign-in cookies from
                Clerk that keep you logged in, and your language choice (English or
                Bangla) saved on your device. We do not use advertising or tracking
                cookies.
              </p>
            </Section>

            <Section title="10. Changes to This Policy">
              <p>
                We may update this Privacy Policy from time to time. Material
                changes will be communicated via a notice on this platform, and the
                date at the top of this page will change.
              </p>
            </Section>

            <Section title="11. Contact Us">
              <p>
                For questions about this Privacy Policy or your personal data,
                please contact the Society office through the Contact page or the
                question feature on your member dashboard.
              </p>
            </Section>
          </div>
        </motion.div>
      </div>
    </div>
  );
};

export default PrivacyPolicy;