'use client';

/**
 * Help desk settings (SystemConfig "support.settings"): business hours,
 * service levels, the resolution survey, auto-close, assignment, alerts,
 * auto-replies and hiring enquiry routing. Changes apply within 30 seconds.
 */

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save, X } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Checkbox from '@/components/ui/Checkbox';
import Spinner from '@/components/ui/Spinner';
import { showToast } from '@/components/ui/Toast';
import { ticketService } from '@/services/ticket.service';
import { hiringEnquiryService } from '@/services/hiring-enquiry.service';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { QUERY_KEYS } from '@/constants/config';
import { cn } from '@/lib/utils';
import { TICKET_PRIORITY_LABELS } from '@/types/ticket';
import type { SupportSettings, TicketPriority } from '@/types/ticket';
import type { ApiError } from '@/types/api';
import TimePicker from '@/components/ui/TimePicker';
import DatePicker from '@/components/ui/DatePicker';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const PRIORITIES: TicketPriority[] = ['URGENT', 'HIGH', 'MEDIUM', 'LOW'];
const TIMEZONES = [
  'Asia/Kolkata',
  'Asia/Dubai',
  'Asia/Singapore',
  'Europe/London',
  'America/New_York',
  'UTC',
].map((t) => ({ value: t, label: t }));

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <h2 className="text-base font-semibold text-[var(--text)]">{title}</h2>
      <p className="mt-0.5 mb-4 text-sm text-[var(--text-muted)]">{description}</p>
      <div className="space-y-4">{children}</div>
    </Card>
  );
}

