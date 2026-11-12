/**
 * Suggestions that follow an education entry's earlier answers (onboarding
 * and the profile's Education section): the degrees its level offers, the
 * branches a degree offers, and the specializations a branch offers. They
 * show first, and before anything is typed; the full suggestion lists still
 * follow, so any value can be typed.
 *
 * Which list applies is decided here; what each list holds, admins edit
 * (lib/suggestion-groups.ts). Each list's key is its id below: the lists
 * here are what a list holds until the admins' version has loaded.
 */
import { groupList } from '@/lib/suggestion-groups';

// ── Degrees, by the entry's level ─────────────────────────────────────────

export const DEGREE_SUGGESTIONS_BY_LEVEL: Record<string, readonly string[]> = {
  DIPLOMA: [
    'Diploma in Engineering',
    'Polytechnic',
    'ITI',
    'Diploma in Pharmacy',
    'Diploma in Nursing',
    'Diploma in Computer Applications',
    'Diploma in Hotel Management',
    'Diploma in Education',
    'Diploma in Fashion Design',
    'Diploma in Animation',
    'Diploma in Business Management',
    'Advanced Diploma',
    'Certificate Course',
  ],
  BACHELORS: [
    'B.Tech',
    'B.E.',
    'B.Sc',
    'BCA',
    'B.Com',
    'BA',
    'BBA',
    'BMS (Management Studies)',
    'MBBS',
    'BDS',
    'BAMS',
    'BHMS',
    'B.Pharm',
    'B.Sc Nursing',
    'BPT',
    'LLB',
    'BA LLB',
    'BBA LLB',
    'B.Arch',
    'B.Des',
    'B.Ed',
    'BFA',
    'BHM (Hotel Management)',
    'BJMC (Journalism)',
    'BSW (Social Work)',
    'B.Voc',
    'B.Lib',
    'B.Stat',
  ],
  MASTERS: [
    'M.Tech',
    'M.E.',
    'MBA',
    'PGDM',
    'M.Sc',
    'MCA',
    'M.Com',
    'MA',
    'MS',
    'MD',
    'MS (Medical)',
    'MDS',
    'M.Pharm',
    'LLM',
    'M.Arch',
    'M.Des',
    'M.Ed',
    'MFA',
    'MSW (Social Work)',
    'MPH (Public Health)',
    'M.Plan (Urban Planning)',
    'M.Phil',
    'Post Graduate Diploma',
    'Executive MBA',
    'CA',
    'CS',
    'CMA',
  ],
  PHD: ['Ph.D.', 'M.Phil', 'DBA', 'D.Sc', 'D.Litt', 'Ed.D', 'DM (Super Specialty)', 'MCh'],
  POST_DOCTORAL: ['Post Doctoral'],
};

const DEGREE_EXAMPLE: Record<string, string> = {
  DIPLOMA: 'e.g. Diploma in Engineering',
  BACHELORS: 'e.g. B.Tech',
  MASTERS: 'e.g. MBA',
  PHD: 'e.g. Ph.D.',
  POST_DOCTORAL: 'e.g. Post Doctoral',
};

/** The degrees an entry's level offers (none for 10th and 12th, which take a board). */
export const degreeSuggestionsFor = (level: string | undefined): readonly string[] =>
  level && DEGREE_SUGGESTIONS_BY_LEVEL[level]
    ? groupList(`degree.level.${level}`, DEGREE_SUGGESTIONS_BY_LEVEL[level])
    : [];

export const degreePlaceholderFor = (level: string | undefined): string =>
  (level && DEGREE_EXAMPLE[level]) || 'e.g. B.Tech';

// ── Branches, by the degree ───────────────────────────────────────────────

