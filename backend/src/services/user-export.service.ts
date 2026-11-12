import type { Prisma } from '@prisma/client';
import { csvCell } from '../audit/export';
import { istTime } from '../utils/ist-time';

/**
 * The User Management bulk "Export CSV / Export XLSX" file (11 Nov 2026).
 * Until then the action wrote an audit entry and nothing else, while the
 * page said an email was on its way. The file now downloads straight away,
 * as the Candidate data desk's exports do: no copy is left in storage or in
 * a mailbox. Who may be in it is decided before (admin.service
 * bulkExportUsers: the bulk target scope), and the export is audited there.
 */

/** What a row reads from each account. */
export const USER_EXPORT_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  mobileNumber: true,
  whatsappNumber: true,
  role: true,
  isActive: true,
  isSuspended: true,
  isEmailVerified: true,
  isMobileVerified: true,
  isWhatsappVerified: true,
  createdAt: true,
  lastActiveAt: true,
  lastLoginAt: true,
  deletionRequestedAt: true,
  companyProfile: { select: { companyName: true } },
  // A team member's company, when they own none
  employerTeamSeats: {
    where: { status: 'ACTIVE' },
    select: { company: { select: { companyName: true } } },
    take: 1,
  },
  candidateProfile: { select: { currentLocation: true, profileCompleteness: true } },
} satisfies Prisma.UserSelect;

export type UserForExport = Prisma.UserGetPayload<{ select: typeof USER_EXPORT_SELECT }>;

export interface ExportFile {
  buffer: Buffer;
  mime: string;
  filename: string;
}

const COLUMNS = [
  { key: 'id', header: 'User ID', width: 38 },
  { key: 'name', header: 'Name', width: 24 },
  { key: 'email', header: 'Email', width: 32 },
  { key: 'mobile', header: 'Mobile', width: 16 },
  { key: 'whatsapp', header: 'WhatsApp', width: 16 },
  { key: 'role', header: 'Role', width: 12 },
  { key: 'status', header: 'Status', width: 18 },
  { key: 'emailVerified', header: 'Email verified', width: 14 },
  { key: 'mobileVerified', header: 'Mobile verified', width: 15 },
  { key: 'whatsappVerified', header: 'WhatsApp verified', width: 17 },
  { key: 'company', header: 'Company', width: 28 },
  { key: 'location', header: 'Location', width: 22 },
  { key: 'profileComplete', header: 'Profile complete', width: 16 },
  { key: 'joined', header: 'Joined', width: 24 },
  { key: 'lastActive', header: 'Last active', width: 24 },
  { key: 'lastSignIn', header: 'Last sign-in', width: 24 },
] as const;

type Row = Record<(typeof COLUMNS)[number]['key'], string>;

const ROLE_LABELS: Record<string, string> = {
  CANDIDATE: 'Candidate',
  EMPLOYER: 'Employer',
  ADMIN: 'Admin',
  SUPER_ADMIN: 'Super Admin',
};

const yesNo = (value: boolean) => (value ? 'Yes' : 'No');
const when = (date: Date | null) => (date ? istTime(date) : '');

/** The account's state, as the User Management list shows it. */
function statusOf(user: UserForExport): string {
  if (user.isSuspended) return 'Suspended';
  if (!user.isActive) return 'Deactivated';
  if (user.deletionRequestedAt) return 'Deletion requested';
  return 'Active';
}

export function userExportRow(user: UserForExport): Row {
  const profile = user.candidateProfile;
  return {
    id: user.id,
    name: [user.firstName, user.lastName].filter(Boolean).join(' '),
    email: user.email,
    mobile: user.mobileNumber ?? '',
    // The number WhatsApp goes to (its own, else the mobile), once verified
    whatsapp: user.isWhatsappVerified ? (user.whatsappNumber ?? user.mobileNumber ?? '') : '',
    role: ROLE_LABELS[user.role] ?? user.role,
    status: statusOf(user),
    emailVerified: yesNo(user.isEmailVerified),
    mobileVerified: yesNo(user.isMobileVerified),
    whatsappVerified: yesNo(user.isWhatsappVerified),
    company:
      user.companyProfile?.companyName ?? user.employerTeamSeats[0]?.company.companyName ?? '',
    location: profile?.currentLocation ?? '',
    profileComplete:
      user.role === 'CANDIDATE' && profile ? `${profile.profileCompleteness ?? 0}%` : '',
    joined: when(user.createdAt),
    lastActive: when(user.lastActiveAt),
    lastSignIn: when(user.lastLoginAt),
  };
}

/** Excel reads a UTF-8 CSV's names right only after this mark. */
const BOM = '\uFEFF';

/** Today in India, for the file name ("2026-11-11"). */
const istDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/**
 * The accounts as a CSV (UTF-8 with a byte-order mark, so Excel reads the
 * names right; no cell is ever a formula) or an Excel workbook.
 */
export async function buildUsersExport(
  users: UserForExport[],
  format: 'csv' | 'xlsx'
): Promise<ExportFile> {
  const rows = users.map(userExportRow);
  const filename = `hire-adda-users-${istDay()}.${format}`;

  if (format === 'csv') {
    const lines = [
      COLUMNS.map((c) => csvCell(c.header)).join(','),
      ...rows.map((row) => COLUMNS.map((c) => csvCell(row[c.key])).join(',')),
    ];
    return {
      buffer: Buffer.from(`${BOM}${lines.join('\r\n')}\r\n`, 'utf8'),
      mime: 'text/csv; charset=utf-8',
      filename,
    };
  }

  const ExcelJS = (await import('exceljs')).default;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Hire Adda';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet('Users', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  // Text cells only: a value starting with "=" stays text in a workbook
  sheet.addRows(rows);
  sheet.getRow(1).font = { bold: true };
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNS.length } };
  return {
    buffer: Buffer.from(await workbook.xlsx.writeBuffer()),
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    filename,
  };
}
