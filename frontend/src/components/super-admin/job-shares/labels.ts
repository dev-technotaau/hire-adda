/** Names for what the job shares pages show (backend job-share.service). */

export const CHANNEL_LABEL: Record<string, string> = {
  WHATSAPP: 'WhatsApp',
  LINKEDIN: 'LinkedIn',
  X: 'X (Twitter)',
  FACEBOOK: 'Facebook',
  TELEGRAM: 'Telegram',
  EMAIL: 'Email',
  COPY_LINK: 'Copied link',
  NATIVE: 'Device share sheet',
};

/** Where the share button was */
export const SURFACE_LABEL: Record<string, string> = {
  JOB_PAGE: 'Job page',
  CANDIDATE_JOB_PAGE: 'Job page (candidate)',
  EMPLOYER_JOB_PAGE: 'Job page (employer)',
  JOB_CARD: 'Job search card',
  CANDIDATE_JOB_CARD: 'Job search card (candidate)',
  HOME: 'Home page',
  COMPANY_PAGE: 'Company page',
  SIMILAR_JOBS: 'Similar jobs',
  SAVED_JOBS: 'Saved jobs',
  RECOMMENDATIONS: 'Recommendations',
  DASHBOARD: 'Candidate dashboard',
  JOB_ALERTS: 'Job alert matches',
  MAP: 'Map view',
  VENDOR_JOBS: 'Vendor job board',
  EMPLOYER_JOBS: 'Employer’s job list',
  EMPLOYER_PROFILE: 'Employer’s profile preview',
  OTHER: 'Elsewhere',
};

export const ROLE_LABEL: Record<string, string> = {
  CANDIDATE: 'Candidate',
  EMPLOYER: 'Employer',
  ADMIN: 'Admin',
  SUPER_ADMIN: 'Super admin',
  GUEST: 'Guest (signed out)',
};

export const ORIGIN_LABEL: Record<string, string> = {
  NATIVE: 'Posted on Hire Adda',
  EXTERNAL: 'From other sources',
};

export const labelOf = (labels: Record<string, string>, key: string) => labels[key] ?? key;

/** "Asha Rao" for an account, "Guest 1a2b3c" for a guest */
export const sharerLabel = (sharer: { name: string } | null, guestTag: string | null): string =>
  sharer ? sharer.name : guestTag ? `Guest ${guestTag}` : 'Guest';

export const fmtWhen = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '—';
