import Card from '@/components/ui/Card';
import { directHrBlocker } from '@/lib/hr-contact';
import type { Job } from '@/types/job';

interface JobContactVisibilityProps {
  job: Job;
  /** The employer's own page says "your"; admin pages say "the company's". */
  audience?: 'employer' | 'admin';
}

/**
 * What candidates see of a job's recruiter contact, on the employer's and the
 * admins' job pages: the hiring team on the job page, the Call / WhatsApp HR
 * buttons, and the contact shared with shortlisted applicants. Mirrors the
 * rules in the backend's recruiter-contact.service.
 */
export default function JobContactVisibility({
  job,
  audience = 'employer',
}: JobContactVisibilityProps) {
  const profile = audience === 'employer' ? 'your company profile' : "the company's profile";

  const hiringTeam = job.hiringTeam
    ? `${job.hiringTeam.name}${job.hiringTeam.designation ? ` · ${job.hiringTeam.designation}` : ''}`
    : job.isConfidential
      ? 'Hidden on confidential jobs'
      : job.company?.showHiringTeam === false
        ? `Turned off in ${profile}`
        : 'No contact person set';

  const directHr = !job.allowDirectHrContact
    ? 'Off'
    : job.directHrContact
      ? 'On'
      : `Not showing: ${directHrBlocker(job) ?? 'no contact mobile number is set.'}`;

  const shortlisted = job.isConfidential
    ? 'Not shared on confidential jobs'
    : job.company?.shareContactWithShortlisted === false
      ? `Turned off in ${profile}`
      : 'Shown to Premium candidates in their application';

  const rows = [
    { label: 'Hiring team on job page', value: hiringTeam, live: Boolean(job.hiringTeam) },
    { label: 'Call / WhatsApp HR', value: directHr, live: Boolean(job.directHrContact) },
    {
      label: 'Contact for shortlisted applicants',
      value: shortlisted,
      live: !job.isConfidential && job.company?.shareContactWithShortlisted !== false,
    },
  ];

  return (
    <Card>
      <h2 className="mb-3 text-base font-semibold text-[var(--text)]">What candidates see</h2>
      <div className="space-y-2 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="flex justify-between gap-4">
            <span className="shrink-0 text-[var(--text-muted)]">{row.label}</span>
            <span
              className={`text-right ${row.live ? 'text-[var(--text)]' : 'text-[var(--text-muted)]'}`}
            >
              {row.value}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-[var(--text-muted)]">
        Contact details are never sent in notifications, emails or WhatsApp messages.
      </p>
    </Card>
  );
}
