'use client';

import { SPECIFIC_DEGREE_LABELS } from '@/constants/enums';
import { educationFieldSuggestionsFor } from '@/constants/education-suggestions';
import { rolesForTitle } from '@/constants/job-suggestions';
import { useSuggestionGroups } from '@/hooks/use-suggestion-groups';
import { useRolesForTitle, useSkillsForTitle } from '@/hooks/use-suggestions';

const lower = (s: string) => s.toLowerCase();

/**
 * The suggestions a job's earlier answers give its later fields (posting and
 * both edit forms): the skills jobs with its title ask for, the fields of the
 * degrees it accepts, and the standard roles its title names. A skill already
 * required isn't offered as nice-to-have, and the other way round.
 */
export function useJobFieldSuggestions(form: {
  title?: string;
  educationRequired?: string | null;
  specificDegrees?: readonly string[] | null;
  skillsRequired?: readonly string[] | null;
  niceToHaveSkills?: readonly string[] | null;
}) {
  // The education fields read the contextual lists as admins keep them
  useSuggestionGroups();
  const { skills, isLoading } = useSkillsForTitle(form.title);
  // The Roles list as admins keep it; the code's own list until it answers
  const roles = useRolesForTitle(form.title, rolesForTitle(form.title));
  const required = new Set((form.skillsRequired ?? []).map(lower));
  const niceToHave = new Set((form.niceToHaveSkills ?? []).map(lower));
  const degrees = (form.specificDegrees ?? []).map((d) => SPECIFIC_DEGREE_LABELS[d] ?? d);
  const title = form.title?.trim();
  return {
    requiredSkills: skills.filter((s) => !niceToHave.has(lower(s))),
    niceToHaveSkills: skills.filter((s) => !required.has(lower(s))),
    skillsLoading: isLoading,
    skillsLabel: title ? `Often asked for in “${title}” jobs` : 'Suggested',
    educationFields: educationFieldSuggestionsFor(form.educationRequired ?? undefined, degrees),
    roles,
  };
}
