import FeatureWall, { type FeatureGroup } from './FeatureWall';

/**
 * "Why professionals choose Hire Adda": what people can do here, in rows of
 * pills that drift past.
 *
 * Each pill is a feature that works today and is true as it stands.
 * marketing_features.md (repo root) has them all, with their limits, and what we
 * don't have, such as a chat between candidates and employers. A new feature
 * joins its row here when it goes live.
 *
 * Before each, the name of its icon in public/icons/features.svg: a file of its
 * own, which browsers keep. In the page itself they would be over 100 KB.
 */
export const GROUPS: FeatureGroup[] = [
  {
    title: 'Finding jobs',
    features: [
      ['map-pin', 'Search any town or village'],
      ['spell-check', 'Search that forgives typos'],
      ['locate-fixed', 'Jobs near me'],
      ['sliders-horizontal', 'Filter by PF, ESI or cab'],
      ['house', 'Remote and work-from-home jobs'],
      ['graduation-cap', 'Jobs open to freshers'],
      ['shield-alert', 'Scam warning on every job'],
      ['door-open', 'Browse without an account'],
      ['indian-rupee', 'Filter by pay and shift'],
      ['list-filter', 'Results ranked for your profile'],
      ['footprints', 'Walk-in drives near you'],
      ['notebook-pen', 'Internships'],
      ['school', 'Jobs by qualification'],
      ['columns-3', 'Compare jobs side by side'],
      ['map', 'Jobs on a map'],
      ['moon-star', 'Part-time and night-shift jobs'],
      ['shield-check', 'Scam checks on jobs'],
      ['calendar-clock', 'Jobs for your notice period'],
      ['undo-2', 'Jobs after a career break'],
      ['layout-grid', 'Jobs by city, role and industry'],
      ['accessibility', 'Inclusive job filters'],
      ['share-2', 'Share a job on WhatsApp'],
      ['building-2', 'Detailed company pages'],
      ['badge-check', 'Verified company badge'],
      ['star', 'Company reviews and ratings'],
      ['venetian-mask', 'Review a company anonymously'],
      ['user-plus', 'Follow companies you like'],
      ['target', 'Companies that fit you'],
      ['newspaper', 'Community Feed of hiring posts'],
      ['phone', 'Recruiter contacts in the feed'],
      ['flag', 'Report a fake job'],
    ],
  },
  {
    title: 'Your profile, resume and applications',
    features: [
      ['target', 'Match score on every job'],
      ['file-user', 'Free resume builder'],
      ['scan-text', 'AI reads your resume'],
      ['zap', 'One-tap Quick Apply'],
      ['bell-ring', 'Job alerts on WhatsApp and email'],
      ['list-todo', 'Track every application'],
      ['mail-check', 'Application status updates'],
      ['compass', 'Jobs picked for you'],
      ['lightbulb', 'Match Coach'],
      ['eye-off', 'Hide from your current employer'],
      ['layout-template', '15 resume templates'],
      ['wrench', 'Skill gaps for your role'],
      ['wallet', 'Typical pay for your role'],
      ['id-card', 'ID-verified profile'],
      ['file-check', 'ATS-friendly resume PDFs'],
      ['chart-no-axes-column', 'How you compare with others'],
      ['rocket', 'Profile Boost'],
      ['milestone', 'Jobs one step away'],
      ['languages', 'Resumes in Indian languages'],
      ['list-checks', 'Jobs you qualify for'],
      ['eye', 'Companies that viewed you'],
      ['briefcase-business', 'Employment verification'],
      ['files', 'Up to 5 resume versions'],
      ['scan-eye', 'See your profile as employers do'],
      ['clipboard-check', 'Resume checkup'],
      ['scale', 'Each job’s pay beside yours'],
      ['user-cog', 'Choose who sees your profile'],
      ['mails', 'Daily summary of new matches'],
      ['bookmark', 'Save jobs for later'],
      ['chart-line', 'Job search analytics'],
      ['hat-glasses', 'Anonymous profile'],
      ['contact-round', 'Recruiter contact with Premium'],
      ['gauge', 'Profile strength score'],
      ['signpost', 'Guided profile set-up'],
      ['video', 'Video resume link'],
      ['book-open', 'First resume guide'],
      ['message-square-quote', 'Draft self-introduction'],
    ],
  },
  {
    title: 'Hiring',
    features: [
      ['gift', 'First job post free'],
      ['target', 'Match score on every applicant'],
      ['contact-round', 'Applicant contacts included'],
      ['database', 'CV database search'],
      ['user-round-search', 'People who match your job'],
      ['square-kanban', 'Applicant tracking'],
      ['circle-question-mark', 'Screening questions'],
      ['lightbulb', 'Job coach'],
      ['chart-column', 'Hiring analytics'],
      ['lock-open', 'Unlock once for the whole team'],
      ['zap', 'Instant posting once verified'],
      ['eye-off', 'Confidential job posts'],
      ['map-pinned', 'One job, many locations'],
      ['flame', 'Urgent hiring badge'],
      ['list-ordered', 'Hiring priorities'],
      ['bell-ring', 'Alert for every application'],
      ['search', 'Jobs ready for Google search'],
      ['users-round', 'Team accounts and roles'],
      ['trending-up', 'Top Listing Boost'],
      ['webhook', 'Webhooks for hiring events'],
      ['building-2', 'Your own company page'],
      ['bookmark', 'Saved candidates'],
      ['calendar-clock', 'Scheduled job posts'],
      ['arrow-down-wide-narrow', 'CVs ranked by job fit'],
      ['copy', 'Job templates and copies'],
      ['building', 'Claim your company page'],
      ['user-round-check', 'Shortlist before they apply'],
      ['receipt-indian-rupee', 'GST invoice with your GSTIN'],
      ['columns-2', 'Compare candidates'],
      ['user-search', 'Close-fit candidates'],
      ['folder-down', 'Bulk CV download'],
      ['handshake', 'Ask anonymous talent to connect'],
      ['megaphone', 'Followers hear about new jobs'],
      ['list-checks', 'Applicant breakdown and verdict'],
      ['heart-handshake', 'Diversity tags on jobs'],
      ['bell-plus', 'Alerts for new candidates'],
      ['scale', 'How your job compares'],
      ['code-xml', 'API for your hiring data'],
      ['file-spreadsheet', 'Export candidates to Excel'],
      ['badge-percent', 'Pay only the upgrade difference'],
      ['scroll-text', 'Team activity log'],
    ],
  },
  {
    title: 'Services, support and safety',
    features: [
      ['headset', 'Assisted Hiring by specialists'],
      ['message-circle', 'WhatsApp support'],
      ['handshake', 'Vendor Connect for agencies'],
      ['shield-alert', 'Guide to spotting fake jobs'],
      ['fingerprint-pattern', 'Passkey sign-in'],
      ['languages', 'Help answers in 6 languages'],
      ['megaphone-off', 'No third-party ads'],
      ['phone', 'Phone helpline'],
      ['shield-check', 'Two-step sign-in'],
      ['user-round-check', 'Hand-picked candidates'],
      ['user-round-plus', 'Free account, no card needed'],
      ['square-kanban', 'Job board for agencies'],
      ['moon-star', 'Quiet hours for alerts'],
      ['send', 'One quote for up to 25 roles'],
      ['contact', 'Employer contacts for agencies'],
      ['phone-incoming', 'Ask for a call back'],
      ['credit-card', 'UPI, card and net banking'],
      ['crown', 'Priority WhatsApp support'],
      ['monitor-smartphone', 'New-device sign-in alerts'],
      ['download', 'Download your data'],
      ['ticket', 'Support without an account'],
      ['sliders-horizontal', 'Choose how we reach you'],
      ['smartphone', 'Add it to your home screen'],
      ['accessibility', 'Built with accessibility in mind'],
      ['log-out', 'Sign out other devices'],
      ['bot', 'Works with AI assistants'],
      ['keyboard', 'Jump to any page with Ctrl + K'],
      ['bell-ring', 'Browser notifications'],
      ['alarm-clock', 'Reminder before a plan ends'],
      ['panel-top', 'Search from your address bar'],
      ['rss', 'Job feeds for feed readers'],
      ['trash-2', 'Delete your account yourself'],
    ],
  },
];

export default function TrustMarquee() {
  return (
    // Grey band, NOT white: the section below it is white, and a white one here
    // would run into it. Its padding is the same as How It Works', so the page
    // keeps its rhythm.
    <section className="bg-[var(--bg-secondary)] py-16 sm:py-24">
      <h2 className="mb-8 px-4 text-center text-2xl font-bold tracking-tight text-balance text-[var(--text)] sm:text-3xl">
        Why professionals choose Hire Adda
      </h2>
      <FeatureWall groups={GROUPS} />
    </section>
  );
}
