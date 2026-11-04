/**
 * ATS fingerprints (ingest/discovery/ats-fingerprints.ts): reading the ATS
 * and board name from a careers link, the basis of board discovery.
 */
import {
  atsReferenceKey,
  atsUrlsInText,
  detectAtsReference,
  detectJobBoard,
} from '../ats-fingerprints';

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

  it('names no board from a leftover of the page or a script', () => {
    // An undecoded entity: the `#` of `&#x2F;` starts the fragment, leaving `CX_1001&`
    expect(
      detectAtsReference(
        'https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001&#x2F;job'
      )
    ).toBeUndefined();
    expect(detectAtsReference('https://jobs.lever.co/${options.accountname}')).toBeUndefined();
    expect(
      detectAtsReference('https://careers.smartrecruiters.com/${CONFIG.company}')
    ).toBeUndefined();
  });

  it('names no board from a link without a site', () => {
    expect(
      detectAtsReference('https://ibqbjb.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience/en/')
    ).toBeUndefined();
    expect(detectAtsReference('https://repsol.wd3.myworkdayjobs.com/en-US/')).toBeUndefined();
  });
});

describe('atsUrlsInText', () => {
  it('decodes the links a page writes into its scripts and JSON', () => {
    const html = [
      '<script>var jobs = "https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001&#x2F;job&#x2F;210802844";</script>',
      '<div data-config="{&quot;url&quot;:&quot;https://wonder.wd1.myworkdayjobs.com/Grubhub_Careers&quot;,&quot;intendedAudience&quot;:1}"></div>',
      '<script>embed("https://boards.greenhouse.io/embed/job_board?for=acme&amp;b=https://acme.com")</script>',
    ].join('\n');
    const urls = atsUrlsInText(html);
    expect(urls).toEqual([
      'https://jpmc.fa.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/job/210802844',
      'https://wonder.wd1.myworkdayjobs.com/Grubhub_Careers',
      'https://boards.greenhouse.io/embed/job_board?for=acme&b=https://acme.com',
    ]);
    expect(urls.map((url) => detectAtsReference(url)?.board)).toEqual([
      'jpmc.fa.oraclecloud.com|CX_1001',
      'wonder|wd1|Grubhub_Careers',
      'acme',
    ]);
  });

  it('finds nothing in a page without ATS links', () => {
    expect(atsUrlsInText('<a href="https://example.com/careers">Careers</a>')).toEqual([]);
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