const ENGINEERING = [
  'Computer Science Engineering',
  'Information Technology',
  'Electronics & Communication Engineering',
  'Electrical Engineering',
  'Electrical & Electronics Engineering',
  'Mechanical Engineering',
  'Civil Engineering',
  'Chemical Engineering',
  'Artificial Intelligence & Data Science',
  'Computer Science (AI & ML)',
  'Computer Science (Cyber Security)',
  'Electronics & Instrumentation Engineering',
  'Instrumentation Engineering',
  'Aerospace / Aeronautical Engineering',
  'Automobile Engineering',
  'Mechatronics',
  'Robotics Engineering',
  'Production / Industrial Engineering',
  'Biotechnology',
  'Biomedical Engineering',
  'Metallurgical Engineering',
  'Mining Engineering',
  'Petroleum Engineering',
  'Marine Engineering',
  'Textile Engineering',
  'Agricultural Engineering',
  'Environmental Engineering',
  'Engineering Physics',
];

const POLYTECHNIC = [
  'Civil Engineering',
  'Mechanical Engineering',
  'Electrical Engineering',
  'Electronics & Communication Engineering',
  'Computer Engineering',
  'Information Technology',
  'Electrical & Electronics Engineering',
  'Automobile Engineering',
  'Chemical Engineering',
  'Instrumentation Engineering',
  'Mechatronics',
  'Production Engineering',
  'Textile Engineering',
  'Mining Engineering',
  'Architecture Assistantship',
];

const ITI_TRADES = [
  'Electrician',
  'Fitter',
  'Welder',
  'Mechanic (Motor Vehicle)',
  'Mechanic (Diesel)',
  'Electronics Mechanic',
  'Computer Operator & Programming Assistant (COPA)',
  'Turner',
  'Machinist',
  'Plumber',
  'Wireman',
  'Draughtsman (Civil)',
  'Draughtsman (Mechanical)',
  'Refrigeration & Air Conditioning Mechanic',
  'Instrument Mechanic',
  'Tool & Die Maker',
  'Carpenter',
  'Stenographer',
  'Sewing Technology',
];

const COMPUTER_APPLICATIONS = [
  'Computer Applications',
  'Software Development',
  'Data Science',
  'Artificial Intelligence & Machine Learning',
  'Cloud Computing',
  'Cyber Security',
  'Web Development',
  'Mobile App Development',
  'Data Analytics',
  'Networking',
  'Information Technology',
  'Game Development',
];

const SCIENCE = [
  'Physics',
  'Chemistry',
  'Mathematics',
  'Computer Science',
  'Information Technology',
  'Statistics',
  'Electronics',
  'Biotechnology',
  'Microbiology',
  'Biochemistry',
  'Zoology',
  'Botany',
  'Life Sciences',
  'Environmental Science',
  'Forensic Science',
  'Data Science',
  'Geology',
  'Food Technology',
  'Home Science',
  'Nutrition & Dietetics',
  'Psychology',
  'Actuarial Science',
  'Applied Mathematics',
];

const COMMERCE = [
  'Accounting & Finance',
  'General',
  'Banking & Insurance',
  'Taxation',
  'Finance',
  'Financial Markets',
  'Business Economics',
  'Computer Applications',
  'E-Commerce',
  'International Business',
  'Corporate Secretaryship',
  'Cost & Management Accounting',
  'Auditing',
];

const ARTS = [
  'English',
  'Economics',
  'Political Science',
  'History',
  'Psychology',
  'Sociology',
  'Geography',
  'Hindi',
  'Philosophy',
  'Public Administration',
  'Journalism & Mass Communication',
  'International Relations',
  'Anthropology',
  'Linguistics',
  'Sanskrit',
  'Urdu',
  'Marathi',
  'Tamil',
  'Telugu',
  'Bengali',
  'Kannada',
  'Malayalam',
  'Gujarati',
  'Punjabi',
  'Music',
  'Fine Arts',
  'Education',
  'Social Work',
  'Public Policy',
  'Development Studies',
];

const MANAGEMENT = [
  'Finance',
  'Marketing',
  'Human Resources',
  'Operations',
  'Business Analytics',
  'Information Technology / Systems',
  'International Business',
  'Supply Chain & Logistics',
  'Entrepreneurship',
  'Digital Marketing',
  'Banking & Financial Services',
  'Healthcare Management',
  'Retail Management',
  'Hospitality Management',
  'Product Management',
  'Strategy & Consulting',
  'Agribusiness',
  'Rural Management',
  'General Management',
];

