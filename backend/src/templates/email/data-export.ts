import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  paragraph,
  greeting,
  signature,
  button,
  infoBox,
  warningBox,
  divider,
  iconCircle,
  smallText,
  BRAND,
} from './_layout';

// ===============================
// Data Export Email Templates
// ===============================

/**
 * "Download my data" is ready (services/account-export). It links the
 * settings page, where the file is downloaded signed in: the file itself is
 * never in an email.
 */
export const userDataExportReady = (
  name: string | null,
  until: string,
  pageUrl: string
): EmailTemplate => ({
  subject: 'Your data is ready to download — Hire Adda',
  html: emailLayout(
    `
        ${iconCircle('&#128230;', '#eef2ff')}
        ${heading('Your data is ready')}
        ${greeting(name || 'there')}
        ${paragraph('The copy of your data you asked for is ready: your profile, applications, messages, orders and activity, with your own files.')}
        ${infoBox([
          { label: 'What it is', value: 'A ZIP file: a PDF to read, and the same as data (JSON)' },
          { label: 'Download it until', value: until },
        ])}
        ${button('Download my data', pageUrl)}
        ${paragraph('You’ll be asked to sign in, so nobody else can open it.')}
        ${warningBox('If you didn’t ask for this, change your password and <a href="mailto:' + BRAND.supportEmail + '" style="color:#92400e;font-weight:600;">tell us</a>.')}
        ${divider()}
        ${smallText('Keep the file somewhere safe: it holds your personal details.')}
        ${signature()}
    `,
    'The copy of your data you asked for is ready.'
  ),
  text: `Hi ${name || 'there'}, the copy of your data you asked for is ready: a ZIP file with a PDF to read, the same as data (JSON), and your own files.\n\nDownload it until ${until} (you'll be asked to sign in): ${pageUrl}\n\nIf you didn't ask for this, change your password and tell us: ${BRAND.supportEmail}`,
});

/**
 * Candidate export (employer-requested XLSX/CSV) ready for download.
 */
export const candidateExportReady = (
  firstName: string | null,
  candidateCount: number,
  format: string,
  downloadUrl: string,
  filename: string
): EmailTemplate => {
  const name = firstName || 'there';
  const formatLabel = format.toUpperCase();

  return {
    subject: 'Your Candidate Export is Ready',
    html: emailLayout(
      `
          ${iconCircle('&#128202;', '#ecfdf5')}
          ${heading('Your Candidate Export is Ready')}
          ${greeting(name)}
          ${paragraph(`Your export of <strong>${candidateCount} candidate${candidateCount === 1 ? '' : 's'}</strong> is now ready for download.`)}
          ${infoBox([
            { label: 'Candidates', value: candidateCount.toString() },
            { label: 'Format', value: formatLabel },
            { label: 'File', value: filename },
          ])}
          ${button(`Download ${formatLabel} File`, downloadUrl)}
          ${divider()}
          ${smallText('You’ll be asked to sign in. The file can be downloaded for 7 days.')}
          ${signature()}
      `,
      `Your candidate export of ${candidateCount} candidates is ready.`
    ),
    text: `Hi ${name}, your export of ${candidateCount} candidate(s) is ready. Download the ${formatLabel} file (sign-in needed): ${downloadUrl}\n\nIt can be downloaded for 7 days. File: ${filename}`,
  };
};

/**
 * Resume ZIP export (employer-requested) ready for download.
 */
export const resumeExportReady = (
  firstName: string | null,
  resumeCount: number,
  skippedCount: number,
  downloadUrl: string,
  filename: string
): EmailTemplate => {
  const name = firstName || 'there';
  const skippedNote =
    skippedCount > 0
      ? `<br/>${skippedCount} candidate${skippedCount === 1 ? '' : 's'} had no resume on file and ${skippedCount === 1 ? 'was' : 'were'} skipped.`
      : '';

  return {
    subject: 'Your Resume Export is Ready',
    html: emailLayout(
      `
          ${iconCircle('&#128196;', '#ecfdf5')}
          ${heading('Your Resume Export is Ready')}
          ${greeting(name)}
          ${paragraph(`Your ZIP archive containing <strong>${resumeCount} resume${resumeCount === 1 ? '' : 's'}</strong> is ready for download.${skippedNote}`)}
          ${infoBox([
            { label: 'Resumes', value: resumeCount.toString() },
            ...(skippedCount > 0
              ? [{ label: 'Skipped (no resume)', value: skippedCount.toString() }]
              : []),
            { label: 'Format', value: 'ZIP' },
            { label: 'File', value: filename },
          ])}
          ${button('Download ZIP File', downloadUrl)}
          ${divider()}
          ${smallText('You’ll be asked to sign in. The file can be downloaded for 7 days.')}
          ${signature()}
      `,
      `Your resume export of ${resumeCount} resumes is ready.`
    ),
    text: `Hi ${name}, your ZIP archive of ${resumeCount} resume(s) is ready. Download it (sign-in needed): ${downloadUrl}\n\n${skippedCount > 0 ? `${skippedCount} candidate(s) had no resume and were skipped.\n\n` : ''}It can be downloaded for 7 days. File: ${filename}`,
  };
};
