'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ClipboardCheck, ExternalLink, Landmark, ShieldOff } from 'lucide-react';
import Card from '@/components/ui/Card';
import Badge from '@/components/ui/Badge';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import {
  DataTable,
  STANDARD_TABLE,
  standardColumns,
  type DataTableColumn,
} from '@/components/ui/data-table';
import { verificationService } from '@/services/verification.service';
import { NAV_COUNTERS_KEY } from '@/hooks/use-nav-counters';
import { useUrlParam } from '@/hooks/use-url-state';
import { QUERY_KEYS } from '@/constants/config';
import { cn, formatDate } from '@/lib/utils';
import type { RegistryRecord } from '@/types/company-integrity';
import type { GstLastCheckSource, GstManualStatus, GstRecheckDue } from '@/types/verification';
import type { ApiError } from '@/types/api';

/**
 * Super admins: verified companies whose GSTIN needs a look (backend
 * gst-recheck.service.ts). The daily job only lists them and alerts; nothing
 * asks the registry on its own, as each lookup is paid. For each company the
 * super admin chooses: the registry API (one paid lookup), or a check by hand
 * on the GST portal, recorded here. A registration found inactive stays
 * listed until its badge is revoked or a later check finds it active.
 *
 * Opened from the alert with ?panel=gst-rechecks; otherwise shown only while
 * something is listed.
 */

const SOURCE_LABEL: Record<GstLastCheckSource, string> = {
  VERIFICATION: 'GST verification',
  CLAIM: 'Company claim',
  LOOKUP: 'Registry answer on record',
  REGISTRY: 'Re-check with the registry',
  MANUAL: 'Re-check by hand',
};

const MANUAL_OPTIONS: Array<{ value: GstManualStatus; label: string }> = [
  { value: 'ACTIVE', label: 'Active' },
  { value: 'CANCELLED', label: 'Cancelled' },
  { value: 'SUSPENDED', label: 'Suspended' },
  { value: 'NOT_FOUND', label: 'Not found' },
  { value: 'OTHER', label: 'Something else (say what in the note)' },
];

const PANEL_VALUES = ['gst-rechecks'];

const statusVariant = (active: boolean | null | undefined) =>
  active === true ? 'success' : active === false ? 'error' : 'neutral';

/** The registry's answer, read as active / not (NOT_FOUND: never issued). */
const recordActive = (r: RegistryRecord) => (r.outcome === 'NOT_FOUND' ? false : r.active);
const recordStatus = (r: RegistryRecord) =>
  r.outcome === 'NOT_FOUND' ? 'Not found' : (r.status ?? 'Status not given');

