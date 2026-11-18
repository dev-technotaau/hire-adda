import { AppError } from '../middleware/error';

/**
 * A list filter's value from a query string, as its enum spells it, or
 * undefined when none was asked. Spelling aside ("on-site", "Onsite" for
 * ON_SITE), a value the enum doesn't have is refused by name (400).
 *
 * The Recommendations page sent On-site as "ONSITE" (the enum's is ON_SITE)
 * and the raw value reached Prisma: a PrismaClientValidationError on every such
 * request (18 Nov 2026).
 */
export function enumFilter<T extends string>(
  raw: unknown,
  values: Record<string, T>,
  what: string
): T | undefined {
  if (typeof raw !== 'string' || raw.trim() === '') return undefined;
  const squash = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const wanted = squash(raw);
  const value = Object.values(values).find((v) => squash(v) === wanted);
  if (!value) throw new AppError(`Unknown ${what}: ${raw.slice(0, 40)}`, 400, 'VALIDATION_ERROR');
  return value;
}
