import { readTitle, withShownTitle } from '../title';

/** Real titles from employers' systems, and how they show. */
const SHOWN: Array<[source: string, shown: string]> = [
  // An employer's code-style title: "Role_Business Unit_codes_City"
  ['Personal Banker-Inbound_BRANCH BANKING_0466_1280_1010640', 'Personal Banker (Inbound)'],
  [
    'Area Sales Manager - HF_HOUSING FINANCE_0412_8087_1058005',
    'Area Sales Manager (Housing Finance)',
  ],
  [
    'Sky Service Cards - RM_Sky Channel-Contact Centre Inbound_Bengaluru',
    'Relationship Manager (Sky Service Cards)',
  ],
  [
    'Relationship Manager - LAP_Loan Against Property-Sales_Chennai',
    'Relationship Manager (Loan Against Property)',
  ],
  [
    'Elite Banker-Business Banking-Outbound_BRANCH BANKING_0468_0658_1094592',
    'Elite Banker (Business Banking, Outbound)',
  ],
  ['Field Executive_Tractors and Farm Equipments (TFE)_0177_8087_1100018_HRR', 'Field Executive'],
  [
    'Sr.Sales Excecutive_Tractors and Farm Equipments (TFE)_0405_8250_1099820',
    'Senior Sales Executive',
  ],
  ['Relationship Officer-811_Digital Banking Kotak 811-Sales_Pune', 'Relationship Officer'],
  ['Regional Manager_CORPORATE REAL ESTATE (CRE)_0412_1419_1072565_HRR', 'Regional Manager'],
  [
    'Gold Loan Relationship Officer_Loans Against Gold-Marketing Branches Operations_Chennai',
    'Gold Loan Relationship Officer',
  ],
  ['Premier Acquisition Manager-Sales-Sales', 'Premier Acquisition Manager (Sales)'],
  ['RM - CASA_BRANCH BANKING_0466_1280_1010640', 'Relationship Manager (CASA)'],
  ['HRBP_Bangalore', 'HRBP'],
  ['Senior_Expert (AI_Engineering)', 'Senior Expert (AI Engineering)'],

  // Pipes, places and years: said, not shown
  ['Credit Manager - Midmarket & NBFC| New Delhi', 'Credit Manager (Midmarket & NBFC)'],
  ['Head – Product & Portfolio (Gold Loan)| Mumbai', 'Head (Product & Portfolio, Gold Loan)'],
  [
    'Sr Team Member - Wholesale, SME & Treasury| New Delhi',
    'Senior Team Member (Wholesale, SME & Treasury)',
  ],
  ['Staff Site Reliability Engineer - Bangalore | 10+ Yrs', 'Staff Site Reliability Engineer'],
  [
    'Software Engineer | C or C++, Packet/Slow Path , L2& L3 Protocols | Bangalore | 5 to 7 years',
    'Software Engineer',
  ],
  ['AI Operations Engineer - 8 to 12 yrs', 'AI Operations Engineer'],
  [
    'ASIC Design Verification Engineer - 5 years to 13Years - Bangalore',
    'ASIC Design Verification Engineer',
  ],
  [
    'Senior Principal System Administrator(SAP BASIS,15+ Years,Bangalore))',
    'Senior Principal System Administrator (SAP BASIS)',
  ],
  [
    'Lead Engineer(3-6 Years,Fui verification & Python,Hyderabad)',
    'Lead Engineer (Fui Verification & Python)',
  ],
  ['Sales Executive - Pune / Mumbai / Delhi', 'Sales Executive'],
  [
    'Finance Analyst-Techno-Functional Financial Analyst – Finance, AI & Advanced Analytics - 6+yrs exp',
    'Finance Analyst (Techno-Functional Financial Analyst, Finance, AI & Advanced Analytics)',
  ],

  // Codes, dates and advertising go
  ['Senior Payroll Specialist -11944', 'Senior Payroll Specialist'],
  ['Cloud Engineer I ( Azure ) - IN', 'Cloud Engineer I (Azure)'],
  ['FY27-Project Lead Engineer-DCS', 'Project Lead Engineer (DCS)'],
  ['FBS Claims Operations Specialist (February 2027)', 'FBS Claims Operations Specialist'],
  ['Walk In Drive - Executive Back Office Support - 21st October', 'Executive Back Office Support'],
  ['Diploma Engineer Trainee - (2026 passout)', 'Diploma Engineer Trainee'],
  ['Urgent Hiring for Sales Executive', 'Sales Executive'],

  // Numbers that mean something stay: Roman grades, levels, products
  [
    'Software Engineer II (Full Stack) - Consumer Intelligence & Engagement',
    'Software Engineer II (Full Stack, Consumer Intelligence & Engagement)',
  ],
  ['Technology Support III - DevOps, SRE', 'Technology Support III (DevOps, SRE)'],
  ['Systems Engr II - TSI - Design and Engineer', 'Systems Engineer II (TSI, Design and Engineer)'],
  ['Business Processes Analyst 2', 'Business Processes Analyst 2'],
  ['L3 Tech Support', 'L3 Tech Support'],
  ['Lead IEC61850 Application Engineer', 'Lead IEC61850 Application Engineer'],
  ['Service Head (EV 3-Wheeler)', 'Service Head (EV 3-Wheeler)'],
  ['AS400 Developer Senior (IBM i / iSeries)', 'AS400 Developer Senior (IBM i / iSeries)'],
  ['Technical Artist - AI & 3D Pipeline', 'Technical Artist (AI & 3D Pipeline)'],
  [
    'SAP Procurement Solutions Analyst - S/4HANA & Ariba (Saudi Arabia)',
    'SAP Procurement Solutions Analyst (S/4HANA & Ariba, Saudi Arabia)',
  ],

  // Abbreviations spelt out, typos fixed, casing tidied
  ['Advanced Cyber Sec Archt/Engr', 'Advanced Cyber Security Architect/Engineer'],
  ['AVP - Ui/ux', 'AVP (UI/UX)'],
  [
    'Associate Lead Software Engineer -C#, .net, Angular',
    'Associate Lead Software Engineer (C#, .NET, Angular)',
  ],
  ['Java , Springboot , Distributed System .', 'Java, Springboot, Distributed System'],
  ['  Senior   Engineer  ', 'Senior Engineer'],
  ['SENIOR SOFTWARE ENGINEER - BACKEND', 'Senior Software Engineer (Backend)'],
  ['iOS Developer', 'iOS Developer'],
  ['Relationship Manager &amp; Team Lead', 'Relationship Manager & Team Lead'],

  // Commas that belong to the title stay
  [
    'Director, Website (AEM) Delivery & Implementation',
    'Director, Website (AEM) Delivery & Implementation',
  ],
  ['Vice President, Data Scientist', 'Vice President, Data Scientist'],
  ['Director, Hyderabad Office - Verr Financial', 'Director, Hyderabad Office (Verr Financial)'],

  // Terms that set a job apart stay; the usual ones go
  ['Lead Engineer - Systems (Hybrid)', 'Lead Engineer (Systems, Hybrid)'],
  ['Java Developer - Remote', 'Java Developer (Remote)'],
  ['JAVA DEVELOPER - REMOTE', 'Java Developer (Remote)'],
  ['Software Engineer | Remote | 5+ years', 'Software Engineer (Remote)'],
  ['Sales Executive - Bangalore / Remote', 'Sales Executive (Remote)'],
  ['Data Analyst - Internship', 'Data Analyst (Internship)'],
  ['Business Analyst (Contract) - Chennai', 'Business Analyst (Contract)'],
  ['Data Engineer (Contract to Hire) - Pune', 'Data Engineer (Contract to Hire)'],
  ['Remote Support Engineer - Remote', 'Remote Support Engineer'],
  ['Senior Engineer - Full Time', 'Senior Engineer'],
  ['Inside Sales Associate - Work From Office', 'Inside Sales Associate'],
  ['Telecaller - Freshers', 'Telecaller'],
];

