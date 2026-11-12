/**
 * Suggestions that follow a job's earlier answers (posting and editing).
 * Skills for its title come from the server (useSkillsForTitle); the
 * education fields from education-suggestions.ts.
 */
import { ROLE_CATEGORY_SUGGESTIONS } from './suggestions';

/** "Sr. Backend Developer (Node.js)" → "sr backend developer node js" */
const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim();

const ROLES = ROLE_CATEGORY_SUGGESTIONS.map((role) => ({ role, words: words(role) }));

/**
 * A job's role category (the standard role candidates pick as the one they
 * want): the roles its title names, the most specific first. "Senior Backend
 * Developer (Node.js)" gives "Backend Developer". None: the general list.
 */
export function rolesForTitle(title: string | undefined): readonly string[] {
  const t = ` ${words(title ?? '')} `;
  if (t.trim().length < 2) return [];
  return ROLES.filter((r) => r.words && t.includes(` ${r.words} `))
    .sort((a, b) => b.words.length - a.words.length)
    .slice(0, 8)
    .map((r) => r.role);
}
