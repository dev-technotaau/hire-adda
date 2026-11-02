import { EmailTemplateCategory, EmailTemplateStatus } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { AppError } from '../../middleware/error';

/**
 * The employer notice email: a system template in the email template store
 * (free-routes §3.7). Super-admins see it rendered for any board; only a
 * super-admin edits it, and every edit makes a new version (the store's own
 * versioning). A version is sent only after it is marked counsel-approved,
 * and each notice records the version it went out with.
 */

export const NOTICE_TEMPLATE_KEY = 'ingest.noticeTemplate';
export const NOTICE_TEMPLATE_NAME = 'External jobs — employer notice (system)';

export interface NoticeTemplateState {
  templateId: string | null;
  /** The counsel-approved version; null until counsel signs off the wording */
  approvedVersion: number | null;
  approvedBy: string | null;
  approvedAt: string | null;
  counselRef: string | null;
  /** The approved version's content, kept with the approval */
  approvedContent?: { subject: string; htmlBody: string; textBody: string | null } | null;
}

/** The variables the notice fills in. */
export const NOTICE_VARIABLES = [
  { key: 'company_name', label: 'Employer name', required: true, sample: 'Acme Technologies' },
  { key: 'source_name', label: 'Where the jobs are read', required: true, sample: 'Lever' },
  { key: 'india_jobs', label: 'India jobs found', required: true, sample: '12' },
  {
    key: 'careers_url',
    label: "The employer's careers page",
    required: false,
    sample: 'https://jobs.lever.co/acme',
  },
  {
    key: 'listing_url',
    label: 'Where the roles are listed (the Jobs tab of the company page)',
    required: false,
    sample: 'https://hireadda.in/companies/acme-technologies?tab=jobs',
  },
  {
    key: 'go_live_date',
    label: 'When listing starts (today, unless a notice period is set)',
    required: false,
    sample: '5 January 2027',
  },
  { key: 'notice_days', label: 'Notice period (days; 0 by default)', required: false, sample: '0' },
  {
    key: 'opt_out_url',
    label: 'One-click opt-out',
    required: true,
    sample: 'https://hireadda.in/employers/notice/…',
  },
  {
    key: 'consent_url',
    label: 'One-click consent',
    required: true,
    sample: 'https://hireadda.in/employers/notice/…',
  },
  { key: 'bot_url', label: 'About the crawler', required: true, sample: 'https://hireadda.in/bot' },
  {
    key: 'feeds_url',
    label: 'Sending jobs directly',
    required: true,
    sample: 'https://hireadda.in/employers/feeds',
  },
];

const DEFAULT_SUBJECT = '{{company_name}}: your open roles are listed on Hire Adda — your choices';

// Draft wording, for counsel to approve or change (D13): nothing is sent until
// then. Employers are listed until they opt out (owner decision, 23 Oct 2026).
const DEFAULT_HTML = `<p>Hello {{company_name}} team,</p>
<p>Hire Adda is an Indian jobs platform. We list open roles in India from employers' public careers pages, so more job seekers in India find them. We list your open roles in India from your careers page ({{source_name}}; <strong>{{india_jobs}}</strong> at our last check) on Hire Adda: <a href="{{listing_url}}">{{listing_url}}</a>.</p>
<p>Each listing:</p>
<ul>
<li>names your company and shows where the job comes from;</li>
<li>sends candidates to your own careers site to apply — we never change your apply links;</li>
<li>can appear in search engines, like any job on Hire Adda;</li>
<li>closes when the role leaves your careers page.</li>
</ul>
<p>{{company_name}} also has a page on Hire Adda with these roles, where job seekers can leave reviews.</p>
<p><strong>Your choices</strong></p>
<ul>
<li><strong>Do nothing:</strong> your roles stay listed while they are open on your careers page.</li>
<li><strong>Opt out:</strong> <a href="{{opt_out_url}}">opt out with one click</a>. Your roles and your company page are removed within 24 hours, and nothing is listed again.</li>
<li><strong>Agree:</strong> <a href="{{consent_url}}">give consent with one click</a> to show your full job descriptions, so your roles can also appear in Google's job search results.</li>
</ul>
<p>You can also send us your jobs directly as a feed or through our API: <a href="{{feeds_url}}">{{feeds_url}}</a>. How our crawler works: <a href="{{bot_url}}">{{bot_url}}</a>.</p>
<p>— The Hire Adda team</p>`;

async function readState(): Promise<NoticeTemplateState> {
  const row = await prisma.systemConfig.findUnique({ where: { key: NOTICE_TEMPLATE_KEY } });
  const v = (row?.value ?? {}) as Partial<NoticeTemplateState>;
  return {
    templateId: v.templateId ?? null,
    approvedVersion: v.approvedVersion ?? null,
    approvedBy: v.approvedBy ?? null,
    approvedAt: v.approvedAt ?? null,
    counselRef: v.counselRef ?? null,
    approvedContent: v.approvedContent ?? null,
  };
}

async function writeState(state: NoticeTemplateState, actorId: string | null): Promise<void> {
  await prisma.systemConfig.upsert({
    where: { key: NOTICE_TEMPLATE_KEY },
    create: { key: NOTICE_TEMPLATE_KEY, value: state as unknown as object, updatedBy: actorId },
    update: { value: state as unknown as object, updatedBy: actorId },
  });
}

/** The notice template, created (as a draft for counsel) on first use. */
export async function ensureNoticeTemplate(): Promise<
  NoticeTemplateState & { template: { id: string; version: number; status: EmailTemplateStatus } }
