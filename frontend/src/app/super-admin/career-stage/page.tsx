'use client';

/**
 * The super admin's Career stage page (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md §9.2): the career content
 * (project briefs for freshers' missing skills, first-job interview
 * questions) drafted, reviewed and approved here, and the career-stage
 * features' settings.
 */

import { GraduationCap } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Tabs from '@/components/ui/Tabs';
import ContentTab from '@/components/super-admin/career-stage/ContentTab';
import SettingsTab from '@/components/super-admin/career-stage/SettingsTab';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { useUrlParam } from '@/hooks/use-url-state';

export default function CareerStagePage() {
  const { can } = usePermissions();
  const tabs = [
    ...(can(PERM.CAREER_CONTENT_VIEW)
      ? [
          { key: 'briefs', label: 'Project briefs' },
          { key: 'questions', label: 'Interview questions' },
        ]
      : []),
    ...(can(PERM.CAREER_SETTINGS_VIEW) ? [{ key: 'settings', label: 'Settings' }] : []),
  ];
  const keys = tabs.map((t) => t.key);
  const [tab, setTab] = useUrlParam<string>('tab', keys[0] ?? 'briefs', [
    'briefs',
    'questions',
    'settings',
  ]);
  const active = keys.includes(tab) ? tab : keys[0];

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredAnyPermission={[PERM.CAREER_CONTENT_VIEW, PERM.CAREER_SETTINGS_VIEW]}
    >
      <div className="space-y-4">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
          <GraduationCap className="text-primary h-6 w-6" /> Career Stage
        </h1>
        <p className="max-w-3xl text-sm text-[var(--text-muted)]">
          What freshers and experienced candidates get for their stage. The project briefs and
          interview questions are written as drafts for review: only approved ones reach candidates,
          and every change is recorded in the audit log.
        </p>
        <Tabs tabs={tabs} activeTab={active} onChange={setTab} />
        {active === 'briefs' && <ContentTab kind="PROJECT_BRIEF" />}
        {active === 'questions' && <ContentTab kind="INTERVIEW_QUESTION" />}
        {active === 'settings' && <SettingsTab />}
      </div>
    </DashboardLayout>
  );
}