const MEDICAL = [
  'Medicine & Surgery',
  'General Medicine',
  'General Surgery',
  'Paediatrics',
  'Obstetrics & Gynaecology',
  'Orthopaedics',
  'Dermatology',
  'Psychiatry',
  'Radiology',
  'Anaesthesiology',
  'Ophthalmology',
  'ENT (Otorhinolaryngology)',
  'Pathology',
  'Pharmacology',
  'Community Medicine',
  'Emergency Medicine',
  'Pulmonary Medicine',
  'Microbiology',
  'Physiology',
  'Anatomy',
  'Biochemistry',
  'Forensic Medicine',
  'Cardiology',
  'Neurology',
  'Nephrology',
  'Gastroenterology',
  'Oncology',
  'Endocrinology',
  'Neurosurgery',
  'Cardiothoracic Surgery',
  'Urology',
  'Plastic Surgery',
];

const DENTAL = [
  'Dental Surgery',
  'Orthodontics',
  'Prosthodontics',
  'Periodontics',
  'Conservative Dentistry & Endodontics',
  'Oral & Maxillofacial Surgery',
  'Oral Pathology',
  'Paedodontics',
  'Public Health Dentistry',
  'Oral Medicine & Radiology',
];

const AYUSH = ['Ayurveda', 'Homeopathy', 'Unani', 'Siddha', 'Naturopathy & Yoga'];

const NURSING = [
  'General Nursing',
  'Medical-Surgical Nursing',
  'Community Health Nursing',
  'Paediatric Nursing',
  'Obstetrics & Gynaecology Nursing',
  'Psychiatric (Mental Health) Nursing',
  'Critical Care Nursing',
];

const PHARMACY = [
  'Pharmaceutics',
  'Pharmacology',
  'Pharmaceutical Chemistry',
  'Pharmacognosy',
  'Pharmacy Practice / Clinical Pharmacy',
  'Pharmaceutical Analysis',
  'Quality Assurance',
  'Regulatory Affairs',
  'Industrial Pharmacy',
];

const ALLIED_HEALTH = [
  'Physiotherapy',
  'Occupational Therapy',
  'Optometry',
  'Medical Laboratory Technology',
  'Radiology & Imaging Technology',
  'Operation Theatre Technology',
  'Cardiac Care Technology',
  'Dialysis Technology',
  'Public Health',
  'Nutrition & Dietetics',
  'Hospital & Health Administration',
];

const LAW = [
  'Corporate Law',
  'Criminal Law',
  'Constitutional Law',
  'Intellectual Property Law',
  'Tax Law',
  'International Law',
  'Labour & Employment Law',
  'Cyber Law',
  'Business Law',
  'Human Rights Law',
  'Environmental Law',
  'Family Law',
];

const ARCHITECTURE = [
  'Architecture',
  'Urban Planning',
  'Urban Design',
  'Landscape Architecture',
  'Interior Architecture',
  'Sustainable Architecture',
  'Transport Planning',
  'Housing',
];

const DESIGN = [
  'Fashion Design',
  'Communication / Graphic Design',
  'Product / Industrial Design',
  'Interior Design',
  'UI/UX Design',
  'Textile Design',
  'Animation & VFX',
  'Game Design',
  'Accessory Design',
  'Jewellery Design',
];

const FINE_ARTS = [
  'Painting',
  'Applied Arts',
  'Sculpture',
  'Music',
  'Dance',
  'Theatre',
  'Photography',
  'Film Making',
  'Visual Arts',
];

const HOTEL = [
  'Hotel Management',
  'Food Production',
  'Food & Beverage Service',
  'Front Office',
  'Housekeeping',
  'Culinary Arts',
  'Hospitality & Tourism',
  'Bakery & Confectionery',
];