> {
  const state = await readState();
  if (state.templateId) {
    const template = await prisma.emailTemplate.findUnique({
      where: { id: state.templateId },
      select: { id: true, version: true, status: true },
    });
    if (template) return { ...state, template };
  }
  const template = await prisma.emailTemplate.create({
    data: {
      name: NOTICE_TEMPLATE_NAME,
      subject: DEFAULT_SUBJECT,
      htmlBody: DEFAULT_HTML,
      category: EmailTemplateCategory.TRANSACTIONAL,
      status: EmailTemplateStatus.DRAFT,
      variables: NOTICE_VARIABLES.map(({ key, label, required, sample }) => ({
        key,
        label,
        required,
        sample,
      })),
      variableSample: Object.fromEntries(NOTICE_VARIABLES.map((v) => [v.key, v.sample])),
      createdBy: 'system',
      versions: {
        create: {
          version: 1,
          subject: DEFAULT_SUBJECT,
          htmlBody: DEFAULT_HTML,
          createdBy: 'system',
        },
      },
    },
    select: { id: true, version: true, status: true },
  });
  const next = {
    ...state,
    templateId: template.id,
    approvedVersion: null,
    approvedBy: null,
    approvedAt: null,
    approvedContent: null,
  };
  await writeState(next, null);
  return { ...next, template };
}

/** Mark the template's current version counsel-approved (super-admin only). */
export async function approveNoticeTemplate(
  actorId: string,
  counselRef: string | null
): Promise<NoticeTemplateState> {
  const current = await ensureNoticeTemplate();
  const lint = await prisma.emailTemplate.findUnique({
    where: { id: current.template.id },
    select: { htmlBody: true, subject: true },
  });
  for (const required of ['{{opt_out_url}}', '{{consent_url}}']) {
    if (!lint?.htmlBody.includes(required)) {
      throw new AppError(
        `The notice must keep its ${required} link`,
        400,
        'NOTICE_TEMPLATE_INVALID'
      );
    }
  }
  const template = await prisma.emailTemplate.findUniqueOrThrow({
    where: { id: current.template.id },
  });
  // The store snapshots a version only when it is replaced, so the version
  // being approved (the current one) gets its row here; the approved content
  // is also kept with the approval, so pruning old versions can't lose it.
  await prisma.emailTemplateVersion.upsert({
    where: { templateId_version: { templateId: template.id, version: template.version } },
    create: {
      templateId: template.id,
      version: template.version,
      subject: template.subject,
      preheader: template.preheader,
      htmlBody: template.htmlBody,
      textBody: template.textBody,
      createdBy: actorId,
    },
    update: {
      subject: template.subject,
      preheader: template.preheader,
      htmlBody: template.htmlBody,
      textBody: template.textBody,
    },
  });
  const next: NoticeTemplateState = {
    templateId: template.id,
    approvedVersion: template.version,
    approvedBy: actorId,
    approvedAt: new Date().toISOString(),
    counselRef: counselRef ?? current.counselRef,
    approvedContent: {
      subject: template.subject,
      htmlBody: template.htmlBody,
      textBody: template.textBody,
    },
  };
  await prisma.emailTemplate.update({
    where: { id: template.id },
    data: { status: EmailTemplateStatus.ACTIVE },
  });
  await writeState(next, actorId);
  return next;
}

/** The approved version's content, or null when no version is approved yet. */
export async function approvedNoticeVersion(): Promise<{
  templateId: string;
  version: number;
  subject: string;
  htmlBody: string;
  textBody: string | null;
} | null> {
  const state = await readState();
  if (!state.templateId || !state.approvedVersion) return null;
  if (state.approvedContent) {
    return {
      templateId: state.templateId,
      version: state.approvedVersion,
      ...state.approvedContent,
    };
  }
  const v = await prisma.emailTemplateVersion.findUnique({
    where: { templateId_version: { templateId: state.templateId, version: state.approvedVersion } },
  });
  if (!v) return null;
  return {
    templateId: state.templateId,
    version: v.version,
    subject: v.subject,
    htmlBody: v.htmlBody,
    textBody: v.textBody,
  };
}

/** The notice template's id, if it exists (for the email store's guards). */
export async function noticeTemplateId(): Promise<string | null> {
  return (await readState()).templateId;
}

/**
 * The email template store's guard for the notice template (§3.7): only a
 * super-admin edits it, and nobody deletes or archives it, since every notice
 * records the version it went out with.
 */
export async function assertNoticeTemplateChange(
  ids: string[],
  user: { role: string },
  op: 'edit' | 'delete' | 'status'
): Promise<void> {
  const id = await noticeTemplateId();
  if (!id || !ids.includes(id)) return;
  if (op !== 'edit') {
    throw new AppError(
      'The employer notice template is a system template: it cannot be deleted or archived',
      409,
      'NOTICE_TEMPLATE_LOCKED'
    );
  }
  if (user.role !== 'SUPER_ADMIN') {
    throw new AppError(
      'Only a super-admin can edit the employer notice template',
      403,
      'NOTICE_TEMPLATE_LOCKED'
    );
  }
}

export async function noticeTemplateState(): Promise<
  NoticeTemplateState & { currentVersion: number | null; approvedIsCurrent: boolean }
> {
  const ensured = await ensureNoticeTemplate();
  return {
    templateId: ensured.templateId,
    approvedVersion: ensured.approvedVersion,
    approvedBy: ensured.approvedBy,
    approvedAt: ensured.approvedAt,
    counselRef: ensured.counselRef,
    currentVersion: ensured.template.version,
    approvedIsCurrent: ensured.approvedVersion === ensured.template.version,
  };
}
