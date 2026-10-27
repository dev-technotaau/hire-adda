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
 */

interface IdentityConflictDialogProps {
  conflict: IdentityConflictDetail | null;
  onClose: () => void;
  /** Save again, acknowledging these matches */
  onConfirm?: (keys: string[]) => void;
  busy?: boolean;
}

export default function IdentityConflictDialog({
  conflict,
  onClose,
  onConfirm,
  busy,
}: IdentityConflictDialogProps) {
  const [different, setDifferent] = useState(false);
  if (!conflict) return null;
  const confirmable = conflict.decision === 'CONFIRM' && Boolean(onConfirm);
  // Held only because of a known employer's unclaimed page: it may be theirs
  const confirming = conflict.matches.filter((m) => m.decision === 'CONFIRM');
  const unclaimedOnly =
    confirming.length > 0 &&
    confirming.every((m) => m.status === 'UNCLAIMED') &&
    !conflict.confirmKeys.some((k) => k.startsWith('block:'));

  return (
    <Modal
      isOpen
      onClose={() => {
        setDifferent(false);
        onClose();
      }}
      title={
        confirmable
          ? unclaimedOnly
            ? 'This company already has a page here'
            : 'Is this a different business?'
          : 'This company is already on Hire Adda'
      }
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
              {unclaimedOnly ? 'Save and have it checked' : 'Save as a different business'}
            </Button>
          )}
        </div>
      }
    >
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
              onChange={(e) => setDifferent(e.target.checked)}
            />
            <span>
              {unclaimedOnly
                ? "I understand Hire Adda checks my company before its jobs go live, and that until then its page is hidden and its open jobs are paused. If that page is my company, verifying mine (GST certificate or the owner's ID) links the two; if not, mine is a different business."
                : "My company is a different business from the one above. I understand we'll check it before its jobs go live (until then its page is hidden and its open jobs are paused), and that verifying my company (GST certificate or the owner's ID) is the fastest way through."}
            </span>
          </label>
        ) : (
          <p className="text-sm text-[var(--text-secondary)]">
            If you work for that company, ask its admin to add you to their team instead of creating
            a second profile. If you think someone is using your company&apos;s details, write to{' '}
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
    </Modal>
  );
}
