import { getDomain } from 'tldts';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import {
  ExternalJobState,
  JobBoardStatus,
  JobSourceCategory,
  JobSourceKind,
  JobSourceLegalBasis,
  JobSourceMedium,
  JobSourceStatus,
} from '@prisma/client';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { encryptField, isEncryptionEnabled } from '../utils/encryption';
import { detectJobBoard } from './discovery/ats-fingerprints';
import { boardKeyProblem } from './discovery/board-key';
import { careersSiteSource } from './discovery/careers-site';
import { connectorFor } from './connectors/registry';
import { ensureOperations, createRun } from './scheduler/operations';
import { ExternalCloseReason, closeRecord } from './persist/lifecycle';
import { notifyAdmins } from './notify/admin';
import { addCompanyAlias } from './companies/resolve';

/**
 * "Connect your ATS" for registered employers (free-routes §5.3; tasks 3.3,
 * 3.9). The employer picks its ATS and gives its board name, feed URL or
 * key; that is consent (EMPLOYER_CONSENT). Jobs synced from it attach to the
 * employer's own company, read-only (edited at the source). A board on a
 * provider Hire Adda already reads joins that source at once; a feed or a
 * key-based provider becomes its own source, which a super-admin activates
 * after its dry run. A careers site (its sitemap) is a board of the
 * careers-site reader when there is one (D31): the board discovery may have
 * listed already, now consented. Disconnecting stops syncing and closes
 * those jobs.
 */

/** feed+oauth: a feed read with OAuth 2.0 client credentials (iCIMS, §5.2) */
type ConnectInput = 'board' | 'feed' | 'board+key' | 'feed+oauth';

interface ConnectOption {
  ats: string;
  label: string;
  kind: JobSourceKind;
  input: ConnectInput;
  hint: string;
  /** For a feed: the XML_FEED mapping preset */
  preset?: string;
  keyLabel?: string;
}

export const CONNECT_OPTIONS: ConnectOption[] = [
  {
    ats: 'LEVER',
    label: 'Lever',
    kind: JobSourceKind.LEVER,
    input: 'board',
    hint: 'Your Lever site name, as in jobs.lever.co/your-name',
  },
  {
    ats: 'ASHBY',
    label: 'Ashby',
    kind: JobSourceKind.ASHBY,
    input: 'board',
    hint: 'Your job board name, as in jobs.ashbyhq.com/your-name',
  },
  {
    ats: 'WORKABLE',
    label: 'Workable',
    kind: JobSourceKind.WORKABLE_FEED,
    input: 'board',
    hint: 'Your account name, as in apply.workable.com/your-name',
  },
  {
    ats: 'GREENHOUSE',
    label: 'Greenhouse',
    kind: JobSourceKind.GREENHOUSE,
    input: 'board',
    hint: 'Your board token, as in boards.greenhouse.io/your-token',
  },
  {
    ats: 'SMARTRECRUITERS',
    label: 'SmartRecruiters',
    kind: JobSourceKind.SMARTRECRUITERS,
    input: 'board',
    hint: 'Your company identifier, as in jobs.smartrecruiters.com/YourCompany',
  },
  {
    ats: 'PERSONIO',
    label: 'Personio',
    kind: JobSourceKind.PERSONIO,
    input: 'board',
    hint: 'Your Personio name, as in your-name.jobs.personio.de',
  },
  {
    ats: 'BREEZY',
    label: 'Breezy HR',
    kind: JobSourceKind.BREEZY,
    input: 'board',
    hint: 'Your Breezy name, as in your-name.breezy.hr',
  },
  {
    ats: 'BAMBOOHR',
    label: 'BambooHR',
    kind: JobSourceKind.BAMBOOHR,
    input: 'board',
    hint: 'Your BambooHR name, as in your-name.bamboohr.com',
  },
  {
    ats: 'TEAMTAILOR',
    label: 'Teamtailor',
    kind: JobSourceKind.TEAMTAILOR,
    input: 'board',
    hint: 'Your Teamtailor name, as in your-name.teamtailor.com',
  },
  {
    ats: 'WORKDAY',
    label: 'Workday',
    kind: JobSourceKind.WORKDAY_SITEMAP,
    input: 'board',
    hint: 'Your careers site address, e.g. https://acme.wd3.myworkdayjobs.com/External',
  },
  {
    ats: 'ORACLE',
    label: 'Oracle Recruiting Cloud',
    kind: JobSourceKind.ORACLE_RECRUITING,
    input: 'board',
    hint: 'Your Oracle careers site address',
  },
  {
    ats: 'RECRUITEE',
    label: 'Recruitee',
    kind: JobSourceKind.RECRUITEE,
    input: 'board+key',
    hint: 'Your Recruitee name, as in your-name.recruitee.com',
    keyLabel: 'Recruitee API token',
  },
  {
    ats: 'JAZZHR',
    label: 'JazzHR',
    kind: JobSourceKind.JAZZHR,
    input: 'board+key',
    hint: 'Your JazzHR name, as in your-name.applytojob.com',
    keyLabel: 'JazzHR API key',
  },
  {
    ats: 'ICIMS',
    label: 'iCIMS',
    kind: JobSourceKind.ICIMS_FEED,
    input: 'feed+oauth',
    hint: 'The Standard XML Feed for Job Boards address your iCIMS admin set up for Hire Adda',
  },
  {
    ats: 'SUCCESSFACTORS',
    label: 'SAP SuccessFactors',
    kind: JobSourceKind.XML_FEED,
    input: 'feed',
    preset: 'successfactors',
    hint: 'The careers-site XML feed URL your SuccessFactors admin created',
  },
  {
    ats: 'ZOHO',
    label: 'Zoho Recruit',
    kind: JobSourceKind.XML_FEED,
    input: 'feed',
    preset: 'zoho',
    hint: 'The job-board XML feed URL from Zoho Recruit ("Request New Job Board")',
  },
  {
    ats: 'XML',
    label: 'Another XML job feed',
    kind: JobSourceKind.XML_FEED,
    input: 'feed',
    preset: 'indeed',
    hint: 'Any Indeed-style XML feed of your open jobs',
  },
  {
    ats: 'JSONLD',
    label: 'My careers site (schema.org JobPosting)',
    kind: JobSourceKind.JSONLD,
    input: 'feed',
    hint: "Your careers site's sitemap, if its job pages carry JobPosting markup",
  },
];

