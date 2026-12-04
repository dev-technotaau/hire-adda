import BenefitPicker from '@/components/benefits/BenefitPicker';
import type { EmployerProfileSectionProps } from './types';

/**
 * The profile's Benefits step (28 Nov 2026; docs/benefits-and-job-fields/PLAN.md
 * section 4, D11): what the company offers everyone, picked from the
 * catalogue (health, care, time off, pay, savings, loans, allowances, work
 * style, learning, food, amenities, facilities, stay, legal, culture), with
 * a note on any item and the company's own in any group. It replaces the old
 * "Benefits & Perks" chips and "Perks by category": what was typed there is
 * folded in when the profile opens (lib/company-profile-form.ts), so nothing
 * is lost. The employer profile page and the staff editor both use it.
 */
export default function BenefitsSection({ form, updateField }: EmployerProfileSectionProps) {
  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-sm font-semibold text-[var(--text)]">What you offer everyone</h3>
        <p className="mt-1 text-xs text-[var(--text-muted)]">
          Tick what your company gives all its people. These show on your company page and on each
          of your jobs (not on confidential jobs or jobs for a client). Add a note to any item, or
          your own in any group.
        </p>
      </div>
      <BenefitPicker
        value={form.benefitItems ?? []}
        onChange={(items) => updateField('benefitItems', items)}
      />
    </div>
  );
}
