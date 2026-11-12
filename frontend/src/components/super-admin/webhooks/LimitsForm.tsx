'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { showToast } from '@/components/ui/Toast';
import { errorText, scheduleText } from '@/components/integrations/shared';
import { apiFieldErrors } from '@/lib/form-errors';
import { superAdminWebhooksService as svc } from '@/services/super-admin-webhooks.service';
import type { WebhookSettings } from '@/types/webhook';

/**
 * The limits every company's webhooks and API keys work within (Super Admin
 * → Webhooks → Limits), 11 Nov 2026. They keep one broken receiver from
 * slowing everyone, and our servers from sending floods of requests.
 */

type Path = [keyof WebhookSettings, string];

const FIELDS: Array<{ group: string; items: Array<{ path: Path; label: string; help: string }> }> =
  [
    {
      group: 'Webhook URLs',
      items: [
        {
          path: ['limits', 'maxEndpointsPerCompany'],
          label: 'URLs per company',
          help: '1–50',
        },
        {
          path: ['limits', 'perEndpointPerMinute'],
          label: 'Messages a minute to one URL',
          help: 'More wait for the next minute',
        },
        {
          path: ['limits', 'perCompanyPerMinute'],
          label: 'Messages a minute for one company',
          help: 'Over all its URLs',
        },
        {
          path: ['limits', 'globalPerMinute'],
          label: 'Messages a minute, all companies',
          help: 'The ceiling on what our servers send',
        },
        { path: ['limits', 'testsPerHour'], label: 'Test messages an hour', help: 'Per company' },
        { path: ['limits', 'resendsPerHour'], label: 'Resends an hour', help: 'Per company' },
      ],
    },
    {
      group: 'Delivery',
      items: [
        {
          path: ['delivery', 'maxAttempts'],
          label: 'Attempts before a delivery fails',
          help: '1–12; 8 covers about a day',
        },
        {
          path: ['delivery', 'autoDisableAfterFailures'],
          label: 'Failures in a row that switch a URL off',
          help: 'The company is told',
        },
        {
          path: ['delivery', 'timeoutSeconds'],
          label: 'Seconds a receiver has to answer',
          help: '3–30',
        },
        {
          path: ['retention', 'deliveryDays'],
          label: 'Days deliveries are kept',
          help: 'With what was sent',
        },
      ],
    },
    {
      group: 'API keys',
      items: [
        { path: ['apiKeys', 'maxPerCompany'], label: 'Active keys per company', help: '1–50' },
        {
          path: ['apiKeys', 'requestsPerMinute'],
          label: 'Requests a minute per key',
          help: '10–6000',
        },
      ],
    },
  ];

const read = (s: WebhookSettings, [group, key]: Path) =>
  String((s[group] as Record<string, number>)[key] ?? '');

export default function LimitsForm({
  settings,
  retryScheduleMinutes,
  canEdit,
}: {
  settings: WebhookSettings;
  retryScheduleMinutes: number[];
  canEdit: boolean;
}) {
  const qc = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      FIELDS.flatMap((g) => g.items).map((f) => [f.path.join('.'), read(settings, f.path)]),
    ),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setErrors({});
    const patch: Record<string, Record<string, number>> = {};
    for (const f of FIELDS.flatMap((g) => g.items)) {
      const key = f.path.join('.');
      const n = Number(values[key]);
      if (!Number.isInteger(n)) {
        setErrors({ [f.path[1]]: 'A whole number' });
        return;
      }
      patch[f.path[0]] = { ...(patch[f.path[0]] ?? {}), [f.path[1]]: n };
    }
    setSaving(true);
    try {
      await svc.saveSettings(patch as unknown as Partial<WebhookSettings>);
      showToast.success('Limits saved');
      qc.invalidateQueries({ queryKey: ['sa-webhooks'] });
    } catch (err) {
      const fields = apiFieldErrors(err);
      if (Object.keys(fields).length) setErrors(fields);
      else showToast.error(errorText(err, 'Couldn’t save the limits'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <div className="space-y-6">
        {FIELDS.map((g) => (
          <fieldset key={g.group}>
            <legend className="mb-2 text-sm font-semibold text-[var(--text)]">{g.group}</legend>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {g.items.map((f) => {
                const key = f.path.join('.');
                return (
                  <Input
                    key={key}
                    type="number"
                    label={f.label}
                    helperText={f.help}
                    value={values[key] ?? ''}
                    onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                    error={errors[f.path[1]]}
                    disabled={!canEdit}
                  />
                );
              })}
            </div>
          </fieldset>
        ))}
        <p className="text-xs text-[var(--text-muted)]">
          Retries go after {scheduleText(retryScheduleMinutes)}.
        </p>
        {canEdit && (
          <div className="flex justify-end">
            <Button onClick={save} isLoading={saving}>
              Save limits
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
