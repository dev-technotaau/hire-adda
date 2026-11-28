/**
 * A resume as plain text (25 Nov 2026): the same content, order and
 * headings as the PDF the design makes, for pasting into the forms that
 * ask for a resume as text, and for any system that reads text only. Free
 * on every plan: it carries no design.
 */
import type { ResumeData } from './resume-document';
import type { ResumeDesignSettings } from './resume-design';
import { buildResumeView } from './resume-view';

type Section = ReturnType<typeof buildResumeView>['sections']['all'][number] &
  Record<string, unknown>;
type Row = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const join = (parts: unknown[], sep = ' · ') => parts.map(str).filter(Boolean).join(sep);
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);

/** A paragraph's lines, each indented */
function indent(text: unknown, prefix = '  '): string[] {
  return str(text)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => `${prefix}${l}`);
}

function bullets(list: unknown): string[] {
  return (Array.isArray(list) ? list : []).map((b) => `  - ${str(b)}`).filter((l) => l.length > 4);
}

function entry(title: string, sub: string, extra: string[]): string[] {
  return [title, ...(sub ? [`  ${sub}`] : []), ...extra];
}

function sectionLines(s: Section): string[] {
  switch (s.id) {
    case 'summary':
      return indent(s.text, '');
    case 'experience':
      return rows(s.items).flatMap((r) =>
        entry(join([r.title, r.company], ', '), join([r.location, r.dates]), [
          ...(str(r.meta) ? [`  ${str(r.meta)}`] : []),
          ...indent(r.description),
          ...bullets(r.highlights),
          '',
        ])
      );
    case 'projects':
      return rows(s.items).flatMap((r) =>
        entry(str(r.name), join([r.meta, r.dates]), [
          ...indent(r.description),
          ...(str(r.stack) ? [`  Stack: ${str(r.stack)}`] : []),
          ...(str(r.url) ? [`  ${str(r.url)}`] : []),
          '',
        ])
      );
    case 'education':
      return rows(s.items).flatMap((r) =>
        entry(join([r.degree, r.field], ', '), join([r.institution, r.grade, r.dates]), [
          ...(str(r.meta) ? [`  ${str(r.meta)}`] : []),
          ...indent(r.description),
          ...indent(r.activities),
          '',
        ])
      );
    case 'skills': {
      if (s.hasLevels) {
        return rows(s.groups).map((g) => `${str(g.label)}: ${str(g.skills)}`);
      }
      return [str(s.list)];
    }
    case 'itSkills':
      return rows(s.items).map((r) => `- ${join([r.name, r.meta, r.levelLabel])}`);
    case 'certifications':
      return rows(s.items).map(
        (r) =>
          `- ${join([r.name, r.issuer, r.dates, r.credentialId && `ID ${str(r.credentialId)}`])}`
      );
    case 'awards':
      return rows(s.items).flatMap((r) => [
        `- ${join([r.title, r.issuer, r.date])}`,
        ...indent(r.description, '    '),
      ]);
    case 'publications':
      return rows(s.items).flatMap((r) => [
        `- ${join([r.title, r.meta])}`,
        ...(str(r.authors) ? [`    ${str(r.authors)}`] : []),
        ...(str(r.url) ? [`    ${str(r.url)}`] : []),
      ]);
    case 'patents':
      return rows(s.items).map((r) => `- ${join([r.title, r.meta])}`);
    case 'volunteering':
      return rows(s.items).flatMap((r) => [
        `- ${join([join([r.role, r.organization], ', '), r.cause, r.dates])}`,
        ...indent(r.description, '    '),
      ]);
    case 'courses':
      return rows(s.items).map((r) => `- ${join([r.name, r.meta])}`);
    case 'memberships':
      return rows(s.items).map((r) => `- ${join([r.organization, r.role, r.dates])}`);
    case 'testScores':
      return rows(s.items).map((r) => `- ${join([r.name, r.score, r.date])}`);
    case 'languages':
      return rows(s.items).map((r) => `- ${join([r.language, r.levelLabel, r.abilities])}`);
    case 'interests':
      return [str(s.list)];
    case 'availability':
    case 'personal':
      return rows(s.items).map((r) => `${str(r.label)}: ${str(r.value)}`);
    case 'declaration':
      return [
        str(s.text),
        '',
        ...(str(s.place) ? [`Place: ${str(s.place)}`] : []),
        `Date: ${str(s.date)}`,
        str(s.name),
      ];
    default:
      return [];
  }
}

export function resumePlainText(data: ResumeData, design: ResumeDesignSettings): string {
  const view = buildResumeView(data, design, { mode: 'pdf' });
  const out: string[] = [view.person.name];
  if (view.person.headline) out.push(view.person.headline);
  const contact = view.contact.map((c) => (c.url && !c.url.startsWith('mailto:') ? c.url : c.text));
  if (contact.length) out.push(contact.join(' | '));
  for (const section of view.sections.all as Section[]) {
    const lines = sectionLines(section);
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    if (!lines.length) continue;
    out.push(
      '',
      section.title.toUpperCase(),
      '-'.repeat(Math.min(section.title.length, 40)),
      ...lines
    );
  }
  return `${out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()}\n`;
}
