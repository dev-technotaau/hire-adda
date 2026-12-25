import { escapeHtml } from '../../utils/rich-text';
import { istTime } from '../../utils/ist-time';

/**
 * The download as a document people can read (your-data.pdf): the same
 * content as your-data.json, a section for each part, in plain words. Long
 * lists show their newest rows and say how many more are in the JSON.
 */

/** Rows of a list shown before "and N more" */
const SHOWN = 200;
/** A list whose rows have at most this many fields reads as a table */
const TABLE_COLUMNS = 7;

/** The sections, in reading order; one not named here goes last under its key. */
const TITLES: Record<string, string> = {
  account: 'Your account',
  candidateProfile: 'Your profile',
  companyProfile: 'Your company',
  applications: 'Your applications',
  applicationsOnOtherSites: 'Applications on employers’ own sites',
  savedJobs: 'Saved jobs',
  jobAlerts: 'Job alerts',
  followedCompanies: 'Companies you follow',
  jobMatches: 'Jobs we suggested',
  resumeBuilder: 'Resume builder',
  sharedWith: 'Who got your details',
  jobsPosted: 'Jobs you posted',
  team: 'Teams',
  hiringTools: 'Hiring tools',
  assistedHiring: 'Assisted Hiring',
  vendor: 'Vendor Connect',
  hiringEnquiries: 'Hiring enquiries and quotes',
  billing: 'Orders, payments and plans',
  support: 'Support and contact messages',
  notifications: 'Notifications',
  textMessages: 'SMS and WhatsApp',
  marketingEmails: 'Marketing emails',
  reviewsAndReports: 'Reviews and reports',
  jobsShared: 'Jobs you shared',
  drafts: 'Unfinished forms',
  searches: 'Searches',
  pagesVisited: 'Pages you visited',
  verifications: 'Verification',
  companyClaims: 'Company pages you claimed',
  consents: 'Consents',
  security: 'Sign-ins and devices',
  activity: 'Your activity',
  dataDownloads: 'Your data downloads',
};

/** Field names a plain reading of the key would get wrong */
const LABELS: Record<string, string> = {
  dob: 'Date of birth',
  bio: 'About',
  currSalary: 'Current salary',
  currentCtc: 'Current CTC',
  expectedCtc: 'Expected CTC',
  ctcMin: 'CTC from',
  ctcMax: 'CTC to',
  gstin: 'GSTIN',
  gstNumber: 'GST number',
  cinNumber: 'CIN',
  panNumber: 'PAN',
  llpinNumber: 'LLPIN',
  tanNumber: 'TAN',
  vpa: 'UPI ID',
  vpaHandle: 'UPI ID',
  buyerGstin: 'GSTIN',
  sms: 'SMS',
  whatsapp: 'WhatsApp',
  itSkills: 'IT skills',
  mfaEnabled: 'Two-factor sign-in',
  url: 'Address',
  uiPreferences: 'Menu settings',
  adminComments: 'Our note to you',
};

/** "isEmailVerified" → "Email verified", "preferredWorkMode" → "Preferred work mode" */
export function labelOf(key: string): string {
  if (LABELS[key]) return LABELS[key];
  const words = key
    .replace(/^(is|has)(?=[A-Z])/, '')
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\bip\b/g, 'IP')
    .replace(/\bid\b/g, 'ID')
    .replace(/\burl\b/g, 'address')
    .replace(/\bgst\b/g, 'GST')
    .replace(/\bctc\b/g, 'CTC')
    .replace(/\bwhatsapp\b/g, 'WhatsApp');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const isEmpty = (v: unknown): boolean =>
  v === null ||
  v === undefined ||
  v === '' ||
  (Array.isArray(v) && v.every(isEmpty)) ||
  (typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(isEmpty));
const isPlain = (v: unknown) => v === null || typeof v !== 'object';
const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

function plain(v: unknown): string {
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'string' && ISO.test(v)) return escapeHtml(istTime(new Date(v)));
  // A code reads as words: "NOT_DISCLOSED" → "Not disclosed"
  if (typeof v === 'string' && /^[A-Z][A-Z\d]*(_[A-Z\d]+)+$/.test(v)) {
    const words = v.toLowerCase().replace(/_/g, ' ');
    return escapeHtml(words.charAt(0).toUpperCase() + words.slice(1));
  }
  return escapeHtml(String(v ?? ''));
}

function more(count: number): string {
  return count > SHOWN
    ? `<p class="more">The newest ${SHOWN} of ${count}. All of them are in your-data.json.</p>`
    : '';
}

