'use client';

import { PERM } from '@/constants/permissions';
import { XjPage } from '@/components/super-admin/external-jobs/ui';
import { RecordsPanel } from '@/components/super-admin/external-jobs/RecordsPanel';

/** The published external jobs with their reach (master §9.12). */
export default function LiveJobsPage() {
  return (
    <XjPage
      title="Live jobs"
      description="Published external jobs and the soft-hidden ones, with views, saves, reports and apply clicks. Hide, pin, re-check or blocklist one; lock fields and override them on its record."
      permission={PERM.EXTERNAL_JOBS_JOBS_VIEW}
    >
      <RecordsPanel mode="live" />
    </XjPage>
  );
}