const MEDIA = [
  'Journalism',
  'Mass Communication',
  'Advertising',
  'Public Relations',
  'Digital Media',
  'Film & Television',
  'Broadcast Journalism',
  'Media Management',
];

const SOCIAL_WORK = [
  'Social Work',
  'Community Development',
  'Medical & Psychiatric Social Work',
  'Human Resource Management',
  'Family & Child Welfare',
  'Rural Development',
];

const TEACHING = [
  'Mathematics',
  'Science',
  'English',
  'Social Science',
  'Hindi',
  'Computer Science',
  'Physical Education',
  'Special Education',
  'Early Childhood Education',
  'Educational Technology',
  'Educational Psychology',
];

const AGRICULTURE = [
  'Agriculture',
  'Horticulture',
  'Agronomy',
  'Soil Science',
  'Plant Pathology',
  'Agricultural Economics',
  'Animal Husbandry',
  'Dairy Technology',
  'Fisheries Science',
  'Forestry',
  'Food Technology',
  'Veterinary Science',
  'Agricultural Engineering',
];

const VOCATIONAL = [
  'Software Development',
  'Retail Management',
  'Tourism & Hospitality',
  'Banking & Finance',
  'Healthcare',
  'Automobile',
  'Renewable Energy',
  'Media & Entertainment',
  'Logistics',
  'Agriculture',
];

/**
 * A degree's family, found from its name (the degree is typed freely): the
 * first that matches wins, so narrower families come first (B.Sc Nursing
 * before B.Sc, BA LLB before BA, MS (Medical) before MS).
 */