function list(rows: unknown[]): string {
  const kept = rows.filter((r) => !isEmpty(r));
  const shown = kept.slice(0, SHOWN);
  if (shown.every(isPlain)) return `<p>${shown.map(plain).join(', ')}</p>${more(kept.length)}`;
  const records = shown.filter(isRecord);
  const columns = [
    ...new Set(records.flatMap((r) => Object.keys(r).filter((k) => !isEmpty(r[k])))),
  ];
  if (
    records.length === shown.length &&
    columns.length <= TABLE_COLUMNS &&
    records.every((r) => columns.every((c) => isPlain(r[c] ?? null)))
  ) {
    const head = columns.map((c) => `<th>${escapeHtml(labelOf(c))}</th>`).join('');
    const body = records
      .map((r) => `<tr>${columns.map((c) => `<td>${plain(r[c])}</td>`).join('')}</tr>`)
      .join('');
    return `<table class="rows"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>${more(kept.length)}`;
  }
  return `${shown.map((r) => `<div class="card">${block(r)}</div>`).join('')}${more(kept.length)}`;
}

function block(value: unknown): string {
  if (isEmpty(value)) return '';
  if (isPlain(value)) return `<p>${plain(value)}</p>`;
  if (Array.isArray(value)) return list(value);
  const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => !isEmpty(v));
  const simple = entries.filter(([, v]) => isPlain(v) || (Array.isArray(v) && v.every(isPlain)));
  const nested = entries.filter((e) => !simple.includes(e));
  const table = simple.length
    ? `<table class="facts"><tbody>${simple
        .map(
          ([k, v]) =>
            `<tr><th>${escapeHtml(labelOf(k))}</th><td>${
              Array.isArray(v)
                ? v
                    .filter((x) => !isEmpty(x))
                    .map(plain)
                    .join(', ')
                : plain(v)
            }</td></tr>`
        )
        .join('')}</tbody></table>`
    : '';
  return table + nested.map(([k, v]) => `<h3>${escapeHtml(labelOf(k))}</h3>${block(v)}`).join('');
}

const STYLE = `
  @page { size: A4; margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Noto Sans', 'Noto Sans Devanagari', Arial, sans-serif; font-size: 10pt; color: #1f2937; margin: 0; }
  h1 { font-size: 20pt; margin: 0 0 4pt; }
  h2 { font-size: 14pt; margin: 20pt 0 6pt; padding-bottom: 3pt; border-bottom: 1pt solid #d1d5db; break-after: avoid; }
  h3 { font-size: 11pt; margin: 10pt 0 4pt; break-after: avoid; }
  p { margin: 4pt 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .lead, .more { color: #6b7280; }
  .card { border: 1pt solid #e5e7eb; border-radius: 4pt; padding: 6pt 8pt; margin: 6pt 0; }
  table { width: 100%; border-collapse: collapse; margin: 4pt 0; }
  th, td { text-align: left; vertical-align: top; padding: 3pt 6pt 3pt 0; overflow-wrap: anywhere; white-space: pre-wrap; }
  .facts th { width: 34%; font-weight: 600; color: #4b5563; }
  .rows th { font-weight: 600; color: #4b5563; border-bottom: 1pt solid #d1d5db; }
  .rows td { border-bottom: 0.5pt solid #e5e7eb; }
`;

/** The document's HTML, with nothing to load from anywhere. */
export function readableHtml(data: Record<string, unknown>): string {
  const { exportedAt, ...sections } = data;
  const order = Object.keys(TITLES);
  const place = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  const keys = Object.keys(sections)
    .filter((k) => !isEmpty(sections[k]))
    .sort((a, b) => place(a) - place(b));
  const body = keys
    .map((k) => `<h2>${escapeHtml(TITLES[k] ?? labelOf(k))}</h2>${block(sections[k])}`)
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Your data on Hire Adda</title><style>${STYLE}</style></head><body>
<h1>Your data on Hire Adda</h1>
<p class="lead">Made on ${plain(exportedAt)}. The same details, complete, are in your-data.json, and your own files are in the “files” folder.</p>
${body}
</body></html>`;
}

/** The document as a PDF, drawn by the server's shared Chromium. */
export async function readablePdf(html: string): Promise<Buffer> {
  const { withTab } = await import('../../utils/shared-browser');
  return withTab({ kind: 'account_data' }, async (page) => {
    await page.setContent(html, { waitUntil: 'load', timeout: 60_000 });
    const pdf = await page.pdf({ format: 'A4', printBackground: true, timeout: 120_000 });
    return Buffer.from(pdf);
  });
}
