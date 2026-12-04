import {
  COMPANY_TYPE_LABELS,
  EDUCATION_LEVEL_LABELS,
  EXPERIENCE_LEVEL_LABELS,
  JOB_TYPE_LABELS,
  SHIFT_TYPE_LABELS,
  WORK_MODE_LABELS,
  codeLabel,
} from '@/constants/enums';
import { displayName, roleLabel } from '@/lib/job-slug-resolver';
import { formatSalaryAsLPA } from '@/utils/format';
import { benefitPicksLabel } from '@/lib/benefits-catalog';

/** Codes in words, each of a comma-separated list: "FULL_TIME,PART_TIME" → "Full Time, Part Time". */
const codes = (labels: Record<string, string>, value: string) =>
  value
    .split(',')
    .map((code) => codeLabel(labels, code.trim()))
    .filter(Boolean)
    .join(', ');

const list = (value: string) =>
  value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean)
    .join(', ');

/** "experienceMin" → "Experience min" */
const nameInWords = (name: string) => {
  const words = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const yesNo = (value: string, yes: string, no: string) => (value === 'false' ? no : yes);

/** A date a filter holds (an ISO time, or a number of days), as people read it. */
function since(value: string, what: string): string {
  if (/^\d+$/.test(value)) return `${what} in the last ${value} days`;
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) return `${what} since ${value}`;
  return `${what} since ${at.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
}

/** Filters read with the one before them, or not on their own */
const READ_WITH_OTHERS = new Set([
  'experienceMax',
  'salaryMax',
  'radiusKm',
  'role',
  'graduationYearMax',
]);

/**
 * A search's filters in words, as search insights show them: a landing
 * page's company and role first ("Meesho › Logistics"), then the rest
 * ("0–1 yrs", "Fresher", "Full Time"). A filter this list doesn't know
 * reads "Name: value". `names`: company names for `company` (a page's
 * slug) and `employer` (the Company filter's id).
 */
export function searchFiltersLabel(
  filters: Record<string, string>,
  names: Record<string, string> = {},
): string[] {
  const parts: string[] = [];
  const company = filters.company ? (names.company ?? displayName(filters.company)) : null;
  const role = filters.role ? roleLabel(filters.role) : null;
  if (company || role) parts.push([company, role].filter(Boolean).join(' › '));

  for (const [name, value] of Object.entries(filters)) {
    if (name === 'company' || READ_WITH_OTHERS.has(name) || !value) continue;
    switch (name) {
      case 'employer':
        parts.push(names.employer ? `Company: ${names.employer}` : 'One company');
        break;
      case 'curated':
        parts.push(displayName(value.replace(/-jobs$/, '')));
        break;
      case 'title':
        parts.push(`Title “${value}”`);
        break;
      case 'experienceMin': {
        const max = filters.experienceMax;
        parts.push(max ? `${value}–${max} yrs` : `${value}+ yrs`);
        break;
      }
      case 'experience':
        parts.push(`${value.replace('-', '–')} yrs`);
        break;
      case 'experienceLevel':
        parts.push(codes(EXPERIENCE_LEVEL_LABELS, value));
        break;
      case 'jobType':
      case 'type':
        parts.push(codes(JOB_TYPE_LABELS, value));
        break;
      case 'workMode':
        parts.push(codes(WORK_MODE_LABELS, value));
        break;
      case 'shiftType':
        parts.push(codes(SHIFT_TYPE_LABELS, value));
        break;
      case 'educationRequired':
      case 'educationLevel':
      case 'highestEducationLevel':
        parts.push(codes(EDUCATION_LEVEL_LABELS, value));
        break;
      case 'companyType':
        parts.push(codes(COMPANY_TYPE_LABELS, value));
        break;
      case 'salaryMin': {
        const max = filters.salaryMax ? Number(filters.salaryMax) : null;
        parts.push(formatSalaryAsLPA(Number(value), max));
        break;
      }
      case 'postedAfter':
        parts.push(since(value, 'Posted'));
        break;
      case 'listedAfter':
        parts.push(since(value, 'Listed'));
        break;
      case 'nearMe':
        parts.push(filters.radiusKm ? `Near them (${filters.radiusKm} km)` : 'Near them');
        break;
      case 'easyApply':
        parts.push(yesNo(value, 'Easy apply', 'Not easy apply'));
        break;
      case 'benefits':
        parts.push(`Offers ${benefitPicksLabel(value) || 'some benefits'}`);
        break;
      case 'benefitsMine':
        parts.push('Offers their benefits');
        break;
      case 'isRemote':
        parts.push(yesNo(value, 'Remote', 'Not remote'));
        break;
      case 'isWalkIn':
        parts.push(yesNo(value, 'Walk-in', 'Not walk-in'));
        break;
      case 'origin':
        parts.push(value === 'EXTERNAL' ? 'From partner sites' : 'Posted on Hire Adda');
        break;
      case 'skills':
      case 'industry':
      case 'department':
      case 'category':
      case 'qualification':
      case 'functionalArea':
      case 'cities':
        parts.push(`${nameInWords(name)}: ${list(value)}`);
        break;
      // The candidate search's career stage (27 Nov 2026)
      case 'careerStage':
        parts.push(
          value === 'FRESHER' ? 'Freshers' : value === 'EXPERIENCED' ? 'Experienced' : value,
        );
        break;
      case 'studying':
        parts.push('Still studying');
        break;
      case 'graduationYearMin': {
        const max = filters.graduationYearMax;
        parts.push(max ? `Graduating ${value}–${max}` : `Graduating ${value} or later`);
        break;
      }
      default:
        parts.push(
          value === 'true' ? nameInWords(name) : `${nameInWords(name)}: ${value.slice(0, 60)}`,
        );
    }
  }
  // A maximum alone: "up to 5 yrs", "Up to 6 LPA"
  if (filters.experienceMax && !filters.experienceMin) {
    parts.push(`Up to ${filters.experienceMax} yrs`);
  }
  if (filters.salaryMax && !filters.salaryMin) {
    parts.push(formatSalaryAsLPA(null, Number(filters.salaryMax)));
  }
  if (filters.graduationYearMax && !filters.graduationYearMin) {
    parts.push(`Graduating by ${filters.graduationYearMax}`);
  }
  return parts.filter(Boolean);
}
