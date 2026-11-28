import type { ResumeData } from './resume-document';

/**
 * The made-up candidate's photo: an illustration (no real person), so the
 * templates with a photo show one in their previews.
 */
export const DEMO_PHOTO = `data:image/svg+xml;base64,${Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">' +
    '<defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e3ebf6"/><stop offset="1" stop-color="#b9cbe6"/></linearGradient>' +
    '<linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a3f5f"/><stop offset="1" stop-color="#1b2a40"/></linearGradient></defs>' +
    '<rect width="400" height="400" fill="url(#b)"/>' +
    '<path d="M60 400c6-92 66-146 140-146s134 54 140 146z" fill="url(#s)"/>' +
    '<path d="M168 252h64l-8 34-24 22-24-22z" fill="#c68f6c"/>' +
    '<path d="M174 262l26 44 26-44 18 6-44 64-44-64z" fill="#f4f6fa"/>' +
    '<ellipse cx="200" cy="168" rx="66" ry="78" fill="#d9a27e"/>' +
    '<path d="M132 160c-4-64 32-98 70-98 44 0 74 30 70 92-10-30-30-46-52-50-30 10-60 16-88 56z" fill="#2b1d16"/>' +
    '<ellipse cx="176" cy="176" rx="6" ry="7" fill="#3b2a22"/><ellipse cx="224" cy="176" rx="6" ry="7" fill="#3b2a22"/>' +
    '<path d="M184 212c10 8 22 8 32 0" stroke="#9c5f45" stroke-width="5" fill="none" stroke-linecap="round"/>' +
    '</svg>'
).toString('base64')}`;

/**
 * The made-up candidate every template preview shows (9 Nov 2026). A
 * candidate previews a template with this, never with their own profile:
 * the preview shows the design, the PDF they generate shows them.
 *
 * Fictional throughout: the person, the companies, the colleges and the
 * links (example.com and placeholder handles). Every section is filled, the
 * optional availability and personal details included, so a preview shows
 * everything a template can hold.
 */
