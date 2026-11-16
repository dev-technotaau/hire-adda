'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import CompanyMatchList from '@/components/company-integrity/CompanyMatchList';
import type { IdentityConflictDetail } from '@/types/company-integrity';

/**
 * What a company profile save hears when the company collides with one
 * already on Hire Adda (409 COMPANY_IDENTITY_CONFLICT):
 *
 *   refused   a GSTIN, CIN or LLPIN another company holds, or a verified
 *             company's PAN, website or email domain: change it, or ask that
 *             company to add you to its team
 *   confirm   a verified company's name (or a protected name, or a known
 *             employer's unclaimed page): the owner confirms they understand;
 *             it is then checked before its jobs go live, its page hidden and
 *             its open jobs paused meanwhile
 *   choose    a new company that resembles others (sign-up, or staff creating
 *             an employer): confirming makes it as a separate business
 *
 * `IdentityConflictPanel` is the body alone, for a form that is itself in a
 * dialog (the super admin's Create user): a second dialog over it would close
 * both on Escape.
 */

/** How a conflict reads, and whether it can be confirmed. */
export function conflictView(
  conflict: IdentityConflictDetail,
  opts: { canConfirm: boolean; forStaff?: boolean },
) {
  const choosing = conflict.decision === 'CHOOSE';
  const confirmable = (conflict.decision === 'CONFIRM' || choosing) && opts.canConfirm;
  // Held only because of a known employer's unclaimed page: it may be theirs
  const confirming = conflict.matches.filter((m) => m.decision === 'CONFIRM');
  const unclaimedOnly =
    confirming.length > 0 &&
    confirming.every((m) => m.status === 'UNCLAIMED') &&
    !conflict.confirmKeys.some((k) => k.startsWith('block:'));
  const title = confirmable
    ? unclaimedOnly
      ? 'This company already has a page here'
      : 'Is this a different business?'
    : 'This company is already on Hire Adda';
  const confirmLabel = opts.forStaff
    ? unclaimedOnly
      ? 'Create and have it checked'
      : 'Create as a different business'
    : unclaimedOnly
      ? 'Save and have it checked'
      : 'Save as a different business';
  return { choosing, confirmable, unclaimedOnly, title, confirmLabel };
}

interface IdentityConflictPanelProps {
  conflict: IdentityConflictDetail;
  /** The "it's a different business" box, when the conflict can be confirmed */
  different: boolean;
  onDifferentChange: (value: boolean) => void;
  canConfirm: boolean;
  /**
   * Staff making the company for someone else (super admin Create user): the
   * wording is about the company, not "my company".
   */
  forStaff?: boolean;
}

export function IdentityConflictPanel({
  conflict,
  different,
  onDifferentChange,
  canConfirm,
  forStaff = false,
}: IdentityConflictPanelProps) {
  const { choosing, confirmable, unclaimedOnly } = conflictView(conflict, { canConfirm, forStaff });
  return (
    <div className="space-y-4">
      <div
        className={
          confirmable
            ? 'flex gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900'
            : 'flex gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800'
        }
      >
        {confirmable ? (
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
        ) : (
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        )}
        <p>{conflict.message}</p>
      </div>

      <CompanyMatchList matches={conflict.matches} />

      {confirmable ? (
        <label className="flex items-start gap-2 text-sm text-[var(--text)]">
          <input
            type="checkbox"
            className="accent-primary mt-0.5 h-4 w-4"
            checked={different}
            onChange={(e) => onDifferentChange(e.target.checked)}
          />
          <span>
            {choosing
              ? forStaff
                ? 'This company is a different business from the ones above, and needs its own profile.'
                : 'My company is a different business from the ones above.'
              : forStaff
                ? unclaimedOnly
                  ? "This company is checked before its jobs go live; until then its page is hidden and its open jobs are paused. If that page is this company, verifying it (GST certificate or the owner's ID) links the two."
                  : "This company is a different business from the one above. It is checked before its jobs go live (until then its page is hidden and its open jobs are paused); verifying it (GST certificate or the owner's ID) is the fastest way through."
                : unclaimedOnly
                  ? "I understand Hire Adda checks my company before its jobs go live, and that until then its page is hidden and its open jobs are paused. If that page is my company, verifying mine (GST certificate or the owner's ID) links the two; if not, mine is a different business."
                  : "My company is a different business from the one above. I understand we'll check it before its jobs go live (until then its page is hidden and its open jobs are paused), and that verifying my company (GST certificate or the owner's ID) is the fastest way through."}
          </span>
        </label>
      ) : forStaff ? (
        <p className="text-sm text-[var(--text-secondary)]">
          If this person works for that company, its admin can add them to its team instead of a
          second company being made. If someone may be using that company&apos;s details, look into
          it from Company integrity.
        </p>
      ) : (
        <p className="text-sm text-[var(--text-secondary)]">
          If you work for that company, ask its admin to add you to their team instead of creating a
          second profile. If you think someone is using your company&apos;s details, write to{' '}
          <a href="mailto:support@hireadda.in" className="text-primary hover:underline">
            support@hireadda.in
          </a>{' '}
          or report the company from its page.{' '}
          <Link href="/help" className="text-primary hover:underline">
            Get help
          </Link>
        </p>
      )}
    </div>
  );
}

interface IdentityConflictDialogProps {
  conflict: IdentityConflictDetail | null;
  onClose: () => void;
  /** Save again, acknowledging these matches */
  onConfirm?: (keys: string[]) => void;
  busy?: boolean;
  /** Worded for staff making the company for someone else */
  forStaff?: boolean;
}

export default function IdentityConflictDialog({
  conflict,
  onClose,
  onConfirm,
  busy,
  forStaff = false,
}: IdentityConflictDialogProps) {
  const [different, setDifferent] = useState(false);
  if (!conflict) return null;
  const { confirmable, title, confirmLabel } = conflictView(conflict, {
    canConfirm: Boolean(onConfirm),
    forStaff,
  });

  return (
    <Modal
      isOpen
      onClose={() => {
        setDifferent(false);
        onClose();
      }}
      title={title}
      size="lg"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            {confirmable ? 'Go back and change it' : 'Close'}
          </Button>
          {confirmable && (
            <Button
              disabled={!different}
              isLoading={busy}
              onClick={() => onConfirm?.(conflict.confirmKeys)}
            >
              {confirmLabel}
            </Button>
          )}
        </div>
      }
    >
      <IdentityConflictPanel
        conflict={conflict}
        different={different}
        onDifferentChange={setDifferent}
        canConfirm={Boolean(onConfirm)}
        forStaff={forStaff}
      />
    </Modal>
  );
}