export default function GstRecheckPanel() {
  const queryClient = useQueryClient();
  const [panel] = useUrlParam('panel', '', PANEL_VALUES);
  const focused = panel === 'gst-rechecks';
  const ref = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);

  const [registryTarget, setRegistryTarget] = useState<GstRecheckDue | null>(null);
  const [result, setResult] = useState<{ item: GstRecheckDue; record: RegistryRecord } | null>(
    null,
  );
  const [manualTarget, setManualTarget] = useState<GstRecheckDue | null>(null);
  const [manualStatus, setManualStatus] = useState<GstManualStatus | ''>('');
  const [manualNote, setManualNote] = useState('');
  const [revokeTarget, setRevokeTarget] = useState<GstRecheckDue | null>(null);
  const [revokeReason, setRevokeReason] = useState('');

  const { data, isLoading, isError } = useQuery({
    queryKey: QUERY_KEYS.VERIFICATIONS.GST_RECHECKS,
    queryFn: () => verificationService.getGstRechecks(),
  });

  // Opened from the alert: bring the panel into view once it has loaded
  useEffect(() => {
    if (focused && data && !scrolled.current) {
      scrolled.current = true;
      ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [focused, data]);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.VERIFICATIONS.GST_RECHECKS });
    queryClient.invalidateQueries({ queryKey: NAV_COUNTERS_KEY });
  };

  const registryMutation = useMutation({
    mutationFn: (item: GstRecheckDue) => verificationService.gstRecheckWithRegistry(item.companyId),
    onSuccess: ({ record }, item) => {
      setRegistryTarget(null);
      setResult({ item, record });
      refresh();
    },
    onError: (err) => {
      showToast.error((err as unknown as ApiError).message || "The registry couldn't be asked");
    },
  });

  const manualMutation = useMutation({
    mutationFn: ({
      item,
      status,
      note,
    }: {
      item: GstRecheckDue;
      status: GstManualStatus;
      note: string;
    }) =>
      verificationService.gstRecheckManual(item.companyId, {
        status,
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    onSuccess: (recheck, { item, status }) => {
      showToast.success('Re-check recorded');
      setManualTarget(null);
      refresh();
      // Not active: the badge is theirs to decide on now
      if (recheck.active === false)
        openRevoke(item, MANUAL_OPTIONS.find((o) => o.value === status)?.label);
    },
    onError: (err) => {
      showToast.error((err as unknown as ApiError).message || "The re-check couldn't be recorded");
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (item: GstRecheckDue) =>
      verificationService.revokeCompanyVerification(item.ownerId, revokeReason.trim()),
    onSuccess: (_res, item) => {
      showToast.success(`${item.companyName}'s Verified badge was removed`);
      setRevokeTarget(null);
      setResult(null);
      refresh();
      queryClient.invalidateQueries({ queryKey: ['verifications'] });
    },
    onError: (err) => {
      showToast.error((err as unknown as ApiError).message || "The badge couldn't be removed");
    },
  });

  function openManual(item: GstRecheckDue) {
    setManualTarget(item);
    setManualStatus('');
    setManualNote('');
  }

  function openRevoke(item: GstRecheckDue, status?: string | null) {
    setRevokeTarget(item);
    setRevokeReason(
      `The company's GST registration (${item.gstin}) is ${(status ?? 'not active').toLowerCase()} on the GST registry. Verify the company again with an active registration to get the Verified badge back.`,
    );
  }

  const items = data?.items ?? [];
  const inactive = items.filter((i) => i.reason === 'INACTIVE').length;

  // Outside the alert's link, the panel shows only while something is listed
  if (!focused && (isLoading || isError || items.length === 0)) return null;

  const columns: DataTableColumn<GstRecheckDue>[] = [
    {
      id: 'company',
      header: 'Company',
      pin: 'start',
      value: (i) => i.companyName,
      searchText: (i) => i.gstin,
      cell: (i) => (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {i.slug ? (
              <Link
                href={`/companies/${i.slug}`}
                target="_blank"
                className="font-medium text-[var(--text)] hover:underline"
              >
                {i.companyName}
              </Link>
            ) : (
              <span className="font-medium text-[var(--text)]">{i.companyName}</span>
            )}
            {i.reason === 'INACTIVE' && (
              <Badge variant="error" size="sm">
                Inactive
              </Badge>
            )}
          </div>
          <p className="font-mono text-xs text-[var(--text-muted)]">{i.gstin}</p>
        </div>
      ),
    },
    {
      id: 'verifiedAt',
      header: 'Verified',
      type: 'date',
      value: (i) => (i.verifiedAt ? new Date(i.verifiedAt) : null),
      cell: (i) => (
        <span className="text-sm whitespace-nowrap text-[var(--text-secondary)]">
          {i.verifiedAt ? formatDate(i.verifiedAt) : '—'}
        </span>
      ),
    },
    {
      id: 'lastCheck',
      header: 'Last check',
      type: 'date',
      value: (i) => (i.lastCheck ? new Date(i.lastCheck.at) : null),
      exportValue: (i) =>
        i.lastCheck
          ? `${SOURCE_LABEL[i.lastCheck.source]}, ${formatDate(i.lastCheck.at)}${i.lastCheck.status ? `: ${i.lastCheck.status}` : ''}`
          : 'Never',
      cell: (i) =>
        i.lastCheck ? (
          <div className="text-sm">
            <p className="text-[var(--text-secondary)]">{SOURCE_LABEL[i.lastCheck.source]}</p>
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
              {formatDate(i.lastCheck.at)}
              {i.lastCheck.status && (
                <Badge variant={statusVariant(i.lastCheck.active)} size="sm">
                  {i.lastCheck.status}
                </Badge>
              )}
            </p>
          </div>
        ) : (
          <span className="text-sm text-[var(--text-muted)]">Never checked</span>
        ),
    },
    {
      id: 'stored',
      header: 'Registry on record',
      value: (i) => (i.stored ? recordStatus(i.stored) : null),
      cell: (i) =>
        i.stored && i.stored.outcome !== 'ERROR' ? (
          <div className="text-sm">
            <Badge variant={statusVariant(recordActive(i.stored))} size="sm">
              {recordStatus(i.stored)}
            </Badge>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              {i.stored.cancelledOn ? `Cancelled ${i.stored.cancelledOn} · ` : ''}
              fetched {formatDate(i.stored.fetchedAt)}
            </p>
          </div>
        ) : (
          <span className="text-sm text-[var(--text-muted)]">Nothing stored</span>
        ),
    },
    {
      id: 'dueSince',
      header: 'Needs a look since',
      type: 'date',
      value: (i) => new Date(i.dueSince),
      cell: (i) => (
        <span className="text-sm whitespace-nowrap text-[var(--text-secondary)]">
          {formatDate(i.dueSince)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      label: 'Actions',
      pin: 'end',
      sortable: false,
      exportable: false,
      cell: (i) => (
        <div className="flex flex-wrap justify-end gap-2">
          {data?.registryConfigured && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Landmark className="h-3.5 w-3.5" />}
              onClick={() => setRegistryTarget(i)}
              tooltip="Ask the GST registry now: one paid lookup"
            >
              Registry
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}
            onClick={() => openManual(i)}
            tooltip="Check it on the GST portal yourself and record what you found"
          >
            By hand
          </Button>
          {i.reason === 'INACTIVE' && (
            <Button
              size="sm"
              variant="destructive"
              leftIcon={<ShieldOff className="h-3.5 w-3.5" />}
              onClick={() => openRevoke(i, i.lastCheck?.status)}
              tooltip="Take the Verified badge off this company"
            >
              Revoke badge
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div ref={ref} className="scroll-mt-20">
      <Card className={cn(focused && 'ring-2 ring-[var(--warning)]/60')}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 text-lg font-semibold text-[var(--text)]">
              GSTIN re-checks
              {items.length > 0 && (
                <Badge variant="warning" size="sm">
                  {items.length} to look at
                </Badge>
              )}
              {inactive > 0 && (
                <Badge variant="error" size="sm">
                  {inactive} inactive
                </Badge>
              )}
            </h2>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              A verified company&apos;s GST registration is checked again{' '}
              {data ? `every ${data.recheckDays} days` : 'twice a year'}, and one found inactive
              stays here until you act on it. Nothing is checked automatically, as each registry
              lookup is paid: check each company with the registry, or on the GST portal and record
              what you found.
            </p>
            {data && !data.registryConfigured && (
              <p className="mt-1 text-sm text-[var(--text-muted)]">
                No GST registry is set up, so checks are by hand on the GST portal.
              </p>
            )}
          </div>
          {data?.portalUrl && (
            <a
              href={data.portalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary inline-flex items-center gap-1 text-sm font-medium hover:underline"
            >
              GST portal search <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>

        <div className="mt-4">
          {isLoading ? (
            <Skeleton variant="rect" height={120} />
          ) : isError ? (
            <p className="text-sm text-[var(--error)]">
              The re-check list couldn&apos;t be loaded.
            </p>
          ) : items.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">
              Nothing to look at: every verified company&apos;s GSTIN was checked recently.
            </p>
          ) : (
            <DataTable
              id="admin-gst-rechecks"
              data={items}
              columns={standardColumns(columns)}
              rowKey={(i) => i.companyId}
              exportCsv="gst-rechecks"
              searchPlaceholder="Company or GSTIN"
              {...STANDARD_TABLE}
              rowClassName={(i) =>
                cn(
                  STANDARD_TABLE.rowClassName,
                  i.reason === 'INACTIVE' && 'bg-[var(--error-light)]/40',
                )
              }
            />
          )}
        </div>
      </Card>

      {/* The paid lookup: confirmed first */}
      <Modal
        isOpen={Boolean(registryTarget)}
        onClose={() => setRegistryTarget(null)}
        title="Check with the GST registry?"
        size="sm"
        footer={
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              onClick={() => setRegistryTarget(null)}
              disabled={registryMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={() => registryTarget && registryMutation.mutate(registryTarget)}
              isLoading={registryMutation.isPending}
              leftIcon={<Landmark className="h-4 w-4" />}
            >
              Check now
            </Button>
          </div>
        }
      >
        {registryTarget && (
          <p className="text-sm text-[var(--text-secondary)]">
            This asks the registry about {registryTarget.companyName}&apos;s GSTIN{' '}
            <span className="font-mono">{registryTarget.gstin}</span> now: one paid lookup. A failed
            call isn&apos;t recorded, and you can always check by hand on the GST portal instead.
          </p>
        )}
      </Modal>

      {/* What the registry said */}
      <Modal
        isOpen={Boolean(result)}
        onClose={() => setResult(null)}
        title="What the registry says"
        size="md"
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={() => setResult(null)}>
              Close
            </Button>
            {result && recordActive(result.record) === false && (
              <Button
                variant="destructive"
                leftIcon={<ShieldOff className="h-4 w-4" />}
                onClick={() => {
                  // One dialog at a time: this one gives way to the revoke dialog
                  const { item, record } = result;
                  setResult(null);
                  openRevoke(item, recordStatus(record));
                }}
              >
                Revoke badge
              </Button>
            )}
          </div>
        }
      >
        {result && (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-[var(--text)]">{result.item.companyName}</span>
              <span className="font-mono text-xs text-[var(--text-muted)]">
                {result.record.gstin}
              </span>
              <Badge variant={statusVariant(recordActive(result.record))} size="sm">
                {recordStatus(result.record)}
              </Badge>
            </div>
            <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
              {(
                [
                  ['Legal name', result.record.legalName],
                  ['Trade name', result.record.tradeName],
                  ['Registered on', result.record.registeredOn],
                  ['Cancelled on', result.record.cancelledOn],
                  ['Constitution', result.record.constitution],
                  ['State', result.record.addressState],
                ] as Array<[string, string | null]>
              )
                .filter(([, v]) => v)
                .map(([label, v]) => (
                  <div key={label} className="min-w-0">
                    <dt className="text-xs text-[var(--text-muted)]">{label}</dt>
                    <dd className="break-words text-[var(--text)]">{v}</dd>
                  </div>
                ))}
            </dl>
            {recordActive(result.record) === false ? (
              <p className="flex items-start gap-1.5 rounded-md bg-[var(--error-light)] p-2.5 text-[var(--error-dark)]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                The registration isn&apos;t active. Revoke the badge now, or contact the company
                first: it stays on this list until one or the other.
              </p>
            ) : (
              <p className="text-[var(--text-muted)]">
                Recorded as this company&apos;s re-check; the next falls due in{' '}
                {data?.recheckDays ?? 180} days. Check the legal name still matches the company.
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* A check by hand on the GST portal */}
      <Modal
        isOpen={Boolean(manualTarget)}
        onClose={() => setManualTarget(null)}
        title="Record a check by hand"
        size="md"
        footer={
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              onClick={() => setManualTarget(null)}
              disabled={manualMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (!manualTarget || !manualStatus) {
                  showToast.error('Choose what the GST portal says');
                  return;
                }
                if (manualStatus !== 'ACTIVE' && !manualNote.trim()) {
                  showToast.error('Say what you found, so whoever acts on it next knows why');
                  return;
                }
                manualMutation.mutate({
                  item: manualTarget,
                  status: manualStatus,
                  note: manualNote,
                });
              }}
              isLoading={manualMutation.isPending}
              leftIcon={<ClipboardCheck className="h-4 w-4" />}
            >
              Record
            </Button>
          </div>
        }
      >
        {manualTarget && (
          <div className="space-y-4">
            <p className="text-sm text-[var(--text-secondary)]">
              Search <span className="font-mono text-[var(--text)]">{manualTarget.gstin}</span> on
              the GST portal (it asks for a captcha), and compare the legal name with{' '}
              {manualTarget.companyName}.
            </p>
            {data?.portalUrl && (
              <a
                href={data.portalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary inline-flex items-center gap-1 text-sm font-medium hover:underline"
              >
                Open the GST portal search <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
            <Select
              label="What the portal says"
              required
              placeholder="Choose the status"
              options={MANUAL_OPTIONS}
              value={manualStatus}
              clearable={false}
              onChange={(v) => setManualStatus(v as GstManualStatus)}
            />
            <Textarea
              label={manualStatus === 'ACTIVE' || !manualStatus ? 'Note (optional)' : 'Note'}
              placeholder="e.g. Cancelled from 12 Aug 2026; the legal name matches"
              value={manualNote}
              maxLength={1000}
              rows={3}
              onChange={(e) => setManualNote(e.target.value)}
            />
          </div>
        )}
      </Modal>

      {/* Taking the badge off */}
      <Modal
        isOpen={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        title="Revoke the Verified badge?"
        size="md"
        footer={
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              onClick={() => setRevokeTarget(null)}
              disabled={revokeMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (revokeReason.trim().length < 5) {
                  showToast.error('Give a reason (at least 5 characters)');
                  return;
                }
                if (revokeTarget) revokeMutation.mutate(revokeTarget);
              }}
              isLoading={revokeMutation.isPending}
              leftIcon={<ShieldOff className="h-4 w-4" />}
            >
              Revoke badge
            </Button>
          </div>
        }
      >
        {revokeTarget && (
          <div className="space-y-3">
            <p className="text-sm text-[var(--text-secondary)]">
              {revokeTarget.companyName} loses the Verified badge on its page and jobs, and its
              owner is told why. They can verify again with an active registration.
            </p>
            <Textarea
              label="Reason (the company sees it)"
              value={revokeReason}
              maxLength={2000}
              rows={4}
              onChange={(e) => setRevokeReason(e.target.value)}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
