/**
 * The number of visits beside a job (`Job.views`): the Analytics page's own
 * count over the job's whole life, public page and signed-in page together
 * (backend analytics/job-visits.ts). The Analytics page counts the dates picked.
 */
export const JOB_VISITS_HELP =
  'All visits to this job’s page since it was posted. The company’s own team, our staff and automated visits aren’t counted.';

/** For our staff, who also see jobs older than the visitor records */
export const STAFF_JOB_VISITS_HELP = `${JOB_VISITS_HELP} Visits before 16 November 2026 weren’t recorded.`;

/** "1 visit", "1,204 visits" */
export const jobVisits = (n: number | null | undefined): string =>
  `${(n ?? 0).toLocaleString('en-IN')} ${n === 1 ? 'visit' : 'visits'}`;
