'use client';

import Switch from '@/components/ui/Switch';
import { directHrBlocker } from '@/lib/hr-contact';
import type { CreateJobRequest } from '@/types/job';

interface DirectHrContactFieldProps {
  /** The form's current values, which decide whether the switch is live. */
  form: Pick<
    CreateJobRequest,
    'isWalkIn' | 'applyMethod' | 'urgencyLevel' | 'educationRequired' | 'isConfidential'
  >;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/**
 * The per-job "Call HR / WhatsApp HR" switch on the job forms. States who can
 * see the number and, once switched on, whether this job qualifies, since the
 * fields that decide it (walk-in, urgency, education, confidential) sit on
 * other parts of the form.
 */
export default function DirectHrContactField({
  form,
  checked,
  onChange,
}: DirectHrContactFieldProps) {
  const blocker = checked ? directHrBlocker(form) : null;

  return (
    <div className="space-y-2 rounded-lg border border-[var(--border)] p-4">
      <Switch
        id="allow-direct-hr-contact"
        label="Let candidates call or WhatsApp HR"
        description="Adds Call HR and WhatsApp HR buttons to the job page. They use this job's contact mobile number, or your company's."
        checked={checked}
        onChange={() => onChange(!checked)}
      />
      <p className="text-xs text-[var(--text-muted)]">
        For walk-in, urgent and entry-level jobs. Only logged-in candidates on a paid plan can see
        the number, and every view is logged and limited per day.
      </p>
      {blocker && (
        <p className="text-xs font-medium text-[var(--warning-dark)]">
          Not showing on this job yet: {blocker}
        </p>
      )}
    </div>
  );
}
