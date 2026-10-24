import { getDomain } from 'tldts';
import { IngestBlocklistType } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { normaliseForMatch } from './text';
import { normaliseCompanyName } from './dedupe-keys';

/**
 * Global and per-source blocklists (master §9.5, rule L2)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Company names and domains, apply hosts (the job-board deny-list is seeded
 * by the migration), keywords, external ids, boards, and employers who opted
 * out (EMPLOYER_OPT_OUT across every source: by domain, or by name for a
 * company that has none). A host entry matches its registrable domain and
 * every subdomain; "indeed.*" matches any TLD.
 */

export interface BlocklistHit {
  type: IngestBlocklistType;
  value: string;
  reason: string;
}

export class Blocklist {
  private byType = new Map<IngestBlocklistType, Array<{ value: string; reason: string }>>();
  /** Opted-out employers by normalised company name, built on first use */
  private optOutNames: Map<string, { value: string; reason: string }> | null = null;

  constructor(entries: Array<{ type: IngestBlocklistType; value: string; reason: string }>) {
    for (const e of entries) {
      const list = this.byType.get(e.type) ?? [];
      list.push({ value: e.value.trim().toLowerCase(), reason: e.reason });
      this.byType.set(e.type, list);
    }
  }

  private hostHit(
    type: IngestBlocklistType,
    hostOrUrl: string | null | undefined
  ): BlocklistHit | null {
    if (!hostOrUrl) return null;
    let host = hostOrUrl.trim().toLowerCase();
    try {
      if (/^[a-z]+:\/\//.test(host)) host = new URL(host).hostname;
    } catch {
      return null;
    }
    host = host.replace(/^www\./, '');
    const domain = getDomain(host) ?? host;
    const label = domain.split('.')[0];
    for (const entry of this.byType.get(type) ?? []) {
      if (entry.value.endsWith('.*')) {
        if (label === entry.value.slice(0, -2)) return { type, ...entry };
      } else if (
        host === entry.value ||
        host.endsWith(`.${entry.value}`) ||
        domain === entry.value
      ) {
        return { type, ...entry };
      }
    }
    return null;
  }

  applyHost(url: string | null | undefined): BlocklistHit | null {
    return this.hostHit(IngestBlocklistType.APPLY_HOST, url);
  }

  companyDomain(domainOrUrl: string | null | undefined): BlocklistHit | null {
    return (
      this.hostHit(IngestBlocklistType.COMPANY_DOMAIN, domainOrUrl) ??
      this.hostHit(IngestBlocklistType.EMPLOYER_OPT_OUT, domainOrUrl)
    );
  }

  companyName(name: string | null | undefined): BlocklistHit | null {
    const key = normaliseForMatch(name);
    if (!key) return null;
    for (const entry of this.byType.get(IngestBlocklistType.COMPANY_NAME) ?? []) {
      if (normaliseForMatch(entry.value) === key) {
        return { type: IngestBlocklistType.COMPANY_NAME, ...entry };
      }
    }
    // An opted-out employer without a domain, by name ("Acme Pvt Ltd" is "Acme").
    this.optOutNames ??= new Map(
      (this.byType.get(IngestBlocklistType.EMPLOYER_OPT_OUT) ?? []).map((e) => [
        normaliseCompanyName(e.value),
        e,
      ])
    );
    const entry = this.optOutNames.get(normaliseCompanyName(name ?? ''));
    return entry ? { type: IngestBlocklistType.EMPLOYER_OPT_OUT, ...entry } : null;
  }

  keyword(...texts: Array<string | null | undefined>): BlocklistHit | null {
    const entries = this.byType.get(IngestBlocklistType.KEYWORD) ?? [];
    if (entries.length === 0) return null;
    const haystack = texts.filter(Boolean).join(' \n ').toLowerCase();
    for (const entry of entries) {
      const re = new RegExp(`\\b${entry.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
      if (re.test(haystack)) return { type: IngestBlocklistType.KEYWORD, ...entry };
    }
    return null;
  }

  externalId(id: string): BlocklistHit | null {
    const entry = (this.byType.get(IngestBlocklistType.EXTERNAL_ID) ?? []).find(
      (e) => e.value === id.toLowerCase()
    );
    return entry ? { type: IngestBlocklistType.EXTERNAL_ID, ...entry } : null;
  }

  board(boardKey: string | null | undefined): BlocklistHit | null {
    if (!boardKey) return null;
    const entry = (this.byType.get(IngestBlocklistType.BOARD) ?? []).find(
      (e) => e.value === boardKey.toLowerCase()
    );
    return entry ? { type: IngestBlocklistType.BOARD, ...entry } : null;
  }
}

/** The entries in force for a source: global ones and its own. */
export async function loadBlocklist(sourceId: string | null): Promise<Blocklist> {
  const now = new Date();
  const entries = await prisma.ingestBlocklist.findMany({
    where: {
      scope: { in: sourceId ? ['*', sourceId] : ['*'] },
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    select: { type: true, value: true, reason: true },
  });
  return new Blocklist(entries);
}
