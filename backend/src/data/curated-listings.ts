import type { CuratedType } from '@prisma/client';

/**
 * Every curated listing: the menus, the footer, the homepage's sections and the
 * landing pages behind them (master plan §10). Its `filterPreset` is what the
 * page shows, in the vocabulary of `services/curated-filters.ts`.
 *
 *   JOB_CATEGORY       12   (IT, Sales, Marketing…)
 *   JOB_DEMAND         12   (Fresher, MNC, Remote, Work From Home…)
 *   JOB_LOCATION       22   (top Indian cities)
 *   JOB_QUALIFICATION  12   (10th, 12th, ITI, B.Tech…)
 *   JOB_DEPARTMENT     14
 *   JOB_COLLECTION     28   (8 themes, 18 roles, 2 of the homepage's cards)
 *   COMPANY_CATEGORY   10
 *   COMPANY_COLLECTION  8
 *
 * Migrations carry these to the live table; `scripts/seed-curated-listings.ts`
 * fills an empty database.
 */
export interface CuratedListingEntry {
  slug: string;
  type: CuratedType;
  label: string;
  filterPreset: Record<string, unknown>;
  iconKey?: string;
  displayOrder?: number;
  isFeatured?: boolean;
  metaTitle?: string;
  metaDescription?: string;
  heroH1?: string;
  heroSubtitle?: string;
}

/** Job titles that say "driver" without driving anything. */
const NOT_A_VEHICLE_DRIVER = [
  'device driver',
  'software',
  'firmware',
  'embedded',
  'engineer',
  'engineering',
  'developer',
  'asic',
  'design',
];