const emails = (s: string) =>
  s
    .split(/[,\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);

export default function HelpDeskSettingsPage() {
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canEdit = can(PERM.SUPPORT_SETTINGS_EDIT);
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.TICKETS.SETTINGS,
    queryFn: () => ticketService.getSettings(),
  });
  const { data: agentsData } = useQuery({
    queryKey: QUERY_KEYS.TICKETS.AGENTS,
    queryFn: () => ticketService.listAgents(),
    retry: false,
  });
  const { data: teamData } = useQuery({
    queryKey: QUERY_KEYS.HIRING_ENQUIRIES.TEAM,
    queryFn: () => hiringEnquiryService.team(),
    retry: false,
    enabled: can(PERM.SUPPORT_ENQUIRIES_VIEW),
  });
  const [s, setS] = useState<SupportSettings | null>(null);
  const [holiday, setHoliday] = useState('');
  const [alertEmails, setAlertEmails] = useState('');
  const [enquiryEmails, setEnquiryEmails] = useState('');

  useEffect(() => {
    if (!data?.data?.settings) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setS(data.data.settings);
    setAlertEmails(data.data.settings.alerts.extraEmails.join(', '));
    setEnquiryEmails(data.data.settings.enquiries.extraEmails.join(', '));
  }, [data]);

  const save = useMutation({
    mutationFn: () =>
      ticketService.updateSettings({
        ...s!,
        alerts: { ...s!.alerts, extraEmails: emails(alertEmails) },
        enquiries: { ...s!.enquiries, extraEmails: emails(enquiryEmails) },
      }),
    onSuccess: (res) => {
      queryClient.setQueryData(QUERY_KEYS.TICKETS.SETTINGS, (old: typeof data) =>
        old ? { ...old, data: { ...old.data, settings: res.data.settings } } : old,
      );
      showToast.success('Settings saved');
    },
    onError: (err) => {
      const e = err as unknown as ApiError & { errors?: Array<{ field: string; message: string }> };
      const first = Array.isArray(e.errors) ? e.errors[0] : undefined;
      showToast.error(
        e?.message || "Settings couldn't be saved",
        first ? `${first.field}: ${first.message}` : undefined,
      );
    },
  });

  const agentOptions = (agentsData?.data ?? []).map((a) => ({
    value: a.id,
    label: `${a.firstName || ''} ${a.lastName || ''}`.trim() || a.email,
  }));
  const teamOptions = [
    { value: '', label: 'Nobody (unassigned)' },
    ...(teamData?.data ?? []).map((a) => ({
      value: a.id,
      label: `${a.firstName || ''} ${a.lastName || ''}`.trim() || a.email,
    })),
  ];

  if (isLoading || !s) {
    return (
      <DashboardLayout
        requiredRole={['ADMIN', 'SUPER_ADMIN']}
        requiredPermission={PERM.SUPPORT_SETTINGS_VIEW}
      >
        <div className="flex justify-center py-20">
          <Spinner size="lg" />
        </div>
      </DashboardLayout>
    );
  }

  const set = <K extends keyof SupportSettings>(k: K, v: Partial<SupportSettings[K]>) =>
    setS((cur) => (cur ? { ...cur, [k]: { ...cur[k], ...v } } : cur));
  const hours = (kind: 'firstResponseHours' | 'resolutionHours', p: TicketPriority, v: string) =>
    set('sla', { [kind]: { ...s.sla[kind], [p]: Number(v) } } as Partial<SupportSettings['sla']>);

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission={PERM.SUPPORT_SETTINGS_VIEW}
    >
      <fieldset disabled={!canEdit} className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-[var(--text)]">Help Desk Settings</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              How the help desk runs. Changes apply within 30 seconds.
            </p>
          </div>
          {canEdit && (
            <Button
              leftIcon={<Save className="h-4 w-4" />}
              onClick={() => save.mutate()}
              isLoading={save.isPending}
            >
              Save settings
            </Button>
          )}
        </div>

        <Section
          title="Business hours"
          description="Used for after-hours auto-replies, the 'we'll reply when we open' wording, and business-hours service levels."
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              label="Time zone"
              options={TIMEZONES}
              value={s.businessHours.timezone}
              onChange={(v) => set('businessHours', { timezone: v || 'Asia/Kolkata' })}
              clearable={false}
            />
            <TimePicker
              label="Opens"
              value={s.businessHours.start}
              onChange={(v) => set('businessHours', { start: v })}
              minuteStep={1}
            />
            <TimePicker
              label="Closes"
              value={s.businessHours.end}
              onChange={(v) => set('businessHours', { end: v })}
              minuteStep={1}
            />
          </div>
          <div>
            <span className="mb-1.5 block text-sm font-medium text-[var(--text)]">
              Working days
            </span>
            <div className="flex flex-wrap gap-2">
              {DAYS.map((d, i) => {
                const on = s.businessHours.days.includes(i);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      set('businessHours', {
                        days: on
                          ? s.businessHours.days.filter((x) => x !== i)
                          : [...s.businessHours.days, i].sort(),
                      })
                    }
                    className={cn(
                      'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                      on
                        ? 'border-primary bg-primary text-white'
                        : 'border-[var(--border)] bg-white text-[var(--text-secondary)]',
                    )}
                  >
                    {d}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <span className="mb-1.5 block text-sm font-medium text-[var(--text)]">Holidays</span>
            <div className="flex flex-wrap items-center gap-2">
              {s.businessHours.holidays.map((h) => (
                <span
                  key={h}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-secondary)] px-2.5 py-1 text-xs"
                >
                  {h}
                  <button
                    className="tap-area"
                    type="button"
                    aria-label={`Remove ${h}`}
                    onClick={() =>
                      set('businessHours', {
                        holidays: s.businessHours.holidays.filter((x) => x !== h),
                      })
                    }
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <DatePicker
                value={holiday}
                onChange={setHoliday}
                clearable
                ariaLabel="Holiday to add"
                placeholder="Pick a date"
                inputSize="sm"
                containerClassName="w-40 max-w-full"
              />
              <Button
                size="sm"
                variant="outline"
                disabled={!holiday}
                onClick={() => {
                  if (!s.businessHours.holidays.includes(holiday)) {
                    set('businessHours', {
                      holidays: [...s.businessHours.holidays, holiday].sort(),
                    });
                  }
                  setHoliday('');
                }}
              >
                Add
              </Button>
            </div>
          </div>
        </Section>

        <Section
          title="Service levels"
          description="Targets for the first reply and for resolution. Missed targets are flagged in the queue and the assignee (or the queue) is told."
        >
          <Checkbox
            label="Track service levels"
            checked={s.sla.enabled}
            onChange={(e) => set('sla', { enabled: e.target.checked })}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[var(--text-secondary)]">
                  <th className="py-2 font-medium">Priority</th>
                  <th className="py-2 font-medium">First reply within (hours)</th>
                  <th className="py-2 font-medium">Resolve within (hours)</th>
                </tr>
              </thead>
              <tbody>
                {PRIORITIES.map((p) => (
                  <tr key={p}>
                    <td className="py-1.5 pr-4 text-[var(--text)]">{TICKET_PRIORITY_LABELS[p]}</td>
                    <td className="py-1.5 pr-4">
                      <Input
                        type="number"
                        min={0.25}
                        step={0.25}
                        value={String(s.sla.firstResponseHours[p])}
                        onChange={(e) => hours('firstResponseHours', p, e.target.value)}
                        inputSize="sm"
                      />
                    </td>
                    <td className="py-1.5">
                      <Input
                        type="number"
                        min={0.25}
                        step={0.25}
                        value={String(s.sla.resolutionHours[p])}
                        onChange={(e) => hours('resolutionHours', p, e.target.value)}
                        inputSize="sm"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Checkbox
            label="Count business hours only"
            description="Nights, weekends and holidays don't count"
            checked={s.sla.businessHoursOnly}
            onChange={(e) => set('sla', { businessHoursOnly: e.target.checked })}
          />
          <Checkbox
            label="Tell someone when a target is missed"
            checked={s.sla.notifyOnBreach}
            onChange={(e) => set('sla', { notifyOnBreach: e.target.checked })}
          />
        </Section>

        <Section
          title="Resolution survey"
          description="After a ticket is resolved, the requester gets one question worded for the ticket's topic. A 'Not satisfied' answer reopens the ticket and escalates it."
        >
          <Checkbox
            label="Send the survey"
            checked={s.survey.enabled}
            onChange={(e) => set('survey', { enabled: e.target.checked })}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Wait before sending (minutes)"
              type="number"
              min={0}
              value={String(s.survey.delayMinutes)}
              onChange={(e) => set('survey', { delayMinutes: Number(e.target.value) })}
            />
            <Select
              label="Tell super-admins about"
              options={[
                { value: 'ALL', label: 'Every review' },
                { value: 'NEGATIVE', label: 'Not satisfied reviews only' },
                { value: 'NONE', label: 'No reviews (escalations still go out)' },
              ]}
              value={s.survey.notifySuperAdmins}
              onChange={(v) =>
                set('survey', {
                  notifySuperAdmins: (v || 'ALL') as SupportSettings['survey']['notifySuperAdmins'],
                })
              }
              clearable={false}
            />
          </div>
        </Section>

        <Section
          title="Auto-close"
          description="Keep the queue clean: close resolved tickets after a while, and nudge, then close, tickets waiting on the requester."
        >
          <Checkbox
            label="Close tickets automatically"
            checked={s.autoClose.enabled}
            onChange={(e) => set('autoClose', { enabled: e.target.checked })}
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="Close resolved tickets after (days)"
              type="number"
              min={1}
              value={String(s.autoClose.resolvedAfterDays)}
              onChange={(e) => set('autoClose', { resolvedAfterDays: Number(e.target.value) })}
            />
            <Input
              label="Remind the requester after (days)"
              type="number"
              min={1}
              value={String(s.autoClose.awaitingReminderDays)}
              onChange={(e) => set('autoClose', { awaitingReminderDays: Number(e.target.value) })}
            />
            <Input
              label="Then close after (days)"
              type="number"
              min={1}
              value={String(s.autoClose.awaitingCloseDays)}
              onChange={(e) => set('autoClose', { awaitingCloseDays: Number(e.target.value) })}
            />
          </div>
        </Section>

        <Section
          title="Assignment and alerts"
          description="Who gets new tickets, and who hears about them."
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label="New tickets"
              options={[
                { value: 'MANUAL', label: 'Stay unassigned until someone takes them' },
                { value: 'ROUND_ROBIN', label: 'Go to the least busy agent' },
              ]}
              value={s.assignment.mode}
              onChange={(v) =>
                set('assignment', {
                  mode: (v || 'MANUAL') as SupportSettings['assignment']['mode'],
                })
              }
              clearable={false}
            />
            <Select
              label="Agents in the rotation"
              multiple
              options={agentOptions}
              value={s.assignment.agentIds}
              onChange={(v) => set('assignment', { agentIds: v as string[] })}
              placeholder="Everyone who sees the whole queue"
              searchable
            />
            <Select
              label="Alert about new tickets"
              options={[
                { value: 'QUEUE', label: 'Everyone who sees the whole queue' },
                { value: 'ASSIGNEE', label: 'Only the assignee (when assigned)' },
              ]}
              value={s.alerts.newTicket}
              onChange={(v) =>
                set('alerts', {
                  newTicket: (v || 'QUEUE') as SupportSettings['alerts']['newTicket'],
                })
              }
              clearable={false}
            />
            <Input
              label="Also email new tickets to"
              value={alertEmails}
              onChange={(e) => setAlertEmails(e.target.value)}
              placeholder="support-team@hireadda.in"
              helperText="Comma-separated addresses"
            />
          </div>
        </Section>

        <Section title="Auto-replies" description="The master switch for every auto-reply rule.">
          <Checkbox
            label="Run auto-reply rules"
            checked={s.autoReply.enabled}
            onChange={(e) => set('autoReply', { enabled: e.target.checked })}
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="Most automatic replies per ticket"
              type="number"
              min={1}
              max={20}
              value={String(s.autoReply.maxPerTicket)}
              onChange={(e) => set('autoReply', { maxPerTicket: Number(e.target.value) })}
            />
          </div>
        </Section>

        <Section
          title="Hiring enquiries"
          description="Where new hiring enquiries go, and how quickly someone should get in touch."
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              label="New enquiries go to"
              options={teamOptions}
              value={s.enquiries.defaultAssigneeId ?? ''}
              onChange={(v) => set('enquiries', { defaultAssigneeId: v || null })}
              searchable
              clearable={false}
            />
            <Input
              label="First contact within (business hours)"
              type="number"
              min={0.5}
              step={0.5}
              value={String(s.enquiries.firstContactHours)}
              onChange={(e) => set('enquiries', { firstContactHours: Number(e.target.value) })}
            />
            <Input
              label="Also email new enquiries to"
              value={enquiryEmails}
              onChange={(e) => setEnquiryEmails(e.target.value)}
              placeholder="sales@hireadda.in"
            />
          </div>
        </Section>
      </fieldset>
    </DashboardLayout>
  );
}
