import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  subtitle,
  paragraph,
  button,
  infoBox,
  warningBox,
  dangerBox,
  divider,
  iconCircle,
  smallText,
  BRAND,
} from './_layout';

/**
 * Audit trail emails (6 Nov 2026), to the super admins and the extra
 * addresses in the audit settings (backend/src/audit/alerts.ts). Registered
 * in the email preview page (controllers/email-preview.controller.ts).
 * Values come from audit entries, so every one is escaped: the layout's
 * boxes don't escape what they're given.
 */

const esc = (s: string | number | null | undefined) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export interface AuditAlertFact {
  label: string;
  value: string;
}

/** One alert raised by an audit rule: what happened, the facts, and a link to the entries. */
export const auditAlertEmail = (args: {
  title: string;
  summary: string;
  severity: 'INFO' | 'NOTICE' | 'WARNING' | 'CRITICAL';
  facts: AuditAlertFact[];
  link: string;
  time: string;
}): EmailTemplate => {
  const urgent = args.severity === 'CRITICAL' || args.severity === 'WARNING';
  const facts = [...args.facts, { label: 'When', value: args.time }].map((f) => ({
    label: esc(f.label),
    value: esc(f.value),
  }));
  return {
    subject: `Audit alert: ${args.title.replace(/[\r\n]+/g, ' ').slice(0, 120)} — Hire Adda`,
    html: emailLayout(
      `
        ${iconCircle(urgent ? '&#9888;' : '&#128269;', urgent ? BRAND.warningLight : BRAND.successLight)}
        ${heading(esc(args.title))}
        ${subtitle('Raised by the audit trail.')}
        ${urgent ? dangerBox(esc(args.summary)) : warningBox(esc(args.summary))}
        ${infoBox(facts)}
        ${button('Open the audit log', args.link)}
        ${divider()}
        ${smallText('You get these as a super admin of Hire Adda, or because your address is on the audit alert list. The alert rules and where they go are in the audit log settings.')}
    `,
      esc(args.summary)
    ),
    text: `${args.title}\n\n${args.summary}\n\n${[
      ...args.facts,
      { label: 'When', value: args.time },
    ]
      .map((f) => `${f.label}: ${f.value}`)
      .join('\n')}\n\nOpen the audit log: ${args.link}`,
  };
};

/** The week in the audit trail, for the super admins (Mondays). */
export const auditWeeklySummaryEmail = (args: {
  week: string;
  total: number;
  failed: number;
  byCategory: Array<{ label: string; count: number }>;
  topActors: Array<{ name: string; count: number }>;
  alerts: number;
  exports: number;
  settingsChanges: number;
  integrity: { checked: number; changed: number; chainBreaks: number; gaps: number };
  link: string;
}): EmailTemplate => {
  const trouble = args.integrity.changed + args.integrity.chainBreaks + args.integrity.gaps;
  return {
    subject: `Audit summary for ${args.week.replace(/[\r\n]+/g, ' ')} — Hire Adda`,
    html: emailLayout(
      `
        ${iconCircle('&#128203;', BRAND.successLight)}
        ${heading('The Week in the Audit Log')}
        ${subtitle(esc(args.week))}
        ${infoBox([
          { label: 'Entries', value: esc(args.total.toLocaleString('en-IN')) },
          { label: 'Failed attempts', value: esc(args.failed.toLocaleString('en-IN')) },
          { label: 'Alerts raised', value: esc(args.alerts) },
          { label: 'Exports of personal data', value: esc(args.exports) },
          { label: 'Settings changed', value: esc(args.settingsChanges) },
        ])}
        ${paragraph('<strong>By kind</strong>')}
        ${infoBox(args.byCategory.map((c) => ({ label: esc(c.label), value: esc(c.count.toLocaleString('en-IN')) })))}
        ${
          args.topActors.length
            ? `${paragraph('<strong>Most active</strong>')}${infoBox(
                args.topActors.map((a) => ({
                  label: esc(a.name),
                  value: esc(a.count.toLocaleString('en-IN')),
                }))
              )}`
            : ''
        }
        ${
          trouble > 0
            ? dangerBox(
                esc(
                  `Integrity: ${args.integrity.changed} changed entries, ${args.integrity.chainBreaks} chain breaks, ${args.integrity.gaps} gaps. Open the integrity tab now.`
                )
              )
            : warningBox(
                esc(
                  `Integrity: ${args.integrity.checked.toLocaleString('en-IN')} entries checked, none changed, the chain whole.`
                )
              )
        }
        ${button('Open the audit log', args.link)}
        ${divider()}
        ${smallText('Sent every Monday to the super admins. It can be turned off in the audit log settings.')}
    `,
      `${args.total} audit entries, ${args.failed} failed attempts, ${args.alerts} alerts.`
    ),
    text: `Audit summary for ${args.week}\n\nEntries: ${args.total}\nFailed attempts: ${args.failed}\nAlerts: ${args.alerts}\nExports of personal data: ${args.exports}\nSettings changed: ${args.settingsChanges}\nIntegrity: ${args.integrity.changed} changed, ${args.integrity.chainBreaks} chain breaks, ${args.integrity.gaps} gaps\n\n${args.byCategory.map((c) => `${c.label}: ${c.count}`).join('\n')}\n\nOpen the audit log: ${args.link}`,
  };
};
