/**
 * Employers are listed until they opt out (owner decision, 23 Oct 2026): an
 * external job is indexed from the start when it passes the quality gate
 * (ingest/pipeline/moderate.ts), and an opted-out employer stays off, by
 * domain or, without one, by name (ingest/pipeline/blocklist.ts).
 */
jest.mock('../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../services/moderation.service', () => ({
  moderationService: { screenContent: () => ({ flaggedTerms: [], severity: 'none' }) },
}));

import {
  IngestBlocklistType,
  JobSeoMode,
  JobSourceCategory,
  JobSourceLegalBasis,
} from '@prisma/client';
import { resolveSourcePolicy, type SourcePolicy } from '../policy/source-policy';
import { admissionSeoMode, indexableSeoMode, type IndexGateInput } from '../pipeline/moderate';
import { Blocklist } from '../pipeline/blocklist';

const publicApi = (over: { boardLegalBasis?: JobSourceLegalBasis } = {}): SourcePolicy =>
  resolveSourcePolicy({
    category: JobSourceCategory.ATS_PUBLIC,
    licence: {
      legalBasis: JobSourceLegalBasis.PUBLIC_CAREERS_API,
      boardLegalBasis: over.boardLegalBasis ?? null,
      publicApiFullText: false,
    },
  });

const good: IndexGateInput = {
  descriptionText: 'x'.repeat(1200),
  flags: [],
  companyResolved: true,
  qualityScore: 80,
  scamScore: 0,
};

describe('admissionSeoMode', () => {
  it('indexes a job that passes the gate when it is published', () => {
    expect(admissionSeoMode(publicApi(), good)).toBe(JobSeoMode.INDEX_NO_MARKUP);
    expect(
      admissionSeoMode(publicApi({ boardLegalBasis: JobSourceLegalBasis.EMPLOYER_CONSENT }), good)
    ).toBe(JobSeoMode.INDEX_MARKUP);
  });

  it('indexes a job whatever its description length (owner decision, 3 Nov 2026)', () => {
    const consented = publicApi({ boardLegalBasis: JobSourceLegalBasis.EMPLOYER_CONSENT });
    expect(admissionSeoMode(publicApi(), { ...good, descriptionText: 'short' })).toBe(
      JobSeoMode.INDEX_NO_MARKUP
    );
    expect(admissionSeoMode(consented, { ...good, descriptionText: 'short' })).toBe(
      JobSeoMode.INDEX_MARKUP
    );
    // JobPosting markup needs a description: a job with none is indexed without it.
    expect(admissionSeoMode(consented, { ...good, descriptionText: '' })).toBe(
      JobSeoMode.INDEX_NO_MARKUP
    );
  });

  it('keeps snippet-only and doubtful jobs out', () => {
    const policy = publicApi();
    expect(admissionSeoMode(policy, { ...good, flags: ['SNIPPET_ONLY'] })).toBe(JobSeoMode.NOINDEX);
    expect(admissionSeoMode(policy, { ...good, scamScore: 30 })).toBe(JobSeoMode.NOINDEX);
    expect(admissionSeoMode(policy, { ...good, companyResolved: false })).toBe(JobSeoMode.NOINDEX);
  });

  it('indexes a published job whatever its quality score (owner decision, 4 Nov 2026)', () => {
    const policy = publicApi();
    expect(policy.seo.minQualityScoreForIndex).toBe(0);
    expect(admissionSeoMode(policy, { ...good, qualityScore: 0 })).toBe(JobSeoMode.INDEX_NO_MARKUP);
    // Publishing keeps its own minimum: a record under it waits for review.
    expect(policy.quality.minQualityScore).toBeGreaterThan(0);
    // A source that sets an indexing minimum keeps the jobs under it out.
    const strict = { ...policy, seo: { ...policy.seo, minQualityScoreForIndex: 40 } };
    expect(admissionSeoMode(strict, { ...good, qualityScore: 10 })).toBe(JobSeoMode.NOINDEX);
  });

  it('keeps a source that points search engines at the employer on CANONICAL_SOURCE', () => {
    const policy = resolveSourcePolicy({
      category: JobSourceCategory.ATS_PUBLIC,
      sourcePolicy: { seo: { mode: JobSeoMode.CANONICAL_SOURCE } },
      licence: { legalBasis: JobSourceLegalBasis.PUBLIC_CAREERS_API, publicApiFullText: false },
    });
    expect(admissionSeoMode(policy, good)).toBe(JobSeoMode.CANONICAL_SOURCE);
  });
});

describe('indexableSeoMode', () => {
  const government = resolveSourcePolicy({
    category: JobSourceCategory.GOVERNMENT,
    licence: { legalBasis: JobSourceLegalBasis.OFFICIAL_NOTICE, publicApiFullText: false },
  });

  it('indexes an official notice that charges a fee, without markup', () => {
    expect(
      indexableSeoMode(government, { ...good, flags: ['FEE_MENTIONED'] }, { official: true })
    ).toBe(JobSeoMode.INDEX_NO_MARKUP);
    expect(indexableSeoMode(government, good, { official: true })).toBe(JobSeoMode.INDEX_MARKUP);
  });

  it('never indexes a fee outside an official notice', () => {
    expect(indexableSeoMode(publicApi(), { ...good, flags: ['FEE_MENTIONED'] })).toBe(
      JobSeoMode.NOINDEX
    );
  });
});

describe('Blocklist: opted-out employers', () => {
  const blocklist = new Blocklist([
    { type: IngestBlocklistType.EMPLOYER_OPT_OUT, value: 'acme.com', reason: 'opted out' },
    { type: IngestBlocklistType.EMPLOYER_OPT_OUT, value: 'zenith corp', reason: 'opted out' },
  ]);

  it('matches the domain and its subdomains', () => {
    expect(blocklist.companyDomain('https://careers.acme.com/jobs')?.type).toBe(
      IngestBlocklistType.EMPLOYER_OPT_OUT
    );
    expect(blocklist.companyDomain('acme.org')).toBeNull();
  });

  it('matches a company without a domain by its name, whatever the legal suffix', () => {
    expect(blocklist.companyName('Zenith Corp')?.type).toBe(IngestBlocklistType.EMPLOYER_OPT_OUT);
    expect(blocklist.companyName('Zenith Pvt. Ltd.')?.type).toBe(
      IngestBlocklistType.EMPLOYER_OPT_OUT
    );
    expect(blocklist.companyName('Zenova')).toBeNull();
  });
});
