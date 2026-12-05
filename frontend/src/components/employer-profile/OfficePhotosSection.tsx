'use client';

import { useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, ImagePlus, MapPin, Save, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Skeleton from '@/components/ui/Skeleton';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { showToast } from '@/components/ui/Toast';
import { cn } from '@/lib/utils';
import type { ApiError } from '@/types/api';
import type {
  OfficePhoto,
  OfficePhotoLimits,
  OfficePhotoList,
  OfficePhotoText,
} from '@/types/employer';

/**
 * Office photos: what the company page's Gallery tab shows (12 Nov 2026;
 * until then nothing could add one). Shared by the employer's Company profile
 * → Office Photos and the staff editor (super-admin/users/[id]/company-profile),
 * which pass the API to use.
 *
 * Each photo saves as it's added: the backend checks it, strips its location
 * data and stores it (services/company-office-photos.service.ts). A caption
 * and place save with the photo's own Save button; moving and removing save
 * at once. The section keeps its own data, apart from the profile form, so
 * adding photos never resets unsaved edits elsewhere on the page.
 */

/** How the section reaches the photos */
export interface OfficePhotosApi {
  list: () => Promise<OfficePhotoList>;
  upload: (file: File, meta?: OfficePhotoText) => Promise<OfficePhotoList>;
  update: (id: string, meta: OfficePhotoText) => Promise<OfficePhotoList>;
  reorder: (ids: string[]) => Promise<OfficePhotoList>;
  remove: (id: string) => Promise<OfficePhotoList>;
}

/** Until the API's own limits arrive (they match the backend's) */
const FALLBACK_LIMITS: OfficePhotoLimits = {
  maxPhotos: 12,
  maxBytes: 5 * 1024 * 1024,
  mimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
  minDimension: 200,
  maxDimension: 2400,
  captionMax: 200,
  locationMax: 200,
};

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;
const errorText = (err: unknown, fallback: string) =>
  (err as ApiError | undefined)?.message || fallback;

export default function OfficePhotosSection({
  api,
  queryKey,
  canEdit = true,
  onChanged,
}: {
  api: OfficePhotosApi;
  queryKey: QueryKey;
  canEdit?: boolean;
  /** After any change (e.g. to refresh the completeness and the preview) */
  onChanged?: () => void;
}) {
  const queryClient = useQueryClient();
  const inputId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<{ current: number; total: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<OfficePhoto | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({ queryKey, queryFn: api.list });
  const photos = data?.photos ?? [];
  const limits = data?.limits ?? FALLBACK_LIMITS;
  const full = photos.length >= limits.maxPhotos;

  const applyResult = (next: OfficePhotoList) => {
    queryClient.setQueryData(queryKey, next);
    onChanged?.();
  };

  const updateMutation = useMutation({
    mutationFn: ({ id, meta }: { id: string; meta: OfficePhotoText }) => api.update(id, meta),
    onSuccess: (next) => {
      applyResult(next);
      showToast.success('Photo details saved');
    },
    onError: (err) => showToast.error(errorText(err, "Couldn't save the photo's details")),
  });

  const reorderMutation = useMutation({
    mutationFn: (ids: string[]) => api.reorder(ids),
    onSuccess: applyResult,
    onError: (err) => {
      showToast.error(errorText(err, "Couldn't move the photo"));
      void refetch();
    },
  });

  const removeMutation = useMutation({
    mutationFn: (id: string) => api.remove(id),
    onSuccess: (next) => {
      applyResult(next);
      setRemoveTarget(null);
      showToast.success('Photo removed');
    },
    onError: (err) => showToast.error(errorText(err, "Couldn't remove the photo")),
  });

  const busy =
    Boolean(uploading) ||
    updateMutation.isPending ||
    reorderMutation.isPending ||
    removeMutation.isPending;

  /** Check the picked files here first, then upload them one by one. */
  const addFiles = async (list: FileList | null) => {
    const files = Array.from(list ?? []);
    if (fileInput.current) fileInput.current.value = '';
    if (files.length === 0 || busy) return;
    const room = limits.maxPhotos - photos.length;
    if (room <= 0) {
      showToast.error(
        `A company can show up to ${limits.maxPhotos} photos. Remove one to add another.`,
      );
      return;
    }
    const accepted = files.filter((file) => {
      if (!limits.mimeTypes.includes(file.type)) {
        showToast.error(`${file.name}: use a JPG, PNG or WebP image`);
        return false;
      }
      if (file.size > limits.maxBytes) {
        showToast.error(`${file.name}: each photo must be ${mb(limits.maxBytes)} or smaller`);
        return false;
      }
      return true;
    });
    if (accepted.length > room) {
      showToast.info(
        room === 1
          ? 'Only 1 more photo fits, so the first one is added.'
          : `Only ${room} more photos fit, so the first ${room} are added.`,
      );
    }
    const queue = accepted.slice(0, room);
    if (queue.length === 0) return;

    let added = 0;
    for (const [i, file] of queue.entries()) {
      setUploading({ current: i + 1, total: queue.length });
      try {
        applyResult(await api.upload(file));
        added += 1;
      } catch (err) {
        showToast.error(`${file.name}: ${errorText(err, "couldn't be uploaded")}`);
      }
    }
    setUploading(null);
    if (added > 0) showToast.success(added === 1 ? 'Photo added' : `${added} photos added`);
  };

  const move = (index: number, by: -1 | 1) => {
    const target = index + by;
    if (busy || target < 0 || target >= photos.length) return;
    const ordered = [...photos];
    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
    // Shown at once; the server's answer replaces it (or a reload undoes it)
    queryClient.setQueryData<OfficePhotoList>(queryKey, (prev) =>
      prev ? { ...prev, photos: ordered } : prev,
    );
    reorderMutation.mutate(ordered.map((p) => p.id));
  };

  if (isLoading) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} variant="rect" height={220} />
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <div className="rounded-xl border border-[var(--border)] p-6 text-center text-sm text-[var(--text-secondary)]">
        <p>Your office photos couldn&apos;t be loaded.</p>
        <Button className="mt-3" size="sm" variant="outline" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-[var(--text-secondary)]">
        Photos of your offices, teams and events appear on your company page&apos;s Gallery tab, in
        this order. Each photo saves as soon as it&apos;s added.
      </p>

      {canEdit && (
        <div
          onDragOver={(e) => {
            if (busy || full) return;
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!busy && !full) void addFiles(e.dataTransfer.files);
          }}
          className={cn(
            // relative: the sr-only input and label inside stay in this box
            'relative rounded-xl border-2 border-dashed p-5 text-center transition-colors',
            dragging
              ? 'border-primary bg-[var(--primary-light)]'
              : 'border-[var(--border)] bg-[var(--bg-secondary)]',
          )}
        >
          <ImagePlus className="mx-auto h-8 w-8 text-[var(--text-muted)]" aria-hidden="true" />
          <p className="mt-2 text-sm font-medium text-[var(--text)]">
            {full
              ? `All ${limits.maxPhotos} photo spaces are in use`
              : 'Drop photos here, or choose them from your device'}
          </p>
          <p className="mx-auto mt-1 max-w-xl text-xs text-[var(--text-muted)]">
            JPG, PNG or WebP · up to {mb(limits.maxBytes)} each · at least {limits.minDimension}{' '}
            pixels on each side · up to {limits.maxPhotos} photos. Location data in a photo is
            removed when it&apos;s uploaded.
          </p>
          <label htmlFor={inputId} className="sr-only">
            Choose office photos
          </label>
          <input
            ref={fileInput}
            id={inputId}
            type="file"
            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            disabled={busy || full}
            onChange={(e) => void addFiles(e.target.files)}
          />
          <Button
            className="mt-3"
            size="sm"
            leftIcon={<ImagePlus className="h-4 w-4" />}
            isLoading={Boolean(uploading)}
            disabled={busy || full}
            onClick={() => fileInput.current?.click()}
            tooltip={full ? 'Remove a photo to add another' : 'Choose photos to add'}
          >
            {uploading ? `Uploading ${uploading.current} of ${uploading.total}…` : 'Choose photos'}
          </Button>
        </div>
      )}

      <p className="text-xs text-[var(--text-muted)]">
        {photos.length} of {limits.maxPhotos} photos
      </p>

      {photos.length === 0 ? (
        <p className="rounded-xl border border-[var(--border)] py-8 text-center text-sm text-[var(--text-muted)]">
          No office photos yet.
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {photos.map((photo, index) => (
            <PhotoCard
              // A new key when the saved text changes, so the fields start from it
              key={`${photo.id}|${photo.caption ?? ''}|${photo.location ?? ''}`}
              photo={photo}
              index={index}
              total={photos.length}
              limits={limits}
              canEdit={canEdit}
              busy={busy}
              saving={updateMutation.isPending && updateMutation.variables?.id === photo.id}
              onSave={(meta) => updateMutation.mutate({ id: photo.id, meta })}
              onMove={(by) => move(index, by)}
              onRemove={() => setRemoveTarget(photo)}
            />
          ))}
        </ul>
      )}

      <ConfirmDialog
        isOpen={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => removeTarget && removeMutation.mutate(removeTarget.id)}
        title="Remove this photo?"
        message="It comes off your company page and its file is deleted. This can't be undone."
        confirmLabel="Remove"
        isLoading={removeMutation.isPending}
      />
    </div>
  );
}

