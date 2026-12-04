'use client';

import { useEffect, useRef, useState, type DragEvent } from 'react';
import dynamic from 'next/dynamic';
import type { Accept } from 'react-dropzone';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Crop,
  Film,
  GripVertical,
  ImagePlus,
  Loader2,
  Star,
  Trash2,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import FileUpload from '@/components/ui/FileUpload';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import Spinner from '@/components/ui/Spinner';
import Textarea from '@/components/ui/Textarea';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { clockTime } from '@/lib/community/media';
import { COMMUNITY_PHOTO_ACCEPT } from '@/lib/upload-accept';
import { cn } from '@/lib/utils';
import { photoFileUrl, uploadPhoto } from '@/services/community-admin.service';
import type { MediaContent, MediaView } from '@/types/community-admin';
import { Field, Section, useEditorContext } from './context';
import UploadRow from './UploadRow';
import type { UploadKind } from './use-uploads';

const PhotoEditor = dynamic(() => import('./PhotoEditor'), { ssr: false });

/**
 * A post's photos, GIFs and videos (docs/community-feed/PLAN.md 6.2): add
 * them by dropping, choosing or pasting; crop and turn photos; describe and
 * caption each; choose a video's cover; and put them in order by dragging or
 * with the buttons. The first one is the first slide.
 */

const COVERS: Accept = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'image/avif': ['.avif'],
};
const VIDEOS: Accept = { 'video/mp4': ['.mp4', '.m4v'], 'video/webm': ['.webm'] };

const MB = 1024 * 1024;
const MAX = { PHOTO: 10 * MB, VIDEO: 100 * MB } as const;

const kindOf = (file: File): 'PHOTO' | 'VIDEO' =>
  file.type.startsWith('video/') || /\.(?:mp4|m4v|webm)$/i.test(file.name) ? 'VIDEO' : 'PHOTO';

