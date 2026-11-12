/**
 * Suggestions that follow a company's industry (onboarding and the company
 * profile): its specialties, tech stack and products. They show first, and
 * before anything is typed; the full lists still follow, so any value can be
 * typed. Also the designations a company's contact person usually has.
 *
 * Which list applies is decided here; what each list holds, admins edit
 * (lib/suggestion-groups.ts): `industry.<id>.specialties|tech|products` and
 * `contact.designations`. The lists here are what each holds until the
 * admins' version has loaded.
 */
import { groupList } from '@/lib/suggestion-groups';
import { getSubIndustriesForIndustry } from './enums';

interface IndustryFamily {
  /** Its lists' keys: `industry.<id>.specialties`, `.tech` and `.products` */
  id: string;
  label: string;
  match: RegExp;
  specialties: readonly string[];
  tech: readonly string[];
  products: readonly string[];
}

/**
 * Ordered: the first family whose pattern matches the industry (lower case)
 * applies, so the narrow ones (semiconductors, gaming, food service,
 * investing, oil and gas) come before the broad ones they'd also match, and
 * technology comes last. An industry no family matches gets the full lists.
 */
export const INDUSTRY_FAMILIES: readonly IndustryFamily[] = [
  {
    id: 'semiconductors',
    label: 'Semiconductors and embedded',
    match: /semiconductor|vlsi|\bchips?\b|embedded/,
    specialties: [
      'VLSI Design',
      'Physical Design',
      'Design Verification',
      'Analog & Mixed-Signal Design',
      'Design for Testability (DFT)',
      'Embedded Systems',
      'Chip Fabrication',
    ],
    tech: [
      'Verilog',
      'SystemVerilog',
      'VHDL',
      'UVM',
      'Cadence',
      'Synopsys',
      'C',
      'C++',
      'Python',
      'MATLAB',
    ],
    products: [
      'Chip Design Services',
      'Systems on Chip (SoCs)',
      'Microcontrollers',
      'Embedded Solutions',
      'Semiconductor Components',
    ],
  },
  {
    id: 'gaming',
    label: 'Gaming and animation',
    match: /gaming|\bgames?\b|esports|animation|vfx/,
    specialties: [
      'Mobile Games',
      'PC & Console Games',
      'Game Design',
      'Game Art',
      'Animation',
      'VFX',
      'Esports',
    ],
    tech: ['Unity', 'Unreal Engine', 'C#', 'C++', 'Blender', 'Maya', '3ds Max', 'Photoshop'],
    products: [
      'Mobile Games',
      'PC Games',
      'Console Games',
      'Game Development Services',
      'Animation & VFX Services',
      'Esports Events',
    ],
  },
  {
    id: 'food-service',
    label: 'Food service and restaurants',
    match:
      /food ?tech|cloud kitchen|restaurant|catering|bakery|confectioner|food delivery|quick service/,
    specialties: [
      'Food Delivery',
      'Cloud Kitchens',
      'Restaurants',
      'Quick Service Restaurants',
      'Catering',
      'Bakery & Confectionery',
    ],
    tech: [
      'React',
      'Node.js',
      'Java',
      'Python',
      'Kotlin',
      'Swift',
      'Google Maps API',
      'AWS',
      'POS Systems',
    ],
    products: [
      'Food Delivery',
      'Cloud Kitchens',
      'Restaurants',
      'Catering Services',
      'Packaged Meals',
      'Bakery Products',
    ],
  },
  {
    id: 'investing',
    label: 'Investing and wealth',
    match:
      /venture|private equity|asset management|wealth|broking|stock|impact investing|investment|portfolio/,
    specialties: [
      'Venture Capital',
      'Private Equity',
      'Asset Management',
      'Wealth Management',
      'Equity Research',
      'Portfolio Management',
      'Stock Broking',
    ],
    tech: ['Excel', 'Bloomberg Terminal', 'Capital IQ', 'Python', 'SQL', 'Power BI', 'Tableau'],
    products: [
      'Venture Funding',
      'Private Equity Funds',
      'Mutual Funds',
      'Portfolio Management Services',
      'Wealth Advisory',
      'Stock Broking',
      'Research Reports',
    ],
  },
  {
    id: 'finance',
    label: 'Banking, finance and insurance',
    match: /fintech|bank|financ|insur|payment|lending|nbfc|credit|crypto|blockchain/,
    specialties: [
      'Payments',
      'Lending',
      'Digital Banking',
      'Risk Management',
      'Compliance & RegTech',
      'Fraud Detection',
      'Credit Scoring',
      'Insurance Technology',
    ],
    tech: [
      'Java',
      'Spring Boot',
      'Kotlin',
      'Python',
      'Microservices',
      'Kafka',
      'Oracle',
      'PostgreSQL',
      'React',
      'AWS',
      'Kubernetes',
      'Finacle',
      'Temenos T24',
      'COBOL',
    ],
    products: [
      'Payment Gateway',
      'UPI Payments',
      'Digital Lending',
      'Credit Cards',
      'Savings & Current Accounts',
      'Loan Products',
      'Insurance Policies',
    ],
  },
  {
    id: 'health',
    label: 'Healthcare and life sciences',
    match:
      /health|pharma|biotech|medical|hospital|clinic|life ?science|diagnos|telemedicine|nutraceutical|ayurveda|veterinary|dental|wellness/,
    specialties: [
      'Telemedicine',
      'Diagnostics',
      'Hospital Management',
      'Clinical Research',
      'Drug Discovery',
      'Regulatory Affairs',
      'Pharmacovigilance',
      'Digital Health',
      'Medical Devices',
    ],
    tech: [
      'HL7 FHIR',
      'Python',
      'Java',
      '.NET',
      'React',
      'SQL',
      'SAS',
      'R',
      'AWS',
      'Azure',
      'Epic',
      'Veeva',
    ],
    products: [
      'Hospital Services',
      'Diagnostic Services',
      'Telemedicine Platform',
      'Generic Medicines',
      'Formulations',
      'Active Pharmaceutical Ingredients (APIs)',
      'Medical Devices',
      'Clinical Trial Services',
      'Pharmacy',
    ],
  },
  {
    id: 'education',
    label: 'Education and training',
    match:
      /edtech|education|training|e-?learning|online learning|school|universit|coaching|test prep|skill development/,
    specialties: [
      'K-12 Education',
      'Higher Education',
      'Test Preparation',
      'Upskilling',
      'Corporate Training',
      'Online Courses',
      'Language Learning',
    ],
    tech: [
      'React',
      'Node.js',
      'Python',
      'Django',
      'Flutter',
      'Firebase',
      'Moodle',
      'AWS',
      'WebRTC',
    ],
    products: [
      'Online Courses',
      'Live Classes',
      'Test Prep Programs',
      'Certification Programs',
      'Corporate Training',
      'Learning Management System',
      'School Management Software',
    ],
  },
  {
    id: 'retail',
    label: 'Retail, e-commerce and consumer',
    match:
      /e-?commerce|retail|quick commerce|d2c|fmcg|fashion|lifestyle|consumer|jewell|marketplace|luxury|grocery|supermarket|personal care|home care/,
    specialties: [
      'Online Marketplace',
      'D2C Brands',
      'Omnichannel Retail',
      'Category Management',
      'Last-mile Delivery',
      'Performance Marketing',
      'Private Labels',
    ],
    tech: [
      'React',
      'Next.js',
      'Node.js',
      'Java',
      'Python',
      'Shopify',
      'Magento',
      'Salesforce Commerce Cloud',
      'SAP',
      'Elasticsearch',
      'AWS',
    ],
    products: [
      'Online Marketplace',
      'Consumer Goods',
      'Apparel',
      'Electronics',
      'Groceries',
      'Beauty & Personal Care',
      'Home & Kitchen',
      'Retail Stores',
      'Private Label Brands',
    ],
  },
  {
    id: 'aviation',
    label: 'Aviation',
    match: /aviation|airline|airport/,
    specialties: [
      'Airlines',
      'Airport Operations',
      'Maintenance, Repair & Overhaul (MRO)',
      'Ground Handling',
      'Air Cargo',
      'Flight Operations',
    ],
    tech: ['Amadeus', 'Sabre', 'Navitaire', 'AMOS', 'SAP', 'Python'],
    products: [
      'Passenger Flights',
      'Air Cargo',
      'Charter Services',
      'MRO Services',
      'Ground Handling Services',
    ],
  },
  {
    id: 'hospitality',
    label: 'Hospitality and travel',
    match: /hospitality|hotel|travel|touris|theme park|attraction/,
    specialties: [
      'Hotels & Resorts',
      'Online Travel',
      'Tour Packages',
      'Airlines',
      'Food & Beverage',
      'Event Management',
      'Guest Experience',
    ],
    tech: ['Opera PMS', 'Amadeus', 'Sabre', 'Galileo', 'React', 'Node.js', 'Java', 'Salesforce'],
    products: [
      'Hotel Stays',
      'Holiday Packages',
      'Flight Bookings',
      'Corporate Travel',
      'Banquets & Events',
      'Theme Park Tickets',
    ],
  },
  {
    id: 'logistics',
    label: 'Logistics and supply chain',
    match:
      /logistic|supply chain|shipping|marine|\bports?\b|warehous|courier|freight|railway|last-?mile|fleet|cold chain|express delivery/,
    specialties: [
      'Last-mile Delivery',
      'Warehousing',
      'Freight Forwarding',
      'Fleet Management',
      'Cold Chain',
      'Third-party Logistics (3PL)',
      'Customs Clearance',
    ],
    tech: [
      'SAP',
      'Oracle WMS',
      'Transport Management System',
      'GPS Tracking',
      'Python',
      'Java',
      'Power BI',
    ],
    products: [
      'Freight Services',
      'Express Delivery',
      'Warehousing',
      'Cold Storage',
      'Courier Services',
      'Fleet Services',
      'Supply Chain Solutions',
    ],
  },
  {
    id: 'telecom',
    label: 'Telecom',
    match: /telecom|\bisp\b|broadband|fib(er|re)|\b5g\b|wireless/,
    specialties: ['5G', 'Network Operations', 'Fiber Broadband', 'OSS/BSS', 'IoT Connectivity'],
    tech: ['Cisco', 'Juniper', 'Nokia', 'Ericsson', 'Linux', 'Python', 'SDN/NFV'],
    products: [
      'Mobile Plans',
      'Broadband',
      'Enterprise Connectivity',
      'Data Centre Services',
      'IoT Connectivity',
    ],
  },
  {
    id: 'media',
    label: 'Media, marketing and entertainment',
    match:
      /media|entertainment|advertis|marketing|content|publishing|\bott\b|streaming|film|television|music|audio|\bpr\b|communications|events|conference/,
    specialties: [
      'Digital Marketing',
      'Performance Marketing',
      'Brand Strategy',
      'Social Media Marketing',
      'Content Production',
      'Video Production',
      'Public Relations',
      'Influencer Marketing',
      'Event Management',
    ],
    tech: [
      'Adobe Creative Cloud',
      'Premiere Pro',
      'After Effects',
      'Figma',
      'Google Ads',
      'Meta Ads Manager',
      'Google Analytics',
      'HubSpot',
    ],
    products: [
      'Digital Marketing Services',
      'Advertising Campaigns',
      'Branding Services',
      'Social Media Management',
      'Content Production',
      'Video Streaming',
      'PR Services',
      'Events & Conferences',
    ],
  },
  {
    id: 'real-estate',
    label: 'Real estate and construction',
    match:
      /real estate|construction|architect|interior|proptech|urban|infrastructure|smart cit|cowork|managed office|green building/,
    specialties: [
      'Residential Projects',
      'Commercial Projects',
      'Infrastructure',
      'Interior Design',
      'Project Management',
      'Property Management',
      'Urban Planning',
    ],
    tech: [
      'AutoCAD',
      'Revit',
      'BIM',
      'SketchUp',
      'STAAD.Pro',
      'ETABS',
      'Primavera P6',
      'MS Project',
      '3ds Max',
    ],
    products: [
      'Residential Apartments',
      'Commercial Spaces',
      'Villas & Plots',
      'Co-working Spaces',
      'Construction Services',
      'Interior Design Services',
      'Property Management',
      'Infrastructure Projects',
    ],
  },
  {
    id: 'oil-gas',
    label: 'Oil and gas',
    match: /\boil\b|\bgas\b|petroleum|refin|petrochem/,
    specialties: [
      'Exploration & Production (Upstream)',
      'Pipelines & Storage (Midstream)',
      'Refining & Marketing (Downstream)',
      'Petrochemicals',
      'Health, Safety & Environment',
    ],
    tech: ['SAP', 'SCADA', 'DCS', 'AutoCAD', 'Petrel', 'Aspen HYSYS', 'MATLAB'],
    products: [
      'Crude Oil',
      'Natural Gas',
      'Petroleum Products',
      'Petrochemicals',
      'LPG',
      'Lubricants',
    ],
  },
  {
    id: 'manufacturing',
    label: 'Manufacturing and industrial',
    match:
      /manufactur|industrial|automobile|automotive|\bauto\b|electric vehicle|aerospace|space|defen[cs]e|mining|chemical|textile|steel|paper|glass|ceramic|packaging|printing|leather|robotic|drone|electronics|machinery|equipment|appliance|white goods|plastic|polymer|rubber|garment|apparel|furniture|paint|coating|adhesive|metal|mineral|alumin|copper|fertili|explosive|cement|building material/,
    specialties: [
      'Lean Manufacturing',
      'Quality Control',
      'Production Planning',
      'Industrial Automation',
      'Plant Operations',
      'Product Design',
      'Research & Development',
      'Procurement',
      'Health, Safety & Environment',
    ],
    tech: [
      'SAP',
      'AutoCAD',
      'SolidWorks',
      'CATIA',
      'ANSYS',
      'MATLAB',
      'PLC',
      'SCADA',
      'MES',
      'Six Sigma',
      'IoT',
    ],
    products: [
      'Industrial Products',
      'Components',
      'Machinery',
      'Auto Parts',
      'Electrical Equipment',
      'Chemicals',
      'Packaging Materials',
      'Building Materials',
      'Contract Manufacturing',
    ],
  },
  {
    id: 'energy',
    label: 'Energy and environment',
    match:
      /power|energy|renewable|cleantech|solar|\bwind\b|environment|waste|water|carbon|circular|sanitation/,
    specialties: [
      'Solar Energy',
      'Wind Energy',
      'Power Transmission',
      'Energy Storage',
      'EV Charging',
      'Energy Efficiency',
      'Carbon Management',
      'Waste Management',
      'Water Treatment',
    ],
    tech: ['SCADA', 'PLC', 'AutoCAD', 'PVsyst', 'ETAP', 'MATLAB', 'SAP', 'IoT', 'Python'],
    products: [
      'Solar Power Plants',
      'EPC Services',
      'Power Generation',
      'Energy Storage Systems',
      'EV Chargers',
      'Energy Audits',
      'Carbon Credits',
      'Waste Management Services',
      'Water Treatment Plants',
    ],
  },
  {
    id: 'agriculture',
    label: 'Agriculture and food processing',
    match: /agri|forestry|food processing|dairy|farm|aqua|horti|husbandry|\bseeds?\b|crop|food/,
    specialties: [
      'Agritech',
      'Food Processing',
      'Farm Inputs',
      'Dairy',
      'Aquaculture',
      'Horticulture',
      'Organic Farming',
    ],
    tech: ['SAP', 'ERP', 'IoT Sensors', 'Python', 'Power BI', 'Excel'],
    products: [
      'Packaged Foods',
      'Dairy Products',
      'Seeds & Fertilizers',
      'Farm Equipment',
      'Agri Marketplace',
      'Cold Storage',
    ],
  },
  {
    id: 'staffing',
    label: 'Staffing and HR services',
    match: /staffing|recruit|hrtech|executive search|payroll|\bhr\b|human resource/,
    specialties: [
      'Permanent Staffing',
      'Contract Staffing',
      'Recruitment Process Outsourcing (RPO)',
      'Executive Search',
      'Payroll Services',
      'Background Verification',
      'HR Technology',
    ],
    tech: [
      'Applicant Tracking System',
      'LinkedIn Recruiter',
      'Naukri RMS',
      'Zoho Recruit',
      'Workday',
      'SAP SuccessFactors',
      'Excel',
    ],
    products: [
      'Permanent Recruitment',
      'Contract Staffing',
      'RPO Services',
      'Executive Search',
      'Payroll Outsourcing',
      'Background Verification',
      'HRMS Software',
    ],
  },
  {
    id: 'services',
    label: 'BPO and business services',
    match:
      /bpo|call cent|shared services|facility|security services|private security|customer support|outsourc/,
    specialties: [
      'Customer Support',
      'Technical Support',
      'Back-office Operations',
      'Shared Services',
      'Facility Management',
      'Security Services',
    ],
    tech: ['Salesforce', 'Zendesk', 'Freshdesk', 'Genesys', 'Avaya', 'Excel', 'Power BI'],
    products: [
      'Customer Support Services',
      'Business Process Outsourcing',
      'Back-office Services',
      'Facility Services',
      'Security Services',
    ],
  },
  {
    id: 'consulting',
    label: 'Consulting, research and accounting',
    match: /consult|kpo|research|\btax\b|audit|accounting|bookkeeping|advisory/,
    specialties: [
      'Strategy Consulting',
      'Operations Consulting',
      'Digital Transformation',
      'Financial Advisory',
      'Tax & Audit',
      'Risk & Compliance',
      'Market Research',
    ],
    tech: ['Excel', 'PowerPoint', 'Power BI', 'Tableau', 'SQL', 'Python', 'SAP', 'Tally'],
    products: [
      'Consulting Services',
      'Audit & Assurance',
      'Tax Advisory',
      'Transformation Programs',
      'Market Research Reports',
      'Accounting Services',
    ],
  },
  {
    id: 'legal',
    label: 'Legal and compliance',
    match: /legal|\blaw\b|compliance|regulatory/,
    specialties: [
      'Corporate Law',
      'Litigation',
      'Intellectual Property',
      'Contracts',
      'Compliance',
      'Legal Research',
    ],
    tech: ['MS Office', 'SCC Online', 'Manupatra', 'Westlaw', 'Contract Management Software'],
    products: [
      'Legal Advisory',
      'Litigation Services',
      'IP Filing',
      'Contract Drafting',
      'Compliance Services',
    ],
  },
  {
    id: 'public-sector',
    label: 'Government and non-profit',
    match:
      /government|public sector|public administration|ngo|social|non-?profit|development sector/,
    specialties: [
      'Public Policy',
      'Community Development',
      'CSR Programs',
      'Education Programs',
      'Healthcare Programs',
      'Livelihoods',
    ],
    tech: ['MS Office', 'Excel', 'Power BI', 'Salesforce Nonprofit', 'KoboToolbox'],
    products: ['Community Programs', 'Training Programs', 'Advisory', 'Research Reports'],
  },
  {
    // Last: software, cloud, data and other technology companies
    id: 'technology',
    label: 'Technology and software',
    match:
      /information technology|software|saas|cloud|data|internet|\biot\b|ar\/vr|metaverse|\bit\b|tech|analytics|intelligence|machine learning|\bai\b|quantum|systems integration|product development/,
    specialties: [
      'Cloud Computing',
      'DevOps',
      'AI/ML',
      'Data Analytics',
      'Cybersecurity',
      'Web Development',
      'Mobile App Development',
      'Product Engineering',
      'IT Consulting',
      'ERP Implementation',
      'Managed IT Services',
      'QA & Testing',
    ],
    tech: [
      'React',
      'Node.js',
      'TypeScript',
      'Java',
      'Spring Boot',
      'Python',
      'Go',
      '.NET',
      'AWS',
      'Azure',
      'Google Cloud',
      'Kubernetes',
      'Docker',
      'PostgreSQL',
      'MongoDB',
      'Kafka',
    ],
    products: [
      'Enterprise Software',
      'SaaS Products',
      'Web Applications',
      'Mobile Applications',
      'API Services',
      'Cloud Solutions',
      'Consulting Services',
      'Managed Services',
      'Data Engineering Services',
      'QA & Testing Services',
    ],
  },
];

