/**
 * /humans.txt (humanstxt.org): who makes Hire Adda and what it's built with.
 * Served by app/humans.txt/route.ts, made at build time (9 Dec 2026).
 *
 * It was a hand-kept file in public/ that had drifted: a three-node
 * OpenSearch (two), twelve queues, nginx at the front door (Envoy Gateway
 * since 7 Dec 2026), four CI jobs, DKIM2, Elasticsearch, no Gemini, and a
 * personal contact address. On checking (9 Dec 2026) it also named ClamAV
 * and Rspamd, which the mail server has switched off, and Firebase Remote
 * Config, which the site doesn't load. So:
 *
 * - The frontend's versions are read from its own package.json, so they're
 *   whatever was built.
 * - The backend's and the servers' are here (the frontend's image is built
 *   from frontend/ alone, so their files aren't there to read), and
 *   __tests__/humans-txt.test.ts checks every one against backend/package.json,
 *   the Kubernetes manifests, the Dockerfiles and the workflows: a change
 *   there fails the tests until this file says it too.
 * - No counts that change with every feature (queues, jobs): what they are.
 * - "Last update" is the build's date.
 */
import frontendPackage from '../../package.json';
import { MCP_PATH } from '@/lib/agent/mcp/protocol';
import { AGENT_SEARCH_PATH } from '@/lib/agent/site';
import { API_CATALOG_PATH } from '@/lib/api-catalog';

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  engines?: Record<string, string>;
}

/** The contact humans.txt names */
export const HUMANS_CONTACT = 'support@hireadda.in';

/**
 * A version range's major ("16.4.3", "^5", ">=24" give 16, 5, 24), or major
 * and minor below 1.0 ("^0.34.5" gives 0.34, as 0.x minors break things)
 */
export function majorOf(range: string | undefined): string | null {
  const match = range?.match(/(\d+)(?:\.(\d+))?/);
  if (!match) return null;
  return match[1] === '0' && match[2] !== undefined ? `0.${match[2]}` : match[1];
}

/** A frontend package's major version, from the package.json this build was made from */
export function frontendVersion(name: string, pkg: PackageJson = frontendPackage): string | null {
  return majorOf(pkg.dependencies?.[name] ?? pkg.devDependencies?.[name]);
}

/**
 * The backend's versions (majors), checked against backend/package.json by
 * the tests. Name each package as backend/package.json does.
 */
export const BACKEND_VERSIONS: Record<string, string> = {
  express: '5',
  '@prisma/client': '7',
  bullmq: '5',
  puppeteer: '24',
  sharp: '0.34',
  '@sentry/node': '10',
  zod: '4',
  jest: '30',
  typescript: '5',
};

/**
 * The servers' versions, checked by the tests against an image in the
 * Kubernetes manifests (infra/k8s): `image` is what the manifest's image
 * line must contain.
 */
export const SERVER_VERSIONS = {
  postgres: { version: '16', image: 'postgres:16' },
  redis: { version: '7', image: 'redis:7' },
  opensearch: { version: '2.18', image: 'opensearchproject/opensearch:2.18' },
  kafka: { version: '3.8', image: 'apache/kafka:3.8' },
  pgbouncer: { version: '1.26', image: 'pgbouncer:v1.26' },
  envoyGateway: { version: '1.9', image: 'envoyproxy/gateway:v1.9' },
} as const;

/** OpenSearch's nodes: the tests check infra/k8s/apps/opensearch/statefulset.yaml's replicas */
export const OPENSEARCH_NODES = 2;

/**
 * The GitHub Actions workflows and their jobs, as the tests find them in
 * .github/workflows: each job's name, or its id where it has none.
 */
export const WORKFLOWS = [
  {
    file: 'ci.yml',
    label: 'CI',
    when: 'on every push and pull request to main and develop',
    jobs: [
      'Backend',
      'Frontend',
      'Edge config check',
      'Security Audit',
      'Container Security Scan',
      'Commit Lint',
    ],
  },
  {
    file: 'cd.yml',
    label: 'CD',
    when: 'on every push to main',
    jobs: [
      'changes',
      'build-backend',
      'build-frontend',
      'migrate',
      'update-manifests',
      'deploy-k8s',
      'indexnow-ping',
    ],
  },
  { file: 'deploy-k8s.yml', label: 'Deploy to K8s', when: 'by hand', jobs: ['Deploy to K8s'] },
  { file: 'deploy-vps.yml', label: 'Deploy to VPS', when: 'by hand', jobs: ['Deploy to VPS'] },
  {
    file: 'backup-verify.yml',
    label: 'Backup check',
    when: 'weekly, and when the backup scripts change',
    jobs: ['Verify Backup Scripts'],
  },
] as const;

