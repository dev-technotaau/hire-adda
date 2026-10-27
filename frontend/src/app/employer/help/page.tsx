'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Briefcase, ChevronDown, HelpCircle, X } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import PriorityWhatsappBanner from '@/components/billing/PriorityWhatsappBanner';
import HelpCenterTickets from '@/components/support/HelpCenterTickets';
import HiringEnquiryForm from '@/components/support/HiringEnquiryForm';
import { hiringEnquiryService } from '@/services/hiring-enquiry.service';
import { QUERY_KEYS } from '@/constants/config';
import { formatRelativeDate } from '@/lib/utils';
import { ENQUIRY_STATUS_COLORS } from '@/types/hiring-enquiry';

// ── FAQ Data ──

interface FaqItem {
  question: string;
  answer: string;
}

const FAQS: FaqItem[] = [
  {
    question: 'How do I post a new job?',
    answer:
      'Navigate to "My Jobs" from the sidebar and click "Post New Job". Fill in the job title, description, requirements, location, salary range, and other details. You can save as a draft or publish immediately. Published jobs will be visible to candidates within minutes.',
  },
  {
    question: 'How do I manage applications for my job postings?',
    answer:
      'Go to "My Jobs", click on a specific job posting, and select "View Applications". You can filter applications by status (New, Reviewed, Shortlisted, Rejected), view candidate profiles, download resumes, and update application statuses. You can also leave internal notes on each application.',
  },
  {
    question: 'How do I search for and find candidates?',
    answer:
      'Use the "Candidates" section in the sidebar to access our candidate search. Filter by skills, experience, location, education, and more. You can save searches for later use, bookmark promising candidates, and send them messages or invitations to apply for your open positions.',
  },
  {
    question: 'How does company verification work?',
    answer:
      'Go to "Verification" in the sidebar and choose GST verification (your GSTIN and the GST registration certificate) or, for an individual employer without GST, identity verification (a government ID such as your PAN card). Our team usually decides within 2 days; if anything needs fixing, you update the same request instead of starting over. Verified companies receive a badge on their profile and job postings, which increases candidate trust and application rates.',
  },
  {
    question: 'How does billing and subscription work?',
    answer:
      'Hire Adda offers flexible plans for employers. Visit your account settings to view your current plan, usage, and upgrade options. You can manage payment methods, download invoices, and set up auto-renewal. Contact our support team if you need a custom enterprise plan.',
  },
  {
    question: 'How do I use webhooks and the API?',
    answer:
      'Go to Settings > Webhooks to configure HTTP endpoints that receive real-time notifications for events like new applications, status changes, and messages. Each webhook is secured with HMAC signatures. You can test webhooks, view delivery history, and retry failed deliveries. For API access, refer to our developer documentation.',
  },
];

// ── Main Page ──

/**
 * Employer help centre: FAQs, the hiring team (enquiries go to their own
 * pipeline, apart from support tickets) and the employer's tickets.
 */
export default function EmployerHelpPage() {
  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-8">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Help & Support</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Find answers to common questions or contact our support team
          </p>
        </div>

        <PriorityWhatsappBanner role="employer" />

        <FaqSection />
        <HiringHelpSection />
        <HelpCenterTickets role="employer" />
      </div>
    </DashboardLayout>
  );
}

// ── FAQ Section ──

function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const toggle = (index: number) => {
    setOpenIndex((prev) => (prev === index ? null : index));
  };

  return (
    <Card>
      <div className="mb-6 flex items-center gap-3">
        <div className="bg-primary-light flex h-10 w-10 items-center justify-center rounded-lg">
          <HelpCircle className="text-primary h-5 w-5" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-[var(--text)]">Frequently Asked Questions</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            Quick answers to common employer questions
          </p>
        </div>
      </div>

      <div className="divide-y divide-[var(--border)]">
        {FAQS.map((faq, index) => (
          <div key={index}>
            <Tooltip content="Toggle answer" className="w-full">
              <button
                type="button"
                onClick={() => toggle(index)}
                className="hover:text-primary flex w-full cursor-pointer items-center justify-between py-4 text-left transition-colors"
              >
                <span className="pr-4 text-sm font-medium text-[var(--text)]">{faq.question}</span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform duration-200 ${
                    openIndex === index ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </Tooltip>
            {openIndex === index && (
              <p className="pb-4 text-sm leading-relaxed text-[var(--text-secondary)]">
                {faq.answer}
              </p>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}

// ── Hiring help ──

function HiringHelpSection() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const { data } = useQuery({
    queryKey: QUERY_KEYS.HIRING_ENQUIRIES.MINE,
    queryFn: () => hiringEnquiryService.mine(),
    staleTime: 60_000,
  });
  const enquiries = data?.data ?? [];

  return (
    <Card>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="bg-primary-light flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
            <Briefcase className="text-primary h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-[var(--text)]">Need help hiring?</h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Tell our hiring team which roles you need to fill and a specialist will call you back.
            </p>
          </div>
        </div>
        <Button
          variant={open ? 'outline' : 'primary'}
          size="sm"
          leftIcon={open ? <X className="h-4 w-4" /> : <Briefcase className="h-4 w-4" />}
          onClick={() => {
            setOpen(!open);
            setFormKey((k) => k + 1);
          }}
        >
          {open ? 'Close' : 'Talk to our hiring team'}
        </Button>
      </div>

      {open && (
        <div className="mt-6 border-t border-[var(--border)] pt-6">
          <HiringEnquiryForm
            key={formKey}
            surface="help-center"
            pageContext="help-center-employer"
            onSubmitted={() =>
              queryClient.invalidateQueries({ queryKey: QUERY_KEYS.HIRING_ENQUIRIES.MINE })
            }
            onClose={() => setOpen(false)}
          />
        </div>
      )}

      {enquiries.length > 0 && (
        <div className="mt-6 border-t border-[var(--border)] pt-4">
          <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">Your hiring enquiries</h3>
          <ul className="divide-y divide-[var(--border)]">
            {enquiries.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[var(--text)]">{e.hiringFor}</p>
                  <p className="text-xs text-[var(--text-muted)]">
                    <span className="font-mono">{e.enquiryNumber}</span> · {e.companyName} ·{' '}
                    {formatRelativeDate(e.createdAt)}
                    {e.assignedTo?.firstName ? ` · with ${e.assignedTo.firstName}` : ''}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${ENQUIRY_STATUS_COLORS[e.status]}`}
                >
                  {e.statusLabel}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