function PhotoCard({
  photo,
  index,
  total,
  limits,
  canEdit,
  busy,
  saving,
  onSave,
  onMove,
  onRemove,
}: {
  photo: OfficePhoto;
  index: number;
  total: number;
  limits: OfficePhotoLimits;
  canEdit: boolean;
  busy: boolean;
  saving: boolean;
  onSave: (meta: OfficePhotoText) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) {
  const [caption, setCaption] = useState(photo.caption ?? '');
  const [location, setLocation] = useState(photo.location ?? '');
  const changed =
    caption.trim() !== (photo.caption ?? '') || location.trim() !== (photo.location ?? '');

  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-white">
      <div className="relative aspect-video bg-[var(--bg-tertiary)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo.url}
          alt={photo.caption || `Office photo ${index + 1}`}
          loading="lazy"
          className="h-full w-full object-cover"
        />
        <span className="absolute top-2 left-2 rounded-md bg-black/60 px-1.5 py-0.5 text-xs font-medium text-white">
          {index + 1}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <Input
          label="Caption"
          inputSize="sm"
          value={caption}
          maxLength={limits.captionMax}
          placeholder="e.g. Our team at the annual offsite"
          onChange={(e) => setCaption(e.target.value)}
          disabled={!canEdit}
        />
        <Input
          label="Place"
          inputSize="sm"
          value={location}
          maxLength={limits.locationMax}
          placeholder="e.g. Pune office"
          leftIcon={<MapPin className="h-3.5 w-3.5" />}
          onChange={(e) => setLocation(e.target.value)}
          disabled={!canEdit}
        />
        {canEdit && (
          <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Save className="h-3.5 w-3.5" />}
              isLoading={saving}
              disabled={!changed || busy}
              onClick={() => onSave({ caption: caption.trim(), location: location.trim() })}
              tooltip="Save this photo's caption and place"
            >
              Save
            </Button>
            <div className="ml-auto flex items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                aria-label="Move earlier"
                tooltip="Move earlier"
                disabled={busy || index === 0}
                onClick={() => onMove(-1)}
              >
                <ArrowLeft className="h-4 w-4" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label="Move later"
                tooltip="Move later"
                disabled={busy || index === total - 1}
                onClick={() => onMove(1)}
              >
                <ArrowRight className="h-4 w-4" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label="Remove photo"
                tooltip="Remove this photo"
                disabled={busy}
                onClick={onRemove}
                className="text-error"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </li>
  );
}
