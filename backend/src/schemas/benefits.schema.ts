import { z } from 'zod';
import {
  BENEFIT_LIMITS,
  CUSTOM_BENEFIT,
  cleanBenefitItems,
  cleanPreferredBenefits,
  isBenefitGroup,
  isBenefitKey,
  isJobBenefitKey,
} from '../services/benefits-catalog';

/**
 * What a company or a job offers, as the API takes it (28 Nov 2026;
 * docs/benefits-and-job-fields/PLAN.md section 8): catalogue items
 * `{ key, note? }` and the employer's own `{ key: 'custom', label, group,
 * note? }`. Unknown keys and groups are refused, as are names over 60
 * characters, notes over 80 and lists over 60; what passes is stored as
 * services/benefits-catalog cleanBenefitItems leaves it (trimmed, no repeats).
 */
const benefitItemSchema = z
  .object({
    key: z.string().trim().min(1).max(60),
    label: z.string().max(200).optional(),
    group: z.string().max(40).optional(),
    note: z
      .string()
      .max(200)
      .optional()
      .nullable()
      .refine((note) => !note || note.trim().length <= BENEFIT_LIMITS.note, {
        message: `A note can be at most ${BENEFIT_LIMITS.note} characters`,
      }),
  })
  .superRefine((item, ctx) => {
    if (item.key === CUSTOM_BENEFIT) {
      const label = item.label?.trim() ?? '';
      if (!label) {
        ctx.addIssue({ code: 'custom', message: 'Give your own benefit a name', path: ['label'] });
      } else if (label.length > BENEFIT_LIMITS.label) {
        ctx.addIssue({
          code: 'custom',
          message: `A benefit's name can be at most ${BENEFIT_LIMITS.label} characters`,
          path: ['label'],
        });
      }
      if (!isBenefitGroup(item.group)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Choose a group for your own benefit',
          path: ['group'],
        });
      }
    } else if (!isBenefitKey(item.key)) {
      ctx.addIssue({ code: 'custom', message: `Unknown benefit: ${item.key}`, path: ['key'] });
    }
  });

const benefitList = z
  .array(benefitItemSchema)
  .max(BENEFIT_LIMITS.items, `At most ${BENEFIT_LIMITS.items} benefits`);

/** A company's list (the profile editor, onboarding and the staff editor) */
export const companyBenefitItemsSchema = benefitList.transform((items) => cleanBenefitItems(items));

/**
 * A job's list (the three job forms). Work from home, hybrid and work from
 * anywhere are the job's Work Mode, so they're left out.
 */
export const jobBenefitItemsSchema = benefitList.transform((items) =>
  cleanBenefitItems(items, { forJob: true })
);

/** The benefits that matter to a candidate (D12): at most 10, job items only */
export const preferredBenefitsSchema = z
  .array(z.string().refine(isJobBenefitKey, { message: 'Unknown benefit' }))
  .max(BENEFIT_LIMITS.preferred, `Pick at most ${BENEFIT_LIMITS.preferred} benefits`)
  .transform((keys) => cleanPreferredBenefits(keys));
