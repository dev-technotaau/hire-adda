'use client';

/**
 * Open a ticket for someone (support.tickets.create): a phone call, a
 * WhatsApp message or a walk-in. An existing account with that email owns
 * the ticket; otherwise it's a guest ticket. The ticket is assigned to the
 * agent who opens it.
 */

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Modal from '@/components/ui/Modal';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import { showToast } from '@/components/ui/Toast';
import SupportAttachmentInput, {
  SIGNED_IN_ATTACHMENT_LIMITS,
} from '@/components/support/SupportAttachmentInput';
import { ticketService } from '@/services/ticket.service';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { SUPPORT_CATEGORIES } from '@/constants/support-categories';
import { apiFieldErrors } from '@/lib/form-errors';
import { TICKET_PRIORITY_LABELS } from '@/types/ticket';
import type { PendingAttachment, TicketCategory, TicketPriority } from '@/types/ticket';
import type { ApiError } from '@/types/api';

const CATEGORY_OPTIONS = SUPPORT_CATEGORIES.map((c) => ({ value: c.value, label: c.label }));
const PRIORITY_OPTIONS = [
  { value: '', label: 'From the topic' },
  ...Object.entries(TICKET_PRIORITY_LABELS).map(([value, label]) => ({ value, label })),
];

export default function StaffTicketModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState({
    requesterEmail: '',
    requesterName: '',
    phone: '',
    subject: '',
    description: '',
    category: 'GENERAL' as TicketCategory,
    priority: '' as '' | TicketPriority,
    internalNote: '',
    notifyRequester: true,
  });
  const [files, setFiles] = useState<PendingAttachment[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };

  const create = useMutation({
    mutationFn: () =>
      ticketService.createStaffTicket({
        requesterEmail: form.requesterEmail.trim(),
        requesterName: form.requesterName.trim() || undefined,
        phone: form.phone.trim() || undefined,
        subject: form.subject.trim(),
        description: form.description.trim(),
        category: form.category,
        priority: form.priority || undefined,
        internalNote: form.internalNote.trim() || undefined,
        notifyRequester: form.notifyRequester,
        attachments: files,
      }),
    onSuccess: (res) => {
      showToast.success(`Ticket ${res.data.ticketNumber} opened`);
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.TICKETS.ALL_LIST });
      onClose();
      router.push(ROUTES.ADMIN.TICKET_DETAIL(res.data.id));
    },
    onError: (err) => {
      setErrors(apiFieldErrors(err));
      showToast.error((err as unknown as ApiError)?.message || "The ticket couldn't be opened");
    },
  });

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Open a ticket for someone" size="lg">
      <form
        ref={formRef}
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          const next: Record<string, string> = {};
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.requesterEmail.trim()))
            next.requesterEmail = 'Enter their email';
          if (form.subject.trim().length < 3) next.subject = 'Add a subject';
          if (form.description.trim().length < 10)
            next.description = 'Describe the request (10+ characters)';
          setErrors(next);
          if (!Object.keys(next).length) create.mutate();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Their email"
            type="email"
            value={form.requesterEmail}
            onChange={(e) => set('requesterEmail', e.target.value)}
            error={errors.requesterEmail}
            helperText="An account with this email will own the ticket."
            required
          />
          <Input
            label="Their name (if no account)"
            value={form.requesterName}
            onChange={(e) => set('requesterName', e.target.value)}
          />
          <Input
            label="Phone (optional)"
            type="tel"
            value={form.phone}
            onChange={(e) => set('phone', e.target.value)}
            error={errors.phone}
          />
          <Select
            label="Topic"
            options={CATEGORY_OPTIONS}
            value={form.category}
            onChange={(v) => set('category', (v || 'GENERAL') as TicketCategory)}
            searchable
            clearable={false}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Input
              label="Subject"
              value={form.subject}
              onChange={(e) => set('subject', e.target.value)}
              error={errors.subject}
              maxLength={200}
              required
            />
          </div>
          <Select
            label="Priority"
            options={PRIORITY_OPTIONS}
            value={form.priority}
            onChange={(v) => set('priority', v as '' | TicketPriority)}
          />
        </div>
        <Textarea
          label="What they asked (in their words)"
          rows={4}
          value={form.description}
          onChange={(e) => set('description', e.target.value)}
          error={errors.description}
          maxLength={5000}
          required
        />
        <Textarea
          label="Internal note (optional)"
          rows={2}
          value={form.internalNote}
          onChange={(e) => set('internalNote', e.target.value)}
          placeholder="Only staff see this"
        />
        <SupportAttachmentInput
          value={files}
          onChange={setFiles}
          limits={SIGNED_IN_ATTACHMENT_LIMITS}
          pasteTargetRef={formRef}
          compact
        />
        <Checkbox
          label="Email them a copy with the ticket number"
          checked={form.notifyRequester}
          onChange={(e) => set('notifyRequester', e.target.checked)}
        />
        <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={create.isPending}>
            Open ticket
          </Button>
        </div>
      </form>
    </Modal>
  );
}
