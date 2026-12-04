import type {
  ContactContent,
  PostContent,
  RequirementContent,
  RoleContent,
} from '@/types/community-admin';
import { hasText } from './post-html';
import { blankRequirement, blankRole, sameContent } from './post-content';

/**
 * Putting what smart fill found in the requirement form (docs/
 * community-feed/PLAN.md 6.4). It only fills in what's empty, so it never
 * replaces anything staff wrote. Anything it couldn't place is added to the
 * end of the introduction.
 */

/** The fields it filled in, and the post as it left it */
export interface SmartFilled {
  paths: string[];
  of: PostContent;
}

const isEmpty = (value: unknown): boolean =>
  value === null ||
  value === undefined ||
  value === '' ||
  value === false ||
  (Array.isArray(value) && value.length === 0);

/** Settings that go with a value, which aren't something it found */
const GOES_WITH = new Set(['currency']);

/** Fill in one part's empty fields, and say which. */
function fillIn<T extends object>(into: T, found: T, path: string, filled: string[]): T {
  const next = { ...into };
  for (const key of Object.keys(found) as Array<keyof T & string>) {
    if (GOES_WITH.has(key) || isEmpty(found[key]) || !isEmpty(into[key])) continue;
    next[key] = found[key];
    filled.push(`${path}.${key}`);
  }
  return next;
}

const isBlankRole = (role: RoleContent): boolean =>
  JSON.stringify(role) === JSON.stringify(blankRole());
const isBlankContact = (c: ContactContent): boolean =>
  !c.name && !c.phone && !c.whatsapp && !c.email;

const sameTitle = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

function fillRoles(
  current: RoleContent[],
  found: RoleContent[],
  max: number,
  filled: string[],
): RoleContent[] {
  const roles = current.filter((role) => !isBlankRole(role));
  for (const role of found) {
    // The role it's about: one with its name, or the only one there is
    const only = found.length === 1 && roles.length === 1 ? 0 : -1;
    const same = roles.findIndex((r) => role.title && sameTitle(r.title, role.title));
    const at = same === -1 ? only : same;
    if (at !== -1) {
      const before = roles[at];
      roles[at] = fillIn(before, role, `requirement.roles.${at}`, filled);
      // Pay has its currency with it
      if (before.payMin === null && before.payMax === null) roles[at].currency = role.currency;
    } else if (roles.length < max) {
      const path = `requirement.roles.${roles.length}`;
      roles.push({
        ...fillIn(blankRole(), role, path, filled),
        currency: role.currency,
      });
    }
  }
  return roles.length > 0 ? roles : current;
}

function fillContacts(
  current: ContactContent[],
  found: ContactContent[],
  max: number,
  filled: string[],
): ContactContent[] {
  const contacts = current.filter((c) => !isBlankContact(c));
  const digits = (text: string) => text.replace(/\D/g, '').slice(-10);
  const known = (c: ContactContent) =>
    contacts.some(
      (other) =>
        (c.phone && digits(c.phone) === digits(other.phone)) ||
        (c.whatsapp && digits(c.whatsapp) === digits(other.whatsapp)) ||
        (c.email && sameTitle(c.email, other.email)),
    );
  for (const contact of found) {
    if (known(contact) || contacts.length >= max) continue;
    for (const key of Object.keys(contact) as Array<keyof ContactContent>) {
      if (contact[key]) filled.push(`contacts.${contacts.length}.${key}`);
    }
    contacts.push(contact);
  }
  return contacts.length > 0 ? contacts : current;
}

