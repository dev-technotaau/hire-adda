'use client';

import { useState } from 'react';
import { AlertTriangle, Eye, Send } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { showToast } from '@/components/ui/Toast';
import {
  Check,
  Field,
  Notice,
  errMsg,
  textareaCls,
} from '@/components/super-admin/external-jobs/ui';
import { assistedHiringService } from '@/services/assisted-hiring.service';
import type { ModalProps } from './ActionModals';

/**
 * Send shortlisted profiles to the company: choose which (by role, when the
 * request has several), add a message, see the exact email, send. A
 * candidate from outside Hire Adda still missing its CV or details can't be
 * chosen (27 Nov 2026; the API refuses it too). Delivered profiles can't be
 * changed after. The request reads as delivered once every role has its
 * promised candidates.
 */
export default function DeliverModal({ req, onClose, onDone }: ModalProps) {
  const pending = req.profiles.filter((p) => !p.deliveredAt);
  const ready = (p: (typeof pending)[number]) =>
    !p.blocksCompany && !p.hiddenFromEmployers && p.missing.length === 0;
  const [chosen, setChosen] = useState<string[]>(() => pending.filter(ready).map((p) => p.id));
  const several = req.roles.length > 1;
  const firstRole = req.roles[0]?.id ?? null;
  const roleOf = (p: (typeof pending)[number]) =>
    req.roles.find((r) => r.id === (p.roleId ?? firstRole));
  // Shown by role, in the request's role order
  const ordered = several
    ? req.roles.flatMap((r) => pending.filter((p) => (p.roleId ?? firstRole) === r.id))
    : pending;
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [busy, setBusy] = useState<'preview' | 'send' | null>(null);
  const batch = req.deliveryCount + 1;
  const withoutCv = pending.filter((p) => chosen.includes(p.id) && !p.cvSource);

  const toggle = (id: string, on: boolean) => {
    setPreview(null);
    setChosen((all) => (on ? [...all, id] : all.filter((x) => x !== id)));
  };

  const showPreview = async () => {
    setBusy('preview');
    try {
      const res = await assistedHiringService.superAdmin.previewDelivery(
        req.id,
        chosen,
        message.trim() || null,
      );
      setPreview({ subject: res.subject, html: res.html });
    } catch (e) {
      showToast.error(errMsg(e, 'No preview'));
    } finally {
      setBusy(null);
    }
  };

  const send = async () => {
    setBusy('send');
    try {
      const next = await assistedHiringService.superAdmin.deliver(
        req.id,
        chosen,
        message.trim() || null,
      );
      onDone(next);
      onClose();
      showToast.success(
        `${chosen.length} profile${chosen.length === 1 ? '' : 's'} delivered to ${req.company?.name ?? 'the company'}`,
      );
    } catch (e) {
      showToast.error(errMsg(e, 'Not delivered'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={batch > 1 ? `Deliver batch ${batch}` : 'Deliver the profiles'}
      size="xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="outline"
            leftIcon={<Eye className="h-4 w-4" />}
            onClick={showPreview}
            isLoading={busy === 'preview'}
            disabled={chosen.length === 0 || busy !== null}
          >
            Preview email
          </Button>
          <Button
            leftIcon={<Send className="h-4 w-4" />}
            onClick={send}
            isLoading={busy === 'send'}
            disabled={chosen.length === 0 || busy !== null}
          >
            Deliver {chosen.length}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-[var(--text-secondary)]">
          The company&apos;s team gets an email and a WhatsApp message, and the profiles appear on
          their request page with stamped CVs. Contact details of Hire Adda candidates unlock for
          the company, and each delivered profile uses one matched-profile credit of their plan.
          Delivered profiles can&apos;t be edited or removed.
        </p>

        <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
          {ordered.map((p, i) => {
            const role = roleOf(p);
            const newRole = several && role && roleOf(ordered[i - 1] ?? p) !== role;
            return (
              <li key={p.id} className="flex flex-col">
                {(newRole || (several && i === 0)) && role && (
                  <p className="bg-[var(--bg-secondary)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)]">
                    {role.title || 'Role'} · {role.progress.delivered} of {role.profilesCommitted}{' '}
                    delivered so far
                  </p>
                )}
                <div className="flex items-start gap-3 px-3 py-2.5">
                  <span className="pt-0.5">
                    <Check
                      checked={chosen.includes(p.id)}
                      onChange={(on) => toggle(p.id, on)}
                      label={`Deliver ${p.candidateName}`}
                      disabled={p.missing.length > 0}
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[var(--text)]">
                      {p.candidateName}
                      {p.candidateHeadline && (
                        <span className="font-normal text-[var(--text-secondary)]">
                          {' '}
                          · {p.candidateHeadline}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {p.cvSource ? 'CV ready' : 'No CV: details only'}
                      {p.notes ? '' : ' · no note on why they fit'}
                    </p>
                    {p.missing.length > 0 && (
                      <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-amber-700">
                        <AlertTriangle className="h-3.5 w-3.5" /> Complete it first (Edit on the
                        shortlist): {p.missing.join(', ')}
                      </p>
                    )}
                    {p.blocksCompany && (
                      <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-red-700">
                        <AlertTriangle className="h-3.5 w-3.5" /> Asked not to be shown to this
                        company: remove them from the shortlist
                      </p>
                    )}
                    {p.hiddenFromEmployers && !p.blocksCompany && (
                      <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-red-700">
                        <AlertTriangle className="h-3.5 w-3.5" /> Hid their profile from employers:
                        remove them from the shortlist
                      </p>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

        {withoutCv.length > 0 && (
          <Notice tone="warning">
            {withoutCv.map((p) => p.candidateName).join(', ')}{' '}
            {withoutCv.length === 1 ? 'has' : 'have'} no CV. The company gets the details only.
          </Notice>
        )}

        <Field label="Message to the company (optional)" hint="Added to the email and the history.">
          <textarea
            className={textareaCls}
            rows={3}
            maxLength={4000}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setPreview(null);
            }}
            placeholder="e.g. Two of these can join within 15 days; Priya is the strongest on the brief."
          />
        </Field>

        {preview && (
          <div className="overflow-hidden rounded-lg border border-[var(--border)]">
            <p className="border-b border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-secondary)]">
              Subject: <span className="font-medium text-[var(--text)]">{preview.subject}</span>
            </p>
            <iframe
              title="Delivery email preview"
              srcDoc={preview.html}
              sandbox=""
              className="h-[28rem] w-full bg-white"
            />
          </div>
        )}
      </div>
    </Modal>
  );
}
