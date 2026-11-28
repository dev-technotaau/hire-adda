/**
 * The admin candidate edit as a Prisma update (9 Nov 2026).
 *
 * The super admin's user page edits a candidate through
 * PATCH /admin/users/:id/candidate-profile, whose schema
 * (schemas/super-admin.schema.ts updateCandidateProfileSchema) uses some
 * names that aren't the profile's columns (expectedSalary, noticePeriod in
 * days, phoneNumber...). Passed straight to Prisma, those edits failed. Here
 * they become columns and values the profile holds.
 */
import {
  CareerBreakType,
  DisabilityType,
  DrivingLicenseType,
  Gender,
  JobType,
  MaritalStatus,
  NoticePeriod,
  OpenToWorkStatus,
  ReservationCategory,
  ShiftType,
  WorkMode,
  WorkStatus,
  type Prisma,
} from '@prisma/client';
import { AppError } from '../exceptions';

/** The admin candidate edit's names for columns that are called something else. */
const CANDIDATE_FIELD_ALIASES: Record<string, string> = {
  expectedSalary: 'expectedSalaryMin',
  currentSalary: 'currSalary',
  phoneNumber: 'phone',
  availabilityDate: 'dateOfAvailability',
  industry: 'currentIndustry',
  travelWillingness: 'travelWillingnessPercent',
  preferredJobTypes: 'preferredJobType',
  preferredWorkModes: 'preferredWorkMode',
  workPermit: 'workPermitStatus',
  isPwD: 'isPhysicallyChallenged',
  dateOfBirth: 'dob',
};

/** Columns that hold one of a fixed set of values, and those values. */
const CANDIDATE_ENUM_FIELDS: Record<string, Record<string, string>> = {
  workStatus: WorkStatus,
  gender: Gender,
  maritalStatus: MaritalStatus,
  category: ReservationCategory,
  drivingLicenseType: DrivingLicenseType,
  preferredShift: ShiftType,
  disabilityType: DisabilityType,
  careerBreakType: CareerBreakType,
};
const CANDIDATE_ENUM_LIST_FIELDS: Record<string, Record<string, string>> = {
  preferredJobType: JobType,
  preferredWorkMode: WorkMode,
};

/** A notice period given in days, as the profile's choice. */
function noticePeriodFromDays(days: number): NoticePeriod {
  if (days <= 0) return NoticePeriod.IMMEDIATE;
  if (days <= 15) return NoticePeriod.FIFTEEN_DAYS;
  if (days <= 30) return NoticePeriod.THIRTY_DAYS;
  if (days <= 60) return NoticePeriod.SIXTY_DAYS;
  if (days <= 90) return NoticePeriod.NINETY_DAYS;
  return NoticePeriod.MORE_THAN_NINETY_DAYS;
}

/**
 * The admin candidate edit as a Prisma update: names onto columns, days onto
 * the notice period choice, dates as dates, and values checked against the
 * choices a column allows (a 400 that names the field, not a Prisma error).
 */
export function candidateProfileUpdate(
  data: Record<string, unknown>
): Prisma.CandidateProfileUpdateInput {
  const update: Record<string, unknown> = {};
  const refuse = (field: string, why: string) => {
    throw new AppError(`${field}: ${why}`, 400, 'VALIDATION_ERROR');
  };
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    const column = CANDIDATE_FIELD_ALIASES[key] ?? key;
    // A column name given as well wins over its alias
    if (column !== key && data[column] !== undefined) continue;

    if (column === 'noticePeriod' && typeof value === 'number') {
      update.noticePeriod = noticePeriodFromDays(value);
    } else if (column === 'openToWork' && typeof value === 'boolean') {
      update.openToWork = value ? OpenToWorkStatus.OPEN_TO_OFFERS : OpenToWorkStatus.NOT_LOOKING;
    } else if (column === 'dob' || column === 'dateOfAvailability' || column === 'lastWorkingDay') {
      if (value === null || value === '') {
        update[column] = null;
      } else {
        const date = new Date(String(value));
        if (Number.isNaN(date.getTime())) refuse(key, 'not a date');
        update[column] = date;
      }
    } else if (CANDIDATE_ENUM_FIELDS[column]) {
      const allowed = Object.values(CANDIDATE_ENUM_FIELDS[column]);
      const v =
        typeof value === 'string'
          ? value
              .trim()
              .toUpperCase()
              .replace(/[\s-]+/g, '_')
          : value;
      if (v !== null && v !== '' && !allowed.includes(v as string)) {
        refuse(key, `must be one of ${allowed.join(', ')}`);
      }
      update[column] = v === '' ? null : v;
    } else if (CANDIDATE_ENUM_LIST_FIELDS[column]) {
      const allowed = Object.values(CANDIDATE_ENUM_LIST_FIELDS[column]);
      const list = Array.isArray(value) ? value.map((x) => String(x).toUpperCase()) : [];
      const wrong = list.filter((x) => !allowed.includes(x));
      if (wrong.length) refuse(key, `must be of ${allowed.join(', ')}`);
      update[column] = list;
    } else {
      update[column] = value;
    }
  }
  // No longer serving notice: its last working day goes with it (STAGE-FEATURES E4)
  if (update.servingNoticePeriod === false) update.lastWorkingDay = null;
  return update as Prisma.CandidateProfileUpdateInput;
}
