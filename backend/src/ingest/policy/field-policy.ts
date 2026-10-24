import { z } from 'zod';
import type { SourcePolicy } from './source-policy';

/**
 * Field publish policy: what goes into a public external job (free-routes §3.14)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Set per route and per source (`JobFieldPolicy`), overridable per record
 * (`ExternalJobLink.overrides.fields`), always within the licence: the full
 * description only when the source may show full text, the logo only when it
 * may be re-hosted.
 */

export const fieldPolicySchema = z.object({
  /** FULL text, or a SNIPPET with a link to the posting */
  description: z.enum(['FULL', 'SNIPPET']),
  salary: z.boolean(),
  logo: z.boolean(),
  skills: z.boolean(),
  experience: z.boolean(),
  education: z.boolean(),
  requirements: z.boolean(),
  benefits: z.boolean(),
});

export type FieldPolicy = z.infer<typeof fieldPolicySchema>;
export const fieldPolicyPatchSchema = fieldPolicySchema.partial().strict();
export type FieldPolicyPatch = z.infer<typeof fieldPolicyPatchSchema>;

export const DEFAULT_FIELD_POLICY: FieldPolicy = {
  description: 'FULL',
  salary: true,
  logo: true,
  skills: true,
  experience: true,
  education: true,
  requirements: true,
  benefits: true,
};

/** Characters of plain text a snippet keeps. */
export const SNIPPET_CHARS = 320;

function parsePatch(value: unknown): FieldPolicyPatch {
  const parsed = fieldPolicyPatchSchema.safeParse(value ?? {});
  return parsed.success ? parsed.data : {};
}

/**
 * The effective field policy: default ← route ← source ← record, then capped
 * by the source's licence permissions.
 */
export function resolveFieldPolicy(args: {
  route?: unknown;
  source?: unknown;
  record?: unknown;
  policy: SourcePolicy;
}): FieldPolicy {
  const out: FieldPolicy = {
    ...DEFAULT_FIELD_POLICY,
    ...parsePatch(args.route),
    ...parsePatch(args.source),
    ...parsePatch(args.record),
  };
  if (!args.policy.permissions.displayFullText) out.description = 'SNIPPET';
  if (!args.policy.permissions.allowLogo) out.logo = false;
  return out;
}
