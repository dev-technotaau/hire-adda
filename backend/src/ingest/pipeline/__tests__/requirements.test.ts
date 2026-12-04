import { NoticePeriodPreference as N, SpecificDegree as D } from '@prisma/client';
import { noticeUpTo, readRequirements, readingIsEmpty } from '../requirements';

/**
 * The job-description reader (docs/candidate-career-stage/STAGE-FEATURES.md §5):
 * what is written plainly is read, with its words; what isn't, isn't guessed.
 */

const NOW = new Date('2026-11-27T10:00:00Z');
const read = (description: string, title = 'Software Engineer', postedAt: Date | null = NOW) =>
  readRequirements({ title, description, postedAt, now: NOW });

describe('degrees', () => {
  it('reads a qualification line', () => {
    const r = read('Qualification: B.E./B.Tech in Computer Science, IT, ECE or related field');
    expect(r.degrees).toEqual([D.BTECH_BE]);
    expect(r.branches).toEqual([
      'Computer Science',
      'Information Technology',
      'Electronics & Communication',
    ]);
    expect(r.evidence.find((e) => e.field === 'degrees')?.text).toContain('B.E./B.Tech');
  });

  it('reads the lines under a qualifications heading', () => {
    const r = read(
      [
        'Responsibilities',
        'Build dashboards',
        'Education',
        'MBA (Marketing/Finance)',
        'BBA or BCA',
      ].join('\n')
    );
    expect(r.degrees).toEqual([D.BCA, D.BBA, D.MBA_PGDM]);
    expect(r.branches).toEqual(['Finance', 'Marketing']);
  });

  it('reads any graduate, said several ways', () => {
    expect(read('Education: Any Graduate').degrees).toEqual([D.ANY_GRADUATE]);
    expect(read('Candidates should be graduates in any stream').degrees).toEqual([D.ANY_GRADUATE]);
    expect(read('Qualification: Graduate').degrees).toEqual([D.ANY_GRADUATE]);
    expect(read('Any Post Graduate can apply').degrees).toEqual([D.ANY_POSTGRADUATE]);
  });

  it('reads accounting qualifications without mistaking CS for computer science', () => {
    expect(read('Qualified CA / CS preferred').degrees).toEqual(
      expect.arrayContaining([D.CA, D.CS])
    );
    const r = read('Required: B.Tech CS/IT');
    expect(r.degrees).toEqual([D.BTECH_BE]);
    expect(r.branches).toEqual(['Computer Science', 'Information Technology']);
  });

  it('reads engineering diplomas', () => {
    const r = read('Eligibility: Diploma/B.E in Mechanical Engineering');
    expect(r.degrees).toEqual(expect.arrayContaining([D.BTECH_BE, D.DIPLOMA_ENGINEERING]));
    expect(r.branches).toEqual(['Mechanical Engineering']);
  });

  it('keeps electrical, electronics and their pairs apart', () => {
    expect(read('Required: B.Tech in Electrical & Electronics').branches).toEqual([
      'Electrical & Electronics',
    ]);
    expect(read('Required: B.Tech in Electrical or Electronics').branches).toEqual([
      'Electrical Engineering',
      'Electronics Engineering',
    ]);
  });

  it('stops a degree’s subject at what is about experience', () => {
    const r = read('Must have an MBA with 3 years of experience in marketing and finance');
    expect(r.degrees).toEqual([D.MBA_PGDM]);
    expect(r.branches).toEqual([]);
  });

  it('leaves branches out for any branch', () => {
    const r = read('Eligibility: B.E./B.Tech (any branch) 2025 and 2026 pass outs');
    expect(r.degrees).toEqual([D.BTECH_BE]);
    expect(r.branches).toEqual([]);
    expect(r.batches).toEqual([2025, 2026]);
  });

  it('reads a degree in the title', () => {
    expect(read('Join our team.', 'MBA Fresher - Sales Executive').degrees).toEqual([D.MBA_PGDM]);
  });

  it('never reads a degree on sale or a line that isn’t about qualifications', () => {
    expect(read('Counsel students for MBA admissions and B.Tech courses').degrees).toEqual([]);
    expect(read('Required: sell our MBA programme to working professionals').degrees).toEqual([]);
    expect(read('We are a leading MBA college in Pune.').degrees).toEqual([]);
    expect(read('Proficient in MS Office and MS Excel is required').degrees).toEqual([]);
    expect(read('Experience with LLM APIs is required').degrees).toEqual([]);
    expect(read('Report to the MD and CA team. Required: 3 years in sales').degrees).toEqual([]);
    expect(read('Candidates should be able to work with a BA (business analyst)').degrees).toEqual(
      []
    );
  });
});

