/**
 * The scam rules on real phrasing (master §10.2): employers' recruitment-fraud
 * notices and their own business fees are not scams, and the scams the rules
 * are for are still caught. Examples follow postings seen in production on
 * 3 Nov 2026.
 */
import type { NormalisedJob } from '../../types';
import type { SourcePolicy } from '../../policy/source-policy';
import {
  applicantFee,
  moderateJob,
  scamRules,
  sentencesOf,
  warningSpan,
  withoutWarnings,
} from '../moderate';

const job = (description: string, over: Partial<NormalisedJob> = {}): NormalisedJob =>
  ({
    title: 'Sales Executive',
    companyName: 'Acme',
    companyDomain: 'acme.com',
    applyHost: 'acme.com',
    descriptionText: description,
    requirements: null,
    currency: 'INR',
    salaryMin: null,
    salaryMax: null,
    salaryType: null,
    experienceKnown: false,
    experienceMin: 0,
    experienceMax: null,
    flags: [],
    snippetOnly: false,
    skills: [],
    ...over,
  }) as unknown as NormalisedJob;

/** An ATS board's weight (category default). */
const ats = { quality: { scamWeight: 0.3 } } as unknown as SourcePolicy;
const rules = (text: string, over?: Partial<NormalisedJob>) =>
  scamRules(job(text, over)).map((h) => h.rule);

describe('a fee asked of the applicant', () => {
  it('rejects a fee with a sum to pay', () => {
    expect(rules('Registration fee Rs. 500 only, payable before the interview.')).toContain(
      'APPLICANT_PAYS'
    );
    expect(rules('Pay ₹1500 kit charges to confirm your joining.')).toContain('APPLICANT_PAYS');
    expect(
      moderateJob(
        job('A refundable security deposit of ₹2000 is collected from selected candidates.'),
        ats
      ).verdict
    ).toBe('reject');
  });

  it('still rejects a fee next to a promise that there is none', () => {
    expect(applicantFee('No registration fee, only ₹499 processing charges.')).toBe(
      'processing charges'
    );
    expect(applicantFee('We never charge any fee, only registration charges apply.')).toBe(
      'registration charges'
    );
    expect(applicantFee('We never ask for money. Training fee applicable for freshers.')).toBe(
      'Training fee'
    );
  });

  it('rejects a UPI handle to pay', () => {
    expect(applicantFee('Send the amount to hrdesk@ybl to book your interview slot.')).toBe(
      'hrdesk@ybl'
    );
  });
});

describe('not a fee asked of the applicant', () => {
  it('reads whole words: feedback is not a fee', () => {
    expect(applicantFee('Track and follow up on interview feedback and next steps.')).toBeNull();
    expect(
      applicantFee('Integrates real-time security feedback into developer workflows.')
    ).toBeNull();
  });

  it("leaves out the fees a bank's business earns", () => {
    expect(
      applicantFee(
        'Increase the asset book & fee income through higher processing fees & enhanced product offerings.'
      )
    ).toBeNull();
    expect(
      applicantFee(
        'Monitor recovery of processing fees, charges and penal interest in accordance with approved terms.'
      )
    ).toBeNull();
  });

  it("leaves out the fees an employer's warning names", () => {
    expect(
      applicantFee(
        'Be suspicious if you are asked to pay for training materials, processing fees, or background checks before securing a job offer.'
      )
    ).toBeNull();
    expect(
      applicantFee('Acme will never ask you to pay a registration fee or a security deposit.')
    ).toBeNull();
  });

  it('leaves out a fee written as denied', () => {
    expect(applicantFee('There is no registration fee.')).toBeNull();
    expect(applicantFee('A registration fee is not required.')).toBeNull();
  });
});

describe('employers’ warnings to applicants', () => {
  it('drops the warning and keeps the job', () => {
    const text = withoutWarnings(
      'Install and service CT scanners.\nNever send money to anyone suggesting they can provide employment with Acme.'
    );
    expect(text).toContain('Install and service CT scanners');
    expect(text).not.toContain('send money');
  });

  it('keeps what comes before the warning in its sentence', () => {
    const text = withoutWarnings('Data entry work from home, we never ask for money');
    expect(text).toContain('Data entry work from home');
    expect(text).not.toContain('money');
  });

  it('is never a sentence that states a sum of money', () => {
    expect(warningSpan('We never ask for money, pay Rs 500 to confirm your seat')).toBeNull();
  });

  it('is not a promise about the posting itself', () => {
    expect(warningSpan('This is not a scam recruitment drive')).toBeNull();
    expect(warningSpan('Recruitment Fraud Alert: we are aware of phishing scams.')).not.toBeNull();
  });

  it('splits sentences at zero-width spaces', () => {
    expect(
      sentencesOf(
        'Skills of this position.\u200C \u200CRecruitment Fraud Alert We are aware of phishing scams targeting job seekers.'
      )
    ).toHaveLength(2);
  });

  it('scores a fraud notice as nothing', () => {
    const outcome = moderateJob(
      job(
        'Build our ordering systems.\nRecruitment Fraud Alert We are aware of phishing scams targeting job seekers.\nNever send money to anyone suggesting they can provide employment with Acme.'
      ),
      ats
    );
    expect(outcome.hits.map((h) => h.rule)).not.toContain('KEYWORDS');
    expect(outcome.scamScore).toBe(0);
  });

  it("still counts a scam's own keywords", () => {
    const outcome = moderateJob(
      job('Guaranteed income! Pay to join our team, investment required.'),
      ats
    );
    expect(outcome.hits.map((h) => h.rule)).toContain('KEYWORDS');
    expect(outcome.scamScore).toBeGreaterThanOrEqual(30);
  });
});