export const DEGREE_FAMILIES: ReadonlyArray<{
  /** The key of its list of branches: `branch.<id>` */
  id: string;
  label: string;
  match: RegExp;
  branches: readonly string[];
}> = [
  { id: 'iti', label: 'ITI trades', match: /\biti\b/, branches: ITI_TRADES },
  {
    id: 'polytechnic',
    label: 'Polytechnic and engineering diplomas',
    match: /polytechnic|diploma in engineering|diploma \(engineering\)/,
    branches: POLYTECHNIC,
  },
  { id: 'nursing', label: 'Nursing', match: /nursing|\bgnm\b|\banm\b/, branches: NURSING },
  { id: 'pharmacy', label: 'Pharmacy', match: /pharm/, branches: PHARMACY },
  { id: 'dental', label: 'Dental', match: /\bbds\b|\bmds\b|dental/, branches: DENTAL },
  {
    id: 'ayush',
    label: 'AYUSH (Ayurveda, Homeopathy, Unani…)',
    match: /\bbams\b|\bbhms\b|\bbums\b|\bbnys\b|\bbsms\b|ayurved|homeopath/,
    branches: AYUSH,
  },
  {
    id: 'medical',
    label: 'Medicine (MBBS, MD, MS…)',
    match: /\bmbbs\b|\bmd\b|ms \(medical\)|\bmch\b|\bdm\b|medicine|surgery/,
    branches: MEDICAL,
  },
  {
    id: 'allied-health',
    label: 'Allied health (physiotherapy, optometry…)',
    match:
      /\bbpt\b|physiotherapy|\bbot\b|occupational|optometry|\bmlt\b|paramedical|\bmph\b|public health/,
    branches: ALLIED_HEALTH,
  },
  { id: 'law', label: 'Law', match: /\bllb\b|\bllm\b|\blaw\b/, branches: LAW },
  {
    id: 'architecture',
    label: 'Architecture and planning',
    match: /\bb ?arch\b|\bm ?arch\b|architect|\bm ?plan\b|planning/,
    branches: ARCHITECTURE,
  },
  {
    id: 'design',
    label: 'Design',
    match: /\bb ?des\b|\bm ?des\b|design|fashion|animation/,
    branches: DESIGN,
  },
  {
    id: 'fine-arts',
    label: 'Fine and performing arts',
    match: /\bbfa\b|\bmfa\b|\bbpa\b|fine arts|performing arts/,
    branches: FINE_ARTS,
  },
  {
    id: 'hotel',
    label: 'Hotel management and hospitality',
    match: /hotel|\bbhm\b|hospitality|culinary/,
    branches: HOTEL,
  },
  {
    id: 'media',
    label: 'Journalism and mass communication',
    match: /journalism|\bbjmc\b|\bmjmc\b|mass comm/,
    branches: MEDIA,
  },
  {
    id: 'social-work',
    label: 'Social work',
    match: /\bbsw\b|\bmsw\b|social work/,
    branches: SOCIAL_WORK,
  },
  {
    id: 'teaching',
    label: 'Education (B.Ed, M.Ed…)',
    match: /\bb ?ed\b|\bm ?ed\b|\bed ?d\b|\bb ?p ?ed\b|diploma in education/,
    branches: TEACHING,
  },
  {
    id: 'library',
    label: 'Library science',
    match: /\bb ?lib\b|\bm ?lib\b|library/,
    branches: ['Library & Information Science'],
  },
  {
    id: 'computer-applications',
    label: 'Computer applications (BCA, MCA)',
    match: /\bbca\b|\bmca\b|computer applications/,
    branches: COMPUTER_APPLICATIONS,
  },
  {
    id: 'engineering',
    label: 'Engineering (B.Tech, B.E., M.Tech…)',
    match:
      /\bb ?tech\b|\bbe\b|\bm ?tech\b|\bme\b|engineering|\bms\b|dual degree|integrated b ?tech/,
    branches: ENGINEERING,
  },
  {
    id: 'management',
    label: 'Management (MBA, BBA, PGDM…)',
    match:
      /\bmba\b|\bpgdm\b|\bbba\b|\bbms\b|\bmms\b|\bpgdba\b|\bpgpm?\b|\bpgpx\b|\bdba\b|\bbbe\b|management/,
    branches: MANAGEMENT,
  },
  {
    // CA, CS… only as the whole name's start, so "B.Sc CS" stays a science degree
    id: 'commerce',
    label: 'Commerce and accounting (B.Com, CA…)',
    match:
      /\bb ?com\b|\bm ?com\b|\bbaf\b|\bbbi\b|\bbfm\b|^(ca|cs|cma|icwa|cfa|acca|frm|cpa)\b|chartered|accountan|commerce/,
    branches: COMMERCE,
  },
  {
    id: 'agriculture',
    label: 'Agriculture and allied sciences',
    match: /agri|horticulture|forestry|fisheries|veterinary|\bb ?v ?sc\b|dairy/,
    branches: AGRICULTURE,
  },
  {
    id: 'science',
    label: 'Science (B.Sc, M.Sc…)',
    match: /\bb ?sc\b|\bm ?sc\b|\bd ?sc\b|science|\bb ?stat\b|\bm ?stat\b|\bb ?math\b|\bm ?math\b/,
    branches: SCIENCE,
  },
  {
    id: 'vocational',
    label: 'Vocational (B.Voc)',
    match: /\bb ?voc\b|vocational/,
    branches: VOCATIONAL,
  },
  {
    id: 'arts',
    label: 'Arts and humanities (BA, MA…)',
    match:
      /\bba\b|\bma\b|\bd ?litt\b|\barts\b|humanities|\bm ?phil\b|\bmpa\b|public administration/,
    branches: ARTS,
  },
];

/** "B.Tech (Hons)" → "btech (hons)": no dots, one space, lower case. */
const norm = (s: string | undefined) =>
  (s ?? '').toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();

/** The branches a degree offers (none: a degree we don't know, so the general list). */
export function branchSuggestionsFor(degree: string | undefined): readonly string[] {
  const d = norm(degree);
  if (!d) return [];
  const family = DEGREE_FAMILIES.find((f) => f.match.test(d));
  return family ? groupList(`branch.${family.id}`, family.branches) : [];
}

export function branchPlaceholderFor(degree: string | undefined): string {
  const first = branchSuggestionsFor(degree)[0];
  return `e.g. ${first ?? 'Computer Science'}`;
}