export const connectSchema = z.object({
  ats: z.enum(CONNECT_OPTIONS.map((o) => o.ats) as [string, ...string[]]),
  value: z.string().trim().min(2).max(500),
  /** The employer's own API key (Recruitee, JazzHR); named apiKey so the audit trail redacts it */
  apiKey: z.string().trim().min(4).max(2000).optional(),
  /** OAuth 2.0 client credentials for a feed+oauth option (iCIMS); the secret is redacted in the audit trail */
  tokenUrl: z.string().trim().url().max(500).optional(),
  clientId: z.string().trim().min(2).max(500).optional(),
  clientSecret: z.string().trim().min(4).max(2000).optional(),
  /** The employer confirms it may let Hire Adda list these jobs */
  confirm: z.literal(true),
});

/**
 * The company the employer works in (theirs, or their team's; a team member
 * needs integrations.manage, checked by the route).
 */
async function ownedCompany(userId: string) {
  const { findAccessibleCompany } = await import('../services/employer-context.service');
  const company = await findAccessibleCompany(userId, {
    id: true,
    companyName: true,
    slug: true,
    primaryDomain: true,
  });
  if (!company) {
    throw new AppError(
      'Only an employer with a registered company can connect an ATS',
      403,
      'ATS_CONNECT_OWNER_ONLY'
    );
  }
  return company;
}