function familyOf(industry: string | undefined): IndustryFamily | undefined {
  const i = (industry ?? '').toLowerCase().trim();
  return i ? INDUSTRY_FAMILIES.find((f) => f.match.test(i)) : undefined;
}

/** These lists one after the other, without repeats (any case). */
function joined(...lists: ReadonlyArray<readonly string[]>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    for (const item of list) {
      const key = item.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(item);
      }
    }
  }
  return out;
}

/** A company's specialties: its sub-industry and the industry's other ones, then the family's. */
export function specialtySuggestionsFor(
  industry: string | undefined,
  subIndustry?: string,
): readonly string[] {
  const subs = industry ? getSubIndustriesForIndustry(industry) : [];
  const family = familyOf(industry);
  return joined(
    subIndustry ? [subIndustry] : [],
    subs,
    family ? groupList(`industry.${family.id}.specialties`, family.specialties) : [],
  );
}

/** The tools and languages companies in this industry usually work with. */
export function techStackSuggestionsFor(industry: string | undefined): readonly string[] {
  const family = familyOf(industry);
  return family ? groupList(`industry.${family.id}.tech`, family.tech) : [];
}

/** What companies in this industry usually offer. */
export function productSuggestionsFor(industry: string | undefined): readonly string[] {
  const family = familyOf(industry);
  return family ? groupList(`industry.${family.id}.products`, family.products) : [];
}

/** These suggestions without the ones already added (any case). */
export function notYetAdded(
  suggestions: readonly string[],
  added: readonly string[] | null | undefined,
): string[] {
  const have = new Set((added ?? []).map((s) => s.toLowerCase()));
  return suggestions.filter((s) => !have.has(s.toLowerCase()));
}

/**
 * The designations a company's contact for candidates usually has, as the
 * code writes them; read them through `hrDesignationSuggestions()`.
 */
export const HR_DESIGNATIONS: readonly string[] = [
  'HR Manager',
  'HR Executive',
  'Senior HR Executive',
  'HR Business Partner',
  'Head of HR',
  'Talent Acquisition Lead',
  'Talent Acquisition Manager',
  'Talent Acquisition Specialist',
  'Recruiter',
  'Senior Recruiter',
  'Technical Recruiter',
  'Recruitment Consultant',
  'Hiring Manager',
  'Founder',
  'Co-founder',
  'Director',
  'Proprietor',
  'Office Manager',
];

/** The designations a company's contact for candidates usually has (admin-edited list). */
export const hrDesignationSuggestions = (): readonly string[] =>
  groupList('contact.designations', HR_DESIGNATIONS);