// D39 (5 Nov 2026): a U.S. Bancorp "Fraud Risk Analyst" in Chennai scored 40
// for "scam, fraud" and was kept out of search engines.
describe("a fraud or risk role's own words", () => {
  const fraudWork =
    'Monitor card transactions to detect fraud and scam patterns, and review phishing reports from customers.';

  it("don't count as scam keywords in a fraud role's title", () => {
    const outcome = moderateJob(job(fraudWork, { title: 'Fraud Risk Analyst' }), ats);
    expect(outcome.hits.map((h) => h.rule)).not.toContain('KEYWORDS');
    expect(outcome.scamScore).toBe(0);
    // Still listed for staff on the warehouse record.
    expect(outcome.keywordTerms).toEqual(expect.arrayContaining(['scam', 'fraud', 'phishing']));
  });

  it.each(['AML Investigator', 'KYC Analyst', 'Information Security Analyst', 'Internal Auditor'])(
    "don't count in a %s's job either",
    (title) => {
      const outcome = moderateJob(job(fraudWork, { title }), ats);
      expect(outcome.hits.map((h) => h.rule)).not.toContain('KEYWORDS');
    }
  );

  it('still count in any other role', () => {
    const outcome = moderateJob(job(fraudWork, { title: 'Data Entry Operator' }), ats);
    expect(outcome.hits.find((h) => h.rule === 'KEYWORDS')?.score).toBe(40);
    expect(outcome.scamScore).toBeGreaterThanOrEqual(30);
  });

  it('leave the real scam phrases counting in a fraud role', () => {
    const outcome = moderateJob(
      job('Detect fraud. Pay to join our team: send money for your kit, investment required.', {
        title: 'Fraud Analyst',
      }),
      ats
    );
    const keywords = outcome.hits.find((h) => h.rule === 'KEYWORDS');
    expect(keywords?.evidence).not.toMatch(/\bfraud\b/);
    expect(keywords?.score).toBeGreaterThanOrEqual(40);
  });

  it("don't read a risk-free offer as a risk role", () => {
    const outcome = moderateJob(job(fraudWork, { title: 'Risk-free Work From Home' }), ats);
    expect(outcome.hits.map((h) => h.rule)).toContain('KEYWORDS');
  });
});

describe('MLM', () => {
  it("doesn't read a bank's direct selling agents as MLM", () => {
    expect(
      rules('Drive business through Direct Selling Agents (DSAs) and branch channels.')
    ).not.toContain('MLM');
  });

  it('counts direct selling with a fee, and network marketing alone', () => {
    const withFee = scamRules(job('Join our direct selling network, registration fee Rs 999.'));
    expect(withFee.find((h) => h.rule === 'MLM')).toMatchObject({ hard: true });
    expect(rules('Network marketing opportunity with unlimited earnings.')).toContain('MLM');
  });
});

describe('work-from-home clerical', () => {
  it('needs high pay and no company website', () => {
    expect(
      rules('Accuracy in documentation and data entry', { companyDomain: null })
    ).not.toContain('WFH_CLERICAL');
    const highPay = { salaryMax: 45_000, salaryType: 'MONTHLY' } as Partial<NormalisedJob>;
    expect(rules('Data entry work from home', { ...highPay, companyDomain: null })).toContain(
      'WFH_CLERICAL'
    );
    expect(rules('Data entry work from home', highPay)).not.toContain('WFH_CLERICAL');
  });
});

describe('overseas placement', () => {
  it('leaves alone a role based in India that travels abroad', () => {
    expect(
      rules(
        'Travel extensively across India and overseas. Part of the service team for all over India and overseas jobs.'
      )
    ).not.toContain('OVERSEAS_WITHOUT_RA');
  });

  it('flags a placement abroad without a recruiting-agent number', () => {
    expect(rules('Overseas jobs in Dubai for electricians, free visa.')).toContain(
      'OVERSEAS_WITHOUT_RA'
    );
    expect(
      rules('Overseas jobs in Dubai for electricians. Registered with eMigrate.')
    ).not.toContain('OVERSEAS_WITHOUT_RA');
  });
});
