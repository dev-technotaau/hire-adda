/**
 * Our own pages the agent search can answer with (lib/agent/search): the
 * homepage, the main sections, plans and prices, help, policies and docs, each
 * with the words people use for it: every page of the sitemap's own file (a
 * test checks), and every path a page in src/app. Jobs, companies and
 * agencies, posts, listing pages and each plan's page come from the API instead.
 */

export interface AgentPage {
  path: string;
  title: string;
  description: string;
  /** Other words for it ("cost", "fees" for pricing) */
  keywords: string[];
  /** Only while the community feed is on */
  community?: boolean;
}

export const AGENT_PAGES: readonly AgentPage[] = [
  {
    // Every page of the sitemap's own file is here since 8 Dec 2026, this one too
    path: '/',
    title: "Hire Adda: India's job portal and recruitment platform",
    description:
      'Find jobs across India, or hire: search open jobs by role, city and experience, browse companies, and post a job.',
    keywords: [
      'home',
      'homepage',
      'hire adda',
      'hireadda',
      'job portal',
      'job site',
      'recruitment',
    ],
  },
  {
    path: '/reviews/write',
    title: 'Write a company review',
    description:
      'Rate and review a company you work or worked at: its salary and benefits, culture, career growth, job security and work-life balance. Reviews are published anonymously.',
    keywords: ['review', 'reviews', 'rate', 'rating', 'employer review', 'feedback', 'anonymous'],
  },
  {
    path: '/jobs',
    title: 'Jobs in India',
    description:
      'Every open job on Hire Adda, with search and filters for city, experience, salary, work mode, shift, education and benefits.',
    keywords: ['vacancies', 'openings', 'naukri', 'work', 'employment', 'fresher', 'walk-in'],
  },
  {
    path: '/companies',
    title: 'Companies hiring in India',
    description:
      'The company directory: employers with open jobs, their profiles, ratings and reviews, by industry and city.',
    keywords: [
      'employers',
      'company',
      'organisations',
      'organizations',
      'firms',
      'reviews',
      'ratings',
    ],
  },
  {
    path: '/community',
    title: 'Community feed: hiring posts and walk-in interviews',
    description:
      "Recruiters' hiring requirements and walk-in interviews from across India, shared every day. Free to read.",
    keywords: ['walk-in', 'walkin', 'interviews', 'requirements', 'posts', 'feed', 'whatsapp'],
    community: true,
  },
  {
    path: '/pricing',
    title: 'Plans and prices',
    description:
      'What Hire Adda costs: job posting and CV database plans for employers, and Premium for candidates.',
    keywords: [
      'price',
      'prices',
      'pricing',
      'cost',
      'costs',
      'fees',
      'charges',
      'plans',
      'subscription',
      'paid',
      'free',
    ],
  },
  {
    path: '/pricing/employer',
    title: 'Plans for employers: job posting and CV database',
    description:
      'Post jobs, unlock CVs and reach candidates: the plans for employers and recruiters, with their prices.',
    keywords: [
      'post',
      'posting',
      'recruiter',
      'recruiters',
      'employer',
      'cv',
      'resume',
      'database',
      'price',
      'cost',
    ],
  },
  {
    path: '/pricing/candidate',
    title: 'Candidate Premium',
    description:
      'What Premium adds for job seekers, and its price for one month or several. Searching and applying for jobs is free.',
    keywords: ['premium', 'candidate', 'jobseeker', 'seeker', 'price', 'cost', 'free', 'months'],
  },
  {
    path: '/billing/quote',
    title: 'Enterprise plans: talk to sales',
    description: 'Ask for a quote for larger hiring needs, custom plans and enterprise features.',
    keywords: ['enterprise', 'sales', 'quote', 'bulk', 'custom', 'corporate'],
  },
  {
    path: '/billing/quote/assisted-hiring',
    title: 'Assisted Hiring: we hire for you',
    description: "Hire Adda's team finds and screens candidates for your roles. Ask for a quote.",
    keywords: ['assisted', 'hiring', 'recruitment', 'service', 'agency', 'screening', 'quote'],
  },
  {
    path: '/hiring-enquiry',
    title: 'Hiring enquiry for employers',
    description: 'Tell our hiring team what roles you need to fill, and we get in touch.',
    keywords: ['enquiry', 'inquiry', 'employer', 'recruit', 'staffing', 'manpower'],
  },
  {
    path: '/vendors',
    title: 'Recruitment vendors and consultancies',
    description: 'Placement agencies and recruitment vendors working with employers on Hire Adda.',
    keywords: [
      'vendors',
      'consultancy',
      'consultancies',
      'placement',
      'agency',
      'agencies',
      'staffing',
    ],
  },
  {
    path: '/help',
    title: 'Help Center and FAQ',
    description:
      'Answers about accounts, applying, posting jobs, plans, payments, privacy and safety.',
    keywords: ['help', 'faq', 'support', 'questions', 'how'],
  },
  {
    path: '/contact',
    title: 'Contact Hire Adda',
    description: 'Reach the support team by email, phone or WhatsApp, or send a message.',
    keywords: [
      'contact',
      'support',
      'phone',
      'email',
      'helpline',
      'customer',
      'care',
      'complaint',
      'whatsapp',
    ],
  },
  {
    path: '/about',
    title: 'About Hire Adda',
    description:
      "Hire Adda's mission, story and values: an India-first platform for job seekers and employers.",
    keywords: ['about', 'company', 'mission', 'who', 'founded', 'team'],
  },
  {
    path: '/community-guidelines',
    title: 'Community Guidelines and how to spot a fake job',
    description:
      'What may be posted, and the signs of a job scam: Hire Adda never asks for money for a job or an interview.',
    keywords: [
      'scam',
      'fraud',
      'fake',
      'safety',
      'safe',
      'guidelines',
      'rules',
      'report',
      'money',
      'fee',
    ],
  },
  {
    path: '/privacy',
    title: 'Privacy Policy',
    description: 'What personal data Hire Adda keeps, why, who sees it, and your rights over it.',
    keywords: ['privacy', 'data', 'personal', 'gdpr', 'dpdp', 'delete', 'information'],
  },
  {
    path: '/terms',
    title: 'Terms of Service',
    description: 'The rules for using Hire Adda, for job seekers and employers.',
    keywords: ['terms', 'conditions', 'agreement', 'rules', 'legal'],
  },
  {
    path: '/refund-policy',
    title: 'Refund Policy',
    description: 'When and how a plan or payment is refunded.',
    keywords: ['refund', 'refunds', 'money', 'back', 'cancel', 'cancellation', 'payment'],
  },
  {
    path: '/cookie-policy',
    title: 'Cookie Policy',
    description: 'The cookies Hire Adda uses and how to choose which ones.',
    keywords: ['cookies', 'cookie', 'tracking', 'consent'],
  },
  {
    path: '/disclaimer',
    title: 'Disclaimer',
    description:
      "What Hire Adda is and isn't responsible for, for jobs listed and employers' claims.",
    keywords: ['disclaimer', 'liability', 'responsible'],
  },
  {
    path: '/accessibility',
    title: 'Accessibility Statement',
    description: 'How Hire Adda works with assistive technology, and how to report a barrier.',
    keywords: ['accessibility', 'disability', 'screen', 'reader', 'wcag'],
  },
  {
    path: '/security',
    title: 'Security and vulnerability disclosure',
    description: 'How Hire Adda protects accounts and data, and how to report a security issue.',
    keywords: ['security', 'vulnerability', 'bug', 'bounty', 'disclosure', 'report'],
  },
  {
    path: '/sustainability',
    title: 'Sustainability',
    description:
      'How Hire Adda is hosted, what the site does to use less energy, and what is not measured yet.',
    keywords: ['sustainability', 'carbon', 'energy', 'green', 'hosting', 'climate'],
  },
  {
    path: '/legal',
    title: 'Legal and docs',
    description: 'Every policy and documentation page on Hire Adda in one place.',
    keywords: ['legal', 'policies', 'docs', 'documentation'],
  },
  {
    path: '/developers',
    title: 'Hire Adda for developers',
    description:
      'Webhooks, the integrations API, job feeds, and search, Markdown and MCP for AI agents.',
    keywords: ['developers', 'api', 'integration', 'webhooks', 'ats'],
  },
  {
    path: '/developers/api',
    title: 'The integrations API',
    description: "Read an employer's jobs and applications from their own systems with an API key.",
    keywords: ['api', 'integration', 'key', 'rest', 'endpoints'],
  },
  {
    path: '/developers/webhooks',
    title: 'Webhooks for employers',
    description:
      'Hire Adda events on your own server as they happen, signed: applications, jobs and more.',
    keywords: ['webhooks', 'events', 'notifications', 'integration'],
  },
  {
    path: '/developers/agents',
    title: 'Search, Markdown and MCP for AI agents',
    description:
      'The /.well-known/search API for AI agents, every page as Markdown, our MCP server, and the agent meta tags.',
    keywords: ['agents', 'ai', 'llm', 'markdown', 'search', 'api', 'mcp', 'chatgpt', 'claude'],
  },
  {
    path: '/employers/feeds',
    title: 'Send jobs in: feeds, ATS and the push API',
    description:
      'Connect an applicant tracking system, share a job feed, or push jobs through the partner API.',
    keywords: ['feeds', 'xml', 'ats', 'push', 'import', 'integration'],
  },
  {
    path: '/bot',
    title: 'HireAddaBot, our crawler',
    description: 'What our crawler reads, how it behaves, and how a site can opt out.',
    keywords: ['bot', 'crawler', 'robots', 'opt-out', 'hireaddabot'],
  },
  {
    path: '/site-map',
    title: 'Site map',
    description: 'Every public page on Hire Adda in one place.',
    keywords: ['sitemap', 'site', 'map', 'pages', 'index'],
  },
];
