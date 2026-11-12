/**
 * The job page headers' openings and applicants (12 Nov 2026), on the public
 * job page and a signed-in candidate's. The API sends applicants as a band's
 * lower bound (`applicantsBand`, backend utils/applicant-band.ts), never the
 * exact number, and none for an external job.
 */

/**
 * The employer chose not to show the pay: the API drops the numbers and says
 * `salaryNotDisclosed`; `salaryDisclosed: false` alone means the same.
 */
export function salaryHidden(job: {
  salaryDisclosed?: boolean | null;
  salaryNotDisclosed?: boolean | null;
}): boolean {
  return job.salaryNotDisclosed === true || job.salaryDisclosed === false;
}

/** "3 openings", "1 opening"; null when the job doesn't say */
export function openingsLabel(openings: number | null | undefined): string | null {
  if (!openings || openings < 1) return null;
  return `${openings.toLocaleString('en-IN')} ${openings === 1 ? 'opening' : 'openings'}`;
}

/** "Less than 10 applicants", "20+ applicants", "1,000+ applicants"; null when not counted */
export function applicantsLabel(band: number | null | undefined): string | null {
  if (band === null || band === undefined || band < 0) return null;
  return band === 0 ? 'Less than 10 applicants' : `${band.toLocaleString('en-IN')}+ applicants`;
}
