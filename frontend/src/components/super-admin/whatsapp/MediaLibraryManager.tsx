'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, FolderOpen, Music, Pencil, Trash2, Upload, Video } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { confirmDialog } from '@/components/ui/dialog-service';
import { errorMessage } from '@/lib/api';
import { autoMediaSrc } from '@/lib/wa-reply-content';
import { usePermissions } from '@/hooks/use-permissions';
import { PERM } from '@/constants/permissions';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaMediaLibraryItem, WaReplyMediaKind, WaStoredFile } from '@/types/whatsapp';

const KINDS = [
  { value: '', label: 'All files' },
  { value: 'image', label: 'Photos' },
  { value: 'video', label: 'Videos' },
  { value: 'document', label: 'Documents' },
  { value: 'audio', label: 'Audio' },
  { value: 'sticker', label: 'Stickers' },
];

const captionable = (kind: string) => kind !== 'audio' && kind !== 'sticker';

const sizeLabel = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** A file's small picture: the photo itself, else what kind of file it is */
export function LibraryThumb({
  item,
  size = 'md',
}: {
  item: WaMediaLibraryItem;
  size?: 'sm' | 'md';
}) {
  const box = size === 'sm' ? 'h-10 w-10' : 'h-28 w-full';
  if (item.kind === 'image' || item.kind === 'sticker') {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={autoMediaSrc(item.file)}
        alt={item.title}
        className={`${box} rounded-md bg-[var(--bg-secondary)] object-cover`}
        loading="lazy"
      />
    );
  }
  const Icon = item.kind === 'video' ? Video : item.kind === 'audio' ? Music : FileText;
  return (
    <div
      className={`${box} flex items-center justify-center rounded-md bg-[var(--bg-secondary)] text-[var(--text-muted)]`}
    >
      <Icon className={size === 'sm' ? 'h-5 w-5' : 'h-8 w-8'} aria-hidden />
    </div>
  );
}

/**
 * The media library: files the team saved to send again and again (a
 * brochure, a price list, a photo of the office). Upload once here; send from
 * any chat with the folder button beside the message box.
 */
