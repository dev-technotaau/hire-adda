import { z } from 'zod';
import {
  PlanCategory,
  PlanBillingCycle,
  PlanStatus,
  PlanFeatureKind,
  ResourceUnit,
} from '@prisma/client';

export const planCodeSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[A-Z0-9_]+$/, 'Plan code must be uppercase alphanumeric with underscores');

export const planSlugSchema = z
  .string()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9-]+$/, 'Slug must be lowercase, hyphenated alphanumerics');

export const planFeatureSchema = z.object({
  key: z
    .string()
    .min(2)
    .max(80)
    .regex(/^[a-z][a-z0-9_.]*$/, 'Feature key must start with a letter, lowercase'),
  label: z.string().min(1).max(160),
  kind: z.enum(PlanFeatureKind).default('BOOLEAN'),
  countableLimit: z.number().int().nonnegative().nullable().optional(),
  enumValue: z.string().max(120).nullable().optional(),
  textValue: z.string().max(500).nullable().optional(),
  included: z.boolean().default(true),
  displayOrder: z.number().int().default(100),
  description: z.string().max(500).nullable().optional(),
});

export const planResourceSchema = z.object({
  unit: z.enum(ResourceUnit),
  quantity: z.number().int().nonnegative(),
  perPeriodReset: z.boolean().default(true),
  carryForwardCap: z.number().int().nonnegative().nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});

/** A longer option of the plan (services/plan-terms.ts, which checks it against the plan) */
export const planTermSchema = z.object({
  months: z.number().int().min(2).max(24),
  validityDays: z.number().int().positive().max(3650),
  pricePaise: z.number().int().positive(),
  isActive: z.boolean().default(true),
});

/**
 * A plan's fields, with nothing filled in for one that wasn't sent. An edit
 * uses these as they are: Zod 4 applies a default inside an optional field
 * too, so an edit made from the schema below arrived with `features: []` and
 * `resources: []`, and saving any change to a plan removed all of both.
 */
const planFields = {
  code: planCodeSchema,
  name: z.string().min(2).max(120),
  slug: planSlugSchema.optional(),
  category: z.enum(PlanCategory),
  billingCycle: z.enum(PlanBillingCycle),
  basePricePaise: z.number().int().nonnegative(),
  currency: z.string().length(3),
  gstRatePercent: z.number().int().min(0).max(40),
  gstInclusive: z.boolean(),
  hsnCode: z.string().max(16),
  validityDays: z.number().int().positive().nullable().optional(),
  trialDays: z.number().int().nonnegative(),
  displayOrder: z.number().int(),
  highlight: z.boolean(),
  badgeText: z.string().max(64).nullable().optional(),
  shortDescription: z.string().max(280).nullable().optional(),
  descriptionHtml: z.string().max(20000).nullable().optional(),
  status: z.enum(PlanStatus),
  isPublic: z.boolean(),
  isCustom: z.boolean(),
  requiresQuote: z.boolean(),
  razorpayPlanId: z.string().max(80).nullable().optional(),
  features: z.array(planFeatureSchema).max(50),
  resources: z.array(planResourceSchema).max(30),
  terms: z.array(planTermSchema).max(6),
  metadata: z.unknown().optional(),
};

export const createPlanSchema = z.object({
  ...planFields,
  currency: planFields.currency.default('INR'),
  gstRatePercent: planFields.gstRatePercent.default(18),
  gstInclusive: planFields.gstInclusive.default(true),
  hsnCode: planFields.hsnCode.default('998314'),
  trialDays: planFields.trialDays.default(0),
  displayOrder: planFields.displayOrder.default(100),
  highlight: planFields.highlight.default(false),
  status: planFields.status.default('DRAFT'),
  isPublic: planFields.isPublic.default(true),
  isCustom: planFields.isCustom.default(false),
  requiresQuote: planFields.requiresQuote.default(false),
  features: planFields.features.default([]),
  resources: planFields.resources.default([]),
  terms: planFields.terms.default([]),
});

/**
 * Optimistic-concurrency token: the `updatedAt` the editor loaded.
 *
 * MUST be declared on the schema. Zod strips unknown keys on parse, and
 * `validate()` reassigns `req.body` to the parsed result — so an
 * undeclared `expectedUpdatedAt` was silently removed before the
 * controller saw it, and `assertUnmodified` read it as "caller opted
 * out". The whole stale-write check was inert.
 */
const expectedUpdatedAt = z.string().datetime({ offset: true }).optional();

export const updatePlanSchema = z.object(planFields).partial().extend({ expectedUpdatedAt });

export const planCatalogQuerySchema = z.object({
  category: z.enum(PlanCategory).optional(),
  status: z.enum(PlanStatus).optional(),
  isPublic: z
    .union([z.boolean(), z.literal('true'), z.literal('false')])
    .transform((v) => v === true || v === 'true')
    .optional(),
  includeArchived: z
    .union([z.boolean(), z.literal('true'), z.literal('false')])
    .transform((v) => v === true || v === 'true')
    .optional(),
});

export type CreatePlanBody = z.infer<typeof createPlanSchema>;
export type UpdatePlanBody = z.infer<typeof updatePlanSchema>;
export type PlanCatalogQuery = z.infer<typeof planCatalogQuerySchema>;