describe('readTitle', () => {
  it.each(SHOWN)('shows %j as %j', (source, shown) => {
    expect(readTitle(source).title).toBe(shown);
  });

  it('shows a title it showed the same way again', () => {
    for (const [, shown] of SHOWN) expect(readTitle(shown).title).toBe(shown);
  });

  it("takes a code-style title's business unit as the department", () => {
    expect(readTitle('Area Sales Manager - HF_HOUSING FINANCE_0412_8087_1058005')).toMatchObject({
      title: 'Area Sales Manager (Housing Finance)',
      department: 'Housing Finance',
      places: [],
    });
    expect(
      readTitle('Relationship Officer-811_Digital Banking Kotak 811-Sales_Pune')
    ).toMatchObject({
      department: 'Digital Banking Kotak 811, Sales',
      places: [{ city: 'Pune', state: 'Maharashtra' }],
    });
    expect(
      readTitle('Field Executive_Tractors and Farm Equipments (TFE)_0177_8087_1100018_HRR')
        .department
    ).toBe('Tractors and Farm Equipments (TFE)');
    expect(readTitle('Credit Manager - Midmarket & NBFC| New Delhi').department).toBeNull();
  });

  it('reads the cities a title names, each once, in order', () => {
    expect(readTitle('Sales Executive - Pune / Mumbai / Delhi').places).toEqual([
      { city: 'Pune', state: 'Maharashtra' },
      { city: 'Mumbai', state: 'Maharashtra' },
      { city: 'Delhi', state: 'Delhi' },
    ]);
    expect(readTitle('Credit Manager - Midmarket & NBFC| New Delhi').places).toEqual([
      { city: 'Delhi', state: 'Delhi' },
    ]);
    expect(readTitle('HRBP_Bangalore').places).toEqual([{ city: 'Bengaluru', state: 'Karnataka' }]);
  });

  it("never reads an organisation's office as a place", () => {
    expect(readTitle('Director, Hyderabad Office - Verr Financial')).toMatchObject({
      title: 'Director, Hyderabad Office (Verr Financial)',
      places: [],
    });
  });

  it.each<[string, { min: number; max: number | null } | null]>([
    ['Staff Site Reliability Engineer - Bangalore | 10+ Yrs', { min: 10, max: null }],
    ['AI Operations Engineer - 8 to 12 yrs', { min: 8, max: 12 }],
    ['ASIC Design Verification Engineer - 5 years to 13Years - Bangalore', { min: 5, max: 13 }],
    ['Lead Engineer(3-6 Years,Fui verification & Python,Hyderabad)', { min: 3, max: 6 }],
    ['Telecaller - Freshers', { min: 0, max: 1 }],
    ['Senior Payroll Specialist -11944', null],
  ])('reads the years %j states', (source, experience) => {
    expect(readTitle(source).experience).toEqual(experience);
  });

  it.each<[string, string | null, string | null]>([
    ['Lead Engineer - Systems (Hybrid)', 'HYBRID', null],
    ['Java Developer - Remote', 'REMOTE', null],
    ['Sales Executive - Bangalore / Remote', 'REMOTE', null],
    ['Inside Sales Associate - Work From Office', 'ON_SITE', null],
    ['Data Analyst - Internship', null, 'INTERNSHIP'],
    ['Data Engineer (Contract to Hire) - Pune', null, 'CONTRACT'],
    ['Senior Engineer - Full Time', null, 'FULL_TIME'],
    ['Senior Payroll Specialist -11944', null, null],
  ])('reads the work mode and job type %j states', (source, workMode, jobType) => {
    expect(readTitle(source)).toMatchObject({ workMode, jobType });
  });

  it('drops a part that only names the employer', () => {
    expect(
      readTitle('Kotak Mahindra Bank - Relationship Manager', {
        companyName: 'Kotak Mahindra Bank',
      }).title
    ).toBe('Relationship Manager');
    expect(
      readTitle('Manager - Kotak Mahindra Bank', { companyName: 'Kotak Mahindra Bank Ltd' }).title
    ).toBe('Manager');
    expect(
      readTitle('Staff Engineer - Cross Border, Mercari India', {
        companyName: 'Mercari, Inc. (India)',
      }).title
    ).toBe('Staff Engineer (Cross Border)');
  });

  it('keeps the source where nothing else reads as a title', () => {
    expect(readTitle('').title).toBe('');
    expect(readTitle('12345').title).toBe('12345');
    expect(readTitle('IN').title).toBe('IN');
    expect(readTitle('Chennai').title).toBe('Chennai');
    expect(readTitle('Engineer').title).toBe('Engineer');
  });

  it('keeps a shown title short, dropping the last qualifiers first', () => {
    const title = readTitle(
      'Senior Software Engineer - Payments Platform - Consumer Banking Technology - Risk and Fraud Analytics - Data Platform Engineering'
    ).title;
    expect(title.length).toBeLessThanOrEqual(90);
    expect(title.startsWith('Senior Software Engineer (Payments Platform')).toBe(true);
    expect(title).not.toContain('Data Platform Engineering');
  });
});

describe('withShownTitle', () => {
  it("adds the shown title beside the source's own", () => {
    expect(
      withShownTitle({ id: 'l1', title: 'Senior Payroll Specialist -11944', companyName: null })
    ).toEqual({
      id: 'l1',
      title: 'Senior Payroll Specialist -11944',
      companyName: null,
      displayTitle: 'Senior Payroll Specialist',
    });
  });

  it('reads the title knowing the employer', () => {
    expect(
      withShownTitle({
        title: 'Manager - Kotak Mahindra Bank',
        companyName: 'Kotak Mahindra Bank Ltd',
      }).displayTitle
    ).toBe('Manager');
  });
});
