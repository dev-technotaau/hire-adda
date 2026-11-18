import type { UpdateCompanyRequest } from '@/types/employer';
import type { ListSeparators } from '@/lib/list-entry';

export type ArrayKey =
  | 'benefits'
  | 'techStack'
  | 'locations'
  | 'specialties'
  | 'coreValues'
  | 'investors'
  | 'productsServices'
  | 'employeeResourceGroups';

/**
 * How a company list takes a typed or pasted list (lib/list-entry.ts): its
 * places ("Pune, Maharashtra") and values (sentences) hold commas, so they
 * split on lines only.
 */
export function companyListSeparators(key: ArrayKey): ListSeparators {
  return key === 'locations' || key === 'coreValues' ? 'lines' : 'list';
}

export interface EmployerProfileSectionProps {
  form: UpdateCompanyRequest;
  updateField: <K extends keyof UpdateCompanyRequest>(
    key: K,
    value: UpdateCompanyRequest[K],
  ) => void;
  /** A typed value is split into a list's items (companyListSeparators); items are added as given */
  addToArray: (key: ArrayKey, value: string | string[], clearFn: (v: string) => void) => void;
  removeFromArray: (key: ArrayKey, value: string) => void;
  isIndividual?: boolean;
}
