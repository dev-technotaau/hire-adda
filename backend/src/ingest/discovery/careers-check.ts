/**
 * Whether an employer's own careers site is worth checking: when none of the
 * ATSs found on its website is one a running source reads (owner decision,
 * 5 Nov 2026). It used to be checked only when no ATS at all was found, which
 * dropped the employers on iCIMS, SuccessFactors, Darwinbox, Taleo and the
 * like (219 of the census's), whose jobs often sit on their own domain
 * (`jobs.company.com`) with JobPosting markup. The careers-site reader only
 * reads the employer's own domain (careers-site.ts), never an ATS's host.
 */
export function needsCareersSiteCheck(
  refs: Array<{ ats: string }>,
  readable: (ats: string) => boolean
): boolean {
  return refs.every((ref) => !readable(ref.ats));
}
