'use client';

import { useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import { ROUTES } from '@/constants/routes';
import { PERM } from '@/constants/permissions';
import { xjService } from '@/services/super-admin-external-jobs.service';
import type {
  ConnectorKind,
  LegalBasis,
  PublishMode,
  SourceCategory,
  SourceKind,
  SourceMedium,
} from '@/types/external-jobs';
import {
  Field,
  Loading,
  Notice,
  Section,
  XJ,
  XjPage,
  inputCls,
  textareaCls,
  useAct,
} from '@/components/super-admin/external-jobs/ui';
import { ConfigEditor, parseConfig } from '@/components/super-admin/external-jobs/SourceConfig';
import {
  CATEGORY_LABEL,
  LEGAL_BASIS_LABEL,
  MEDIUM_LABEL,
  PUBLISH_MODE_HINT,
  PUBLISH_MODE_LABEL,
  optionsOf,
} from '@/components/super-admin/external-jobs/labels';
import DatePicker from '@/components/ui/DatePicker';

const R = ROUTES.SUPER_ADMIN;

/** The category a kind usually belongs to (the form's starting point). */
const KIND_CATEGORY: Record<SourceKind, SourceCategory> = {
  WORKABLE_FEED: 'ATS_PUBLIC',
  LEVER: 'ATS_PUBLIC',
  ASHBY: 'ATS_PUBLIC',
  ASHBY_PARTNER_FEED: 'ATS_PARTNER',
  SMARTRECRUITERS: 'ATS_PUBLIC',
  GREENHOUSE: 'ATS_PUBLIC',
  WORKDAY_SITEMAP: 'CAREERS_SITE',
  ICIMS_FEED: 'ATS_PARTNER',
  PERSONIO: 'ATS_PUBLIC',
  BREEZY: 'ATS_PUBLIC',
  BAMBOOHR: 'ATS_PUBLIC',
  TEAMTAILOR: 'ATS_PUBLIC',
  RECRUITEE: 'ATS_PUBLIC',
  JAZZHR: 'ATS_PUBLIC',
  ORACLE_RECRUITING: 'CAREERS_SITE',
  XML_FEED: 'EMPLOYER_FEED',
  JSONLD: 'CAREERS_SITE',
  JSON_API: 'EMPLOYER_FEED',
  RSS_ATOM: 'EMPLOYER_FEED',
  FILE_IMPORT: 'EMPLOYER_FEED',
  PUSH_API: 'EMPLOYER_FEED',
  ADZUNA: 'AGGREGATOR',
  JOOBLE: 'AGGREGATOR',
  EDITORIAL: 'GOVERNMENT',
};

/** Legal bases that need no licence reference (the vendor's public API, or an official notice). */
const NO_LICENCE: LegalBasis[] = ['PUBLIC_CAREERS_API', 'OFFICIAL_NOTICE'];

function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/**
 * Add a source (free-routes §3.13): route, connector and medium, the
 * connection, the legal basis and licence (required), then test and dry run
 * on its page before it goes live.
 */
export default function NewSourcePage() {
  const router = useRouter();
  const params = useSearchParams();
  const { act, busy } = useAct();
  const { data: routes } = useQuery({
    queryKey: [XJ, 'routes'],
    queryFn: () => xjService.routes(),
  });
  const { data: kinds, isLoading } = useQuery({
    queryKey: [XJ, 'source-kinds'],
    queryFn: () => xjService.sourceKinds(),
    staleTime: 5 * 60_000,
  });

  const [routeId, setRouteId] = useState(params.get('routeId') ?? '');
  const [kind, setKind] = useState<SourceKind | ''>('');
  const [medium, setMedium] = useState<SourceMedium | ''>('');
  const [category, setCategory] = useState<SourceCategory>('EMPLOYER_FEED');
  const [displayName, setDisplayName] = useState('');
  const [key, setKey] = useState('');
  const [keyTouched, setKeyTouched] = useState(false);
  const [legalBasis, setLegalBasis] = useState<LegalBasis>('PUBLISHER_AGREEMENT');
  const [licenceRef, setLicenceRef] = useState('');
  const [licenceNotes, setLicenceNotes] = useState('');
  const [licenceStartsAt, setLicenceStartsAt] = useState('');
  const [licenceEndsAt, setLicenceEndsAt] = useState('');
  const [publishMode, setPublishMode] = useState<PublishMode | ''>('');
  const [configText, setConfigText] = useState('{}');

  const route = useMemo(() => routes?.find((r) => r.id === routeId), [routes, routeId]);
  const connector: ConnectorKind | undefined = useMemo(
    () => kinds?.find((k) => k.kind === kind),
    [kinds, kind],
  );

  // A route brings its legal basis and category (once, when it is chosen or loads).
  const [appliedRouteId, setAppliedRouteId] = useState<string | null>(null);
  if (route && appliedRouteId !== route.id) {
    setAppliedRouteId(route.id);
    setLegalBasis(route.legalBasis);
    if (route.category) setCategory(route.category);
  }

  function pickKind(k: SourceKind) {
    setKind(k);
    const c = kinds?.find((x) => x.kind === k);
    setMedium(c?.mediums[0] ?? '');
    if (!route?.category) setCategory(KIND_CATEGORY[k]);
    setConfigText(JSON.stringify(c?.configExample ?? {}, null, 2));
  }

  const config = parseConfig(configText);
  const needsLicence = !NO_LICENCE.includes(legalBasis);
  const ready =
    Boolean(routeId && kind && medium) &&
    displayName.trim().length >= 2 &&
    /^[a-z0-9][a-z0-9-]{1,59}$/.test(key) &&
    (!needsLicence || licenceRef.trim().length > 0) &&
    !config.error;

  async function submit() {
    const value = config.value;
    if (!kind || !medium || !value) return;
    const created = await act(
      'create',
      () =>
        xjService.createSource({
          routeId,
          key,
          displayName: displayName.trim(),
          kind,
          medium,
          category,
          legalBasis,
          licenceRef: licenceRef.trim() || undefined,
          licenceNotes: licenceNotes.trim() || undefined,
          licenceStartsAt: licenceStartsAt
            ? new Date(`${licenceStartsAt}T00:00:00+05:30`).toISOString()
            : undefined,
          licenceEndsAt: licenceEndsAt
            ? new Date(`${licenceEndsAt}T23:59:59+05:30`).toISOString()
            : undefined,
          publishMode: publishMode || null,
          config: value,
        }),
      {
        success:
          'Source added as a draft: set its credentials, test it and run a dry run before activating',
      },
    );
    if (created) router.push(R.XJ_SOURCE(created.id));
  }

  return (
    <XjPage
      title="Add a source"
      description="A source starts as a draft. It goes live only after its connection test and a dry run pass."
      permission={PERM.EXTERNAL_JOBS_SOURCES_CREATE}
      back={{ href: R.XJ_SOURCES, label: 'Sources' }}
    >
      {isLoading && <Loading />}
      <Section title="Where it reads from">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Field label="Route">
            <Select
              value={routeId}
              onChange={setRouteId}
              placeholder="Choose a route"
              options={(routes ?? []).map((r) => ({ value: r.id, label: `${r.key} — ${r.name}` }))}
            />
          </Field>
          <Field label="Connector" hint={connector?.unavailableReason ?? undefined}>
            <Select
              value={kind}
              onChange={(v) => pickKind(v as SourceKind)}
              placeholder="Choose a connector"
              searchable
              options={(kinds ?? []).map((k) => ({
                value: k.kind,
                label: k.available ? k.label : `${k.label} (unavailable)`,
              }))}
            />
          </Field>
          <Field label="Medium">
            <Select
              value={medium}
              onChange={(v) => setMedium(v as SourceMedium)}
              placeholder="Choose the medium"
              disabled={!connector}
              options={(connector?.mediums ?? []).map((m) => ({
                value: m,
                label: MEDIUM_LABEL[m],
              }))}
            />
          </Field>
          <Field label="Display name">
            <input
              className={inputCls}
              value={displayName}
              onChange={(e) => {
                setDisplayName(e.target.value);
                if (!keyTouched) setKey(slug(e.target.value));
              }}
            />
          </Field>
          <Field label="Key" hint="Lower-case letters, digits and hyphens; it cannot change later.">
            <input
              className={`${inputCls} font-mono`}
              value={key}
              onChange={(e) => {
                setKeyTouched(true);
                setKey(e.target.value.toLowerCase());
              }}
            />
          </Field>
          <Field label="Category">
            <Select
              value={category}
              onChange={(v) => setCategory(v as SourceCategory)}
              options={optionsOf(CATEGORY_LABEL)}
            />
          </Field>
        </div>
        {connector && !connector.available && (
          <div className="mt-4">
            <Notice tone="warning">
              {connector.label} is not available yet
              {connector.unavailableReason ? `: ${connector.unavailableReason}` : ''}.
            </Notice>
          </div>
        )}
        {connector?.multiBoard && (
          <div className="mt-4">
            <Notice tone="info">
              {connector.label} reads one board per employer account
              {connector.boardUrlExample ? ` (like ${connector.boardUrlExample})` : ''}. Add or
              discover boards on the source&apos;s page; each board runs once it is approved (after
              a notice period, if the source sets one).
            </Notice>
          </div>
        )}
      </Section>

      <Section
        title="Legal basis and licence"
        description="Required. A licensed route never runs without the signed agreement on record (rule L3)."
      >
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Field label="Legal basis">
            <Select
              value={legalBasis}
              onChange={(v) => setLegalBasis(v as LegalBasis)}
              options={optionsOf(LEGAL_BASIS_LABEL)}
            />
          </Field>
          <Field
            label={needsLicence ? 'Licence reference (required)' : 'Licence reference'}
            className="lg:col-span-3"
          >
            <input
              className={inputCls}
              value={licenceRef}
              placeholder="The signed agreement: its number, date and where it is filed"
              onChange={(e) => setLicenceRef(e.target.value)}
            />
          </Field>
          <Field label="Starts">
            <DatePicker
              value={licenceStartsAt}
              onChange={setLicenceStartsAt}
              clearable
              ariaLabel="Licence starts"
              inputSize="sm"
              className="h-9"
            />
          </Field>
          <Field label="Ends" hint="Runs stop on this date.">
            <DatePicker
              value={licenceEndsAt}
              onChange={setLicenceEndsAt}
              clearable
              ariaLabel="Licence ends"
              inputSize="sm"
              className="h-9"
            />
          </Field>
          <Field label="Notes" className="md:col-span-2">
            <textarea
              rows={2}
              className={textareaCls}
              value={licenceNotes}
              placeholder="What the agreement allows: full text, logo, indexing, attribution wording…"
              onChange={(e) => setLicenceNotes(e.target.value)}
            />
          </Field>
        </div>
      </Section>

      <Section title="Publish mode">
        <div className="max-w-md">
          <Field
            label="Publish mode"
            hint={
              publishMode
                ? PUBLISH_MODE_HINT[publishMode]
                : route
                  ? PUBLISH_MODE_HINT[route.publishMode]
                  : undefined
            }
          >
            <Select
              value={publishMode}
              onChange={(v) => setPublishMode(v as PublishMode | '')}
              options={[
                {
                  value: '',
                  label: route
                    ? `The route's (${PUBLISH_MODE_LABEL[route.publishMode]})`
                    : "The route's",
                },
                ...optionsOf(PUBLISH_MODE_LABEL),
              ]}
            />
          </Field>
        </div>
      </Section>

      <Section
        title="Connection"
        description="Endpoint, field map, paging and auth type. Credentials (tokens, keys, passwords) are added on the source's page, encrypted and write-only."
      >
        {connector ? (
          <ConfigEditor
            text={configText}
            onChange={setConfigText}
            schema={connector.configSchema}
          />
        ) : (
          <p className="text-sm text-[var(--text-muted)]">Choose a connector first.</p>
        )}
      </Section>

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => router.push(R.XJ_SOURCES)}>
          Cancel
        </Button>
        <Button disabled={!ready} isLoading={busy === 'create'} onClick={submit}>
          Add source
        </Button>
      </div>
    </XjPage>
  );
}