export default function MediaField() {
  const { content, change, media, setup, uploads, readOnly } = useEditorContext();
  const { posting } = setup;
  const [editing, setEditing] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);

  const sending = uploads.pending.filter((u) => u.kind === 'PHOTO' || u.kind === 'VIDEO');
  const coming = sending.filter((u) => u.stage !== 'failed').length;
  const room = posting.maxMedia - content.media.length - coming;
  const canAdd = !readOnly && (posting.photos || posting.videos);

  const add = (files: File[]) => {
    const chosen = files.flatMap((file) => {
      const kind = kindOf(file);
      if (kind === 'PHOTO' ? !posting.photos : !posting.videos) {
        showToast.error(
          kind === 'PHOTO'
            ? 'Photos are switched off in Settings.'
            : 'Videos are switched off in Settings.',
        );
        return [];
      }
      if (file.size > MAX[kind]) {
        showToast.error(
          kind === 'PHOTO'
            ? `“${file.name}” is over 10 MB.`
            : `“${file.name}” is over 100 MB. Add its YouTube or Vimeo link instead.`,
        );
        return [];
      }
      return [{ file, kind: kind as UploadKind }];
    });
    if (chosen.length === 0) return;
    if (room <= 0) {
      showToast.error(
        `A post can have up to ${posting.maxMedia} photos and videos. Remove one first.`,
      );
      return;
    }
    if (chosen.length > room) {
      showToast.info(
        room === 1
          ? 'Only one more fits, so the first was added.'
          : `Only ${room} more fit, so the first ${room} were added.`,
      );
    }
    uploads.add(chosen.slice(0, room));
  };

  // A pasted screenshot goes in wherever the cursor is, unless text came with it
  const paste = useRef<(files: File[]) => void>(() => undefined);
  useEffect(() => {
    paste.current = canAdd ? add : () => undefined;
  });
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      const text = e.clipboardData?.getData('text/plain').trim();
      // A window over the form (a crop, a question) isn't the form
      const elsewhere = (e.target as HTMLElement | null)?.closest?.('[role="dialog"]');
      if (files.length === 0 || text || elsewhere) return;
      e.preventDefault();
      paste.current(files);
    };
    document.addEventListener('paste', onPaste, true);
    return () => document.removeEventListener('paste', onPaste, true);
  }, []);

  const update = (id: string, patch: Partial<MediaContent>) =>
    change((c) => ({ ...c, media: c.media.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
  const remove = (id: string) =>
    change((c) => ({ ...c, media: c.media.filter((m) => m.id !== id) }));
  const moveTo = (id: string, to: number) =>
    change((c) => {
      const from = c.media.findIndex((m) => m.id === id);
      if (from === -1 || to < 0 || to >= c.media.length || from === to) return c;
      const next = [...c.media];
      next.splice(to, 0, ...next.splice(from, 1));
      return { ...c, media: next };
    });

  const onDrop = (e: DragEvent, target: string) => {
    if (!dragging) return;
    e.preventDefault();
    moveTo(
      dragging,
      content.media.findIndex((m) => m.id === target),
    );
    setDragging(null);
  };

  if (!posting.photos && !posting.videos && content.media.length === 0) return null;
  const what = [posting.photos && 'photos', posting.videos && 'videos']
    .filter(Boolean)
    .join(' and ');

  return (
    <Section
      title="Photos and videos"
      about={`Up to ${posting.maxMedia}, shown as a slider. Posters are never cropped. ${
        posting.photos ? 'You can also paste a screenshot.' : ''
      }`}
    >
      <Field path="media" className="space-y-4">
        {canAdd && (
          <FileUpload
            accept={{
              ...(posting.photos ? COMMUNITY_PHOTO_ACCEPT : {}),
              ...(posting.videos ? VIDEOS : {}),
            }}
            multiple
            onDrop={add}
            disabled={room <= 0}
            hint={
              room <= 0
                ? `All ${posting.maxMedia} places are used. Remove one to add another.`
                : [
                    posting.photos && 'JPG, PNG, WebP, AVIF or GIF up to 10 MB (GIFs 8 MB)',
                    posting.videos && 'MP4 or WebM up to 100 MB',
                  ]
                    .filter(Boolean)
                    .join(' · ')
            }
          />
        )}

        {sending.length > 0 && (
          <ul className="space-y-2" aria-label={`Adding ${what}`}>
            {sending.map((upload) => (
              <UploadRow key={upload.key} upload={upload} uploads={uploads} />
            ))}
          </ul>
        )}

        {content.media.length > 0 && (
          <ul className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
            {content.media.map((item, index) => (
              <li
                key={item.id}
                onDragOver={(e) => {
                  if (!dragging) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                }}
                onDrop={(e) => onDrop(e, item.id)}
                className={cn('min-w-0', dragging === item.id && 'opacity-40')}
              >
                <MediaCard
                  item={item}
                  view={media[item.id]}
                  index={index}
                  count={content.media.length}
                  readOnly={readOnly}
                  onDragStart={(e) => {
                    setDragging(item.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', item.id);
                  }}
                  onDragEnd={() => setDragging(null)}
                  onUpdate={(patch) => update(item.id, patch)}
                  onMove={(to) => moveTo(item.id, to)}
                  onRemove={() => remove(item.id)}
                  onCrop={() => setEditing(item.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </Field>

      {editing && <CropPhoto id={editing} onClose={() => setEditing(null)} />}
    </Section>
  );
}

/** Crop or turn one, and put the new photo in its place with its words. */
function CropPhoto({ id, onClose }: { id: string; onClose: () => void }) {
  const { addMedia, change, media } = useEditorContext();
  return (
    <PhotoEditor
      src={photoFileUrl(id)}
      onClose={onClose}
      onSave={async (photo) => {
        const name = (media[id]?.fileName ?? 'photo').replace(/\.[^.]+$/, '');
        const view = await uploadPhoto(photo, `${name}.png`).catch((err: unknown) => {
          throw new Error(errorMessage(err, 'The photo couldn’t be saved. Try again.'));
        });
        addMedia(view);
        change((c) => ({
          ...c,
          media: c.media.map((m) => (m.id === id ? { ...m, id: view.id } : m)),
        }));
      }}
    />
  );
}

function MediaCard({
  item,
  view,
  index,
  count,
  readOnly,
  onDragStart,
  onDragEnd,
  onUpdate,
  onMove,
  onRemove,
  onCrop,
}: {
  item: MediaContent;
  view: MediaView | undefined;
  index: number;
  count: number;
  readOnly: boolean;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
  onUpdate: (patch: Partial<MediaContent>) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
  onCrop: () => void;
}) {
  const { media, setup } = useEditorContext();
  const video = view?.kind === 'VIDEO';
  const cover = item.coverId ? media[item.coverId] : undefined;
  const picture = video ? cover?.url : (view?.still ?? view?.url);
  const name = `${video ? 'video' : 'photo'} ${index + 1}`;
  const ready = view?.status === 'READY';

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-white">
      <div className="relative aspect-video overflow-hidden bg-slate-900">
        {picture ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={picture}
            alt={item.alt || `The ${name}`}
            loading="lazy"
            draggable={false}
            className="h-full w-full object-contain"
          />
        ) : (
          <Film className="absolute inset-0 m-auto h-9 w-9 text-white/70" aria-hidden="true" />
        )}
        <div className="absolute inset-x-2 top-2 flex items-center gap-1.5">
          {!readOnly && count > 1 && (
            <Tooltip content="Drag to change the order" className="shrink-0">
              <span
                draggable
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                // The buttons below do the same for keyboards and touch screens
                aria-hidden="true"
                className="flex h-7 w-7 cursor-grab items-center justify-center rounded-md bg-black/65 text-white active:cursor-grabbing"
              >
                <GripVertical className="h-4 w-4" />
              </span>
            </Tooltip>
          )}
          <span className="rounded-md bg-black/65 px-1.5 py-0.5 text-xs font-semibold text-white">
            {index === 0 && count > 1 ? 'First slide' : index + 1}
          </span>
          {view?.durationMs && video ? (
            <span className="ml-auto rounded-md bg-black/65 px-1.5 py-0.5 text-xs font-semibold text-white tabular-nums">
              {clockTime(view.durationMs)}
            </span>
          ) : null}
        </div>
        {view?.status === 'PROCESSING' && (
          <div
            role="status"
            className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-black/75 px-3 py-2 text-xs font-medium text-white"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Checking it plays on phones…
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-3">
        {(!view || view.status === 'FAILED') && (
          <p role="alert" className="text-error flex gap-1.5 text-sm">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {view?.error ?? 'This upload is no longer available. Remove it, and add it again.'}
            </span>
          </p>
        )}
        {!video && (
          <Textarea
            label="Description for people who can’t see it"
            rows={2}
            value={item.alt}
            maxLength={setup.limits.alt}
            placeholder="e.g. Poster with the interview dates and address"
            disabled={readOnly}
            onChange={(e) => onUpdate({ alt: e.target.value })}
          />
        )}
        <Input
          label="Caption (optional)"
          inputSize="sm"
          value={item.caption}
          maxLength={setup.limits.caption}
          disabled={readOnly}
          onChange={(e) => onUpdate({ caption: e.target.value })}
        />
        {video && !readOnly && (
          <CoverPicker
            hasCover={Boolean(cover)}
            onCover={(coverId) => onUpdate({ coverId })}
            name={name}
          />
        )}

        {!readOnly && (
          <div className="mt-auto flex flex-wrap items-center gap-1">
            {ready && view.kind === 'IMAGE' && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Crop className="h-4 w-4" />}
                onClick={onCrop}
                aria-label={`Crop or turn ${name}`}
              >
                Crop or turn
              </Button>
            )}
            <div className="ml-auto flex gap-1">
              {index > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Make ${name} the first slide`}
                  tooltip="Make it the first slide"
                  onClick={() => onMove(0)}
                >
                  <Star className="h-4 w-4" />
                </Button>
              )}
              {count > 1 && (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Move ${name} earlier`}
                    tooltip="Move earlier"
                    disabled={index === 0}
                    onClick={() => onMove(index - 1)}
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Move ${name} later`}
                    tooltip="Move later"
                    disabled={index === count - 1}
                    onClick={() => onMove(index + 1)}
                  >
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </>
              )}
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remove ${name}`}
                tooltip="Remove"
                className="text-error"
                onClick={onRemove}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** A video's cover: one is taken from the video by itself, and this changes it. */
function CoverPicker({
  hasCover,
  onCover,
  name,
}: {
  hasCover: boolean;
  onCover: (id: string) => void;
  name: string;
}) {
  const { addMedia } = useEditorContext();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const choose = async ([file]: File[]) => {
    if (!file) return;
    setBusy(true);
    try {
      const cover = await uploadPhoto(file, file.name, { as: 'PICTURE' });
      addMedia(cover);
      onCover(cover.id);
      setOpen(false);
    } catch (err) {
      showToast.error(errorMessage(err, 'The cover couldn’t be added. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <Button
        size="sm"
        variant="outline"
        leftIcon={<ImagePlus className="h-4 w-4" />}
        onClick={() => setOpen(true)}
        aria-label={`${hasCover ? 'Change' : 'Add'} the cover picture for ${name}`}
      >
        {hasCover ? 'Change cover' : 'Add a cover'}
      </Button>
      {open && (
        <Modal
          isOpen
          onClose={() => {
            if (!busy) setOpen(false);
          }}
          title={`Cover picture for ${name}`}
        >
          {busy ? (
            <div className="flex min-h-40 items-center justify-center">
              <Spinner />
            </div>
          ) : (
            <FileUpload
              accept={COVERS}
              maxSize={MAX.PHOTO}
              hint="JPG, PNG, WebP or AVIF"
              onDrop={(files) => void choose(files)}
            />
          )}
        </Modal>
      )}
    </div>
  );
}
