'use client';

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PlugZap, RefreshCw, Unplug, AlertCircle, Briefcase } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Checkbox from '@/components/ui/Checkbox';
import Badge from '@/components/ui/Badge';
import Spinner from '@/components/ui/Spinner';
import EmptyState from '@/components/ui/EmptyState';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { formatRelativeDate } from '@/lib/utils';
import { externalJobsService, type AtsConnection } from '@/services/external-jobs.service';
import type { ApiError } from '@/types/api';

/**
 * "Connect your ATS" (external-jobs-free-routes-scope.md §5.3, tasks 3.3,
 * 3.9). The company owner connects its applicant tracking system's job
 * board, feed or key; the jobs sync onto the company page, read-only, and
 * candidates apply on the employer's own site. Disconnecting stops the sync
 * and closes the jobs it brought.
 */

const STATUS: Record<
  string,
  { label: string; variant: 'success' | 'warning' | 'neutral' | 'error' | 'info' }
> = {
  syncing: { label: 'Syncing', variant: 'success' },
  checking: { label: 'Checking your website', variant: 'info' },
  'awaiting review': { label: 'Awaiting review', variant: 'warning' },
  declined: { label: 'Declined', variant: 'error' },
  disconnected: { label: 'Disconnected', variant: 'neutral' },
  opted_out: { label: 'Opted out', variant: 'neutral' },
  dead: { label: 'Board not found', variant: 'error' },
  candidate: { label: 'Pending', variant: 'info' },
  notice_period: { label: 'Pending', variant: 'info' },
};

