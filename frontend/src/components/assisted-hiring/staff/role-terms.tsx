'use client';

import {
  levelAfterBand,
  ruleText,
  suggestedProfiles,
  type AssistedHiringLevel,
  type CtcBandKey,
  type ProfileRule,
} from '@/constants/assisted-hiring-roles';

/**
 * What a role is sold as, in the team's three forms (30 Nov 2026): an offer,
 * "Open a request" and a request's own roles. They work alike: the CTC band
 * suggests the level until someone chooses one, as on the quote form, and the
 * level and vacancies suggest the candidates until someone types a number.
 */

export interface RoleTermsDraft {
  vacancies: string;
  level: AssistedHiringLevel | '';
  /** Someone chose the level (the employer or staff): a new band leaves it */
  levelChosen: boolean;
  ctcBand: CtcBandKey | '';
  /** The candidates someone typed; null until then, and the suggestion stands */
  profiles: string | null;
}

/** A role nobody has filled in yet */
export const NEW_ROLE_TERMS: RoleTermsDraft = {
  vacancies: '1',
  level: '',
  levelChosen: false,
  ctcBand: '',
  profiles: null,
};

/**
 * A role's level after a change to it: a level picked is chosen (cleared, it
 * isn't), and a band picked suggests one until then.
 */
export function levelAfter(
  role: Pick<RoleTermsDraft, 'level' | 'levelChosen'>,
  change: Partial<Pick<RoleTermsDraft, 'level' | 'ctcBand'>>,
): Pick<RoleTermsDraft, 'level' | 'levelChosen'> {
  if (change.level !== undefined) {
    return { level: change.level, levelChosen: Boolean(change.level) };
  }
  if (change.ctcBand !== undefined) {
    return {
      level: levelAfterBand(role.level, role.levelChosen, change.ctcBand),
      levelChosen: role.levelChosen,
    };
  }
  return { level: role.level, levelChosen: role.levelChosen };
}

/** The candidates suggested for a role as it stands */
export const suggestedFor = (
  role: Pick<RoleTermsDraft, 'vacancies' | 'level' | 'ctcBand'>,
  rule: ProfileRule,
): number => suggestedProfiles({ ...role, vacancies: Number(role.vacancies) }, rule);

/** What the candidates field shows: the number typed, else the suggestion */
export const shownProfiles = (role: RoleTermsDraft, rule: ProfileRule): string =>
  role.profiles ?? String(suggestedFor(role, rule));

/**
 * Where the suggestion comes from: "Suggested: 3 (2 per vacancy, at least 3
 * for a senior role)". With another number typed, one tap goes back to it.
 */
export function SuggestedCandidates({
  role,
  rule,
  onUse,
}: {
  role: RoleTermsDraft;
  rule: ProfileRule;
  onUse: () => void;
}) {
  const suggested = suggestedFor(role, rule);
  return (
    <p className="text-xs text-[var(--text-muted)]">
      Suggested candidates: {suggested} ({ruleText(role, rule)}).
      {role.profiles !== null && role.profiles.trim() !== String(suggested) && (
        <>
          {' '}
          <button
            type="button"
            onClick={onUse}
            className="text-primary font-medium hover:underline"
          >
            Use {suggested}
          </button>
        </>
      )}
    </p>
  );
}
