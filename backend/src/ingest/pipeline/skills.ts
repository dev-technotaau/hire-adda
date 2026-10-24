import { prisma } from '../../config/prisma';
import { redis } from '../../config/redis';
import logger from '../../config/logger';
import { SEED_SUGGESTIONS } from '../../data/seed-suggestions';

/**
 * Skills found in a job's title and description (master §6.3, enrich stage)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The dictionary is the skills Hire Adda already uses: the suggestion list
 * plus the skills most often on native jobs and candidate profiles, rebuilt
 * once a day and shared through Redis. A job's text is split into words and
 * looked up as one-, two- and three-word phrases, so a long description costs
 * one pass. Words that are also everyday English ("React", "Go", "Swift")
 * count only when written the way the skill is.
 */

const CACHE_KEY = 'ingest:skills:dictionary';
const CACHE_TTL_S = 24 * 60 * 60;
const MAX_SKILLS = 15;
const DB_TOP = 3000;

/** Skills that are ordinary words in lower case: matched case-sensitively. */
const CASE_SENSITIVE = new Set([
  'go',
  'swift',
  'rust',
  'ruby',
  'dart',
  'react',
  'spring',
  'express',
  'shell',
  'assembly',
  'flask',
  'ember',
  'backbone',
  'meteor',
  'chef',
  'puppet',
  'salt',
  'ansible',
  'sales',
  'excel',
  'word',
  'access',
  'outlook',
  'teams',
  'jira',
  'redux',
  'elm',
  'crystal',
  'nim',
  'julia',
  'pascal',
  'delphi',
  'apex',
  'ada',
]);

/** Too short or too common to find reliably in free text at all. */
const NEVER_IN_TEXT = new Set([
  'r',
  'c',
  'd',
  'v',
  'j',
  'k',
  'q',
  'it',
  'ai',
  'ui',
  'ux',
  'pr',
  'hr',
  'ml',
]);

export interface SkillsDictionary {
  /** normalised phrase → display form */
  terms: Map<string, string>;
}

function key(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9+#.\s-]/g, ' ')
    .replace(/(^|\s)[.-]+|[.-]+(\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

let memory: { at: number; dict: SkillsDictionary } | null = null;

function build(display: string[]): SkillsDictionary {
  const terms = new Map<string, string>();
  for (const d of display) {
    const trimmed = d.trim();
    if (!trimmed || trimmed.length > 60) continue;
    const k = key(trimmed);
    if (!k || NEVER_IN_TEXT.has(k)) continue;
    if (k.split(' ').length > 3) continue;
    if (!terms.has(k)) terms.set(k, trimmed);
  }
  return { terms };
}

/** The dictionary: memory (10 min), then Redis (a day), then rebuilt from the database. */
export async function getSkillsDictionary(): Promise<SkillsDictionary> {
  if (memory && Date.now() - memory.at < 10 * 60_000) return memory.dict;
  let display: string[] | null = null;
  try {
    const cached = await redis.get(CACHE_KEY);
    if (cached) display = JSON.parse(cached) as string[];
  } catch {
    // Rebuild below.
  }
  if (!display) {
    display = [...(SEED_SUGGESTIONS.skill ?? [])];
    try {
      const rows = await prisma.$queryRaw<Array<{ skill: string }>>`
        SELECT skill FROM (
          SELECT trim(s) AS skill FROM "JobPost", unnest("skillsRequired") AS s
          WHERE "origin" = 'NATIVE'
          UNION ALL
          SELECT trim(s) AS skill FROM "CandidateProfile", unnest("skills") AS s
        ) t
        WHERE length(skill) BETWEEN 2 AND 40
        GROUP BY skill
        ORDER BY count(*) DESC
        LIMIT ${DB_TOP}`;
      display.push(...rows.map((r) => r.skill));
    } catch (err) {
      logger.warn('Skills dictionary: database skills unavailable', {
        err: err instanceof Error ? err.message : err,
      });
    }
    await redis.set(CACHE_KEY, JSON.stringify(display), 'EX', CACHE_TTL_S).catch(() => {});
  }
  const dict = build(display);
  memory = { at: Date.now(), dict };
  return dict;
}

/** Skills named in the texts, in the order they first appear, at most 15. */
export function extractSkills(
  dict: SkillsDictionary,
  texts: Array<string | null | undefined>,
  given: string[] = []
): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const add = (display: string) => {
    const k = key(display);
    if (!k || seen.has(k) || found.length >= MAX_SKILLS) return;
    seen.add(k);
    found.push(display);
  };
  for (const g of given) {
    const display = dict.terms.get(key(g)) ?? g.trim();
    if (display) add(display);
  }
  for (const text of texts) {
    if (!text || found.length >= MAX_SKILLS) continue;
    const original = text
      .replace(/[^A-Za-z0-9+#.\s-]/g, ' ')
      .split(/\s+/)
      .map((t) => t.replace(/^[.-]+|[.-]+$/g, ''))
      .filter(Boolean);
    const lower = original.map((t) => key(t));
    for (let i = 0; i < lower.length && found.length < MAX_SKILLS; i++) {
      for (let n = 3; n >= 1; n--) {
        if (i + n > lower.length) continue;
        const phrase = lower.slice(i, i + n).join(' ');
        const display = dict.terms.get(phrase);
        if (!display) continue;
        if (n === 1 && CASE_SENSITIVE.has(phrase) && original[i] !== display) continue;
        add(display);
        i += n - 1;
        break;
      }
    }
  }
  return found;
}
