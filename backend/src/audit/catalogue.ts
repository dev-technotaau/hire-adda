import {
  AUDIT_CATEGORIES,
  CATEGORY_LABELS,
  DEFAULT_RETENTION_MONTHS,
  RETENTION_OF,
  listAuditActions,
} from './registry';

/**
 * The action catalogue (docs/audit-action-catalogue.md), made from the
 * registry: `npm run audit:catalogue` writes it, and a test fails when it is
 * out of date with audit/registry-actions.ts.
 */

const years = (months: number) =>
  months === 12 ? '1 year' : months % 12 === 0 ? `${months / 12} years` : `${months} months`;
const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

export function renderCatalogue(): string {
  const actions = listAuditActions();
  const lines: string[] = [
    '# Audit action catalogue',
    '',
    '<!-- Generated from backend/src/audit/registry-actions.ts by `npm run audit:catalogue` (in backend/). Do not edit by hand: a test fails when this is out of date. -->',
    '',
    `Every action Hire Adda writes to its audit trail: ${actions.length} in all. Each one's category decides how long its entries are kept (by default; the audit log settings can change it, and a legal hold keeps entries longer), and its severity how the audit page and the alerts treat it. How the trail works: [infra/AUDIT-RUNBOOK.md](../infra/AUDIT-RUNBOOK.md).`,
    '',
    '| Category | Kept | Actions |',
    '| --- | --- | ---: |',
    ...AUDIT_CATEGORIES.map(
      (c) =>
        `| ${CATEGORY_LABELS[c]} | ${years(DEFAULT_RETENTION_MONTHS[RETENTION_OF[c]])} | ${actions.filter((a) => a.category === c).length} |`
    ),
    '',
  ];
  for (const category of AUDIT_CATEGORIES) {
    const mine = actions.filter((a) => a.category === category);
    lines.push(
      `## ${CATEGORY_LABELS[category]}`,
      '',
      `Kept ${years(DEFAULT_RETENTION_MONTHS[RETENTION_OF[category]])} (${RETENTION_OF[category]}).`,
      '',
      '| Action | What it records | Severity |',
      '| --- | --- | --- |',
      ...mine.map(
        (a) =>
          `| \`${a.action}\` | ${cell(a.description ? `${a.label}: ${a.description}` : a.label)} | ${a.severity} |`
      ),
      ''
    );
  }
  return lines.join('\n');
}

/**
 * The catalogue as the repository keeps it: formatted by Prettier with the
 * repository's settings, as the commit hook formats every Markdown file.
 */
export async function formatCatalogue(file: string): Promise<string> {
  // For the script only: Prettier 3 loads with a dynamic import, which Jest can't run
  const prettier = await import('prettier');
  const options = (await prettier.resolveConfig(file)) ?? {};
  return prettier.format(renderCatalogue(), { ...options, parser: 'markdown' });
}
