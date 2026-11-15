'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Select from '@/components/ui/Select';
import DatePicker from '@/components/ui/DatePicker';
import FormattedTextarea from '@/components/super-admin/whatsapp/FormattedTextarea';
import { waMediaKind } from '@/constants/config';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';

/**
 * Schedule a message — plain text, a FILE, or an approved template — to be sent
 * later.
 *
 * The file option is not cosmetic parity with the attach menu: "send this price
 * list at 9am tomorrow" was impossible, and the schedule button sitting next to
 * the paperclip made the gap read as a bug. The bytes are archived server-side
 * at schedule time and uploaded to Meta seconds before the send, because a Meta
 * media id expires after 30 days.
 *
 * A template is filled in on the template form itself (`onScheduleTemplate`),
 * which collects every value one can take: header file, link or pin, link
 * buttons, coupon, offer expiry, tap target, products and carousel cards. This
 * sheet only ever offered the body values, so any template needing more had to
 * be refused.
 */
export default function ScheduleMessageModal({
  conversationId,
  initialText,
  onClose,
  onScheduleTemplate,
}: {
  conversationId: string;
  initialText?: string;
  onClose: () => void;
  /** Open the template form in send-later mode, at the time picked here (if any). */
  onScheduleTemplate: (sendAt: string) => void;
}) {
  const qc = useQueryClient();
  const [kind, setKind] = useState<'text' | 'template' | 'media'>('text');
  const [text, setText] = useState(initialText ?? '');
  const [file, setFile] = useState<File | null>(null);
  /**
   * Whether the chosen file can carry a caption at all.
   *
   * Same rule the send path enforces: Meta accepts no caption on a sticker or on
   * audio, and the server drops it. This sheet offered the box for every file, so
   * scheduling an MP3 with a note sent the file and silently discarded the note —
   * and the operator only learned that from the customer, hours later.
   */
  const mediaCaptionless = useMemo(() => {
    if (!file) return false;
    const k = waMediaKind(file.type || 'application/octet-stream', file.size);
    return k === 'sticker' || k === 'audio';
  }, [file]);
  const [caption, setCaption] = useState('');
  const [sendAt, setSendAt] = useState('');

  const mutation = useMutation({
    mutationFn: () => {
      const iso = new Date(sendAt).toISOString();
      if (kind === 'media') {
        return svc.scheduleMediaMessage(conversationId, file as File, {
          sendAt: iso,
          // Never send a caption the server will drop — see mediaCaptionless.
          caption: mediaCaptionless ? undefined : caption.trim() || undefined,
        });
      }
      return svc.scheduleMessage(conversationId, { kind: 'text', text: text.trim(), sendAt: iso });
    },
    onSuccess: () => {
      showToast.success('Message scheduled');
      qc.invalidateQueries({ queryKey: ['wa-scheduled', conversationId] });
      onClose();
    },
    onError: (e) => showToast.error(errorMessage(e, 'Failed to schedule')),
  });

  const submit = () => {
    if (kind === 'template') return onScheduleTemplate(sendAt);
    if (!sendAt) return showToast.error('Pick a date and time');
    if (new Date(sendAt).getTime() <= Date.now()) {
      return showToast.error('Pick a time in the future');
    }
    if (kind === 'text' && !text.trim()) return showToast.error('Enter a message');
    if (kind === 'media' && !file) return showToast.error('Choose a file');
    mutation.mutate();
  };

  return (
    <Modal isOpen onClose={onClose} title="Schedule a message" size="md">
      <div className="space-y-4">
        <Select
          label="What to send"
          clearable={false}
          options={[
            { value: 'text', label: 'Plain text' },
            { value: 'media', label: 'A file (image, video, document)' },
            { value: 'template', label: 'Approved template' },
          ]}
          value={kind}
          onChange={(v) => setKind(v as 'text' | 'template' | 'media')}
        />

        {kind === 'media' ? (
          <div className="space-y-3">
            <div>
              <label
                htmlFor="wa-schedule-file"
                className="mb-1 block text-sm font-medium text-[var(--text)]"
              >
                File
              </label>
              <input
                id="wa-schedule-file"
                type="file"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="block w-full rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm text-[var(--text)] file:mr-3 file:rounded-md file:border-0 file:bg-[var(--bg-secondary)] file:px-3 file:py-1.5 file:text-sm file:font-medium"
              />
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Held in your own storage until it is sent, then uploaded to WhatsApp. A file only
                sends inside the 24-hour reply window — schedule a template for anything later.
              </p>
            </div>
            {mediaCaptionless ? (
              <p className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2.5 text-xs text-[var(--text-muted)]">
                WhatsApp carries no caption on this kind of file. Schedule your message as its own
                text send if it needs to go with it.
              </p>
            ) : (
              <FormattedTextarea
                label="Caption (optional)"
                value={caption}
                onChange={setCaption}
                rows={2}
                maxLength={1024}
                placeholder="Here's the price list you asked for"
              />
            )}
          </div>
        ) : kind === 'text' ? (
          <FormattedTextarea
            label="Message"
            value={text}
            onChange={setText}
            rows={4}
            maxLength={4096}
            placeholder="Type the message to send later…"
          />
        ) : (
          <div className="flex gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3">
            <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
            <p className="text-xs text-[var(--text-secondary)]">
              A template is filled in on the template form, with every value it takes: header file
              or link, link buttons, coupon, offer expiry, products and carousel cards. Files are
              held in your own storage and uploaded to WhatsApp when the message goes out. A
              template sends at any time, inside the 24-hour reply window or not.
            </p>
          </div>
        )}

        <DatePicker label="Send at" mode="datetime" value={sendAt} onChange={setSendAt} />
      </div>

      <div className="mt-6 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={submit} isLoading={mutation.isPending}>
          {kind === 'template' ? 'Continue to the template' : 'Schedule'}
        </Button>
      </div>
    </Modal>
  );
}