export default function MediaLibraryManager() {
  const qc = useQueryClient();
  const { can } = usePermissions();
  const canEdit = can(PERM.WA_INBOX_MEDIA);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [draft, setDraft] = useState<{
    file: WaStoredFile;
    kind: WaReplyMediaKind;
  } | null>(null);
  const [editing, setEditing] = useState<WaMediaLibraryItem | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const listQ = useQuery({
    queryKey: ['wa-media-library', q.trim(), kind],
    queryFn: async () =>
      (await svc.listMediaLibrary({ q: q.trim() || undefined, kind: kind || undefined })).data ??
      [],
  });

  const uploadM = useMutation({
    mutationFn: (file: File) => svc.uploadAutoMedia('media-library', file),
    onSuccess: (res) => {
      const { kind: k, ...file } = res;
      setDraft({ file, kind: k });
    },
    onError: (e) => showToast.error(errorMessage(e, 'The file could not be uploaded')),
  });
  const deleteM = useMutation({
    mutationFn: (id: string) => svc.deleteMediaLibraryItem(id),
    onSuccess: () => {
      showToast.success('Removed from the library');
      void qc.invalidateQueries({ queryKey: ['wa-media-library'] });
    },
    onError: (e) => showToast.error(errorMessage(e, 'Could not remove it')),
  });

  const remove = async (item: WaMediaLibraryItem) => {
    const ok = await confirmDialog({
      title: 'Remove this file?',
      message: `“${item.title}” leaves the library and its file is deleted. Messages already sent keep it.`,
      confirmLabel: 'Remove',
      variant: 'danger',
    });
    if (ok) deleteM.mutate(item.id);
  };

  const items = listQ.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-semibold text-[var(--text)]">
            <FolderOpen className="h-5 w-5 text-amber-500" aria-hidden /> Media library
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Files your team sends again and again. Upload once; send from any chat with the folder
            button beside the message box.
          </p>
        </div>
        {canEdit && (
          <>
            <input
              ref={fileRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) uploadM.mutate(file);
              }}
            />
            <Button
              size="sm"
              leftIcon={<Upload className="h-4 w-4" />}
              isLoading={uploadM.isPending}
              onClick={() => fileRef.current?.click()}
            >
              Add a file
            </Button>
          </>
        )}
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="w-full sm:w-72">
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name or tag"
            aria-label="Search the library"
          />
        </div>
        <div className="w-44">
          <Select
            aria-label="Kind of file"
            options={KINDS}
            value={kind}
            onChange={setKind}
            clearable={false}
          />
        </div>
      </div>

      {listQ.isLoading ? (
        <p className="text-sm text-[var(--text-secondary)]">Loading…</p>
      ) : !items.length ? (
        <div className="rounded-xl border border-dashed border-[var(--border)] p-8 text-center text-sm text-[var(--text-secondary)]">
          {q || kind
            ? 'Nothing matches.'
            : 'No files yet. Add a brochure, a price list or a photo.'}
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-white p-3"
            >
              <LibraryThumb item={item} />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[var(--text)]">{item.title}</p>
                <p className="text-xs text-[var(--text-muted)]">
                  {KINDS.find((k) => k.value === item.kind)?.label ?? item.kind} ·{' '}
                  {sizeLabel(item.file.size)} · sent {item.useCount} time
                  {item.useCount === 1 ? '' : 's'}
                </p>
                {item.caption && (
                  <p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">
                    {item.caption}
                  </p>
                )}
                {item.tags.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {item.tags.map((t) => (
                      <span
                        key={t}
                        className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[10px] text-[var(--text)]"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              {canEdit && (
                <div className="mt-auto flex justify-end gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Edit ${item.title}`}
                    onClick={() => setEditing(item)}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${item.title}`}
                    isLoading={deleteM.isPending && deleteM.variables === item.id}
                    onClick={() => void remove(item)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {draft && (
        <LibraryItemModal
          kind={draft.kind}
          defaultTitle={draft.file.filename.replace(/\.[^.]+$/, '')}
          onClose={() => setDraft(null)}
          onSave={async (v) => {
            await svc.createMediaLibraryItem({ ...v, kind: draft.kind, file: draft.file });
            showToast.success('Saved to the library');
            setDraft(null);
            void qc.invalidateQueries({ queryKey: ['wa-media-library'] });
          }}
        />
      )}
      {editing && (
        <LibraryItemModal
          kind={editing.kind}
          item={editing}
          onClose={() => setEditing(null)}
          onSave={async (v) => {
            await svc.updateMediaLibraryItem(editing.id, v);
            showToast.success('Saved');
            setEditing(null);
            void qc.invalidateQueries({ queryKey: ['wa-media-library'] });
          }}
        />
      )}
    </div>
  );
}

function LibraryItemModal({
  kind,
  item,
  defaultTitle,
  onClose,
  onSave,
}: {
  kind: string;
  item?: WaMediaLibraryItem;
  defaultTitle?: string;
  onClose: () => void;
  onSave: (v: { title: string; caption: string | null; tags: string[] }) => Promise<void>;
}) {
  const [title, setTitle] = useState(item?.title ?? defaultTitle ?? '');
  const [caption, setCaption] = useState(item?.caption ?? '');
  const [tags, setTags] = useState((item?.tags ?? []).join(', '));
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      await onSave({
        title: title.trim(),
        caption: captionable(kind) ? caption.trim() || null : null,
        tags: tags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
      });
    } catch (e) {
      showToast.error(errorMessage(e, 'Could not save it'));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={item ? 'Edit the file' : 'Save to the library'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!title.trim()} isLoading={saving} onClick={() => void save()}>
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <Input
          label="Name"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={120}
          placeholder="e.g. Price list 2026"
        />
        {captionable(kind) && (
          <Textarea
            label="Caption sent with it (optional)"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            rows={3}
            maxLength={1024}
          />
        )}
        <Input
          label="Tags, separated by commas (optional)"
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          placeholder="e.g. pricing, pune"
        />
      </div>
    </Modal>
  );
}
