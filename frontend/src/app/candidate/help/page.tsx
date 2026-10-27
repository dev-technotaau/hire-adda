'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import PriorityWhatsappBanner from '@/components/billing/PriorityWhatsappBanner';
import HelpCenterTickets from '@/components/support/HelpCenterTickets';

// ---------------------------------------------------------------------------
// FAQ Data
// ---------------------------------------------------------------------------

const FAQ_ITEMS = [
  {
    question: 'How does the application process work?',
    answer:
      'Once you find a job you are interested in, click "Apply" on the job listing. You will be prompted to review your profile and submit any required documents. After applying, you can track the status of your application from the Applications page. Employers will review your application and may reach out for interviews through the platform.',
  },
  {
    question: 'How can I improve my profile to attract more employers?',
    answer:
      'Complete all sections of your profile, including a professional headline, summary, work experience, education, and skills. Upload a professional photo and keep your resume up to date. A profile completeness score above 80% significantly increases your visibility in employer searches. Adding relevant certifications and portfolio links also helps.',
  },
  {
    question: 'What file formats are supported for resume uploads?',
    answer:
      'We accept resumes in PDF, DOC, and DOCX formats. The maximum file size is 5 MB. We recommend uploading a PDF to ensure formatting is preserved. Once uploaded, our AI-powered resume parser will extract key information to enhance your profile automatically.',
  },
  {
    question: 'How do I search and filter jobs effectively?',
    answer:
      'Use the search bar on the Jobs page to enter keywords, job titles, or company names. You can refine results using filters for location, experience level, salary range, job type (full-time, part-time, remote), and industry. Save your frequently used search filters as Saved Searches to get notified when new matching jobs are posted.',
  },
  {
    question: 'How do notifications work?',
    answer:
      'You can receive notifications via email, SMS, WhatsApp, and in-app push notifications. Configure your preferences from Settings > Notifications. You will be notified about new job matches, application status updates, messages from employers, and profile views. Real-time in-app notifications appear in the bell icon at the top of the page.',
  },
  {
    question: 'How do I keep my account secure?',
    answer:
      'We recommend enabling Two-Factor Authentication (MFA) from Settings > Security. You can also register passkeys for passwordless sign-in. Regularly review your active sessions and revoke any you do not recognise. Use a strong, unique password and never share your login credentials. If you suspect unauthorised access, change your password immediately and contact support.',
  },
];

// ---------------------------------------------------------------------------
// Page Component
// ---------------------------------------------------------------------------

/**
 * Candidate help centre: FAQs and the candidate's own tickets. The ticket
 * form offers candidate topics only (no employer hiring enquiry) and
 * records the page the candidate came from (components/support).
 */
export default function CandidateHelpPage() {
  // ── FAQ accordion state ──
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  return (
    <DashboardLayout requiredRole={['CANDIDATE']}>
      <div className="space-y-8">
        {/* ── Page header ── */}
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Help &amp; Support</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Find answers to common questions or create a support ticket
          </p>
        </div>

        <PriorityWhatsappBanner role="candidate" />

        {/* ─────────────────────────────────────────────────────── */}
        {/* FAQ Section                                            */}
        {/* ─────────────────────────────────────────────────────── */}
        <section>
          <h2 className="mb-4 text-lg font-semibold text-[var(--text)]">
            Frequently Asked Questions
          </h2>
          <div className="space-y-3">
            {FAQ_ITEMS.map((faq, idx) => (
              <Card key={idx} variant="bordered" padding="sm">
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-center justify-between text-left"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                >
                  <span className="pr-4 text-sm font-medium text-[var(--text)]">
                    {faq.question}
                  </span>
                  {openFaq === idx ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                  )}
                </button>
                {openFaq === idx && (
                  <p className="mt-3 text-sm leading-relaxed text-[var(--text-secondary)]">
                    {faq.answer}
                  </p>
                )}
              </Card>
            ))}
          </div>
        </section>

        {/* ─────────────────────────────────────────────────────── */}
        {/* My Tickets Section                                     */}
        {/* ─────────────────────────────────────────────────────── */}
        <HelpCenterTickets role="candidate" />
      </div>
    </DashboardLayout>
  );
}