export const DEMO_RESUME: ResumeData = {
  fullName: 'Aarav Mehta',
  email: 'aarav.mehta@example.com',
  phone: '+91 98765 43210',
  location: 'Bengaluru, Karnataka',
  headline: 'Senior Software Engineer · Payments & Platform',
  experienceYears: 7.5,
  linkedin: 'https://www.linkedin.com/in/aarav-mehta-demo',
  github: 'https://github.com/aarav-demo',
  portfolio: 'https://aaravmehta.example.com',
  links: [
    { kind: 'linkedin', url: 'https://www.linkedin.com/in/aarav-mehta-demo' },
    { kind: 'github', url: 'https://github.com/aarav-demo' },
    { kind: 'portfolio', url: 'https://aaravmehta.example.com' },
    { kind: 'medium', url: 'https://medium.com/@aarav-demo' },
  ],
  summary:
    'Backend engineer with 7+ years building payment systems that move money reliably at scale. I design event-driven services, lead small teams through ambiguous problems, and care about measurable outcomes: faster checkouts, fewer failed payments and calmer on-call rotations.',
  experience: [
    {
      title: 'Senior Software Engineer',
      company: 'Orbit Payments',
      location: 'Bengaluru',
      employmentType: 'Full-time',
      industry: 'Fintech',
      teamSize: 8,
      startDate: '2022-04',
      endDate: 'Present',
      current: true,
      description:
        'Lead engineer for the UPI and card checkout platform handling 4M+ transactions a day.',
      highlights: [
        'Cut payment failure rate from 3.1% to 1.4% by adding smart retries and bank health routing',
        'Re-architected settlement into event-driven services, reducing reconciliation time from 6 hours to 40 minutes',
        'Mentored 5 engineers; two were promoted within a year',
      ],
    },
    {
      title: 'Software Engineer II',
      company: 'Lumen Retail Tech',
      location: 'Pune',
      employmentType: 'Full-time',
      industry: 'E-commerce',
      startDate: '2019-07',
      endDate: '2022-03',
      description: 'Built order management and inventory services for 1,200+ stores.',
      highlights: [
        'Shipped a real-time inventory sync that removed 90% of overselling incidents',
        'Moved 30 services to Kubernetes with zero-downtime deploys',
      ],
    },
    {
      title: 'Software Engineer',
      company: 'Brightline Analytics',
      location: 'Hyderabad',
      employmentType: 'Full-time',
      startDate: '2017-06',
      endDate: '2019-06',
      description: 'Developed data pipelines and reporting APIs for retail analytics customers.',
    },
  ],
  education: [
    {
      institution: 'Kaveri Institute of Technology',
      degree: 'B.Tech',
      field: 'Computer Science and Engineering',
      startDate: '2013-08',
      year: '2017-05',
      grade: '8.6 CGPA',
      courseType: 'Full-time',
      activities: 'Head of the coding club; organised the college hackathon',
    },
    {
      institution: 'Sahyadri Public School',
      degree: 'Class 12',
      field: 'Science (PCM)',
      board: 'CBSE',
      year: '2013',
      grade: '92%',
    },
  ],
  skills: [
    'Java',
    'Go',
    'TypeScript',
    'Node.js',
    'PostgreSQL',
    'Kafka',
    'Redis',
    'Kubernetes',
    'AWS',
    'System Design',
  ],
  skillLevels: [
    { skill: 'Java', level: 'EXPERT', years: 7 },
    { skill: 'Go', level: 'ADVANCED', years: 3 },
    { skill: 'PostgreSQL', level: 'ADVANCED', years: 6 },
    { skill: 'Kafka', level: 'ADVANCED', years: 4 },
    { skill: 'Kubernetes', level: 'INTERMEDIATE', years: 3 },
  ],
  itSkills: [
    { technology: 'Spring Boot', version: '3', years: 6, lastUsed: '2026-10', level: 'EXPERT' },
    { technology: 'Terraform', years: 2, lastUsed: '2026-08', level: 'INTERMEDIATE' },
    { technology: 'Grafana and Prometheus', years: 4, lastUsed: '2026-10', level: 'ADVANCED' },
  ],
  certifications: [
    {
      name: 'AWS Certified Solutions Architect – Associate',
      issuer: 'Amazon Web Services',
      date: '2024-02',
      expiryDate: '2027-02',
      credentialId: 'DEMO-AWS-1234',
      url: 'https://example.com/verify/aws-demo',
    },
    {
      name: 'Certified Kubernetes Application Developer',
      issuer: 'The Linux Foundation',
      date: '2023-06',
      doesNotExpire: true,
    },
  ],
  projects: [
    {
      name: 'Smart Retry Engine',
      role: 'Tech lead',
      teamSize: 4,
      startDate: '2023-01',
      endDate: '2023-09',
      technologies: ['Go', 'Kafka', 'Redis'],
      url: 'https://github.com/aarav-demo/smart-retry',
      description:
        'Routes failed payments to healthier banks within 200 ms, recovering ₹12 crore a month in otherwise lost payments.',
    },
    {
      name: 'Open-source rate limiter',
      role: 'Author',
      technologies: ['TypeScript', 'Redis'],
      url: 'https://github.com/aarav-demo/limiter',
      description: 'A token-bucket rate limiter for Node.js with 2,000+ weekly downloads.',
    },
  ],
  publications: [
    {
      title: 'Designing Idempotent Payment APIs',
      publisher: 'Engineering blog',
      date: '2024-08',
      url: 'https://medium.com/@aarav-demo/idempotent-apis',
    },
  ],
  patents: [
    {
      title: 'Method for routing payments by real-time bank health',
      office: 'Indian Patent Office',
      number: 'IN-DEMO-202341',
      status: 'FILED',
      filingDate: '2024-03',
    },
  ],
  awards: [
    {
      title: 'Engineering Excellence Award',
      issuer: 'Orbit Payments',
      date: '2024-12',
      description: 'For the settlement re-architecture.',
    },
    { title: 'Winner, National FinTech Hackathon', issuer: 'Demo Foundation', date: '2018-11' },
  ],
  volunteering: [
    {
      role: 'Mentor',
      organization: 'Code for Kids Bengaluru',
      cause: 'Education',
      startDate: '2021-01',
      endDate: 'Present',
      current: true,
      description: 'Teach programming basics to school students on weekends.',
    },
  ],
  memberships: [
    {
      organization: 'Association for Computing Machinery (ACM)',
      role: 'Member',
      startDate: '2018-01',
    },
  ],
  courses: [
    { name: 'Distributed Systems', provider: 'Online course', date: '2021-05' },
    { name: 'Advanced PostgreSQL Performance', provider: 'Workshop', date: '2023-11' },
  ],
  testScores: [{ name: 'GATE (Computer Science)', score: '96.2 percentile', date: '2017-02' }],
  languages: [
    { language: 'English', proficiency: 'FLUENT', abilities: 'Read, write, speak' },
    { language: 'Hindi', proficiency: 'NATIVE', abilities: 'Read, write, speak' },
    { language: 'Kannada', proficiency: 'INTERMEDIATE', abilities: 'Speak' },
  ],
  interests: ['Open source', 'System design', 'Fintech'],
  hobbies: ['Trekking', 'Chess', 'Photography'],
  availability: [
    { label: 'Notice period', value: '30 days' },
    { label: 'Preferred locations', value: 'Bengaluru, Hyderabad, Remote' },
    { label: 'Willing to relocate', value: 'Yes' },
    { label: 'Work modes', value: 'Hybrid, Remote' },
  ],
  personal: [
    { label: 'Date of birth', value: '14 Mar 1996' },
    { label: 'Nationality', value: 'Indian' },
    { label: 'Marital status', value: 'Single' },
  ],
};