/** A board key from what the employer typed (a URL or a bare name). */
function boardKeyFrom(option: ConnectOption, value: string): string {
  const raw = value.trim();
  if (option.kind === JobSourceKind.WORKDAY_SITEMAP) {
    const m = raw.match(
      /^https?:\/\/([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([^/?#]+)/i
    );
    if (!m) {
      throw new AppError(
        'Give your Workday careers site address, like https://acme.wd3.myworkdayjobs.com/External',
        400,
        'ATS_CONNECT_VALUE'
      );
    }
    return `${m[1].toLowerCase()}|${m[2].toLowerCase()}|${m[3]}`;
  }
  if (option.kind === JobSourceKind.ORACLE_RECRUITING) {
    try {
      const url = new URL(raw);
      const site =
        url.pathname.match(/\/sites\/([^/?#]+)/)?.[1] ?? url.searchParams.get('siteNumber') ?? 'CX';
      return `${url.hostname.toLowerCase()}|${site}`;
    } catch {
      throw new AppError('Give your Oracle careers site address', 400, 'ATS_CONNECT_VALUE');
    }
  }
  // A pasted URL: the name is the first path segment, or the subdomain.
  if (/^https?:\/\//i.test(raw)) {
    const url = new URL(raw);
    const segment = url.pathname.split('/').filter(Boolean)[0];
    const sub = url.hostname.split('.')[0];
    const pathHosts = [
      'jobs.lever.co',
      'jobs.ashbyhq.com',
      'apply.workable.com',
      'boards.greenhouse.io',
      'job-boards.greenhouse.io',
      'jobs.smartrecruiters.com',
    ];
    return (pathHosts.includes(url.hostname.toLowerCase()) ? segment : sub) ?? raw;
  }
  if (!/^[A-Za-z0-9._-]{2,100}$/.test(raw)) {
    throw new AppError(
      'Give the name only (letters, digits, dots and hyphens)',
      400,
      'ATS_CONNECT_VALUE'
    );
  }
  return raw;
}

/** A careers site from its sitemap's address: the site's domain, and the sitemap. */
function careersSiteFrom(value: string): { domain: string; sitemapUrl: string } {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new AppError(
      "Give the full address of your careers site's sitemap, starting https://",
      400,
      'ATS_CONNECT_VALUE'
    );
  }
  if (url.protocol !== 'https:') {
    throw new AppError('The sitemap must be served over HTTPS', 400, 'ATS_CONNECT_VALUE');
  }
  if (detectJobBoard(url.toString())) {
    throw new AppError('That address is on a job board, not your own site', 400, 'JOB_BOARD_HOST');
  }
  const domain = getDomain(url.hostname)?.toLowerCase();
  if (!domain) throw new AppError('That address has no domain', 400, 'ATS_CONNECT_VALUE');
  return { domain, sitemapUrl: url.toString() };
}

export function connectOptions() {
  return CONNECT_OPTIONS.map(({ ats, label, input, hint, keyLabel }) => ({
    ats,
    label,
    input,
    hint,
    keyLabel: keyLabel ?? null,
  }));
}

/** The employer's connections: boards it connected and feeds it connected. */
export async function listConnections(userId: string) {
  const company = await ownedCompany(userId);
  const [boards, sources] = await Promise.all([
    prisma.jobSourceBoard.findMany({
      where: { companyId: company.id, connectedBy: { not: null } },
      select: {
        id: true,
        boardKey: true,
        status: true,
        consentAt: true,
        lastSuccessAt: true,
        lastError: true,
        source: { select: { kind: true, displayName: true } },
        _count: { select: { links: { where: { state: ExternalJobState.ACTIVE } } } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.jobSource.findMany({
      where: {
        config: { path: ['connectedCompanyId'], equals: company.id },
        status: { not: JobSourceStatus.REMOVED },
      },
      select: {
        id: true,
        kind: true,
        displayName: true,
        status: true,
        lastSuccessAt: true,
        lastError: true,
        config: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  const liveBySource = new Map(
    (
      await prisma.externalJobLink.groupBy({
        by: ['sourceId'],
        where: { sourceId: { in: sources.map((s) => s.id) }, state: ExternalJobState.ACTIVE },
        _count: { _all: true },
      })
    ).map((g) => [g.sourceId, g._count._all])
  );
  return [
    ...boards.map((b) => ({
      id: b.id,
      type: 'board' as const,
      ats: CONNECT_OPTIONS.find((o) => o.kind === b.source.kind)?.label ?? b.source.displayName,
      value: b.boardKey,
      status:
        b.status === JobBoardStatus.ACTIVE
          ? 'syncing'
          : b.status === JobBoardStatus.PAUSED
            ? 'disconnected'
            : b.status.toLowerCase(),
      connectedAt: b.consentAt,
      lastSyncAt: b.lastSuccessAt,
      lastError: b.lastError,
      liveJobs: b._count.links,
    })),
    ...sources.map((s) => ({
      id: s.id,
      type: 'feed' as const,
      ats:
        CONNECT_OPTIONS.find((o) => o.ats === (s.config as { connectAts?: string }).connectAts)
          ?.label ?? s.displayName,
      value: String(
        (s.config as { url?: string }).url ??
          (s.config as { sitemapUrls?: string[] }).sitemapUrls?.[0] ??
          ''
      ),
      status:
        s.status === JobSourceStatus.ACTIVE
          ? 'syncing'
          : s.status === JobSourceStatus.PAUSED
            ? 'disconnected'
            : 'awaiting review',
      connectedAt: s.createdAt,
      lastSyncAt: s.lastSuccessAt,
      lastError: s.lastError,
      liveJobs: liveBySource.get(s.id) ?? 0,
    })),
  ];
}

export async function connect(userId: string, input: z.infer<typeof connectSchema>) {
  const company = await ownedCompany(userId);
  const option = CONNECT_OPTIONS.find((o) => o.ats === input.ats)!;
  if (option.input === 'board+key' && !input.apiKey) {
    throw new AppError(`Give your ${option.keyLabel}`, 400, 'ATS_CONNECT_KEY');
  }
  if (option.input === 'feed+oauth') {
    if (!input.tokenUrl || !input.clientId || !input.clientSecret) {
      throw new AppError(
        'Give the OAuth token address, client id and client secret',
        400,
        'ATS_CONNECT_KEY'
      );
    }
    if (new URL(input.tokenUrl).protocol !== 'https:') {
      throw new AppError('The token address must be HTTPS', 400, 'ATS_CONNECT_VALUE');
    }
  }
  if (
    (option.input === 'board+key' || option.input === 'feed+oauth' || input.apiKey) &&
    !isEncryptionEnabled()
  ) {
    throw new AppError(
      "Keys can't be stored right now; try again later",
      503,
      'ENCRYPTION_UNAVAILABLE'
    );
  }
  const now = new Date();
  let result: { id: string; type: 'board' | 'feed' };
  // An employer's own careers site is a board of the careers-site reader, when there is one (D31).
  const careersSites = option.kind === JobSourceKind.JSONLD ? await careersSiteSource() : null;

  if ((option.input === 'feed' || option.input === 'feed+oauth') && !careersSites) {
    let url: URL;
    try {
      url = new URL(input.value);
    } catch {
      throw new AppError(
        'Give the full address of the feed, starting https://',
        400,
        'ATS_CONNECT_VALUE'
      );
    }
    if (url.protocol !== 'https:') {
      throw new AppError('The feed must be served over HTTPS', 400, 'ATS_CONNECT_VALUE');
    }
    if (detectJobBoard(url.toString())) {
      throw new AppError(
        'That address is on a job board, not your own system',
        400,
        'JOB_BOARD_HOST'
      );
    }
    const route = await prisma.jobRoute.findUnique({ where: { key: 'R3' } });
    if (!route) throw new AppError('Feeds are not set up yet', 503);
    const key = `connect-${(company.slug ?? company.id).slice(0, 30)}-${option.ats.toLowerCase()}-${now.getTime().toString(36)}`;
    const config =
      option.kind === JobSourceKind.JSONLD
        ? {
            mode: 'sitemap',
            sitemapUrls: [url.toString()],
            // The employer's own site, which it authorised (consent stands in for the terms review).
            allowedDomains: [url.hostname.toLowerCase()],
            termsReviewedAt: now.toISOString(),
            connectedCompanyId: company.id,
            connectAts: option.ats,
          }
        : option.input === 'feed+oauth'
          ? {
              url: url.toString(),
              auth: { type: 'oauth2', tokenUrl: input.tokenUrl },
              connectedCompanyId: company.id,
              connectAts: option.ats,
            }
          : {
              url: url.toString(),
              preset: option.preset,
              complete: true,
              connectedCompanyId: company.id,
              connectAts: option.ats,
            };
    const connector = connectorFor(option.kind);
    const parsed = connector.configSchema.safeParse(config);
    if (!parsed.success) {
      throw new AppError(
        `That feed can't be read: ${parsed.error.issues[0]?.message ?? 'invalid'}`,
        400,
        'ATS_CONNECT_VALUE'
      );
    }
    const source = await prisma.jobSource.create({
      data: {
        routeId: route.id,
        key,
        displayName: `${company.companyName} (${option.label})`,
        kind: option.kind,
        medium:
          option.kind === JobSourceKind.JSONLD
            ? JobSourceMedium.SITEMAP_JSONLD
            : JobSourceMedium.XML_FEED,
        category: JobSourceCategory.EMPLOYER_FEED,
        legalBasis: JobSourceLegalBasis.EMPLOYER_CONSENT,
        licenceRef: `employer-connect:${userId}:${now.toISOString()}`,
        licenceNotes: `Connected by the employer from its account (Connect your ATS) on ${now.toISOString().slice(0, 10)}.`,
        config: parsed.data as Prisma.InputJsonValue,
        // The OAuth client credentials, encrypted; the connector decrypts them per run.
        ...(option.input === 'feed+oauth'
          ? {
              credentialsEnc: encryptField(
                JSON.stringify({ clientId: input.clientId, clientSecret: input.clientSecret })
              ),
              credentialsUpdatedAt: now,
            }
          : {}),
        status: JobSourceStatus.TESTING,
        createdBy: userId,
      },
    });
    await ensureOperations(source);
    // A dry run straight away, so the super-admin sees what it holds.
    await createRun({
      sourceId: source.id,
      operation: 'FETCH_NEW',
      trigger: 'MANUAL',
      dryRun: true,
      triggeredBy: userId,
    }).catch(() => null);
    result = { id: source.id, type: 'feed' };
    await notifyAdmins({
      kind: 'COMPANY_MATCH',
      title: `${company.companyName} connected its ${option.label} feed`,
      message: 'A dry run is queued. Activate the source once its preview looks right.',
      link: `/super-admin/external-jobs/sources/${source.id}`,
    });
  } else {
    const site = careersSites ? careersSiteFrom(input.value) : null;
    const boardKey = site ? site.domain : boardKeyFrom(option, input.value);
    // A pasted address with leftovers in it (discovery/board-key) reads broken links.
    const problem = site ? null : boardKeyProblem(boardKey);
    if (problem) {
      throw new AppError(
        `That address doesn't name a board we can read: ${problem}. Copy it from your careers site's address bar.`,
        400,
        'ATS_CONNECT_VALUE'
      );
    }
    const source =
      careersSites ??
      (await prisma.jobSource.findFirst({
        where: {
          kind: option.kind,
          status: { notIn: [JobSourceStatus.REMOVED, JobSourceStatus.PURGING] },
        },
        orderBy: { createdAt: 'asc' },
      }));
    if (!source) {
      throw new AppError(
        `Hire Adda doesn't read ${option.label} yet`,
        409,
        'ATS_CONNECT_UNAVAILABLE'
      );
    }
    // A careers site reads the sitemap the employer gave: every page in it, unless
    // discovery already found the pattern its job pages follow.
    let siteConfig: Prisma.InputJsonValue | null = null;
    if (site) {
      const found = await prisma.jobSourceBoard.findUnique({
        where: { sourceId_boardKey: { sourceId: source.id, boardKey } },
        select: { config: true },
      });
      const current = (found?.config ?? {}) as Record<string, unknown>;
      siteConfig = {
        ...current,
        sitemapUrls: [site.sitemapUrl],
        urlPattern: typeof current.urlPattern === 'string' ? current.urlPattern : '.',
      } as Prisma.InputJsonValue;
    }
    const board = await prisma.jobSourceBoard.upsert({
      where: { sourceId_boardKey: { sourceId: source.id, boardKey } },
      create: {
        sourceId: source.id,
        boardKey,
        companyId: company.id,
        displayName: company.companyName,
        status: JobBoardStatus.ACTIVE,
        legalBasis: JobSourceLegalBasis.EMPLOYER_CONSENT,
        discoveredVia: 'employer',
        consentAt: now,
        consentBy: userId,
        connectedBy: userId,
        primaryDomain: site ? site.domain : company.primaryDomain,
        nextRunAt: now,
        ...(siteConfig ? { config: siteConfig } : {}),
        ...(input.apiKey
          ? {
              credentialsEnc: encryptField(
                JSON.stringify(
                  option.kind === JobSourceKind.JAZZHR
                    ? { apiKey: input.apiKey }
                    : { token: input.apiKey }
                )
              ),
            }
          : {}),
      },
      update: {
        companyId: company.id,
        status: JobBoardStatus.ACTIVE,
        legalBasis: JobSourceLegalBasis.EMPLOYER_CONSENT,
        consentAt: now,
        consentBy: userId,
        connectedBy: userId,
        optedOutAt: null,
        rejectedAt: null,
        rejectedBy: null,
        nextRunAt: now,
        ...(siteConfig ? { config: siteConfig } : {}),
        ...(input.apiKey
          ? {
              credentialsEnc: encryptField(
                JSON.stringify(
                  option.kind === JobSourceKind.JAZZHR
                    ? { apiKey: input.apiKey }
                    : { token: input.apiKey }
                )
              ),
            }
          : {}),
      },
      select: { id: true },
    });
    // The company's own board from now on, and its domain no longer blocked.
    await addCompanyAlias(company.id, 'SOURCE_REF', `${source.key}:${boardKey}`, userId);
    if (company.primaryDomain) {
      await prisma.ingestBlocklist.deleteMany({
        where: { type: 'EMPLOYER_OPT_OUT', value: company.primaryDomain },
      });
    }
    if (source.status === JobSourceStatus.ACTIVE) {
      await createRun({
        sourceId: source.id,
        boardId: board.id,
        operation: 'FETCH_NEW',
        trigger: 'MANUAL',
        triggeredBy: userId,
      }).catch(() => null);
    }
    result = { id: board.id, type: 'board' };
  }
  logger.info(`ATS connected by ${userId} for company ${company.id}: ${option.ats}`);
  return result;
}

/** Stop syncing a connection and close the jobs it brought. */
export async function disconnect(userId: string, id: string) {
  const company = await ownedCompany(userId);
  const board = await prisma.jobSourceBoard.findFirst({
    where: { id, companyId: company.id, connectedBy: { not: null } },
  });
  let closed = 0;
  if (board) {
    await prisma.jobSourceBoard.update({
      where: { id: board.id },
      data: {
        status: JobBoardStatus.PAUSED,
        legalBasis: null,
        consentAt: null,
        credentialsEnc: null,
        nextRunAt: null,
      },
    });
    const live = await prisma.externalJobLink.findMany({
      where: {
        boardId: board.id,
        state: { in: [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP] },
      },
    });
    for (const link of live) {
      if (
        await closeRecord({
          link,
          reason: ExternalCloseReason.SOURCE_REMOVED,
          state: ExternalJobState.SUPPRESSED,
          actorId: userId,
          note: 'The employer disconnected its ATS',
          feed: false,
        })
      ) {
        closed++;
      }
    }
    return { disconnected: true, closed };
  }
  const source = await prisma.jobSource.findFirst({
    where: { id, config: { path: ['connectedCompanyId'], equals: company.id } },
  });
  if (!source) throw new AppError('Connection not found', 404);
  await prisma.jobSource.update({
    where: { id: source.id },
    data: {
      status: JobSourceStatus.PAUSED,
      pausedAt: new Date(),
      pausedBy: userId,
      pauseReason: 'Disconnected by the employer',
      credentialsEnc: null,
    },
  });
  const live = await prisma.externalJobLink.findMany({
    where: {
      sourceId: source.id,
      state: { in: [ExternalJobState.ACTIVE, ExternalJobState.HIDDEN_TEMP] },
    },
  });
  for (const link of live) {
    if (
      await closeRecord({
        link,
        reason: ExternalCloseReason.SOURCE_REMOVED,
        state: ExternalJobState.SUPPRESSED,
        actorId: userId,
        note: 'The employer disconnected its feed',
        feed: false,
      })
    ) {
      closed++;
    }
  }
  return { disconnected: true, closed };
}
