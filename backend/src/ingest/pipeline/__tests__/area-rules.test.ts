jest.mock('../../../config/prisma', () => ({ prisma: {} }));
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { warn: jest.fn(), info: jest.fn(), error: jest.fn() },
}));

import fs from 'fs';
import path from 'path';
import { functionalAreaOf } from '../classify';
import { MappingEngine } from '../mapping';

const unquote = (value: string) => value.replace(/''/g, "'");

/** The rules as the migration writes them: one row a line, seeded rows and added ones. */
function rulesFromMigration() {
  const sql = fs.readFileSync(
    path.join(
      __dirname,
      '../../../../prisma/migrations/20261103120000_curated_filters_and_area_rules/migration.sql'
    ),
    'utf8'
  );
  const rules: Array<{ area: string; pattern: string; priority: number }> = [];
  for (const line of sql.split(/\r?\n/)) {
    const seeded = /^ {2}\('([A-Z_]+)', '(?:[^']|'')*', '((?:[^']|'')*)', (\d+), '/.exec(line);
    if (seeded) {
      rules.push({ area: seeded[1], pattern: unquote(seeded[2]), priority: Number(seeded[3]) });
      continue;
    }
    const added =
      /^ {2}\('functionalArea', 'REGEX', '((?:[^']|'')*)', '\{"functionalArea":"([A-Z_]+)"\}', (\d+), '/.exec(
        line
      );
    if (added) {
      rules.push({ area: added[2], pattern: unquote(added[1]), priority: Number(added[3]) });
    }
  }
  return rules;
}

const rules = rulesFromMigration();
const engine = new MappingEngine(
  rules.map((rule, i) => ({
    id: String(i).padStart(3, '0'),
    sourceId: null,
    field: 'functionalArea',
    matchType: 'REGEX',
    pattern: rule.pattern,
    target: { functionalArea: rule.area },
    priority: rule.priority,
  }))
);
const areaOf = (title: string, labels: { category?: string; department?: string } = {}) =>
  functionalAreaOf(engine, { title, ...labels });

describe('the functional-area rules', () => {
  it('are all there, and all compile', () => {
    expect(rules).toHaveLength(23);
    for (const rule of rules) expect(() => new RegExp(rule.pattern, 'i')).not.toThrow();
  });

  // Real job titles from the 3 Nov 2026 audit, wrong or missing before these rules.
  it.each([
    ['Lead Mechanical Engineer', 'ENGINEERING'],
    ['Systems Engr II', 'ENGINEERING'],
    ['Principal Engineer', 'ENGINEERING'],
    ['Gold Loan Relationship Officer', 'BANKING'],
    ['Personal Banker-Inbound', 'BANKING'],
    ['Software Engineer III', 'IT_SOFTWARE'],
    ['Senior Data Scientist', 'IT_SOFTWARE'],
    ['Exp Tech Supp Professional', 'ITES_BPO'],
    ['Embedded Firmware Engineer', 'IT_HARDWARE'],
    ['Talent Acquisition Associate', 'HR'],
    ['Product Marketing Manager', 'MARKETING'],
    ['Sales Engineer', 'SALES'],
    ['Finance Analyst', 'FINANCE'],
    ['Clinical Study Manager', 'PHARMA'],
    ['Lab Technician', 'HEALTHCARE'],
    ['Graphic Designer', 'MEDIA'],
    ['Strategic Sourcing Specialist', 'LOGISTICS'],
    ['Patent Attorney', 'LEGAL'],
  ])('%s is %s', (title, area) => {
    expect(areaOf(title)).toBe(area);
  });

  it('believes the title before the source’s labels', () => {
    expect(areaOf('Software Engineer', { category: 'Sales' })).toBe('IT_SOFTWARE');
    expect(areaOf('Relationship Manager', { department: 'Technology' })).toBe('SALES');
  });

  it('falls back to the labels when the title names nothing', () => {
    expect(areaOf('Associate', { department: 'Human Resources' })).toBe('HR');
    expect(areaOf('Associate', { category: 'Marketing' })).toBe('MARKETING');
  });

  it('leaves a job unknown rather than guess', () => {
    expect(areaOf('Associate')).toBeNull();
  });
});
