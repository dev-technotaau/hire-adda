import fs from 'fs';
import path from 'path';
import { JobSourceStatus, type JobSourceKind } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { withLock } from '../../utils/distributed-lock';
import { loadBlocklist } from '../pipeline/blocklist';
import { detectJobBoard, type AtsKind } from './ats-fingerprints';
import { ATS_SOURCE_KIND, upsertDiscoveredBoard } from './discover';
import { normaliseSeedWebsite } from './seed-website';

/**
 * The census's boards, imported once
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The boards the external jobs census found on 21–22 Oct 2026 on ATSs the
 * engine reads, packaged in data/census-boards.json: every board an
 * employer's own careers page links to, every Workable employer in its feed,
 * and the name guesses that held India jobs (the other guesses are mostly
 * other companies of the same name; a guess whose company name differs from
 * the seed's comes without a website, so no notice goes to the wrong
 * address). The ingest worker files them as candidate boards (discovered via
 * 'census', with the census's counts) when it first starts, once per
 * database, so the review queue starts with them instead of waiting for
 * discovery to find them again.
 *
 * A board already on record is left as it is (a rejected or opted-out one is
 * never brought back), and an employer who opted out is skipped.
 * `npm run ingest:import-census -- --force` goes through them again.
 */

const FILE = path.join(__dirname, '../../data/census-boards.json');
const MARKER = 'ingest.censusBoards';

interface CensusBoard {
  ats: string;
  board: string;
  name: string;
  /** fingerprint | workable-feed | name */
  via: string;
  website?: string;
  jobs?: number;
  india?: number;
  freshIndia?: number;
}

interface CensusBoardsFile {
  version: string;
  boards: CensusBoard[];
}

export interface CensusBoardsResult {
  version: string;
  added: number;
  /** On record already, an opted-out employer, or no source reads its ATS */
  skipped: number;
}

async function importedVersion(): Promise<string | null> {
  const marker = await prisma.systemConfig.findUnique({ where: { key: MARKER } });
  return (marker?.value as { version?: string } | null)?.version ?? null;
}

/**
 * File the census's boards as candidates unless this version is in already
 * (`force` goes through them again). Null when there was nothing to do.
 */
export async function importCensusBoards(
  opts: { force?: boolean } = {}
): Promise<CensusBoardsResult | null> {
  const file = JSON.parse(fs.readFileSync(FILE, 'utf8')) as CensusBoardsFile;
  if (!opts.force && (await importedVersion()) === file.version) return null;
  // One importer at a time; another worker finds the marker next start.
  return withLock(`${MARKER}:import`, 10 * 60, async () => {
    if (!opts.force && (await importedVersion()) === file.version) return null;
    const sources = await prisma.jobSource.findMany({
      where: {
        kind: { in: Object.values(ATS_SOURCE_KIND) as JobSourceKind[] },
        status: { notIn: [JobSourceStatus.REMOVED, JobSourceStatus.PURGING] },
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true, kind: true },
    });
    // The source that reads each ATS: the seeded one, the oldest of its kind.
    const sourceByKind = new Map<JobSourceKind, string>();
    for (const s of sources) if (!sourceByKind.has(s.kind)) sourceByKind.set(s.kind, s.id);
    const known = new Set(
      (
        await prisma.jobSourceBoard.findMany({
          where: { sourceId: { in: [...sourceByKind.values()] } },
          select: { sourceId: true, boardKey: true },
        })
      ).map((b) => `${b.sourceId}:${b.boardKey}`)
    );
    const blocklist = await loadBlocklist(null);
    let added = 0;
    let skipped = 0;
    for (const board of file.boards) {
      const kind = ATS_SOURCE_KIND[board.ats as AtsKind];
      const sourceId = kind ? sourceByKind.get(kind) : undefined;
      const { website, domain } = normaliseSeedWebsite(board.website);
      if (
        !sourceId ||
        known.has(`${sourceId}:${board.board}`) ||
        (domain && blocklist.companyDomain(domain)) ||
        (website && detectJobBoard(website))
      ) {
        skipped++;
        continue;
      }
      const outcome = await upsertDiscoveredBoard(sourceId, {
        boardKey: board.board,
        displayName: board.name,
        careersUrl: website,
        primaryDomain: domain,
        discoveredVia: 'census',
        jobCount: board.jobs,
        indiaJobs: board.india,
        freshIndiaJobs: board.freshIndia,
      });
      if (outcome === 'created') added++;
      else skipped++;
    }
    const result: CensusBoardsResult = { version: file.version, added, skipped };
    const value = { ...result, importedAt: new Date().toISOString() };
    await prisma.systemConfig.upsert({
      where: { key: MARKER },
      create: { key: MARKER, value, updatedBy: 'system' },
      update: { value, updatedBy: 'system' },
    });
    return result;
  });
}
