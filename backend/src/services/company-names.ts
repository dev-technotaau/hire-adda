/**
 * The companies a job search's words name (12 Nov 2026): the whole name or
 * its core, however its legal form, spacing, punctuation or case are written
 * (lib/company-name.ts). "Nasdaq", "NIVEA India Private Limited", "Principal"
 * (Principal Global Services), "ARJ Associates" (ARJ ASSOCIATE).
 *
 * The job search ranks their jobs first and says when one has none open
 * (search.service namedJobCompanies); its suggestions offer "Jobs at …".
 *
 * Every company's name is read once and kept for 10 minutes per process,
 * refreshed in the background (279 companies on 12 Nov 2026).
 */
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { companyNameKeys, namesCompany, type CompanyNameKeys } from '../lib/company-name';

/** A company the words name. */
export interface NamedCompany {
  id: string;
  name: string;
  slug: string | null;
  logo: string | null;
  /** Its page is public: not hidden by its owner or a hold (publicSearchable) */
  listed: boolean;
  /** The words are its whole name, not only its core */
  whole: boolean;
}

interface Entry {
  id: string;
  name: string;
  slug: string | null;
  logo: string | null;
  listed: boolean;
  keys: CompanyNameKeys;
}

interface Directory {
  at: number;
  /** By each company's whole name and its core */
  byName: Map<string, Entry[]>;
  /** By each company's core */
  byCore: Map<string, Entry[]>;
}

const DIRECTORY_TTL_MS = 10 * 60_000;
/** After a failed read, the next try */
const RETRY_AFTER_MS = 60_000;
/** The most companies one search names */
const MAX_NAMED = 5;
/** The most names read (a guard on the process's memory; 279 companies on 12 Nov 2026) */
const MAX_COMPANIES = 100_000;

let directory: Directory | null = null;
let reading: Promise<Directory | null> | null = null;
let retryAt = 0;

async function readDirectory(): Promise<Directory> {
  const rows = await prisma.companyProfile.findMany({
    select: { id: true, companyName: true, slug: true, logo: true, publicSearchable: true },
    orderBy: { createdAt: 'asc' },
    take: MAX_COMPANIES,
  });
  if (rows.length === MAX_COMPANIES) {
    logger.warn(`Company names: only the first ${MAX_COMPANIES} companies are named by searches`);
  }
  const byName = new Map<string, Entry[]>();
  const byCore = new Map<string, Entry[]>();
  const add = (map: Map<string, Entry[]>, key: string, entry: Entry) => {
    const list = map.get(key);
    if (!list) map.set(key, [entry]);
    else if (!list.includes(entry)) list.push(entry);
  };
  for (const row of rows) {
    const keys = row.companyName ? companyNameKeys(row.companyName) : null;
    if (!keys) continue;
    const entry: Entry = {
      id: row.id,
      name: row.companyName,
      slug: row.slug ?? null,
      logo: row.logo ?? null,
      listed: row.publicSearchable !== false,
      keys,
    };
    add(byName, keys.full, entry);
    add(byName, keys.core, entry);
    add(byCore, keys.core, entry);
  }
  return { at: Date.now(), byName, byCore };
}

/** The names, read afresh when 10 minutes old; the old ones meanwhile. */
async function currentDirectory(): Promise<Directory | null> {
  const fresh = directory && Date.now() - directory.at < DIRECTORY_TTL_MS;
  if (fresh || Date.now() < retryAt) return directory;
  reading ??= readDirectory()
    .then((read) => {
      directory = read;
      return read;
    })
    .catch((err) => {
      retryAt = Date.now() + RETRY_AFTER_MS;
      logger.warn(`Company names unread: ${(err as Error).message}`);
      return directory;
    })
    .finally(() => {
      reading = null;
    });
  // The first read is waited for; after it, searches go on with the old names
  return directory ?? reading;
}

/**
 * The companies the words name, whole names first (at most 5). Nothing for
 * words that name none, or before the names can be read.
 */
export async function companiesNamedBy(words: string): Promise<NamedCompany[]> {
  const typed = companyNameKeys(words);
  if (!typed || typed.full.length < 2) return [];
  const names = await currentDirectory();
  if (!names) return [];
  const found = new Map<string, NamedCompany>();
  const consider = (entries: Entry[] | undefined) => {
    for (const entry of entries ?? []) {
      if (found.has(entry.id) || !namesCompany(typed, entry.keys)) continue;
      found.set(entry.id, {
        id: entry.id,
        name: entry.name,
        slug: entry.slug,
        logo: entry.logo,
        listed: entry.listed,
        whole: typed.full === entry.keys.full,
      });
    }
  };
  consider(names.byName.get(typed.full));
  if (typed.core !== typed.full) consider(names.byCore.get(typed.core));
  return [...found.values()].sort((a, b) => Number(b.whole) - Number(a.whole)).slice(0, MAX_NAMED);
}