/** A workflow as humans.txt says it: when it runs, and its jobs unless its one job is its name */
function workflowLine(w: (typeof WORKFLOWS)[number]): string {
  const own = w.jobs.length === 1 && w.jobs[0] === w.label;
  return own ? w.when : `${w.when}: ${w.jobs.join(', ')}`;
}

/** A name with its version when there is one: "Next.js 16" */
function named(label: string, version: string | null): string {
  return version ? `${label} ${version}` : label;
}

/** Lines of a "Label: value" block, the value wrapped at 78 columns under itself */
function field(label: string, value: string, width = 18): string[] {
  // A label too long for the column still gets a space before its value
  const head = `${label}:`;
  const column = Math.max(width, head.length + 1);
  const indent = ' '.repeat(4 + column);
  const words = value.split(' ');
  const lines: string[] = [];
  let line = `    ${head.padEnd(column)}`;
  let empty = true;
  for (const word of words) {
    if (!empty && line.length + 1 + word.length > 78) {
      lines.push(line);
      line = indent;
      empty = true;
    }
    line += empty ? word : ` ${word}`;
    empty = false;
  }
  lines.push(line);
  return lines;
}

export function buildHumansTxt(
  origin: string,
  builtOn: Date = new Date(),
  pkg: PackageJson = frontendPackage,
): string {
  const fe = (name: string) => frontendVersion(name, pkg);
  const be = (name: string) => BACKEND_VERSIONS[name] ?? null;
  const node = majorOf(pkg.engines?.node);
  const s = SERVER_VERSIONS;
  const month = builtOn.toISOString().slice(0, 7);
  const section = (title: string, lines: string[]) => [`/* ${title} */`, ...lines, '', ''];

  return [
    ...section('TEAM', [
      ...field('Product & engineering', 'TechnoTaau Technologies', 24),
      ...field('Contact', HUMANS_CONTACT, 24),
      ...field('Site', 'https://technotaau.com', 24),
      ...field('From', 'India', 24),
    ]),
    ...section('THANKS', [
      '    Every candidate and employer who trusted Hire Adda with their career and',
      '    hiring.',
      '',
      '    The people behind the open-source projects this site stands on: Next.js,',
      '    React, Tailwind CSS, Prisma, PostgreSQL, PgBouncer, Redis, BullMQ, Kafka,',
      '    OpenSearch, Kubernetes, K3s, Argo CD, Argo Rollouts, Envoy and Envoy',
      '    Gateway, ModSecurity and the OWASP Core Rule Set, cert-manager, Prometheus,',
      '    Grafana, Loki, Tempo, OpenTelemetry, Fluent Bit, Velero, Kopia,',
      '    docker-mailserver, Roundcube, Passport, SimpleWebAuthn, Zod, TipTap,',
      '    Socket.IO, Sharp, Puppeteer, Ansible and many more.',
    ]),
    ...section('SITE', [
      ...field('Last update', month),
      ...field(
        'Language',
        'English (en-IN); the help answers also in Hindi, Bengali, Marathi, Tamil and Telugu',
      ),
      ...field('Doctype', 'HTML5'),
      ...field(
        'Standards',
        'HTML5, CSS3, WCAG 2.1 AA, Schema.org JSON-LD, Open Graph, Sitemaps (with the image, ' +
          'video and news extensions), RSS 2.0, Atom and JSON Feed, robots.txt (RFC 9309) with ' +
          'Content Signals and the IETF AI-preferences draft (Content-Usage), llms.txt, ai.txt, ' +
          'security.txt (RFC 9116), API catalog (RFC 9727), OpenAPI 3.1, Model Context Protocol, ' +
          'TDMRep, Passkey Endpoints, Change Password URL, Global Privacy Control, Do Not Track, ' +
          'carbon.txt, ads.txt 1.1, Well-Known URIs (RFC 8615), IndexNow, OpenSearch ' +
          'description, WebAuthn (passkeys), Web Push, Web App Manifest; for email SPF, DKIM, ' +
          'DMARC, MTA-STS, TLS-RPT and BIMI',
      ),
      ...field(
        'Security',
        'CSP 3 with nonces, HSTS preload, post-quantum key exchange (X25519MLKEM768) at ' +
          "Cloudflare's edge and at our own front door, SPF, DKIM, DMARC (p=reject), MTA-STS, " +
          'TLS-RPT, BIMI, passkeys, two-factor sign-in, Cloudflare Turnstile, CSRF tokens, a ' +
          'web application firewall',
      ),
      ...field(
        'Public pages',
        '/jobs (every job, and listing pages by place, role, category, department, ' +
          'qualification and collection), /companies (every company, its jobs and reviews, and ' +
          'listing pages), /vendors (recruitment agencies), /community, /pricing, /help, ' +
          '/about, /contact, /hiring-enquiry, /reviews/write, /employers/feeds, /developers ' +
          '(webhooks, the integrations API, AI agents), /security, /sustainability, /legal, ' +
          '/site-map',
      ),
      ...field(
        'For machines',
        `${AGENT_SEARCH_PATH} (search for AI agents), ${MCP_PATH} (MCP server), ` +
          `${API_CATALOG_PATH}, /llms.txt, /llms-full.txt, /ai.txt, /robots.txt, ` +
          '/sitemap-index.xml (and /sitemap-index-{list}.xml, one list at a time), ' +
          'any page as Markdown (/about.md, or Accept: text/markdown)',
      ),
      ...field('Site', origin),
    ]),
    ...section('LANGUAGES & RUNTIME', [
      ...field('Languages', `${named('TypeScript', fe('typescript'))}, JavaScript`),
      ...field('Runtime', named('Node.js', node)),
    ]),
    ...section('FRONTEND', [
      ...field(
        'Framework',
        `${named('Next.js', fe('next'))} (App Router, standalone output, React Compiler)`,
      ),
      ...field(
        'UI',
        `${named('React', fe('react'))}, ${named('Tailwind CSS', fe('tailwindcss'))}, PostCSS, Lightning CSS`,
      ),
      ...field('Icons & charts', `Lucide, ${named('Recharts', fe('recharts'))}`),
      ...field('Motion', `${named('Framer Motion', fe('framer-motion'))}, GSAP, Lenis`),
      ...field('Editor', named('TipTap', fe('@tiptap/react'))),
      ...field('Maps', 'Leaflet, React Leaflet'),
      ...field('Images', 'react-image-crop, react-dropzone'),
      ...field(
        'Forms',
        `${named('React Hook Form', fe('react-hook-form'))}, ${named('Zod', fe('zod'))}`,
      ),
      ...field(
        'Server state',
        `${named('TanStack Query', fe('@tanstack/react-query'))}, TanStack Table`,
      ),
      ...field('HTTP & realtime', `Axios, ${named('Socket.IO client', fe('socket.io-client'))}`),
      ...field('Sign-in', 'SimpleWebAuthn (passkeys), Cloudflare Turnstile'),
      ...field(
        'Push & realtime',
        `${named('Firebase', fe('firebase'))} (Cloud Messaging, Realtime Database, Firestore, Auth)`,
      ),
      ...field('Toasts', 'Sonner'),
      ...field(
        'Analytics',
        'Google Analytics 4, Google Tag Manager, Meta Pixel (only with consent)',
      ),
      ...field('Errors', `${named('Sentry', fe('@sentry/nextjs'))}, OpenTelemetry`),
      ...field('Testing', `${named('Jest', fe('jest'))}, Testing Library`),
      ...field('Tooling', `${named('ESLint', fe('eslint'))}, Prettier`),
      ...field('Debugging', 'VS Code launch configurations'),
    ]),
    ...section('BACKEND', [
      ...field('Framework', named('Express', be('express'))),
      ...field(
        'Database',
        `${named('Prisma', be('@prisma/client'))}, ${named('PostgreSQL', s.postgres.version)}, ` +
          `${named('PgBouncer', s.pgbouncer.version)} (connection pooling)`,
      ),
      ...field(
        'Cache & queues',
        `${named('Redis', s.redis.version)}, ioredis, ${named('BullMQ', be('bullmq'))} (a queue ` +
          'for each kind of background work: email, SMS, WhatsApp, push, webhooks, job imports, ' +
          'matching, invoices and more)',
      ),
      ...field(
        'Search',
        `${named('OpenSearch', s.opensearch.version)} (${OPENSEARCH_NODES} nodes)`,
      ),
      ...field('Events', `${named('Apache Kafka', s.kafka.version)} (KRaft), KafkaJS`),
      ...field('Files', 'Cloudflare R2 (through the AWS SDK), Cloudinary, Multer'),
      ...field('Images', named('Sharp', be('sharp'))),
      ...field(
        'Documents',
        `${named('Puppeteer', be('puppeteer'))} (headless Chromium), PDFKit, pdf-lib, Handlebars, ` +
          'ExcelJS, mammoth, unpdf',
      ),
      ...field(
        'Google Cloud',
        'Document AI and Gemini on Vertex AI (reading resumes), Cloud Talent Solution (our ' +
          'jobs are sent to it), BigQuery (billing and audit events), Firebase (push)',
      ),
      ...field(
        'Sign-in',
        'Passport (Google, LinkedIn, email and password, JWT), SimpleWebAuthn, bcrypt, ' +
          'Speakeasy (two-factor codes)',
      ),
      ...field(
        'Messages',
        "Socket.IO, Nodemailer, ImapFlow (the help desk's mailbox), Twilio Verify (codes by " +
          'SMS and WhatsApp), WhatsApp Cloud API, web-push (VAPID)',
      ),
      ...field('Payments', 'Razorpay'),
      ...field('Validation', named('Zod', be('zod'))),
      ...field(
        'Security',
        'Helmet, HPP, express-rate-limit (in Redis), input sanitisers, CORS, a web ' +
          'application firewall',
      ),
      ...field(
        'Observability',
        `${named('Sentry', be('@sentry/node'))}, OpenTelemetry, Prometheus metrics, Winston, Morgan`,
      ),
      ...field('API docs', 'OpenAPI 3.1 (integrations and push APIs), Swagger UI'),
      ...field('Testing', `${named('Jest', be('jest'))}, Supertest, jest-mock-extended`),
    ]),
    ...section('SERVERS', [
      ...field('Hosting', 'A Hostinger VPS, behind Cloudflare'),
      ...field('Containers', 'Multi-stage Dockerfiles; docker-compose for local development'),
      ...field('Kubernetes', 'K3s, Argo CD (GitOps), Argo Rollouts (canary releases)'),
      ...field(
        'Front door',
        `${named('Envoy Gateway', s.envoyGateway.version)} (Gateway API, since 7 Dec 2026), with ` +
          'ModSecurity and the OWASP Core Rule Set checking each request',
      ),
      ...field('TLS', "cert-manager, Let's Encrypt (DNS-01), ECDSA keys"),
      ...field('Secrets', 'Sealed Secrets'),
      ...field('Scaling', 'Horizontal Pod Autoscaler'),
      ...field('Network', 'Kubernetes NetworkPolicies'),
    ]),
    ...section('EDGE', [
      ...field(
        'CDN, DNS & WAF',
        'Cloudflare (proxy, bot protection, managed rules, AI crawler controls)',
      ),
      ...field('Object storage', 'Cloudflare R2 (files and backups)'),
    ]),
    ...section('OBSERVABILITY', [
      ...field('Metrics', 'Prometheus, Alertmanager, node-exporter, blackbox-exporter'),
      ...field('Traces', 'OpenTelemetry Collector, Tempo'),
      ...field('Logs', 'Fluent Bit, Loki'),
      ...field('Dashboards', 'Grafana'),
      ...field('Errors', 'Sentry'),
      ...field('Health', 'Argo CD health checks, readiness and liveness probes'),
    ]),
    ...section('BACKUPS', [
      ...field('Cluster', 'Velero'),
      ...field('Files', 'Kopia'),
      ...field('Off-site', 'Cloudflare R2'),
      ...field('Schedule', 'Daily (kept 7 days) and weekly (kept 90 days)'),
    ]),
    ...section('EMAIL', [
      ...field(
        'Mail server',
        'docker-mailserver (Postfix, Dovecot, Amavis with SpamAssassin, OpenDKIM, OpenDMARC, ' +
          'Postgrey, Postscreen, Fail2ban)',
      ),
      ...field('Webmail', 'Roundcube'),
      ...field('Policy', 'SPF, DKIM, DMARC p=reject, MTA-STS (enforce), TLS-RPT, BIMI'),
    ]),
    ...section('CI/CD', [
      ...field('Workflows', 'GitHub Actions'),
      ...WORKFLOWS.flatMap((w) => field(w.label, workflowLine(w))),
      ...field('Images', 'GitHub Container Registry'),
      ...field('Commits', 'Conventional Commits, commitlint, Husky, lint-staged'),
      ...field('Server setup', 'Ansible (hardening, K3s, then the rest)'),
    ]),
  ]
    .join('\n')
    .replace(/\n+$/, '\n');
}