export const CURATED_LISTINGS: CuratedListingEntry[] = [
  // ─── JOB_CATEGORY (Header > Jobs > Popular Categories) ──────────────
  ...[
    {
      slug: 'it-jobs',
      label: 'IT Jobs',
      filter: { functionalArea: ['IT_SOFTWARE', 'IT_HARDWARE'] },
      h1: 'IT Jobs in India',
    },
    {
      slug: 'sales-jobs',
      label: 'Sales Jobs',
      filter: { functionalArea: ['SALES'] },
      h1: 'Sales Jobs in India',
    },
    {
      slug: 'marketing-jobs',
      label: 'Marketing Jobs',
      filter: { functionalArea: ['MARKETING'] },
      h1: 'Marketing Jobs in India',
    },
    {
      slug: 'data-science-jobs',
      label: 'Data Science Jobs',
      filter: {
        titles: [
          'data scientist',
          'data science',
          'data analyst',
          'data analytics',
          'data engineer',
          'machine learning',
          'ml engineer',
          'ai engineer',
        ],
      },
      h1: 'Data Science Jobs in India',
    },
    {
      slug: 'engineering-jobs',
      label: 'Engineering Jobs',
      filter: { functionalArea: ['ENGINEERING'] },
      h1: 'Engineering Jobs in India',
    },
    {
      slug: 'hr-jobs',
      label: 'HR Jobs',
      filter: { functionalArea: ['HR'] },
      h1: 'HR Jobs in India',
    },
    {
      slug: 'finance-jobs',
      label: 'Finance Jobs',
      filter: { functionalArea: ['FINANCE', 'BANKING'] },
      h1: 'Finance Jobs in India',
    },
    {
      slug: 'operations-jobs',
      label: 'Operations Jobs',
      filter: {
        anyOf: [{ functionalArea: ['PRODUCTION', 'LOGISTICS'] }, { titles: ['operations'] }],
      },
      h1: 'Operations Jobs in India',
    },
    {
      slug: 'healthcare-jobs',
      label: 'Healthcare Jobs',
      filter: { functionalArea: ['HEALTHCARE', 'PHARMA'] },
      h1: 'Healthcare Jobs in India',
    },
    {
      slug: 'teaching-jobs',
      label: 'Teaching Jobs',
      filter: { functionalArea: ['EDUCATION'] },
      h1: 'Teaching Jobs in India',
    },
    {
      slug: 'bpo-jobs',
      label: 'BPO Jobs',
      filter: { functionalArea: ['ITES_BPO'] },
      h1: 'BPO Jobs in India',
    },
    {
      slug: 'logistics-jobs',
      label: 'Logistics Jobs',
      filter: { functionalArea: ['LOGISTICS'] },
      h1: 'Logistics Jobs in India',
    },
  ].map((c, i) => ({
    slug: c.slug,
    type: 'JOB_CATEGORY' as CuratedType,
    label: c.label,
    filterPreset: c.filter,
    displayOrder: i + 1,
    isFeatured: i < 6,
    heroH1: c.h1,
    metaTitle: `${c.label} — Latest openings on Hire Adda`,
    metaDescription: `Browse ${c.label.toLowerCase()} across India on Hire Adda.`,
  })),

  // ─── JOB_DEMAND (Header > Jobs > Jobs in Demand) ─────────────────────
  ...[
    {
      slug: 'fresher-jobs',
      label: 'Fresher Jobs',
      filter: {
        anyOf: [
          { experienceLevel: ['FRESHER'] },
          { titles: ['fresher', 'trainee', 'apprentice', 'intern', 'internship'] },
        ],
      },
      h1: 'Fresher Jobs in India',
    },
    {
      slug: 'mnc-jobs',
      label: 'MNC Jobs',
      filter: { companyType: 'MNC' },
      h1: 'MNC Jobs in India',
    },
    {
      slug: 'remote-jobs',
      label: 'Remote Jobs',
      filter: { workMode: 'REMOTE' },
      h1: 'Remote Jobs in India',
    },
    {
      slug: 'work-from-home',
      label: 'Work From Home',
      // The same jobs as Remote Jobs, which search engines are told to credit.
      filter: { workMode: 'REMOTE', canonical: '/jobs/remote-jobs' },
      h1: 'Work From Home Jobs in India',
    },
    {
      slug: 'walk-in',
      label: 'Walk-in Jobs',
      filter: { isWalkIn: true },
      h1: 'Walk-in Jobs in India',
    },
    {
      slug: 'part-time',
      label: 'Part-time Jobs',
      filter: { jobType: 'PART_TIME' },
      h1: 'Part-time Jobs in India',
    },
    {
      slug: 'women-jobs',
      label: 'Women Jobs',
      filter: { genderPreference: 'FEMALE' },
      h1: 'Jobs for Women in India',
    },
    {
      slug: 'full-time',
      label: 'Full-time Jobs',
      filter: { jobType: 'FULL_TIME' },
      h1: 'Full-time Jobs in India',
    },
    {
      slug: 'night-shift',
      label: 'Night Shift Jobs',
      filter: { shiftType: 'NIGHT' },
      h1: 'Night Shift Jobs in India',
    },
    {
      slug: 'internship',
      label: 'Internship',
      filter: { jobType: 'INTERNSHIP' },
      h1: 'Internships in India',
    },
    {
      slug: 'contract',
      label: 'Contract Jobs',
      filter: { jobType: 'CONTRACT' },
      h1: 'Contract Jobs in India',
    },
    {
      slug: 'freelance',
      label: 'Freelance Jobs',
      filter: { jobType: 'FREELANCE' },
      h1: 'Freelance Jobs in India',
    },
  ].map((c, i) => ({
    slug: c.slug,
    type: 'JOB_DEMAND' as CuratedType,
    label: c.label,
    filterPreset: c.filter,
    displayOrder: i + 1,
    isFeatured: i < 4,
    heroH1: c.h1,
    metaTitle: `${c.label} on Hire Adda`,
    metaDescription: `Find ${c.label.toLowerCase()} across India on Hire Adda.`,
  })),

  // ─── JOB_LOCATION (Header > Jobs > By Location, Footer > Find Jobs) ─
  ...[
    'Bengaluru',
    'Mumbai',
    'Delhi',
    'Delhi NCR',
    'Hyderabad',
    'Pune',
    'Chennai',
    'Kolkata',
    'Ahmedabad',
    'Gurugram',
    'Noida',
    'Jaipur',
    'Indore',
    'Lucknow',
    'Chandigarh',
    'Bhubaneswar',
    'Coimbatore',
    'Kochi',
    'Surat',
    'Nagpur',
    'Patna',
    'Visakhapatnam',
  ].map((city, i) => ({
    slug: `jobs-in-${city.toLowerCase().replace(/\s+/g, '-')}`,
    type: 'JOB_LOCATION' as CuratedType,
    label: `Jobs in ${city}`,
    filterPreset: { location: city },
    displayOrder: i + 1,
    isFeatured: i < 8,
    heroH1: `Jobs in ${city}`,
    metaTitle: `Jobs in ${city} — Latest openings on Hire Adda`,
    metaDescription: `Find the latest jobs in ${city} on Hire Adda.`,
  })),

  // ─── JOB_QUALIFICATION (Header > Jobs > By Qualification) ───────────
  ...[
    {
      slug: '10th-pass-jobs',
      label: '10th Pass Jobs',
      filter: { educationRequired: ['TENTH'] },
    },
    {
      slug: '12th-pass-jobs',
      label: '12th Pass Jobs',
      filter: { educationRequired: ['TWELFTH'] },
    },
    { slug: 'iti-jobs', label: 'ITI Jobs', filter: { titles: ['iti'] } },
    { slug: 'diploma-jobs', label: 'Diploma Jobs', filter: { educationRequired: ['DIPLOMA'] } },
    { slug: 'graduate-jobs', label: 'Graduate Jobs', filter: { educationRequired: ['BACHELORS'] } },
    {
      slug: 'post-graduate-jobs',
      label: 'Post-graduate Jobs',
      filter: { educationRequired: ['MASTERS', 'PHD'] },
    },
    { slug: 'btech-jobs', label: 'B.Tech Jobs', filter: { specificDegrees: ['BTECH_BE'] } },
    { slug: 'bcom-jobs', label: 'B.Com Jobs', filter: { specificDegrees: ['BCOM'] } },
    { slug: 'bba-jobs', label: 'BBA Jobs', filter: { specificDegrees: ['BBA'] } },
    { slug: 'mba-jobs', label: 'MBA Jobs', filter: { specificDegrees: ['MBA_PGDM'] } },
    { slug: 'mca-jobs', label: 'MCA Jobs', filter: { specificDegrees: ['MCA'] } },
    { slug: 'mtech-jobs', label: 'M.Tech Jobs', filter: { specificDegrees: ['MTECH_ME'] } },
  ].map((c, i) => ({
    slug: c.slug,
    type: 'JOB_QUALIFICATION' as CuratedType,
    label: c.label,
    filterPreset: c.filter,
    displayOrder: i + 1,
    heroH1: `${c.label} in India`,
    metaTitle: `${c.label} — Latest openings on Hire Adda`,
    metaDescription: `Find ${c.label.toLowerCase()} across India on Hire Adda.`,
  })),

  // ─── JOB_DEPARTMENT (Footer > By Department) ─────────────────────────
  // Slugs are prefixed `dept-` so they don't collide with JOB_CATEGORY
  // slugs (both used `${name}-jobs` previously — same string keys meant
  // the second-inserted CategoryType silently overwrote the first at
  // upsert time, demoting 7 CATEGORY rows to DEPARTMENT type). The URL
  // builders in `curated-href.ts` and `sitemap.ts` strip the prefix so
  // public URLs remain `/jobs/department/<dept>` — only the DB key
  // changes. Where a category shows the same jobs, search engines are told
  // to credit the category.
  ...(
    [
      ['Engineering', { functionalArea: ['ENGINEERING'], canonical: '/jobs/category/engineering' }],
      ['Product', { titles: ['product manager', 'product owner', 'product management'] }],
      [
        'Design',
        {
          titles: [
            'designer',
            'graphic design',
            'ux design',
            'ui design',
            'visual design',
            'product design',
          ],
          // Chip design calls its people designers too.
          titlesNot: ['engineer', 'engineering', 'dft', 'asic', 'rtl', 'ic', 'layout'],
        },
      ],
      ['Marketing', { functionalArea: ['MARKETING'], canonical: '/jobs/category/marketing' }],
      ['Sales', { functionalArea: ['SALES'], canonical: '/jobs/category/sales' }],
      ['Customer Support', { functionalArea: ['ITES_BPO'], canonical: '/jobs/category/bpo' }],
      ['HR', { functionalArea: ['HR'], canonical: '/jobs/category/hr' }],
      ['Finance', { functionalArea: ['FINANCE'] }],
      [
        'Operations',
        {
          anyOf: [{ functionalArea: ['PRODUCTION', 'LOGISTICS'] }, { titles: ['operations'] }],
          canonical: '/jobs/category/operations',
        },
      ],
      ['Legal', { functionalArea: ['LEGAL'] }],
      [
        'Data',
        {
          titles: [
            'data scientist',
            'data science',
            'data analyst',
            'data analytics',
            'data engineer',
            'machine learning',
            'ml engineer',
            'ai engineer',
          ],
          canonical: '/jobs/category/data-science',
        },
      ],
      ['Research', { titles: ['research', 'researcher', 'r&d'] }],
      ['Manufacturing', { functionalArea: ['PRODUCTION'] }],
      ['Logistics', { functionalArea: ['LOGISTICS'], canonical: '/jobs/category/logistics' }],
    ] as Array<[string, Record<string, unknown>]>
  ).map(([dept, filter], i) => ({
    slug: `dept-${dept.toLowerCase().replace(/\s+/g, '-')}-jobs`,
    type: 'JOB_DEPARTMENT' as CuratedType,
    label: `${dept} Jobs`,
    filterPreset: filter,
    displayOrder: i + 1,
    isFeatured: i < 5,
    heroH1: `${dept} Jobs in India`,
    metaTitle: `${dept} Jobs — Latest openings on Hire Adda`,
    metaDescription: `Browse the latest ${dept.toLowerCase()} jobs across India on Hire Adda.`,
  })),

  // ─── JOB_COLLECTION (Footer > Popular Jobs, Homepage > Popular Roles) ──
  // Roles go by job title only: text search over descriptions gave "Driver"
  // 1,079 jobs where 5 titles hold the word.
  ...(
    [
      // Themes
      {
        slug: 'top-companies-hiring',
        label: 'Top Companies Hiring',
        filter: { companyOpenJobsAtLeast: 20 },
        h1: 'Jobs at Top Companies Hiring',
      },
      {
        slug: 'trending-this-week',
        label: 'Trending This Week',
        filter: { postedWithinDays: 7, sortBy: 'date' },
        h1: 'Jobs Posted This Week',
      },
      { slug: 'urgent-hiring', label: 'Urgent Hiring', filter: { urgencyLevel: 'URGENT' } },
      { slug: 'high-salary-jobs', label: 'High Salary Jobs', filter: { salaryMin: 1500000 } },
      { slug: 'startup-jobs', label: 'Startup Jobs', filter: { companyType: 'STARTUP' } },
      {
        slug: 'entry-level-jobs',
        label: 'Entry Level Jobs',
        filter: { experienceLevel: ['FRESHER', 'ENTRY'] },
      },
      {
        slug: 'senior-level-jobs',
        label: 'Senior Level Jobs',
        filter: { experienceLevel: ['SENIOR', 'LEAD', 'EXECUTIVE'] },
      },
      {
        slug: 'verified-companies',
        label: 'Verified Companies',
        filter: { isVerified: true },
        h1: 'Jobs at Verified Companies',
      },
      // Roles
      {
        slug: 'delivery-person-jobs',
        label: 'Delivery Person Jobs',
        filter: {
          titles: [
            'delivery person',
            'delivery executive',
            'delivery boy',
            'delivery partner',
            'delivery rider',
          ],
        },
      },
      {
        slug: 'sales-executive-jobs',
        label: 'Sales Executive Jobs',
        filter: { titles: ['sales executive'] },
      },
      {
        slug: 'customer-care-jobs',
        label: 'Customer Care Jobs',
        filter: {
          titles: ['customer care', 'customer service', 'customer support', 'customer executive'],
          titlesNot: ['engineer'],
        },
      },
      {
        slug: 'driver-jobs',
        label: 'Driver Jobs',
        filter: { titles: ['driver', 'chauffeur'], titlesNot: NOT_A_VEHICLE_DRIVER },
      },
      {
        slug: 'front-desk-jobs',
        label: 'Front Desk Jobs',
        filter: { titles: ['front desk', 'front office'] },
      },
      {
        slug: 'receptionist-jobs',
        label: 'Receptionist Jobs',
        filter: { titles: ['receptionist'] },
      },
      {
        slug: 'field-sales-jobs',
        label: 'Field Sales Jobs',
        filter: { titles: ['field sales'] },
      },
      {
        slug: 'telecaller-jobs',
        label: 'Telecaller Jobs',
        filter: {
          titles: ['telecaller', 'tele caller', 'telesales', 'tele sales', 'telemarketing'],
        },
      },
      {
        slug: 'office-assistant-jobs',
        label: 'Office Assistant Jobs',
        filter: {
          titles: ['office assistant', 'office boy', 'administrative assistant', 'admin assistant'],
          titlesNot: ['assistant manager'],
        },
      },
      {
        slug: 'account-manager-jobs',
        label: 'Account Manager Jobs',
        filter: { titles: ['account manager'] },
      },
      { slug: 'cashier-jobs', label: 'Cashier Jobs', filter: { titles: ['cashier'] } },
      {
        slug: 'security-guard-jobs',
        label: 'Security Guard Jobs',
        filter: { titles: ['security guard'] },
      },
      {
        slug: 'software-engineer-jobs',
        label: 'Software Engineer Jobs',
        filter: { titles: ['software engineer', 'software developer', 'software engr'] },
      },
      {
        slug: 'data-scientist-jobs',
        label: 'Data Scientist Jobs',
        filter: { titles: ['data scientist'] },
      },
      {
        slug: 'marketing-manager-jobs',
        label: 'Marketing Manager Jobs',
        filter: { titles: ['marketing manager'] },
      },
      {
        slug: 'hr-executive-jobs',
        label: 'HR Executive Jobs',
        filter: { titles: ['hr executive', 'human resources executive'] },
      },
      {
        slug: 'graphic-designer-jobs',
        label: 'Graphic Designer Jobs',
        filter: { titles: ['graphic designer'] },
      },
      {
        slug: 'civil-engineer-jobs',
        label: 'Civil Engineer Jobs',
        filter: { titles: ['civil engineer', 'civil engr'] },
      },
      // The homepage's "Explore jobs by industry" cards that span two categories
      {
        slug: 'marketing-sales-jobs',
        label: 'Marketing & Sales Jobs',
        filter: { functionalArea: ['SALES', 'MARKETING'] },
      },
      {
        slug: 'design-creative-jobs',
        label: 'Design & Creative Jobs',
        filter: {
          anyOf: [
            { functionalArea: ['MEDIA'] },
            {
              titles: [
                'graphic designer',
                'ux designer',
                'ui designer',
                'visual designer',
                'product designer',
                'brand designer',
              ],
            },
          ],
        },
      },
    ] as Array<{ slug: string; label: string; filter: Record<string, unknown>; h1?: string }>
  ).map((c, i) => ({
    slug: c.slug,
    type: 'JOB_COLLECTION' as CuratedType,
    label: c.label,
    filterPreset: c.filter,
    displayOrder: i + 1,
    isFeatured: i < 4,
    heroH1: c.h1 ?? c.label,
    metaTitle: `${c.label} — Hire Adda`,
    metaDescription: `${c.label} on Hire Adda.`,
  })),

  // ─── COMPANY_CATEGORY (Header > Companies > Explore Categories) ─────
  // noData: no field says which companies these are yet, so the pages list none.
  ...(
    [
      { slug: 'unicorn', label: 'Unicorn Companies', filter: { noData: true } },
      { slug: 'mnc', label: 'MNC', filter: { companyType: 'MNC' }, h1: 'MNC Companies' },
      { slug: 'startup', label: 'Startup', filter: { companyType: 'STARTUP' }, h1: 'Startups' },
      {
        slug: 'product-based',
        label: 'Product-Based',
        filter: { noData: true },
        h1: 'Product-Based Companies',
      },
      {
        slug: 'internet',
        label: 'Internet',
        filter: { industries: ['internet'] },
        h1: 'Internet Companies',
      },
      {
        slug: 'banking',
        label: 'Banking',
        filter: {
          jobAreas: ['BANKING'],
          industries: ['banking'],
          names: ['bank', 'jpmorgan'],
        },
        h1: 'Banking Companies',
      },
      {
        slug: 'healthcare',
        label: 'Healthcare',
        filter: {
          jobAreas: ['HEALTHCARE', 'PHARMA'],
          // "hospital" alone would also find every company in hospitality.
          industries: ['health', 'pharma'],
          names: ['health', 'pharma', 'hospitals', 'medical'],
        },
        h1: 'Healthcare Companies',
      },
      {
        slug: 'manufacturing',
        label: 'Manufacturing',
        filter: {
          jobAreas: ['ENGINEERING', 'PRODUCTION'],
          industries: ['manufacturing', 'automotive', 'chemical'],
        },
        h1: 'Manufacturing Companies',
      },
      {
        slug: 'government',
        label: 'Government',
        filter: { companyType: 'GOVERNMENT' },
        h1: 'Government Organisations',
      },
      { slug: 'ngo', label: 'NGO', filter: { companyType: 'NGO' }, h1: 'NGOs' },
    ] as Array<{ slug: string; label: string; filter: Record<string, unknown>; h1?: string }>
  ).map((c, i) => ({
    slug: `companies-${c.slug}`,
    type: 'COMPANY_CATEGORY' as CuratedType,
    label: c.label,
    filterPreset: c.filter,
    displayOrder: i + 1,
    isFeatured: i < 5,
    heroH1: c.h1 ?? c.label,
    metaTitle: `${c.label} — company profiles on Hire Adda`,
    metaDescription: `Explore ${c.label.toLowerCase()} on Hire Adda, with their latest openings.`,
  })),

  // ─── COMPANY_COLLECTION (Header > Companies > Explore Collections) ──
  ...(
    [
      { slug: 'top-companies', label: 'Top Companies', filter: { minOpenJobs: 20 } },
      {
        slug: 'it-companies',
        label: 'IT Companies',
        filter: {
          jobAreas: ['IT_SOFTWARE', 'IT_HARDWARE'],
          industries: ['information technology', 'computer software'],
        },
        // It goes mostly by what they are hiring for: a retailer's tech hub qualifies.
        h1: 'Companies Hiring for IT Roles',
      },
      {
        slug: 'fintech-companies',
        label: 'Fintech Companies',
        filter: { industries: ['fintech', 'financial technology'] },
      },
      { slug: 'sponsored-companies', label: 'Sponsored Companies', filter: { noData: true } },
      { slug: 'featured-companies', label: 'Featured Companies', filter: { featured: true } },
      {
        slug: 'hiring-now',
        label: 'Hiring Now',
        filter: { hasOpenJobs: true },
        h1: 'Companies Hiring Now',
      },
      {
        slug: 'trending-companies',
        label: 'Trending This Week',
        filter: { postedWithinDays: 7 },
        h1: 'Companies Posting This Week',
      },
      { slug: 'diverse-companies', label: 'Diverse Companies', filter: { noData: true } },
    ] as Array<{ slug: string; label: string; filter: Record<string, unknown>; h1?: string }>
  ).map((c, i) => ({
    slug: c.slug,
    type: 'COMPANY_COLLECTION' as CuratedType,
    label: c.label,
    filterPreset: c.filter,
    displayOrder: i + 1,
    isFeatured: i < 5,
    heroH1: c.h1 ?? c.label,
    metaTitle: `${c.label} — Hire Adda`,
    metaDescription: `Browse ${c.label.toLowerCase()} on Hire Adda.`,
  })),
];