describe('batches', () => {
  it('reads years beside batch words', () => {
    expect(read('Freshers from the 2024 & 2025 batch can apply').batches).toEqual([2024, 2025]);
    expect(read('YOP: 2025/2026').batches).toEqual([2025, 2026]);
    expect(read('2023-2025 pass outs are eligible').batches).toEqual([2023, 2024, 2025]);
    expect(read('Year of passing: 2026').batches).toEqual([2026]);
    expect(read('Open to students graduating in 2027').batches).toEqual([2027]);
  });

  it('never reads a year that isn’t a plain list', () => {
    expect(read('Graduates who passed out in 2022 or later').batches).toEqual([]);
    expect(read('Batch 2023 onwards').batches).toEqual([]);
    expect(read('Founded in 2020. We are hiring freshers this year').batches).toEqual([]);
    expect(read('Founded in 2021. Hiring the 2025 batch').batches).toEqual([2025]);
    expect(read('Pass outs of 2009 are welcome').batches).toEqual([]);
  });
});

describe('notice periods', () => {
  it('reads immediate joiners', () => {
    expect(read('Immediate joiners only').notice).toEqual([N.IMMEDIATE]);
  });

  it('reads the longest notice accepted, and every shorter one', () => {
    expect(read('Notice period: Immediate to 30 days').notice).toEqual(noticeUpTo(30));
    expect(read('Candidates who can join within 15 days').notice).toEqual([
      N.IMMEDIATE,
      N.FIFTEEN_DAYS,
    ]);
    expect(read('Notice period: 60 days').notice).toEqual(noticeUpTo(60));
    expect(read('Looking for 30 days notice candidates').notice).toEqual(noticeUpTo(30));
    expect(read('Notice period up to 3 months').notice).toEqual(noticeUpTo(90));
  });

  it('adds negotiable when said', () => {
    expect(read('Notice period: negotiable').notice).toEqual([N.NEGOTIABLE]);
  });

  it('never reads the job’s own terms of leaving', () => {
    expect(read('A notice period of 90 days applies after confirmation').notice).toEqual([]);
    expect(read('We can buy out your notice period of 60 days').notice).toEqual([]);
    expect(read('Joining bonus of 30 days salary').notice).toEqual([]);
  });
});

