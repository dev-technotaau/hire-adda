'use client';

import { PERM } from '@/constants/permissions';
import { XjPage } from '@/components/super-admin/external-jobs/ui';
import { RecordsPanel } from '@/components/super-admin/external-jobs/RecordsPanel';

/** Every fetched record with its versions (free-routes §3.14). */
export default function WarehousePage() {
  return (
    <XjPage
      title="Warehouse"
      description="Every record a source fetched, in every state, before and after publishing. Open one for its raw item, normalised job, versions and decisions; act on many at once with the checkboxes."
      permission={PERM.EXTERNAL_JOBS_WAREHOUSE_VIEW}
    >
      <RecordsPanel mode="warehouse" />
    </XjPage>
  );
}
