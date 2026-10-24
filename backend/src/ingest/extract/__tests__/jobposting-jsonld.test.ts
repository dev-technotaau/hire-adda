/**
 * schema.org JobPosting extraction (ingest/extract/jobposting-jsonld.ts):
 * the only part of a careers page the ingest reads (D21, D25).
 */
import { extractJobPostings, jsonLdBlocks } from '../jobposting-jsonld';

const page = (...blocks: unknown[]) =>
  `<html><head>${blocks
    .map((b) => `<script type="application/ld+json">${JSON.stringify(b)}</script>`)
    .join('')}</head><body><h1>Careers</h1></body></html>`;

describe('extractJobPostings', () => {
  it('reads a single posting with an Indian address', () => {
    const [job] = extractJobPostings(
      page({
        '@context': 'https://schema.org',
        '@type': 'JobPosting',
        title: 'Backend Engineer',
        datePosted: '2026-10-01',
        validThrough: '2026-11-30',
        hiringOrganization: { '@type': 'Organization', name: 'Acme' },
        jobLocation: {
          '@type': 'Place',
          address: { addressLocality: 'Pune', addressRegion: 'MH', addressCountry: 'IN' },
        },
        directApply: false,
      })
    );
    expect(job).toMatchObject({
      title: 'Backend Engineer',
      datePosted: '2026-10-01',
      hiringOrganization: 'Acme',
      countries: ['IN'],
      india: true,
      directApply: false,
    });
  });

  it('finds postings inside @graph and arrays, and skips other types', () => {
    const jobs = extractJobPostings(
      page(
        {
          '@graph': [
            { '@type': 'WebSite', name: 'Acme' },
            { '@type': ['JobPosting'], title: 'A' },
          ],
        },
        [{ '@type': 'JobPosting', title: 'B', jobLocation: [{ address: 'London, UK' }] }]
      )
    );
    expect(jobs.map((j) => j.title)).toEqual(['A', 'B']);
    expect(jobs[1]!.india).toBe(false);
  });

  it('marks remote postings and reads applicant location requirements', () => {
    const [job] = extractJobPostings(
      page({
        '@type': 'JobPosting',
        title: 'Remote role',
        jobLocationType: 'TELECOMMUTE',
        applicantLocationRequirements: { '@type': 'Country', name: 'India' },
      })
    );
    expect(job!.remote).toBe(true);
    expect(job!.india).toBe(true);
  });

  it('survives broken blocks', () => {
    const html =
      '<script type="application/ld+json">{ not json </script>' +
      page({ '@type': 'JobPosting', title: 'Ok' });
    expect(extractJobPostings(html).map((j) => j.title)).toEqual(['Ok']);
    expect(jsonLdBlocks(html)).toHaveLength(2);
  });
});
