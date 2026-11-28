/**
 * Asked before a PDF is made (27 Nov 2026; docs/candidate-career-stage/PLAN.md
 * decision D3): a check that isn't done and carries `confirm` (an experienced
 * candidate's resume with no job on it) asks first, and never blocks: the
 * candidate may make it anyway.
 */
import { confirmDialog } from '@/components/ui/dialog-service';
import type { ResumeCheck } from '@/types/resume-checkup';

/** True to go ahead: nothing to ask, or the candidate chose to */
export async function confirmBeforeGenerate(checks: ResumeCheck[] | undefined): Promise<boolean> {
  const ask = checks?.find((c) => !c.done && c.confirm);
  if (!ask?.confirm) return true;
  return confirmDialog({
    title: 'Make your resume anyway?',
    message: ask.confirm,
    confirmLabel: 'Make it anyway',
    variant: 'warning',
  });
}
