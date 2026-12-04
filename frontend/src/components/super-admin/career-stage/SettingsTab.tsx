'use client';

/**
 * The career-stage features' settings (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md §9.2): a switch per feature,
 * the jobs a pay figure needs, how long the cards' numbers are kept, and how
 * far "walk-ins near you" reaches. A feature switched off stops showing;
 * nothing a candidate saved is lost. Changes are audited.
 */

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Switch from '@/components/ui/Switch';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import {
  careerStageAdmin,
  STAGE_FEATURE_SWITCHES,
  type StageFeatureSwitch,
  type StageSettings,
} from '@/services/career-stage-admin.service';

const SWITCH_TEXT: Record<StageFeatureSwitch, { label: string; hint: string }> = {
  stageLists: {
    label: 'Job lists for each stage',
    hint: 'Open to freshers, at your level, takes your notice, open to your degree or batch, welcomes a career break.',
  },
  skillsCard: {
    label: 'What jobs at your stage ask for',
    hint: 'The skills card on the dashboard (free).',
  },
  fresherCompanies: {
    label: 'Companies hiring freshers near you',
    hint: 'The companies card for freshers (free).',
  },
  walkIns: { label: 'Walk-in drives near you', hint: 'The walk-ins card on the dashboard (free).' },
  payInsights: {
    label: 'Pay for your role',
    hint: 'The pay card and the hint by expected salary (free), and Premium’s Pay insights.',
  },
  stageAlerts: {
    label: 'Stage alerts (Premium)',
    hint: 'Off: they wait, and can’t be turned on. Back on, they run again.',
  },
  stageCoach: {
    label: 'Skills that open jobs, next-level roles (Premium)',
    hint: 'The Fresher and Career-move toolkits’ matching card.',
  },
  projectBriefs: {
    label: 'Project briefs (Premium)',
    hint: 'A project to prove each missing skill (approved briefs only).',
  },
  interviewPrep: {
    label: 'Interview prep (Premium)',
    hint: 'First-job questions and the “tell me about yourself” draft (approved questions only).',
  },
  anonymousProfile: {
    label: 'Anonymous profile (Premium)',
    hint: 'For experienced candidates, never freshers. Off: no one new can turn it on. Those who have it keep it.',
  },
};

export default function SettingsTab() {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canEdit = can(PERM.CAREER_SETTINGS_EDIT);
  const { data } = useQuery({
    queryKey: ['super-admin', 'career-stage', 'settings'],
    queryFn: () => careerStageAdmin.settings(),
  });
  const [draft, setDraft] = useState<StageSettings | null>(null);
  const [base, setBase] = useState<StageSettings | undefined>(undefined);
  if (data && base !== data) {
    setBase(data);
    setDraft(data);
  }
  const save = useMutation({
    mutationFn: (s: StageSettings) => careerStageAdmin.saveSettings(s),
    onSuccess: (s) => {
      qc.setQueryData(['super-admin', 'career-stage', 'settings'], s);
      showToast.success('Settings saved');
    },
    onError: () => showToast.error('Could not save. Check the numbers and try again.'),
  });
  if (!draft) return <p className="text-sm text-[var(--text-muted)]">Loading…</p>;
  const changed = JSON.stringify(draft) !== JSON.stringify(data);

  return (
    <div className="space-y-4">
      <Card>
        <h3 className="font-semibold text-[var(--text)]">Features</h3>
        <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
          A feature switched off stops showing and stops working. Nothing a candidate saved is lost.
        </p>
        <ul className="mt-3 divide-y divide-[var(--border)]">
          {STAGE_FEATURE_SWITCHES.map((k) => (
            <li key={k} className="flex items-start justify-between gap-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[var(--text)]">{SWITCH_TEXT[k].label}</p>
                <p className="text-xs text-[var(--text-muted)]">{SWITCH_TEXT[k].hint}</p>
              </div>
              <Switch
                checked={draft.enabled[k]}
                disabled={!canEdit}
                onChange={(e) =>
                  setDraft({ ...draft, enabled: { ...draft.enabled, [k]: e.target.checked } })
                }
                aria-label={SWITCH_TEXT[k].label}
              />
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <h3 className="font-semibold text-[var(--text)]">Limits</h3>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <Input
            label="Jobs a pay figure needs"
            type="number"
            min={10}
            max={200}
            disabled={!canEdit}
            value={String(draft.payMinJobs)}
            onChange={(e) => setDraft({ ...draft, payMinJobs: Number(e.target.value) || 0 })}
            helperText="10–200. Fewer jobs than this: no pay figure is shown."
          />
          <Input
            label="Keep the cards’ numbers (hours)"
            type="number"
            min={1}
            max={72}
            disabled={!canEdit}
            value={String(draft.cacheHours)}
            onChange={(e) => setDraft({ ...draft, cacheHours: Number(e.target.value) || 0 })}
            helperText="1–72. Shorter is fresher, and more work for search."
          />
          <Input
            label="Walk-ins near you (km)"
            type="number"
            min={5}
            max={100}
            disabled={!canEdit}
            value={String(draft.walkInKm)}
            onChange={(e) => setDraft({ ...draft, walkInKm: Number(e.target.value) || 0 })}
            helperText="5–100 km from the candidate."
          />
        </div>
      </Card>
      {canEdit && (
        <div className="flex justify-end">
          <Button
            leftIcon={<Save className="h-4 w-4" />}
            disabled={!changed}
            isLoading={save.isPending}
            onClick={() => save.mutate(draft)}
          >
            Save settings
          </Button>
        </div>
      )}
    </div>
  );
}
