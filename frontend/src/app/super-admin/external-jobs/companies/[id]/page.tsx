'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Eye, EyeOff, Merge, Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import { DataTable } from '@/components/ui/data-table';
import {
  ErrorBox,
  Field,
  KV,
  Loading,
  Notice,
  Section,
  StatusBadge,
  T,
  XJ,
  XjPage,
  fmtDate,
  fmtDateTime,
  fmtNum,
  humanise,
  inputCls,
  textareaCls,
  useAct,
  useCan,
  RECORD_STATE_LABEL,
} from '@/components/super-admin/external-jobs/ui';
import { CompanyPicker } from '@/components/super-admin/external-jobs/RecordsPanel';
import { BOARD_STATUS_LABEL, RECORD_STATES } from '@/components/super-admin/external-jobs/labels';

const R = ROUTES.SUPER_ADMIN;

/** One company profile: aliases, boards, records, merge and visibility (free-routes §3.18). */
export default function CompanyPage() {
  const { id } = useParams<{ id: string }>();
  const {
    data: c,
    isLoading,
    error,
    refetch,
  } = useQuery({ queryKey: [XJ, 'company', id], queryFn: () => xjService.company(id) });
  const [aliasKind, setAliasKind] = useState<'NAME' | 'DOMAIN' | 'SOURCE_REF'>('NAME');
  const [aliasValue, setAliasValue] = useState('');
  const [merging, setMerging] = useState(false);
  const { act, busy } = useAct();
  const { can } = useCan();
  const canEdit = can(PERM.EXTERNAL_JOBS_COMPANIES_EDIT);

  if (isLoading) {
    return (
      <XjPage title="Company" permission={PERM.EXTERNAL_JOBS_COMPANIES_VIEW}>
        <Loading />
      </XjPage>
    );
  }
  if (error || !c) {
    return (
      <XjPage
        title="Company"
        permission={PERM.EXTERNAL_JOBS_COMPANIES_VIEW}
        back={{ href: R.XJ_COMPANIES, label: 'Companies' }}
      >
        <ErrorBox error={error ?? new Error('Company not found')} onRetry={() => refetch()} />
      </XjPage>
    );
  }

  return (
    <XjPage
      title={
        <span className="flex flex-wrap items-center gap-3">
          {c.companyName} <StatusBadge value={c.claimStatus} />
          {!c.publicSearchable && <StatusBadge value="HIDDEN" label="Hidden" />}
        </span>
      }
      description={
        <span>
          {humanise(c.origin)} profile{c.primaryDomain ? ` · ${c.primaryDomain}` : ''}
          {c.slug && (
            <>
              {' · '}
              <a
                href={ROUTES.PUBLIC.COMPANY_PUBLIC(c.slug)}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                public page
              </a>
            </>
          )}
        </span>
      }
      permission={PERM.EXTERNAL_JOBS_COMPANIES_VIEW}
      back={{ href: R.XJ_COMPANIES, label: 'Companies' }}
      actions={
        <>
          {canEdit && !c.mergedIntoId && c.claimStatus === 'UNCLAIMED' && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={
                c.publicSearchable ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />
              }
              isLoading={busy === 'visibility'}
              onClick={() =>
                act('visibility', () => xjService.setCompanyHidden(id, c.publicSearchable), {
                  confirm: c.publicSearchable
                    ? {
                        title: `Hide ${c.companyName}`,
                        message:
                          'The company page and its listing in search and the directory are hidden. Its live jobs stay; new ones wait in the warehouse while it is hidden.',
                        confirmLabel: 'Hide',
                      }
                    : undefined,
                  success: c.publicSearchable ? 'Hidden' : 'Visible again',
                })
              }
            >
              {c.publicSearchable ? 'Hide' : 'Show'}
            </Button>
          )}
          {can(PERM.EXTERNAL_JOBS_COMPANIES_MERGE) && !c.mergedIntoId && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Merge className="h-4 w-4" />}
              onClick={() => setMerging(true)}
            >
              Merge into…
            </Button>
          )}
        </>
      }
    >
      {c.mergedInto && (
        <Notice tone="info">
          Merged into{' '}
          <Link href={R.XJ_COMPANY(c.mergedInto.id)} className="font-medium underline">
            {c.mergedInto.companyName}
          </Link>
          ; its page redirects there.
        </Notice>
      )}
      {c.claimStatus === 'UNCLAIMED' && (
        <Notice tone="info">
          Unclaimed: no employer owns this page, so no employer email, nudge or digest is ever sent
          for it. It is in the directory and the sitemaps and is indexed, like any company page,
          until the employer opts out; an opt-out hides it.
        </Notice>
      )}

      <Section title="Profile">
        <KV
          cols={4}
          items={[
            ['Website', c.website ?? '—'],
            ['Industry', c.industry ?? '—'],
            ['Size', c.companySize ?? '—'],
            ['Headquarters', c.headquarters ?? '—'],
            ['Followers', fmtNum(c._count.followers)],
            ['Reviews', fmtNum(c._count.reviews)],
            ['Owner', c.userId ? 'A registered employer' : 'None'],
            ['Created', fmtDateTime(c.createdAt)],
          ]}
        />
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Records">
          <div className="flex flex-wrap gap-2">
            {RECORD_STATES.filter((s) => c.records[s]).map((s) => (
              <Link
                key={s}
                href={`${R.XJ_WAREHOUSE}?companyId=${c.id}&state=${s}`}
                className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm hover:bg-[var(--bg-secondary)]"
              >
                <div className="text-xs text-[var(--text-secondary)]">{RECORD_STATE_LABEL[s]}</div>
                <div className="font-semibold">{fmtNum(c.records[s])}</div>
              </Link>
            ))}
            {Object.keys(c.records).length === 0 && (
              <p className="text-sm text-[var(--text-muted)]">No external records.</p>
            )}
          </div>
          {c.recentJobs.length > 0 && (
            <ul className="mt-4 space-y-1 text-sm">
              {c.recentJobs.map((j) => (
                <li key={j.id} className="flex items-center gap-2">
                  <StatusBadge value={j.state} />
                  <Link href={R.XJ_RECORD(j.id)} className="hover:underline">
                    {j.title}
                  </Link>
                  <span className="text-xs text-[var(--text-muted)]">
                    {j.city ?? ''} · {j.source.key}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section
          title="Boards"
          bodyClassName="p-0"
          actions={
            <Link href={`${R.XJ_NOTICES}?companyId=${c.id}`} className="text-xs hover:underline">
              Employer notices
            </Link>
          }
        >
          <div className="p-3">
            <DataTable
              id="xj-company-boards"
              data={c.sourceBoards}
              rowKey={(b) => b.id}
              exportCsv="company-boards"
              search={false}
              tableClassName={T.table}
              headClassName={T.head}
              rowClassName={T.row}
              emptyText="No boards."
              columns={[
                {
                  id: 'board',
                  header: 'Board',
                  value: (b) => b.displayName ?? b.boardKey,
                  headerClassName: T.th,
                  cellClassName: T.td,
                  cell: (b) => b.displayName ?? b.boardKey,
                },
                {
                  id: 'source',
                  header: 'Source',
                  value: (b) => b.source.displayName,
                  headerClassName: T.th,
                  cellClassName: T.td,
                  cell: (b) => b.source.displayName,
                },
                {
                  id: 'status',
                  header: 'Status',
                  type: 'enum',
                  value: (b) => BOARD_STATUS_LABEL[b.status],
                  headerClassName: T.th,
                  cellClassName: T.td,
                  cell: (b) => (
                    <StatusBadge value={b.status} label={BOARD_STATUS_LABEL[b.status]} />
                  ),
                },
              ]}
            />
          </div>
        </Section>
      </div>

      <Section
        title="Aliases"
        description="Names, domains and source boards that resolve to this company. Later jobs carrying them attach here."
      >
        <ul className="mb-4 divide-y divide-[var(--border)] text-sm">
          {c.aliases.map((a) => (
            <li key={a.id} className="flex items-center gap-3 py-2">
              <span className="w-24 text-xs text-[var(--text-secondary)]">{humanise(a.kind)}</span>
              <span className="flex-1 font-mono text-xs">{a.value}</span>
              <span className="text-xs text-[var(--text-muted)]">{fmtDate(a.createdAt)}</span>
              {canEdit && (
                <button
                  type="button"
                  aria-label="Remove alias"
                  title="Remove"
                  className="rounded p-1 text-[var(--text-muted)] hover:text-red-600"
                  disabled={busy === `alias-${a.id}`}
                  onClick={() =>
                    act(`alias-${a.id}`, () => xjService.removeAlias(id, a.id), {
                      confirm: {
                        title: 'Remove this alias',
                        message: 'Later jobs with this value no longer attach here automatically.',
                        confirmLabel: 'Remove',
                      },
                      success: 'Removed',
                    })
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
          {c.aliases.length === 0 && <li className="py-2 text-[var(--text-muted)]">No aliases.</li>}
        </ul>
        {canEdit && (
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-40">
              <Select
                size="sm"
                value={aliasKind}
                onChange={(v) => setAliasKind(v as typeof aliasKind)}
                options={[
                  { value: 'NAME', label: 'Name' },
                  { value: 'DOMAIN', label: 'Domain' },
                  { value: 'SOURCE_REF', label: 'Source board' },
                ]}
              />
            </div>
            <input
              className={`${inputCls} max-w-sm`}
              placeholder={
                aliasKind === 'SOURCE_REF'
                  ? 'source-key:board-key'
                  : aliasKind === 'DOMAIN'
                    ? 'acme.com'
                    : 'Acme Technologies Pvt Ltd'
              }
              value={aliasValue}
              onChange={(e) => setAliasValue(e.target.value)}
            />
            <Button
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              disabled={aliasValue.trim().length < 2}
              isLoading={busy === 'add-alias'}
              onClick={async () => {
                const res = await act(
                  'add-alias',
                  () => xjService.addAlias(id, aliasKind, aliasValue.trim()),
                  { success: 'Alias added' },
                );
                if (res) setAliasValue('');
              }}
            >
              Add alias
            </Button>
          </div>
        )}
      </Section>

      {c.registrationMatches.length > 0 && (
        <Section title="Registration matches">
          <ul className="space-y-1 text-sm">
            {c.registrationMatches.map((m) => (
              <li key={m.id} className="flex items-center gap-2">
                <StatusBadge value={m.status} />
                <span>
                  {humanise(m.matchedBy)}:{' '}
                  <span className="font-mono text-xs">{m.matchedValue}</span>
                </span>
                <span className="text-xs text-[var(--text-muted)]">{fmtDateTime(m.createdAt)}</span>
              </li>
            ))}
          </ul>
          <Link
            href={`${R.XJ_COMPANIES}?tab=matches`}
            className="text-primary mt-2 inline-block text-sm hover:underline"
          >
            Decide on the Registration matches tab
          </Link>
        </Section>
      )}

      {merging && (
        <MergeModal
          companyId={id}
          name={c.companyName}
          owned={Boolean(c.userId)}
          onClose={() => setMerging(false)}
        />
      )}
    </XjPage>
  );
}

function MergeModal({
  companyId,
  name,
  owned,
  onClose,
}: {
  companyId: string;
  name: string;
  owned: boolean;
  onClose: () => void;
}) {
  const { act, busy } = useAct();
  const [intoId, setIntoId] = useState('');
  const [attachJobs, setAttachJobs] = useState(false);
  const [note, setNote] = useState('');
  async function save() {
    const res = await act(
      'merge',
      () =>
        xjService.mergeCompany(companyId, { intoId, attachJobs, note: note.trim() || undefined }),
      {
        confirm: {
          title: `Merge ${name}`,
          message:
            'Its aliases, boards, notices, records, follows and reviews move to the other profile (a reviewer who already reviewed it keeps that review), and its page redirects there. This cannot be undone.',
          confirmLabel: 'Merge',
          variant: 'warning',
        },
        success: (r) =>
          [
            'Merged',
            r.reviewsMoved ? `${fmtNum(r.reviewsMoved)} review(s) moved` : null,
            r.suppressed ? `${fmtNum(r.suppressed)} job(s) suppressed as leads` : null,
          ]
            .filter(Boolean)
            .join('; '),
      },
    );
    if (res) onClose();
  }
  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={`Merge ${name} into another company`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            isLoading={busy === 'merge'}
            disabled={!/^[0-9a-f-]{36}$/i.test(intoId) || intoId === companyId}
            onClick={save}
          >
            Merge
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {owned && (
          <Notice tone="warning">
            This profile has an owner; merge only a duplicate of the same employer.
          </Notice>
        )}
        <CompanyPicker value={intoId} onChange={setIntoId} />
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={attachJobs}
            onChange={(e) => setAttachJobs(e.target.checked)}
            className="accent-primary mt-0.5 h-4 w-4"
          />
          <span>
            Keep its live jobs on the target&apos;s page
            <span className="block text-xs text-[var(--text-muted)]">
              For a registered employer: only when it opted in. Otherwise they are suppressed as
              sales leads.
            </span>
          </span>
        </label>
        <Field label="Note">
          <textarea
            rows={2}
            className={textareaCls}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}
