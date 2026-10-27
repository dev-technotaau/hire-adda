'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Ban, GitMerge } from 'lucide-react';
import {
  RegistryOverrideField,
  registryOverrideMissing,
  type RegistryOverride,
} from '@/components/company-integrity/admin/IdentityChecks';
import { verificationService } from '@/services/verification.service';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { registryRedFlagOf } from '@/types/company-integrity';

/**
 * Company integrity on approving an employer's verification: a company held
 * for an identity check needs the reviewer to say they checked it is the
 * business it says it is; a restricted company or a PAN another verified
 * company holds can't be approved; a GSTIN the registry never issued, or a
 * registration that isn't active, takes the reviewer's override and reason;
 * matching unclaimed pages can be merged into the company as it is verified.
 */

export interface IntegrityApproval {
  integrityConfirmed: boolean;
  mergeUnclaimedIds: string[];
  registryOverride: boolean;
  registryOverrideNote: string;
  /** Approving would be refused (restricted, or the PAN is taken) */
  blocked: boolean;
  /** The confirmation is needed and not given yet */
  needsConfirmation: boolean;
  /** The registry override is needed and not given yet */
  needsRegistryOverride: boolean;
}

export default function IntegrityApprovalOptions({
  requestId,
  serverRegistryFlag,
  onChange,
}: {
  requestId: string;
  /** The API's refusal over a registry red flag the stored answer didn't show yet */
  serverRegistryFlag?: string | null;
  onChange: (value: IntegrityApproval) => void;
}) {
  const { data } = useQuery({
    queryKey: QUERY_KEYS.VERIFICATIONS.DETAIL(requestId),
    queryFn: () => verificationService.getVerificationDetail(requestId),
  });
  const identity = data?.data?.signals.identity ?? null;
  const [confirmed, setConfirmed] = useState(false);
  const [merge, setMerge] = useState<string[] | null>(null);
  const [registry, setRegistry] = useState<RegistryOverride>({ override: false, note: '' });

  // Pages the employer confirmed, or matched by domain, are ticked to start with
  const defaults =
    identity?.unclaimedMatches
      .filter((m) => m.employerConfirmed || m.matchedBy === 'DOMAIN')
      .map((m) => m.company.id) ?? [];
  const mergeIds = merge ?? defaults;
  // mergeIds is derived from merge/defaults; the effect is keyed on its contents
  const mergeKey = mergeIds.join(',');
  const held = identity?.integrity.status === 'UNDER_REVIEW';
  const restricted = identity?.integrity.status === 'RESTRICTED';
  const blocked = Boolean(restricted || identity?.panHeldBy);
  const registryFlag = registryRedFlagOf(identity?.registry) ?? serverRegistryFlag ?? null;
  const needsRegistryOverride = registryOverrideMissing(registryFlag, registry);

  useEffect(() => {
    onChange({
      integrityConfirmed: confirmed,
      mergeUnclaimedIds: mergeIds,
      registryOverride: Boolean(registryFlag) && registry.override,
      registryOverrideNote: registry.note.trim(),
      blocked,
      needsConfirmation: held && !confirmed,
      needsRegistryOverride,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    confirmed,
    mergeKey,
    blocked,
    held,
    registryFlag,
    registry.override,
    registry.note,
    needsRegistryOverride,
  ]);

  if (!identity && !registryFlag) return null;
  const items: React.ReactNode[] = [];
  if (registryFlag) {
    items.push(
      <RegistryOverrideField
        key="registry"
        flag={registryFlag}
        value={registry}
        onChange={setRegistry}
      />,
    );
  }
  if (!identity) return <div className="space-y-3">{items}</div>;
  if (restricted) {
    items.push(
      <p key="restricted" className="flex gap-2 text-sm text-red-700">
        <Ban className="mt-0.5 h-4 w-4 shrink-0" />
        This company is restricted by the integrity team. Lift the restriction before verifying it.
      </p>,
    );
  }
  if (identity.panHeldBy) {
    items.push(
      <p key="pan" className="flex gap-2 text-sm text-red-700">
        <Ban className="mt-0.5 h-4 w-4 shrink-0" />
        {identity.panHeldBy.companyName} is already verified with the same PAN (the same legal
        entity). Approving is refused: resolve the duplicate first.
      </p>,
    );
  }
  if (held) {
    const cases = identity.integrity.openCases;
    items.push(
      <div
        key="held"
        className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
      >
        <p className="flex gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            This company is held for an identity check.{' '}
            {identity.integrity.reason ??
              'Its name is like that of a company already verified on Hire Adda.'}
            {cases.length > 0 && (
              <>
                {' '}
                See{' '}
                {cases.map((c, i) => (
                  <span key={c.id}>
                    {i > 0 && ', '}
                    <Link
                      href={ROUTES.SUPER_ADMIN.COMPANY_INTEGRITY_CASE(c.id)}
                      target="_blank"
                      className="font-medium underline"
                    >
                      {c.reference}
                    </Link>
                  </span>
                ))}
                .
              </>
            )}
          </span>
        </p>
        <label className="mt-2 flex items-start gap-2">
          <input
            type="checkbox"
            className="accent-primary mt-0.5 h-4 w-4"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          <span>
            I checked it is the business it says it is (registry name, documents, website).
            Approving clears the hold, reopens the jobs it paused and closes its duplicate cases.
          </span>
        </label>
      </div>,
    );
  }
  if (identity.unclaimedMatches.length > 0) {
    items.push(
      <div key="merge" className="rounded-lg border border-[var(--border)] p-3 text-sm">
        <p className="mb-2 flex gap-2 font-medium text-[var(--text)]">
          <GitMerge className="mt-0.5 h-4 w-4 shrink-0" /> Merge matching unclaimed pages into this
          company
        </p>
        {identity.unclaimedMatches.map((m) => (
          <label key={m.id} className="mb-1 flex items-start gap-2 text-[var(--text-secondary)]">
            <input
              type="checkbox"
              className="accent-primary mt-0.5 h-4 w-4"
              checked={mergeIds.includes(m.company.id)}
              onChange={() =>
                setMerge(
                  mergeIds.includes(m.company.id)
                    ? mergeIds.filter((x) => x !== m.company.id)
                    : [...mergeIds, m.company.id],
                )
              }
            />
            <span>
              {m.company.companyName}{' '}
              <span className="text-xs">
                (by {m.matchedBy.toLowerCase()}
                {m.employerConfirmed ? '; the employer says it is theirs' : ''})
              </span>
            </span>
          </label>
        ))}
      </div>,
    );
  }
  if (items.length === 0) return null;
  return <div className="space-y-3">{items}</div>;
}
