import fs from 'fs';
import path from 'path';
import { prisma } from '../../config/prisma';
import { detectJobBoard } from './ats-fingerprints';
import { normaliseSeedWebsite } from './seed-website';

/**
 * The census employer list, imported once
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The employers the external jobs census gathered on 21–22 Oct 2026
 * (Wikipedia's lists of Indian companies and NSE listings; scripts/census),
 * packaged in data/census-seeds.json. The ingest worker imports them as
 * discovery seeds with origin 'census' when it first starts
 * (ensureEngineSeeds), once per database. Discovery then fingerprints their
 * careers pages and probes their names like any other seed, and every board
 * it finds waits in the candidate-board review. Super-admins add more from the
 * console (origin 'admin'), and discovery's own sources (the Workable feed,
 * name probes) keep finding boards.
 *
 * Nothing on record is touched: a domain already known keeps its seed (this
 * employer stays as a name to probe), a name-only seed whose name is known is
 * skipped, and a job board's website is refused, as in the console.
 * `npm run ingest:import-census -- --force` goes through the list again.
 */

const FILE = path.join(__dirname, '../../data/census-seeds.json');
const MARKER = 'ingest.censusSeeds';

export interface CensusSeed {
  name: string;
  website?: string;
  scope?: string;
}

interface CensusFile {
  version: string;
  seeds: CensusSeed[];
}

export interface CensusSeedRow {
  name: string;
  website: string | null;
  domain: string | null;
  scope: 'INDIA' | 'GLOBAL';
}

export interface CensusImportResult {
  version: string;
  added: number;
  /** Already on record (by domain or name), or not a usable name */
  skipped: number;
  /** Websites that are job boards */
  refused: number;
}

/** Which census seeds to create, given the seeds on record. No database. */
export function planCensusSeeds(
  seeds: CensusSeed[],
  existing: Array<{ name: string; domain: string | null }>
): { rows: CensusSeedRow[]; skipped: number; refused: number } {
  const domains = new Set(existing.map((s) => s.domain).filter((d): d is string => Boolean(d)));
  const names = new Set(existing.map((s) => s.name.trim().toLowerCase()));
  const rows: CensusSeedRow[] = [];
  let skipped = 0;
  let refused = 0;
  for (const seed of seeds) {
    const name = seed.name.trim();
    if (name.length < 2 || name.length > 200) {
      skipped++;
      continue;
    }
    let { website, domain } = normaliseSeedWebsite(seed.website);
    if (website && detectJobBoard(website)) {
      refused++;
      continue;
    }
    // A known domain keeps its seed; this employer stays as a name to probe
    if (domain && domains.has(domain)) {
      website = null;
      domain = null;
    }
    const key = name.toLowerCase();
    if (!website && names.has(key)) {
      skipped++;
      continue;
    }
    if (domain) domains.add(domain);
    names.add(key);
    rows.push({ name, website, domain, scope: seed.scope === 'GLOBAL' ? 'GLOBAL' : 'INDIA' });
  }
  return { rows, skipped, refused };
}

function readCensusFile(): CensusFile {
  return JSON.parse(fs.readFileSync(FILE, 'utf8')) as CensusFile;
}

async function importedVersion(): Promise<string | null> {
  const marker = await prisma.systemConfig.findUnique({ where: { key: MARKER } });
  return (marker?.value as { version?: string } | null)?.version ?? null;
}

/**
 * Import the census list unless this version is already in (`force` goes
 * through it again). Null when there was nothing to do.
 */
export async function importCensusSeeds(
  opts: { force?: boolean } = {}
): Promise<CensusImportResult | null> {
  const file = readCensusFile();
  if (!opts.force && (await importedVersion()) === file.version) return null;
  return prisma.$transaction(
    async (tx) => {
      // One importer at a time: another worker waits here, then finds the marker
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${MARKER}))`;
      const marker = await tx.systemConfig.findUnique({ where: { key: MARKER } });
      if (!opts.force && (marker?.value as { version?: string } | null)?.version === file.version) {
        return null;
      }
      const existing = await tx.ingestDiscoverySeed.findMany({
        select: { name: true, domain: true },
      });
      const plan = planCensusSeeds(file.seeds, existing);
      const base = Date.now();
      const { count } = await tx.ingestDiscoverySeed.createMany({
        // Discovery works through seeds oldest first: keep the census order
        data: plan.rows.map((row, i) => ({
          ...row,
          origin: 'census',
          createdAt: new Date(base + i),
        })),
        skipDuplicates: true,
      });
      const result: CensusImportResult = {
        version: file.version,
        added: count,
        skipped: plan.skipped + plan.rows.length - count,
        refused: plan.refused,
      };
      const value = { ...result, importedAt: new Date().toISOString() };
      await tx.systemConfig.upsert({
        where: { key: MARKER },
        create: { key: MARKER, value, updatedBy: 'system' },
        update: { value, updatedBy: 'system' },
      });
      return result;
    },
    { maxWait: 30_000, timeout: 120_000 }
  );
}
