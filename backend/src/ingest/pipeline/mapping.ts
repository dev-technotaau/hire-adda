import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { normaliseForMatch } from './text';

/**
 * Mapping rules: a source's values onto Hire Adda's vocabulary (master §9.6)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Rules are data (`JobMappingRule`), global or per source, matched EXACT,
 * CONTAINS or REGEX against the source's value, in priority order (lower
 * first; a source's own rule before a global one at the same priority). The
 * first match per field wins. Hits are counted and written back in one batch
 * per run, so the Rules page shows which rules work.
 */

export const MAPPING_FIELDS = [
  'functionalArea',
  'department',
  'category',
  'jobType',
  'workMode',
  'experienceLevel',
  'education',
  'location',
  'skill',
] as const;
export type MappingField = (typeof MAPPING_FIELDS)[number];

/** The fields the pipeline asks rules about: a rule on any other field would never match. */
export const RULE_FIELDS = [
  'functionalArea',
  'jobType',
  'workMode',
  'experienceLevel',
  'education',
  'location',
] as const;
export type RuleField = (typeof RULE_FIELDS)[number];

/**
 * Where a rule field's misses are recorded in `normalised.unmapped`, or null
 * when they aren't (education and location fall back to built-in parsing).
 * Functional-area misses are recorded under the source's own word: category.
 */
export const UNMAPPED_KEY: Record<RuleField, MappingField | null> = {
  functionalArea: 'category',
  jobType: 'jobType',
  workMode: 'workMode',
  experienceLevel: 'experienceLevel',
  education: null,
  location: null,
};

export type MatchType = 'EXACT' | 'CONTAINS' | 'REGEX';

interface CompiledRule {
  id: string;
  sourceId: string | null;
  field: string;
  matchType: MatchType;
  pattern: string;
  regex: RegExp | null;
  target: Record<string, unknown>;
  priority: number;
}

export interface RuleLike {
  id: string;
  sourceId: string | null;
  field: string;
  matchType: string;
  pattern: string;
  target: unknown;
  priority: number;
}

/** Compile a rule; null (and a warning) for a regex that doesn't compile. */
export function compileRule(rule: RuleLike): CompiledRule | null {
  const matchType = (
    ['EXACT', 'CONTAINS', 'REGEX'].includes(rule.matchType) ? rule.matchType : 'EXACT'
  ) as MatchType;
  let regex: RegExp | null = null;
  if (matchType === 'REGEX') {
    try {
      regex = new RegExp(rule.pattern, 'i');
    } catch {
      logger.warn(`Mapping rule ${rule.id} has an invalid pattern; skipped`);
      return null;
    }
  }
  return {
    id: rule.id,
    sourceId: rule.sourceId,
    field: rule.field,
    matchType,
    pattern: matchType === 'REGEX' ? rule.pattern : normaliseForMatch(rule.pattern),
    regex,
    target:
      rule.target && typeof rule.target === 'object'
        ? (rule.target as Record<string, unknown>)
        : {},
    priority: rule.priority,
  };
}

export class MappingEngine {
  private byField = new Map<string, CompiledRule[]>();
  private hits = new Map<string, number>();

  constructor(rules: RuleLike[]) {
    const compiled = rules.map(compileRule).filter((r): r is CompiledRule => r !== null);
    compiled.sort(
      (a, b) =>
        a.priority - b.priority ||
        (a.sourceId ? 0 : 1) - (b.sourceId ? 0 : 1) ||
        a.id.localeCompare(b.id)
    );
    for (const rule of compiled) {
      const list = this.byField.get(rule.field) ?? [];
      list.push(rule);
      this.byField.set(rule.field, list);
    }
  }

  /** The first rule for `field` matching `value`, and its target. */
  match(
    field: MappingField | string,
    value: string | null | undefined
  ): { ruleId: string; target: Record<string, unknown> } | null {
    if (!value) return null;
    const rules = this.byField.get(field);
    if (!rules) return null;
    const normalised = normaliseForMatch(value);
    if (!normalised) return null;
    for (const rule of rules) {
      let hit = false;
      if (rule.matchType === 'EXACT') hit = normalised === rule.pattern;
      else if (rule.matchType === 'CONTAINS') hit = normalised.includes(rule.pattern);
      else hit = Boolean(rule.regex?.test(value) || rule.regex?.test(normalised));
      if (hit) {
        this.hits.set(rule.id, (this.hits.get(rule.id) ?? 0) + 1);
        return { ruleId: rule.id, target: rule.target };
      }
    }
    return null;
  }

  /** The first match among several candidate values (e.g. category, then department, then title). */
  matchAny(
    field: MappingField | string,
    values: Array<string | null | undefined>
  ): { ruleId: string; target: Record<string, unknown>; value: string } | null {
    for (const value of values) {
      const hit = this.match(field, value);
      if (hit && value) return { ...hit, value };
    }
    return null;
  }

  /** Write the run's hit counts back to the rules. */
  async flushHits(): Promise<void> {
    const entries = [...this.hits.entries()];
    this.hits.clear();
    for (const [id, count] of entries) {
      await prisma.jobMappingRule
        .update({ where: { id }, data: { hits: { increment: count } } })
        .catch(() => {
          /* the rule was deleted meanwhile */
        });
    }
  }
}

/** The enabled rules that apply to a source: its own and the global ones. */
export async function loadMappingEngine(sourceId: string | null): Promise<MappingEngine> {
  const rules = await prisma.jobMappingRule.findMany({
    where: {
      enabled: true,
      OR: [{ sourceId: null }, ...(sourceId ? [{ sourceId }] : [])],
    },
    select: {
      id: true,
      sourceId: true,
      field: true,
      matchType: true,
      pattern: true,
      target: true,
      priority: true,
    },
  });
  return new MappingEngine(rules);
}
