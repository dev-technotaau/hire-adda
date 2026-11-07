'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Radio, Send } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Switch from '@/components/ui/Switch';
import Badge from '@/components/ui/Badge';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import { auditService } from '@/services/audit.service';
import type { AuditSettings, AuditSettingsResponse } from '@/types/audit';

const errorText = (err: unknown) =>
  (err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error
    ?.message ?? 'That did not work.';

/** Alert rules and where alerts go; the weekly summary; streaming to a SIEM or BigQuery. */
export default function AuditSettingsPanel() {
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'audit', 'settings'],
    queryFn: () => auditService.settings(),
  });
  if (isLoading || !data) return <Skeleton variant="rect" height={320} />;
  // A new form whenever what is saved changes, starting from it
  return <SettingsForm key={JSON.stringify(data.settings)} data={data} />;
}

function SettingsForm({ data }: { data: AuditSettingsResponse }) {
  const queryClient = useQueryClient();
  const [s, setS] = useState<AuditSettings>(data.settings);
  const [recipients, setRecipients] = useState(data.settings.alerts.recipients.join(', '));

  const save = useMutation({
    mutationFn: (next: AuditSettings) => auditService.updateSettings(next),
    onSuccess: () => {
      showToast.success('Settings saved.');
      queryClient.invalidateQueries({ queryKey: ['admin', 'audit', 'settings'] });
    },
    onError: (err) => showToast.error(errorText(err)),
  });
  const test = useMutation({
    mutationFn: (target: 'alert' | 'stream') => auditService.test(target),
    onSuccess: (r, target) =>
      showToast.success(
        target === 'alert'
          ? 'Test alert sent to the channels turned on.'
          : `Stream test: ${JSON.stringify(r)}`,
      ),
    onError: (err) => showToast.error(errorText(err)),
  });

  const rules = s.alerts.rules;
  const setRules = (patch: Partial<AuditSettings['alerts']['rules']>) =>
    setS({ ...s, alerts: { ...s.alerts, rules: { ...rules, ...patch } } });
  const setChannels = (patch: Partial<AuditSettings['alerts']['channels']>) =>
    setS({ ...s, alerts: { ...s.alerts, channels: { ...s.alerts.channels, ...patch } } });

  const submit = () => {
    const list = recipients
      .split(/[,\s]+/)
      .map((r) => r.trim().toLowerCase())
      .filter(Boolean);
    save.mutate({ ...s, alerts: { ...s.alerts, recipients: list } });
  };

  return (
    <div className="space-y-6">
      <Card>
        <p className="mb-4 flex items-center gap-2 text-sm font-medium text-[var(--text)]">
          <Bell className="h-4 w-4" /> Alerts
        </p>
        <div className="space-y-4">
          <Switch
            label="Raise alerts"
            description="Checked every minute against the entries just written."
            checked={s.alerts.enabled}
            onChange={(e) => setS({ ...s, alerts: { ...s.alerts, enabled: e.target.checked } })}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Switch
              label="New staff accounts"
              checked={rules.newStaffAccount}
              onChange={(e) => setRules({ newStaffAccount: e.target.checked })}
            />
            <Switch
              label="Staff permissions or roles changed"
              checked={rules.permissionGrant}
              onChange={(e) => setRules({ permissionGrant: e.target.checked })}
            />
            <Switch
              label="Staff two-factor turned off"
              checked={rules.staffMfaDisabled}
              onChange={(e) => setRules({ staffMfaDisabled: e.target.checked })}
            />
            <Switch
              label="Settings changed"
              checked={rules.settingsChange}
              onChange={(e) => setRules({ settingsChange: e.target.checked })}
            />
            <Switch
              label="Integrity: changed entries, chain breaks, gaps, failed writes"
              checked={rules.integrity}
              onChange={(e) => setRules({ integrity: e.target.checked })}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Switch
              label="Bursts of failed sign-ins"
              checked={rules.failedSignInBurst.enabled}
              onChange={(e) =>
                setRules({
                  failedSignInBurst: { ...rules.failedSignInBurst, enabled: e.target.checked },
                })
              }
            />
            <Input
              type="number"
              min={1}
              label="Failures"
              value={String(rules.failedSignInBurst.threshold)}
              onChange={(e) =>
                setRules({
                  failedSignInBurst: {
                    ...rules.failedSignInBurst,
                    threshold: Number(e.target.value) || 1,
                  },
                })
              }
            />
            <Input
              type="number"
              min={1}
              label="Within (minutes)"
              value={String(rules.failedSignInBurst.minutes)}
              onChange={(e) =>
                setRules({
                  failedSignInBurst: {
                    ...rules.failedSignInBurst,
                    minutes: Number(e.target.value) || 1,
                  },
                })
              }
            />
            <Switch
              label="Bulk deletions"
              checked={rules.bulkDeletion.enabled}
              onChange={(e) =>
                setRules({ bulkDeletion: { ...rules.bulkDeletion, enabled: e.target.checked } })
              }
            />
            <Input
              type="number"
              min={1}
              label="Records (in one go, or by one person in 10 minutes)"
              value={String(rules.bulkDeletion.threshold)}
              onChange={(e) =>
                setRules({
                  bulkDeletion: { ...rules.bulkDeletion, threshold: Number(e.target.value) || 1 },
                })
              }
            />
            <div />
            <Switch
              label="Large exports of personal data (and every audit trail export)"
              checked={rules.bulkExport.enabled}
              onChange={(e) =>
                setRules({ bulkExport: { ...rules.bulkExport, enabled: e.target.checked } })
              }
            />
            <Input
              type="number"
              min={1}
              label="Rows"
              value={String(rules.bulkExport.threshold)}
              onChange={(e) =>
                setRules({
                  bulkExport: { ...rules.bulkExport, threshold: Number(e.target.value) || 1 },
                })
              }
            />
          </div>

          <div className="border-t border-[var(--border)] pt-4">
            <p className="mb-2 text-sm font-medium text-[var(--text)]">Where alerts go</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Switch
                label="In the app (super admins)"
                checked={s.alerts.channels.inApp}
                onChange={(e) => setChannels({ inApp: e.target.checked })}
              />
              <Switch
                label="Email (super admins and the addresses below)"
                checked={s.alerts.channels.email}
                onChange={(e) => setChannels({ email: e.target.checked })}
              />
              <Switch
                label="Slack"
                description={
                  data.channels.slack
                    ? data.channels.slackCritical
                      ? 'Critical alerts go to the critical channel.'
                      : undefined
                    : 'No Slack webhook is set on the server.'
                }
                checked={s.alerts.channels.slack}
                onChange={(e) => setChannels({ slack: e.target.checked })}
              />
              <Switch
                label="Discord"
                description={
                  data.channels.discord ? undefined : 'No Discord webhook is set on the server.'
                }
                checked={s.alerts.channels.discord}
                onChange={(e) => setChannels({ discord: e.target.checked })}
              />
            </div>
            <div className="mt-3">
              <Input
                label="More email addresses (comma separated)"
                value={recipients}
                onChange={(e) => setRecipients(e.target.value)}
                placeholder="security@hireadda.in"
              />
            </div>
          </div>
          <div className="border-t border-[var(--border)] pt-4">
            <Switch
              label="Weekly summary"
              description="Mondays at 09:00 IST: the week's entries, failures, alerts, exports, settings changes and integrity."
              checked={s.weeklySummary.enabled}
              onChange={(e) => setS({ ...s, weeklySummary: { enabled: e.target.checked } })}
            />
          </div>
        </div>
      </Card>

      <Card>
        <p className="mb-1 flex items-center gap-2 text-sm font-medium text-[var(--text)]">
          <Radio className="h-4 w-4" /> Streaming
        </p>
        <p className="mb-4 text-xs text-[var(--text-secondary)]">
          Every entry, within a minute of being written, to a SIEM or webhook (signed with
          HMAC-SHA256) and to BigQuery. The addresses and secret are set on the server.
        </p>
        <div className="space-y-3">
          <Switch
            label="Stream the audit trail"
            checked={s.stream.enabled}
            onChange={(e) => setS({ ...s, stream: { ...s.stream, enabled: e.target.checked } })}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Switch
              label="SIEM or webhook"
              description={
                data.stream.webhook
                  ? data.stream.signed
                    ? 'Set, and signed.'
                    : 'Set, but not signed: add AUDIT_STREAM_WEBHOOK_SECRET.'
                  : 'AUDIT_STREAM_WEBHOOK_URL is not set.'
              }
              checked={s.stream.webhook}
              onChange={(e) => setS({ ...s, stream: { ...s.stream, webhook: e.target.checked } })}
            />
            <Switch
              label="BigQuery"
              description={
                data.stream.bigquery ? 'Set.' : 'AUDIT_STREAM_BIGQUERY_TABLE is not set.'
              }
              checked={s.stream.bigquery}
              onChange={(e) => setS({ ...s, stream: { ...s.stream, bigquery: e.target.checked } })}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {(data.stream.webhook || data.stream.bigquery) && (
              <Badge variant={s.stream.enabled ? 'success' : 'neutral'} size="sm">
                {s.stream.enabled ? 'On' : 'Off'}
              </Badge>
            )}
          </div>
        </div>
      </Card>

      <div className="flex flex-wrap gap-2">
        <Button isLoading={save.isPending} onClick={submit}>
          Save settings
        </Button>
        <Button
          variant="outline"
          isLoading={test.isPending && test.variables === 'alert'}
          onClick={() => test.mutate('alert')}
        >
          <Send className="h-4 w-4" /> Send a test alert
        </Button>
        {(data.stream.webhook || data.stream.bigquery) && (
          <Button
            variant="outline"
            isLoading={test.isPending && test.variables === 'stream'}
            onClick={() => test.mutate('stream')}
          >
            <Radio className="h-4 w-4" /> Test streaming
          </Button>
        )}
      </div>
    </div>
  );
}