export default function AtsConnectionsPage() {
  const queryClient = useQueryClient();
  const [ats, setAts] = useState('');
  const [value, setValue] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [tokenUrl, setTokenUrl] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [authorised, setAuthorised] = useState(false);

  const options = useQuery({
    queryKey: ['employer', 'ats-connections', 'options'],
    queryFn: () => externalJobsService.atsOptions(),
    staleTime: Infinity,
  });
  const connections = useQuery({
    queryKey: ['employer', 'ats-connections'],
    queryFn: () => externalJobsService.atsConnections(),
    retry: false,
  });

  const option = useMemo(
    () => options.data?.find((o) => o.ats === ats) ?? null,
    [options.data, ats],
  );

  const connect = useMutation({
    mutationFn: () =>
      externalJobsService.connectAts({
        ats,
        value: value.trim(),
        apiKey: option?.input === 'board+key' ? apiKey.trim() : undefined,
        ...(option?.input === 'feed+oauth'
          ? {
              tokenUrl: tokenUrl.trim(),
              clientId: clientId.trim(),
              clientSecret: clientSecret.trim(),
            }
          : {}),
        confirm: true,
      }),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['employer', 'ats-connections'] });
      if (res.type === 'feed') {
        showToast.success(
          'Connected',
          'We’re checking your feed. Its jobs appear once our team has looked at the first sync.',
        );
      } else if (res.status === 'syncing') {
        showToast.success(
          'Connected',
          'We’re syncing your open jobs. They appear on your company page once they’re checked.',
        );
      } else if (res.status === 'checking') {
        showToast.success(
          'Request received',
          'We’re looking for a link to this board on your company’s website. If we find it, it connects in a few minutes; if not, our team reviews it.',
        );
      } else {
        showToast.success(
          'Request received',
          'Our team checks that this board is your company’s before syncing it. We’ll email you when it’s decided.',
        );
      }
      setValue('');
      setApiKey('');
      setTokenUrl('');
      setClientId('');
      setClientSecret('');
      setAuthorised(false);
    },
    onError: (err) => showToast.error((err as unknown as ApiError).message || 'Couldn’t connect'),
  });

  const disconnect = useMutation({
    mutationFn: (id: string) => externalJobsService.disconnectAts(id),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['employer', 'ats-connections'] });
      if (res.withdrawn) {
        showToast.success('Request removed');
        return;
      }
      showToast.success(
        'Disconnected',
        res.closed > 0
          ? `${res.closed} synced ${res.closed === 1 ? 'job was' : 'jobs were'} closed.`
          : undefined,
      );
    },
    onError: (err) =>
      showToast.error((err as unknown as ApiError).message || 'Couldn’t disconnect'),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!option) {
      showToast.error('Choose your applicant tracking system');
      return;
    }
    if (value.trim().length < 2) {
      showToast.error(
        option.input === 'feed' || option.input === 'feed+oauth'
          ? 'Give the feed’s address'
          : 'Give your job board’s name',
      );
      return;
    }
    if (option.input === 'board+key' && apiKey.trim().length < 4) {
      showToast.error(`Give your ${option.keyLabel ?? 'API key'}`);
      return;
    }
    if (
      option.input === 'feed+oauth' &&
      (!/^https:\/\//i.test(tokenUrl.trim()) ||
        clientId.trim().length < 2 ||
        clientSecret.trim().length < 4)
    ) {
      showToast.error('Give the OAuth token address (https://…), client id and client secret');
      return;
    }
    if (!authorised) {
      showToast.error('Confirm that you may let Hire Adda list these jobs');
      return;
    }
    connect.mutate();
  };

  const onDisconnect = async (c: AtsConnection) => {
    if (c.type === 'request') {
      const ok = await confirmDialog({
        title: c.status === 'declined' ? 'Remove this request?' : 'Withdraw this request?',
        message:
          c.status === 'declined'
            ? 'It disappears from your list. You can ask again later.'
            : 'Our team stops looking at it. You can ask again later.',
        confirmLabel: c.status === 'declined' ? 'Remove' : 'Withdraw',
        variant: 'danger',
      });
      if (ok) disconnect.mutate(c.id);
      return;
    }
    const ok = await confirmDialog({
      title: `Disconnect ${c.ats}?`,
      message:
        c.liveJobs > 0
          ? `We stop syncing and close the ${c.liveJobs} ${c.liveJobs === 1 ? 'job' : 'jobs'} it brought. You can connect again later.`
          : 'We stop syncing. You can connect again later.',
      confirmLabel: 'Disconnect',
      variant: 'danger',
    });
    if (ok) disconnect.mutate(c.id);
  };

  const listError = connections.error as unknown as ApiError | null;
  const ownerOnly = listError?.code === 'ATS_CONNECT_OWNER_ONLY' || listError?.statusCode === 403;

  return (
    <DashboardLayout requiredRole={['EMPLOYER']}>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text)]">Connect your ATS</h1>
          <p className="mt-1 max-w-3xl text-sm text-[var(--text-muted)]">
            Sync the jobs you already post in your applicant tracking system. They appear on your
            company page and in search, and candidates apply on your own site. You edit them in your
            ATS: here they&apos;re read-only.{' '}
            <Link href="/employers/feeds" className="text-primary hover:underline">
              Other ways to send jobs
            </Link>
          </p>
          <p className="mt-2 max-w-3xl text-xs text-[var(--text-muted)]">
            We check a board is your company&apos;s before syncing it: it connects at once when its
            jobs or careers page are on your company&apos;s own domain, one where someone on your
            team has a verified work email (or when your website links to it, which we check in a
            few minutes). Otherwise our team reviews it, usually within a working day. A board
            listed under another company, or one that opted out, isn&apos;t connected from here.
          </p>
        </div>

        {ownerOnly ? (
          <Card padding="lg">
            <EmptyState
              icon={AlertCircle}
              title="Only the account owner can connect an ATS"
              description={listError?.message}
            />
          </Card>
        ) : (
          <>
            <Card padding="lg">
              <h2 className="text-lg font-semibold text-[var(--text)]">Your connections</h2>
              {connections.isLoading ? (
                <div className="flex justify-center py-8">
                  <Spinner />
                </div>
              ) : connections.isError ? (
                <div className="mt-4 flex items-center gap-3 text-sm text-[var(--text-secondary)]">
                  <span>{listError?.message || 'Couldn’t load your connections.'}</span>
                  <Button size="sm" variant="outline" onClick={() => connections.refetch()}>
                    <RefreshCw className="mr-1 h-3.5 w-3.5" /> Retry
                  </Button>
                </div>
              ) : (connections.data ?? []).length === 0 ? (
                <EmptyState
                  icon={PlugZap}
                  title="Nothing connected yet"
                  description="Connect your ATS below and your open jobs appear on Hire Adda."
                />
              ) : (
                <ul className="mt-4 divide-y divide-[var(--border)]">
                  {connections.data!.map((c) => {
                    const status = STATUS[c.status] ?? {
                      label: c.status,
                      variant: 'neutral' as const,
                    };
                    return (
                      <li
                        key={c.id}
                        className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[var(--text)]">{c.ats}</span>
                            <Badge variant={status.variant} size="sm">
                              {status.label}
                            </Badge>
                          </div>
                          <p className="mt-0.5 truncate font-mono text-xs text-[var(--text-muted)]">
                            {c.value}
                          </p>
                          {c.type === 'request' ? (
                            <>
                              {c.connectedAt && (
                                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                                  Asked {formatRelativeDate(c.connectedAt)}
                                </p>
                              )}
                              {c.note && (
                                <p
                                  className={`mt-1 text-xs ${c.status === 'declined' ? 'text-error' : 'text-[var(--text-muted)]'}`}
                                >
                                  {c.status === 'declined' ? `Our team's note: ${c.note}` : c.note}
                                </p>
                              )}
                            </>
                          ) : (
                            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[var(--text-secondary)]">
                              <span className="inline-flex items-center gap-1">
                                <Briefcase className="h-3.5 w-3.5" /> {c.liveJobs} live{' '}
                                {c.liveJobs === 1 ? 'job' : 'jobs'}
                              </span>
                              {c.lastSyncAt && (
                                <span>Last synced {formatRelativeDate(c.lastSyncAt)}</span>
                              )}
                              {c.connectedAt && (
                                <span>Connected {formatRelativeDate(c.connectedAt)}</span>
                              )}
                            </p>
                          )}
                          {c.lastError && c.status !== 'disconnected' && (
                            <p className="text-error mt-1 text-xs">
                              Last sync failed: {c.lastError}
                            </p>
                          )}
                          {c.status === 'disconnected' && (
                            <p className="mt-1 text-xs text-[var(--text-muted)]">
                              Connect it again below to resume syncing.
                            </p>
                          )}
                        </div>
                        {c.status !== 'disconnected' && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onDisconnect(c)}
                            isLoading={disconnect.isPending && disconnect.variables === c.id}
                          >
                            <Unplug className="mr-1 h-3.5 w-3.5" />{' '}
                            {c.type !== 'request'
                              ? 'Disconnect'
                              : c.status === 'declined'
                                ? 'Remove'
                                : 'Withdraw'}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            <Card padding="lg">
              <h2 className="text-lg font-semibold text-[var(--text)]">Connect</h2>
              <form onSubmit={submit} className="mt-4 space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <Select
                    label="Your applicant tracking system"
                    options={(options.data ?? []).map((o) => ({ value: o.ats, label: o.label }))}
                    value={ats}
                    onChange={(v) => {
                      setAts(v);
                      setApiKey('');
                      setTokenUrl('');
                      setClientId('');
                      setClientSecret('');
                    }}
                    placeholder={options.isLoading ? 'Loading…' : 'Choose…'}
                    searchable
                    clearable={false}
                  />
                  <Input
                    label={
                      option?.input === 'feed' || option?.input === 'feed+oauth'
                        ? 'Feed address'
                        : 'Job board name or address'
                    }
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    helperText={option?.hint}
                    maxLength={500}
                    disabled={!option}
                    spellCheck={false}
                    autoCapitalize="off"
                  />
                </div>
                {option?.input === 'board+key' && (
                  <Input
                    label={option.keyLabel ?? 'API key'}
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    helperText="Stored encrypted and never shown again. It's used only to read your open jobs."
                    autoComplete="off"
                    maxLength={2000}
                  />
                )}
                {option?.input === 'feed+oauth' && (
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Input
                      label="OAuth token address"
                      value={tokenUrl}
                      onChange={(e) => setTokenUrl(e.target.value)}
                      helperText="Where your feed's access tokens come from (client credentials)."
                      maxLength={500}
                      spellCheck={false}
                      autoCapitalize="off"
                    />
                    <Input
                      label="Client id"
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                      maxLength={500}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <Input
                      label="Client secret"
                      type="password"
                      value={clientSecret}
                      onChange={(e) => setClientSecret(e.target.value)}
                      helperText="Stored encrypted and never shown again. It's used only to read your open jobs."
                      autoComplete="off"
                      maxLength={2000}
                    />
                  </div>
                )}
                <Checkbox
                  checked={authorised}
                  onChange={(e) => setAuthorised(e.target.checked)}
                  label="I may let Hire Adda list these jobs on behalf of my company"
                  description="Your jobs are listed under your company's name with your consent; candidates apply on your own site."
                />
                <Button type="submit" isLoading={connect.isPending} disabled={!option}>
                  <PlugZap className="mr-1.5 h-4 w-4" /> Connect
                </Button>
              </form>
            </Card>
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
