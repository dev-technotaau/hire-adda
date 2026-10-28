import {
  JobSourceCategory,
  JobSourceKind,
  JobSourceLegalBasis,
  type JobSource,
  type JobSourceBoard,
} from '@prisma/client';
import { ashbyConnector } from './ashby';
import {
  bamboohrConnector,
  breezyConnector,
  greenhouseConnector,
  personioConnector,
  teamtailorConnector,
} from './ats-public';
import { fileImportConnector } from './file-import';
import { editorialConnector, pushApiConnector } from './inbound';
import { jsonApiConnector } from './json-api';
import { jsonLdConnector } from './jsonld';
import { leverConnector } from './lever';
import {
  adzunaConnector,
  ashbyPartnerConnector,
  icimsConnector,
  jazzhrConnector,
  joobleConnector,
  oracleConnector,
  recruiteeConnector,
  smartRecruitersConnector,
  workdayConnector,
} from './partners';
import { rssAtomConnector } from './rss-atom';
import type { SourceConnector } from './types';
import { workableConnector } from './workable';
import { xmlFeedConnector } from './xml-feed';

/**
 * Every connector, by kind, and the legal gate each must pass before a run
 * (rule L3: the licence record decides, nothing is hard-coded per vendor
 * beyond the gate itself).
 */

const CONNECTORS: Record<JobSourceKind, SourceConnector> = {
  [JobSourceKind.WORKABLE_FEED]: workableConnector,
  [JobSourceKind.LEVER]: leverConnector,
  [JobSourceKind.ASHBY]: ashbyConnector,
  [JobSourceKind.ASHBY_PARTNER_FEED]: ashbyPartnerConnector,
  [JobSourceKind.SMARTRECRUITERS]: smartRecruitersConnector,
  [JobSourceKind.GREENHOUSE]: greenhouseConnector,
  [JobSourceKind.WORKDAY_SITEMAP]: workdayConnector,
  [JobSourceKind.ICIMS_FEED]: icimsConnector,
  [JobSourceKind.PERSONIO]: personioConnector,
  [JobSourceKind.BREEZY]: breezyConnector,
  [JobSourceKind.BAMBOOHR]: bamboohrConnector,
  [JobSourceKind.TEAMTAILOR]: teamtailorConnector,
  [JobSourceKind.RECRUITEE]: recruiteeConnector,
  [JobSourceKind.JAZZHR]: jazzhrConnector,
  [JobSourceKind.ORACLE_RECRUITING]: oracleConnector,
  [JobSourceKind.XML_FEED]: xmlFeedConnector,
  [JobSourceKind.JSONLD]: jsonLdConnector,
  [JobSourceKind.JSON_API]: jsonApiConnector,
  [JobSourceKind.RSS_ATOM]: rssAtomConnector,
  [JobSourceKind.FILE_IMPORT]: fileImportConnector,
  [JobSourceKind.PUSH_API]: pushApiConnector,
  [JobSourceKind.ADZUNA]: adzunaConnector,
  [JobSourceKind.JOOBLE]: joobleConnector,
  [JobSourceKind.EDITORIAL]: editorialConnector,
};

export function connectorFor(kind: JobSourceKind): SourceConnector {
  return CONNECTORS[kind];
}

export function allConnectors(): SourceConnector[] {
  return Object.values(CONNECTORS);
}

/**
 * Whether a source reads boards: a multi-board kind, or a reader its config
 * splits into boards (the careers-site reader in "sites" mode, D31).
 */
export function usesBoards(source: Pick<JobSource, 'kind' | 'config'>): boolean {
  return connectorFor(source.kind).capabilities((source.config ?? {}) as Record<string, unknown>)
    .multiBoard;
}

/**
 * Kinds that need the employer's consent on each board before any run, unless
 * their source lists boards by default under the public careers API terms
 * (D30: the notice, opt-out and consent, as for R1). The careers-site reader
 * (JSON-LD in sites mode, D31) follows the same rule.
 */
const CONSENT_ONLY = new Set<JobSourceKind>([
  JobSourceKind.WORKDAY_SITEMAP,
  JobSourceKind.ORACLE_RECRUITING,
  JobSourceKind.RECRUITEE,
  JobSourceKind.JAZZHR,
]);

type SourceGateInput = Pick<
  JobSource,
  'kind' | 'category' | 'legalBasis' | 'licenceRef' | 'licenceEndsAt' | 'config'
>;

/**
 * Why a run of this source (and board) may not fetch, or null. Checked before
 * every run except connection tests.
 */
export function legalGate(
  source: SourceGateInput,
  board?: Pick<JobSourceBoard, 'legalBasis' | 'consentAt' | 'status'> | null
): string | null {
  const config = (source.config ?? {}) as Record<string, unknown>;
  if (source.licenceEndsAt && source.licenceEndsAt.getTime() < Date.now()) {
    return 'The licence has ended';
  }
  // Licensed routes need the signed terms on record (L3).
  if (
    (source.legalBasis === JobSourceLegalBasis.PUBLISHER_AGREEMENT ||
      source.legalBasis === JobSourceLegalBasis.PARTNER_PROGRAMME) &&
    !source.licenceRef
  ) {
    return 'Record the signed agreement (licence reference) before the first run';
  }
  if (source.category === JobSourceCategory.AGGREGATOR && !source.licenceRef) {
    return 'An aggregator feed runs only under a signed publisher agreement (§7.1)';
  }
  if (source.kind === JobSourceKind.GREENHOUSE) {
    const cleared =
      source.legalBasis === JobSourceLegalBasis.PARTNER_PROGRAMME || Boolean(config.clearanceRef);
    if (!cleared) {
      return 'Greenhouse is asked first: record its answer (clearance reference) or its partner approval (§4.5)';
    }
  }
  if (source.kind === JobSourceKind.SMARTRECRUITERS) {
    const consented = board?.legalBasis === JobSourceLegalBasis.EMPLOYER_CONSENT && board.consentAt;
    if (source.legalBasis !== JobSourceLegalBasis.PARTNER_PROGRAMME && !consented) {
      return "SmartRecruiters runs only under its partner programme or an employer's consent (§4.4)";
    }
  }
  const careersSites = source.kind === JobSourceKind.JSONLD && config.mode === 'sites';
  if (CONSENT_ONLY.has(source.kind) || careersSites) {
    if (!board) return null;
    const consented = board.legalBasis === JobSourceLegalBasis.EMPLOYER_CONSENT && board.consentAt;
    const listedByDefault =
      (board.legalBasis ?? source.legalBasis) === JobSourceLegalBasis.PUBLIC_CAREERS_API;
    if (!consented && !listedByDefault) {
      return "This source runs only for an employer who consented: record the board's consent, or set the source's legal basis to Public careers API to list its boards by default";
    }
    if (source.kind === JobSourceKind.WORKDAY_SITEMAP && !config.counselClearanceRef) {
      return "Workday needs counsel's clearance of its site terms on record (D7)";
    }
  }
  return null;
}