/** A post with what smart fill found filled in. */
export function applySmartFill(
  content: PostContent,
  found: PostContent,
  limits: { roles: number; contacts: number; labels: number },
): SmartFilled {
  const paths: string[] = [];
  const current: RequirementContent = content.requirement ?? blankRequirement();
  const from = found.requirement ?? blankRequirement();

  // A name and "hidden" don't go together
  const companyHidden = current.companyHidden || (from.companyHidden && !current.companyName);
  const details = {
    ...from,
    companyName: companyHidden ? '' : from.companyName,
    companyHidden,
    roles: current.roles,
    walkIn: current.walkIn,
  };
  const requirement: RequirementContent = {
    ...fillIn(current, details, 'requirement', paths),
    roles: fillRoles(current.roles, from.roles, limits.roles, paths),
    walkIn: from.walkIn.on
      ? fillIn(current.walkIn, from.walkIn, 'requirement.walkIn', paths)
      : current.walkIn,
  };

  const labels = [
    ...content.labels,
    ...found.labels.filter((label) => !content.labels.some((l) => sameTitle(l, label))),
  ].slice(0, limits.labels);
  if (labels.length > content.labels.length) paths.push('labels');

  // Pasting the same message again doesn't add it twice
  const adds = hasText(found.body) && !content.body.includes(found.body);
  if (adds) paths.push('body');

  return {
    paths,
    of: {
      ...content,
      labels,
      body: adds ? `${hasText(content.body) ? content.body : ''}${found.body}` : content.body,
      contacts: fillContacts(content.contacts, found.contacts, limits.contacts, paths),
      requirement,
    },
  };
}

/** The value at a path ("requirement.roles.0.title"). */
function valueAt(content: PostContent, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (part, key) =>
        part && typeof part === 'object' ? (part as Record<string, unknown>)[key] : undefined,
      content,
    );
}

/** The filled-in fields nobody has changed since. */
export function stillFilled(fill: SmartFilled | null, content: PostContent): ReadonlySet<string> {
  if (!fill) return new Set();
  if (sameContent(fill.of, content)) return new Set(fill.paths);
  const same = (path: string) =>
    JSON.stringify(valueAt(fill.of, path)) === JSON.stringify(valueAt(content, path));
  return new Set(fill.paths.filter(same));
}

// ── What else would help ──────────────────────────────────────────────

export interface UsefulDetail {
  label: string;
  /** Where to add it */
  path: string;
  done: boolean;
}

/**
 * Details that aren't needed but make a requirement more useful (PLAN.md
 * 6.3). One that every role should have is done once they all do.
 */
export function usefulDetails(content: PostContent): UsefulDetail[] {
  const r = content.requirement;
  if (!r) return [];
  const each = (label: string, field: keyof RoleContent, has: (role: RoleContent) => boolean) => {
    const without = r.roles.findIndex((role) => !has(role));
    return {
      label,
      path: `requirement.roles.${Math.max(0, without)}.${field}`,
      done: r.roles.length > 0 && without === -1,
    };
  };
  const known = content.contacts.findIndex((c) => !isBlankContact(c));
  return [
    each('Openings', 'openings', (role) => role.openings !== null),
    each(
      'Pay',
      'payMin',
      (role) =>
        role.payMin !== null || role.payMax !== null || role.payNegotiable || role.payHidden,
    ),
    each(
      'Experience',
      'experienceMin',
      (role) => role.experienceMin !== null || role.experienceMax !== null || role.freshers,
    ),
    each('Education', 'education', (role) => role.education !== null || role.degrees.length > 0),
    each('Job type', 'jobType', (role) => role.jobType !== null),
    each('Work mode', 'workMode', (role) => role.workMode !== null),
    each('Skills', 'skills', (role) => role.skills.length > 0),
    each('Responsibilities', 'responsibilities', (role) => hasText(role.responsibilities)),
    { label: 'Industry', path: 'requirement.industry', done: r.industry !== '' },
    {
      label: 'A contact’s name',
      path: `contacts.${Math.max(0, known)}.name`,
      done: content.contacts.some((c) => c.name !== ''),
    },
    {
      label: 'Last date to apply',
      path: 'requirement.applyBy',
      done: r.applyBy !== null || (r.walkIn.on && r.walkIn.from !== null),
    },
  ];
}