/** 12th's fields as a job asks for them. */
export const TWELFTH_FIELD_SUGGESTIONS: readonly string[] = [
  'Science (PCM)',
  'Science (PCB)',
  'Science (PCMB)',
  'Commerce',
  'Commerce with Maths',
  'Arts / Humanities',
  'Vocational',
];

/**
 * A job's education fields (its preferred field, its degree specializations):
 * the branches the degrees it accepts offer, in their order, without repeats;
 * 12th's streams for a job asking for 12th. None for a level alone, which
 * spans every field.
 */
export function educationFieldSuggestionsFor(
  level: string | undefined,
  degrees: readonly string[],
): readonly string[] {
  if (level === 'TWELFTH') return groupList('branch.twelfth', TWELFTH_FIELD_SUGGESTIONS);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const degree of degrees) {
    for (const branch of branchSuggestionsFor(degree)) {
      const key = branch.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(branch);
      }
    }
  }
  return out;
}

// ── Specializations, by the branch (else the degree's family) ─────────────

export const SPECIALIZATIONS_BY_BRANCH: ReadonlyArray<{
  /** The key of its list: `specialization.<id>` */
  id: string;
  label: string;
  match: RegExp;
  items: readonly string[];
}> = [
  {
    id: 'computing',
    label: 'Computer science and IT',
    match:
      /computer|information technology|\bit\b|software|data science|artificial|\bai\b|cyber|cloud|web|mobile app|game dev/,
    items: [
      'Artificial Intelligence & Machine Learning',
      'Data Science',
      'Cyber Security',
      'Cloud Computing',
      'Full Stack Development',
      'Internet of Things (IoT)',
      'Blockchain',
      'Software Engineering',
      'DevOps',
      'Big Data Analytics',
      'Computer Networks',
      'Computer Vision',
      'Natural Language Processing',
      'Mobile App Development',
      'Game Development',
    ],
  },
  {
    id: 'electronics',
    label: 'Electronics and electrical',
    match: /electronic|electrical|instrumentation|\bece\b|\beee\b|communication engineering/,
    items: [
      'VLSI Design',
      'Embedded Systems',
      'Signal Processing',
      'Communication Systems',
      'Power Systems',
      'Power Electronics',
      'Control Systems',
      'Renewable Energy',
      'Robotics & Automation',
      'Microwave & RF Engineering',
      'Instrumentation & Control',
    ],
  },
  {
    id: 'mechanical',
    label: 'Mechanical and production',
    match: /mechanical|automobile|production|industrial|mechatronic|aero|robotic|marine/,
    items: [
      'Thermal Engineering',
      'Design Engineering (CAD/CAM)',
      'Manufacturing Engineering',
      'Automotive Engineering',
      'Electric Vehicles',
      'Robotics & Automation',
      'Industrial Engineering',
      'Machine Design',
      'Energy Engineering',
      'Mechatronics',
    ],
  },
  {
    id: 'civil',
    label: 'Civil and construction',
    match: /civil|environmental engineering|construction|structural/,
    items: [
      'Structural Engineering',
      'Geotechnical Engineering',
      'Transportation Engineering',
      'Environmental Engineering',
      'Water Resources Engineering',
      'Construction Management',
      'Surveying & GIS',
    ],
  },
  {
    id: 'chemical',
    label: 'Chemical and biotechnology',
    match: /chemical|biotech|petro|polymer|bio ?medical/,
    items: [
      'Process Engineering',
      'Petrochemical Engineering',
      'Polymer Technology',
      'Bioprocess Engineering',
      'Genetic Engineering',
      'Industrial Biotechnology',
      'Bioinformatics',
    ],
  },
  {
    id: 'accounting',
    label: 'Accounting, tax and audit',
    match: /account|tax|audit|cost/,
    items: [
      'Accounting',
      'Auditing',
      'Taxation',
      'Cost Accounting',
      'Financial Reporting',
      'Banking',
    ],
  },
  {
    id: 'finance',
    label: 'Finance and banking',
    match: /financ|banking|insurance|invest/,
    items: [
      'Investment Banking',
      'Corporate Finance',
      'Financial Analytics',
      'Wealth Management',
      'Banking',
      'Fintech',
      'Risk Management',
      'Taxation',
      'Equity Research',
    ],
  },
  {
    id: 'marketing',
    label: 'Marketing and advertising',
    match: /marketing|advertis|brand/,
    items: [
      'Digital Marketing',
      'Brand Management',
      'Sales Management',
      'Retail Marketing',
      'Consumer Behaviour',
      'Marketing Analytics',
      'Advertising',
    ],
  },
  {
    id: 'hr',
    label: 'Human resources',
    match: /human resource|\bhr\b|people/,
    items: [
      'Talent Acquisition',
      'Organisational Behaviour',
      'Compensation & Benefits',
      'Learning & Development',
      'HR Analytics',
      'Industrial Relations',
    ],
  },
  {
    id: 'operations',
    label: 'Operations and supply chain',
    match: /operation|supply chain|logistic/,
    items: [
      'Supply Chain Management',
      'Logistics',
      'Operations Research',
      'Project Management',
      'Quality Management (Six Sigma)',
      'Procurement',
    ],
  },
  {
    id: 'analytics',
    label: 'Analytics and data',
    match: /analytic|data/,
    items: [
      'Business Intelligence',
      'Machine Learning',
      'Big Data',
      'Statistics',
      'Data Visualisation',
    ],
  },
  {
    id: 'economics',
    label: 'Economics',
    match: /economic/,
    items: [
      'Econometrics',
      'Development Economics',
      'Financial Economics',
      'Public Economics',
      'International Economics',
    ],
  },
  {
    id: 'psychology',
    label: 'Psychology',
    match: /psycholog/,
    items: [
      'Clinical Psychology',
      'Counselling Psychology',
      'Industrial / Organisational Psychology',
      'Child Psychology',
      'Cognitive Psychology',
    ],
  },
  {
    id: 'english',
    label: 'English and literature',
    match: /english|literature/,
    items: ['Literature', 'Linguistics', 'Creative Writing', 'English Language Teaching'],
  },
  {
    id: 'physics',
    label: 'Physics',
    match: /physics/,
    items: [
      'Condensed Matter Physics',
      'Nuclear Physics',
      'Astrophysics',
      'Electronics',
      'Photonics',
    ],
  },
  {
    id: 'chemistry',
    label: 'Chemistry',
    match: /chemistry/,
    items: [
      'Organic Chemistry',
      'Inorganic Chemistry',
      'Physical Chemistry',
      'Analytical Chemistry',
      'Medicinal Chemistry',
    ],
  },
  {
    id: 'maths',
    label: 'Mathematics and statistics',
    match: /math|statistic|actuarial/,
    items: [
      'Applied Mathematics',
      'Pure Mathematics',
      'Actuarial Science',
      'Data Analytics',
      'Operations Research',
    ],
  },
];

/**
 * The specializations a branch offers, else none (the general list then
 * shows): "Computer Science Engineering" → AI & ML, Cyber Security…
 */
export function specializationSuggestionsFor(branch: string | undefined): readonly string[] {
  const b = norm(branch);
  if (!b) return [];
  const found = SPECIALIZATIONS_BY_BRANCH.find((s) => s.match.test(b));
  return found ? groupList(`specialization.${found.id}`, found.items) : [];
}

export function specializationPlaceholderFor(branch: string | undefined): string {
  const first = specializationSuggestionsFor(branch)[0];
  return `e.g. ${first ?? 'Machine Learning'}`;
}

/** The grade's example, in the grade type chosen. */
export const gradePlaceholderFor = (gradeType: string | undefined): string =>
  gradeType === 'PERCENTAGE'
    ? 'e.g. 85'
    : gradeType === 'CGPA'
      ? 'e.g. 8.5 / 10'
      : gradeType === 'GPA'
        ? 'e.g. 3.6 / 4'
        : 'e.g. 8.5 CGPA or 85%';
