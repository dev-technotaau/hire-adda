/**
 * ATS fingerprints (ingest/discovery/ats-fingerprints.ts): reading the ATS
 * and board name from a careers link, the basis of board discovery.
 */
import { atsReferenceKey, detectAtsReference, detectJobBoard } from '../ats-fingerprints';

describe('detectAtsReference', () => {
  it.each([
    ['https://jobs.lever.co/Paytm/abc-123', 'LEVER', 'paytm'],
    ['https://api.lever.co/v0/postings/zeta?mode=json', 'LEVER', 'zeta'],
    ['https://boards.greenhouse.io/stripe/jobs/123', 'GREENHOUSE', 'stripe'],
    ['https://boards.greenhouse.io/embed/job_board?for=inmobi', 'GREENHOUSE', 'inmobi'],
    ['https://job-boards.greenhouse.io/castrol', 'GREENHOUSE', 'castrol'],
    ['https://boards-api.greenhouse.io/v1/boards/razorpay/jobs', 'GREENHOUSE', 'razorpay'],
    ['https://jobs.ashbyhq.com/Sarvam', 'ASHBY', 'Sarvam'],
    ['https://apply.workable.com/huggingface/j/81B46579FE', 'WORKABLE', 'huggingface'],
    ['https://apply.workable.com/api/v1/widget/accounts/techfirefly', 'WORKABLE', 'techfirefly'],
    ['https://jobs.smartrecruiters.com/BoschGroup/1234-engineer', 'SMARTRECRUITERS', 'BoschGroup'],
    [
      'https://mufgub.wd3.myworkdayjobs.com/en-US/MUFG-Careers/job/Mumbai/Analyst_1',
      'WORKDAY',
      'mufgub|wd3|MUFG-Careers',
    ],
    ['https://acme.jobs.personio.de/xml', 'PERSONIO', 'acme'],
    ['https://acme.breezy.hr/p/123', 'BREEZY', 'acme'],
    ['https://acme.bamboohr.com/careers', 'BAMBOOHR', 'acme'],
    ['https://acme.teamtailor.com/jobs', 'TEAMTAILOR', 'acme'],
    ['https://acme.recruitee.com/o/engineer', 'RECRUITEE', 'acme'],
    ['https://acme.applytojob.com/apply', 'JAZZHR', 'acme'],
    ['https://career5.successfactors.com/career?company=AcmeP', 'SUCCESSFACTORS', 'acmep'],
    ['https://careers-acme.icims.com/jobs', 'ICIMS', 'careers-acme'],
  ])('%s → %s %s', (url, ats, board) => {
    expect(detectAtsReference(url)).toMatchObject({ ats, board });
  });

  it('reads Oracle Recruiting sites', () => {
    const ref = detectAtsReference(
      'https://abcd.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/42'
    );
    expect(ref).toMatchObject({
      ats: 'ORACLE_RECRUITING',
      board: 'abcd.fa.ocs.oraclecloud.com|CX_1',
    });
  });

  it('ignores the ATS vendors’ own pages and non-ATS links', () => {
    expect(detectAtsReference('https://jobs.lever.co/')).toBeUndefined();
    expect(detectAtsReference('https://www.workable.com/pricing')).toBeUndefined();
    expect(detectAtsReference('https://example.com/careers')).toBeUndefined();
    expect(detectAtsReference('javascript:void(0)')).toBeUndefined();
  });
});

describe('detectJobBoard', () => {
  it('flags job boards, not company pages', () => {
    expect(detectJobBoard('https://www.naukri.com/acme-jobs')).toBe('NAUKRI');
    expect(detectJobBoard('https://www.linkedin.com/company/acme/jobs/')).toBe('LINKEDIN');
    expect(detectJobBoard('https://www.linkedin.com/company/acme/')).toBeUndefined();
    expect(detectJobBoard('https://in.indeed.com/cmp/Acme')).toBe('INDEED');
  });
});

describe('atsReferenceKey', () => {
  it('is case-insensitive on the board', () => {
    expect(atsReferenceKey({ ats: 'ASHBY', board: 'Sarvam' })).toBe('ASHBY:sarvam');
  });
});