describe('walk-in drives', () => {
  it('reads a drive with its date, time and venue', () => {
    const r = read(
      [
        'Walk-in Interview for Customer Support',
        'Date: 3rd Dec 2026',
        'Time: 10:00 AM - 4:00 PM',
        'Venue: Tower B, Prestige Tech Park, Marathahalli, Bengaluru',
      ].join('\n')
    );
    expect(r.walkIn).toEqual({
      startDate: new Date('2026-12-03T00:00:00Z'),
      endDate: null,
      time: '10:00 AM to 4:00 PM',
      venue: 'Tower B, Prestige Tech Park, Marathahalli, Bengaluru',
    });
  });

  it('reads a range of days and a date without a year against the posting date', () => {
    const r = read('Walk-in drive from 1st to 5th December, 11am-3pm', 'Walk-in for Freshers');
    expect(r.walkIn?.startDate).toEqual(new Date('2026-12-01T00:00:00Z'));
    expect(r.walkIn?.endDate).toEqual(new Date('2026-12-05T00:00:00Z'));
    expect(r.walkIn?.time).toBe('11 AM to 3 PM');
  });

  it('reads a drive across the new year', () => {
    const r = read('Walk-in dates: 30th Dec to 2nd Jan 2027');
    expect(r.walkIn?.startDate).toEqual(new Date('2026-12-30T00:00:00Z'));
    expect(r.walkIn?.endDate).toEqual(new Date('2027-01-02T00:00:00Z'));
  });

  it('marks a walk-in whose date and place are only in the description', () => {
    expect(read('Walk-in interviews happen every Saturday at our office').walkIn).toEqual({
      startDate: null,
      endDate: null,
      time: null,
      venue: null,
    });
  });

  it('keeps contact details out of the venue', () => {
    const r = read(
      'Walk-in interview on 4 Dec 2026\nVenue: Plot 12, Sector 62, Noida [contact details removed — use the apply link]'
    );
    expect(r.walkIn?.venue).toBe('Plot 12, Sector 62, Noida');
  });

  it('never reads walk-in customers, a deadline or a refusal as a drive', () => {
    expect(read('Attend to walk-in customers at the showroom').walkIn).toBeNull();
    expect(read('No walk-ins please. Apply online.').walkIn).toBeNull();
    const r = read('Walk-in interview\nLast date to apply: 10 Dec 2026');
    expect(r.walkIn?.startDate).toBeNull();
  });
});

describe('pay', () => {
  it('reads pay beside a pay word, made yearly', () => {
    expect(read('CTC: 4-6 LPA').pay).toEqual({ min: 400_000, max: 600_000 });
    expect(read('Salary: Rs. 15,000 - 20,000 per month + incentives').pay).toEqual({
      min: 180_000,
      max: 240_000,
    });
    expect(read('Stipend: 10000/month', 'Marketing Intern').pay).toEqual({
      min: 120_000,
      max: 120_000,
    });
    expect(read('Package: Up to 6 LPA').pay).toEqual({ min: null, max: 600_000 });
    expect(read('We offer ₹3.5-4.5 LPA for freshers').pay).toEqual({
      min: 350_000,
      max: 450_000,
    });
  });

  it('never reads what isn’t the job’s pay, or two figures that disagree', () => {
    expect(read('Salary: as per industry standards').pay).toBeNull();
    expect(read('Incentives up to 2 LPA on targets').pay).toBeNull();
    expect(read('Relocation package of 50,000 provided').pay).toBeNull();
    expect(read('Pay scale: Level 7 (44,900 - 1,42,400)').pay).toBeNull();
    expect(read('CTC 3.6 LPA for freshers and 6 LPA for experienced').pay).toBeNull();
    expect(read('Salary based on experience 2-4 years').pay).toBeNull();
    expect(read('Salary: $120,000 - $140,000').pay).toBeNull();
  });
});

describe('the reading', () => {
  it('finds nothing in a description that says none of it', () => {
    const r = read('Build and ship features in React. Work with a friendly team.');
    expect(readingIsEmpty(r)).toBe(true);
    expect(r.evidence).toEqual([]);
  });

  it('keeps the words each value came from', () => {
    const r = read(
      [
        'Eligibility: B.Tech (CSE) 2026 batch',
        'Immediate joiners preferred',
        'CTC: 5 LPA',
        'Walk-in drive on 5th Dec 2026',
      ].join('\n')
    );
    const fields = new Set(r.evidence.map((e) => e.field));
    expect([...fields].sort()).toEqual([
      'batches',
      'branches',
      'degrees',
      'notice',
      'pay',
      'walkIn',
    ]);
    expect(r.evidence.every((e) => e.text.length <= 162)).toBe(true);
  });
});

describe('labelled lines (D7, 28 Nov 2026)', () => {
  it('reads the lines Indian job sites end with', () => {
    const r = read(
      [
        'Build payment APIs.',
        'Role: Back End Developer',
        'Industry Type: IT Services & Consulting',
        'Department: Engineering - Software & QA',
        'Employment Type: Full Time, Permanent',
        'Role Category: Software Development',
      ].join('\n')
    );
    expect(r.labelled).toEqual({
      role: 'Back End Developer',
      industry: 'IT Services & Consulting',
      department: 'Engineering - Software & QA',
      roleCategory: 'Software Development',
      employmentType: 'FULL_TIME',
    });
    expect(r.evidence.find((e) => e.field === 'role')?.text).toBe('Role: Back End Developer');
    expect(readingIsEmpty(r)).toBe(false);
  });

  it('reads several on one line when the breaks were lost', () => {
    const r = read('Role: Accountant Industry Type: Banking Department: Finance & Accounting');
    expect(r.labelled.role).toBe('Accountant');
    expect(r.labelled.industry).toBe('Banking');
    expect(r.labelled.department).toBe('Finance & Accounting');
  });

  it('reads an employment type as a job type', () => {
    expect(read('Employment Type: Full Time, Temporary/Contractual').labelled.employmentType).toBe(
      'CONTRACT'
    );
    expect(read('Employment Type: Part Time').labelled.employmentType).toBe('PART_TIME');
    expect(read('Job Type: Internship').labelled.employmentType).toBe('INTERNSHIP');
    expect(read('Employment Type: Whatever').labelled.employmentType).toBeNull();
  });

  it('leaves sentences, labels mid-line and empty values alone', () => {
    const r = read(
      [
        'Role: As a member of our team you will own the payments platform end to end and more',
        'In this role: you will build things',
        'Department: N/A',
        'Industry:',
      ].join('\n')
    );
    expect(r.labelled).toEqual({
      role: null,
      industry: null,
      department: null,
      roleCategory: null,
      employmentType: null,
    });
  });
});

describe('what the job offers (D7, 28 Nov 2026)', () => {
  it('reads a benefits part, under its heading or after its colon', () => {
    expect(
      read(
        ['About us', 'We build things.', 'Benefits', 'Mediclaim', 'PF, ESI', 'Gratuity'].join('\n')
      ).benefits
    ).toEqual(['health_insurance', 'pf', 'esi', 'gratuity']);
    expect(read('What we offer: Free meals, cab facility and a joining bonus').benefits).toEqual([
      'free_meals',
      'cab_pickup_drop',
      'joining_bonus',
    ]);
  });

  it('stops at the next heading or labelled line', () => {
    const r = read(
      ['Perks:', 'Free meals', 'Requirements:', 'Health insurance sales experience'].join('\n')
    );
    expect(r.benefits).toEqual(['free_meals']);
    const labelled = read(['Benefits:', 'Paid leave', 'Role: Gratuity Officer'].join('\n'));
    expect(labelled.benefits).toEqual(['paid_leave']);
  });

  it('never reads the rest of the description, or an HR job’s duties', () => {
    expect(read('Sell health insurance, PF advisory and term life insurance.').benefits).toEqual(
      []
    );
    expect(
      read('Benefits administration: health insurance, PF and gratuity for 2,000 staff').benefits
    ).toEqual([]);
  });

  it('reads the source’s own benefits text', () => {
    const r = readRequirements({
      title: 'Driver',
      description: 'Drive the company van.',
      benefits: 'Accommodation provided. Food allowance.',
      now: NOW,
    });
    expect(r.benefits).toEqual(['accommodation', 'meal_allowance']);
    expect(r.evidence.some((e) => e.field === 'benefits')).toBe(true);
  });

  it('never a work mode', () => {
    expect(read('Benefits: Work from home, hybrid, PF').benefits).toEqual(['pf']);
  });
});
