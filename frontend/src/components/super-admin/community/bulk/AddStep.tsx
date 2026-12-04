'use client';

import { useCallback, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { ArrowRight, ClipboardPaste, Loader2, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import FileUpload from '@/components/ui/FileUpload';
import Skeleton from '@/components/ui/Skeleton';
import Textarea from '@/components/ui/Textarea';
import { confirmDialog } from '@/components/ui/dialog-service';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { BULK_POST_ACCEPT, COMMUNITY_PHOTO_ACCEPT } from '@/lib/upload-accept';
import { communityBulk } from '@/services/community-bulk.service';
import type { Batch, BatchSource, BulkSetup } from '@/types/community-bulk';
import BottomBar, { BottomBarSpace } from '../BottomBar';
import UploadRow from '../editor/UploadRow';
import { useUploads } from '../editor/use-uploads';
import { useLeaveGuard } from '../editor/use-leave-guard';
import { many } from './names';
import Samples from './Samples';
import SourceCard from './SourceCard';
import type { BatchState } from './use-batch';
import { SetupSavesProvider, type SetupSaves } from './use-setup';

/**
 * Adding to a batch (docs/community-feed/PLAN.md 6.7): files, pasted text
 * and pictures. Each is read as it's added, then staff check how it becomes
 * posts. Nothing is posted here.
 */

const MB = 1024 * 1024;

interface Reading {
  key: number;
  name: string;
  /** 0 to 100 while it's sent; then it's being read */
  progress: number;
  error: string | null;
}

/** Files are sent and read one at a time, in the order they were chosen. */
function useFiles(batchId: string, show: (batch: Batch) => void) {
  const [files, setFiles] = useState<Reading[]>([]);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const next = useRef(0);

  const patch = (key: number, change: Partial<Reading>) =>
    setFiles((list) => list.map((f) => (f.key === key ? { ...f, ...change } : f)));
  const drop = (key: number) => setFiles((list) => list.filter((f) => f.key !== key));

  const add = (chosen: File[]) => {
    for (const file of chosen) {
      const key = (next.current += 1);
      setFiles((list) => [...list, { key, name: file.name, progress: 0, error: null }]);
      chain.current = chain.current.then(async () => {
        try {
          show(
            await communityBulk.addFile(batchId, file, {
              onProgress: (progress) => patch(key, { progress }),
            }),
          );
          drop(key);
        } catch (err) {
          patch(key, { error: errorMessage(err, 'It couldn’t be read. Please try again.') });
        }
      });
    }
  };

  return { files, add, drop, busy: files.some((file) => !file.error) };
}

/** Sources that were added since the page opened, so each starts open to check */
function useOpened(sources: BatchSource[]) {
  const [known, setKnown] = useState(() => sources.map((s) => s.id));
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const added = sources.filter((s) => !known.includes(s.id));
  if (added.length > 0) {
    setKnown(sources.map((s) => s.id));
    setOpen((before) => new Set([...before, ...added.map((s) => s.id)]));
  }
  const toggle = (id: string) =>
    setOpen((before) => {
      const after = new Set(before);
      if (!after.delete(id)) after.add(id);
      return after;
    });
  return { open, toggle };
}

export default function AddStep({
  state,
  batch,
  setup,
  alongside,
}: {
  state: BatchState;
  batch: Batch;
  setup: BulkSetup | undefined;
  alongside: RefObject<HTMLElement | null>;
}) {
  const inBatch = useId();
  const { id, sources } = batch;
  const { act, busy, show } = state;
  const [text, setText] = useState('');
  const [addingText, setAddingText] = useState(false);
  const files = useFiles(id, show);
  const { open, toggle } = useOpened(sources);
  const saves = useMemo<SetupSaves>(() => new Set(), []);
  const [making, setMaking] = useState(false);

  const pictures = useUploads({
    onAdded: (media) => {
      communityBulk
        .changePictures(id, { add: [media.id] })
        .then(show)
        .catch((err: unknown) =>
          showToast.error(errorMessage(err, 'A picture couldn’t be added. Add it again.')),
        );
    },
    onChanged: () => undefined,
    onCover: () => undefined,
  });

  useLeaveGuard({
    reason: () => {
      if (files.busy || pictures.busy) {
        return 'Some of your files haven’t been added. They’ll stop if you leave now.';
      }
      return text.trim() ? 'The text you’ve pasted hasn’t been added to the batch.' : null;
    },
    save: async () => {
      await Promise.all([...saves].map((save) => save()));
    },
  });

  const addText = useCallback(async () => {
    setAddingText(true);
    try {
      show(await communityBulk.addText(id, text));
      setText('');
    } catch (err) {
      showToast.error(errorMessage(err, 'The text couldn’t be added. Please try again.'));
    } finally {
      setAddingText(false);
    }
  }, [id, show, text]);

  const remove = async (source: BatchSource) => {
    const sure = await confirmDialog({
      title: `Remove ${source.kind === 'PICTURES' ? 'the pictures' : source.name}?`,
      message: 'Any changes you’ve made to how it becomes posts go too. You can add it again.',
      confirmLabel: 'Remove',
      variant: 'danger',
    });
    if (sure) void act(() => communityBulk.removeSource(id, source.id));
  };

  if (!setup) {
    return (
      <div role="status" className="space-y-4">
        <span className="sr-only">Opening the batch</span>
        <Skeleton variant="rect" height={220} />
      </div>
    );
  }

  const { limits } = setup;
  const posts = sources.reduce((n, source) => n + source.posts, 0);
  const has = sources.find((source) => source.kind === 'PICTURES')?.amount ?? 0;
  const coming = pictures.pending.filter((u) => u.stage !== 'failed').length;
  const room = Math.max(0, limits.pictures - has - coming);
  const tooMany = posts > limits.posts;
  const tooLong = text.length > limits.text;
  const waiting = files.busy || pictures.busy || addingText;

  const addPictures = (chosen: File[]) => {
    if (chosen.length > room) {
      showToast.info(
        room === 0
          ? `A batch can have up to ${limits.pictures} pictures.`
          : `Only ${room} more fit, so the first ${room} were added.`,
      );
    }
    pictures.add(chosen.slice(0, room).map((file) => ({ file, kind: 'PHOTO' })));
  };

  const make = async () => {
    setMaking(true);
    const saved = await Promise.all([...saves].map((save) => save()));
    if (saved.every(Boolean)) await act(() => communityBulk.read(id));
    setMaking(false);
  };

  return (
    <SetupSavesProvider value={saves}>
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Card className="min-w-0">
            <div className="space-y-4">
              <h2 className="text-base font-semibold text-[var(--text)]">Add files</h2>
              <FileUpload
                accept={BULK_POST_ACCEPT}
                maxSize={limits.fileBytes}
                multiple
                onDrop={files.add}
                hint={`Excel (.xlsx), CSV, Word (.docx), PDF, text, Markdown, HTML, JSON, or a WhatsApp chat exported without media. Up to ${limits.files} files`}
              />
              {files.files.length > 0 && (
                <ul className="space-y-2" aria-label="Files being added">
                  {files.files.map((file) => (
                    <li
                      key={file.key}
                      className="flex items-start gap-2 rounded-lg border border-[var(--border)] bg-white p-3 text-sm"
                    >
                      {!file.error && (
                        <Loader2
                          className="text-primary mt-0.5 h-4 w-4 shrink-0 animate-spin"
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p dir="auto" className="truncate font-medium text-[var(--text)]">
                          {file.name}
                        </p>
                        {file.error ? (
                          <p role="alert" className="text-error [overflow-wrap:anywhere]">
                            {file.error}
                          </p>
                        ) : (
                          <p role="status" className="text-[var(--text-secondary)]">
                            {file.progress < 100 ? `Sending, ${file.progress}%` : 'Reading it'}
                          </p>
                        )}
                      </div>
                      {file.error && (
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`Dismiss the message about ${file.name}`}
                          tooltip="Dismiss"
                          onClick={() => files.drop(file.key)}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <Samples />
            </div>
          </Card>

          <Card className="min-w-0">
            <div className="space-y-4">
              <h2 className="text-base font-semibold text-[var(--text)]">Paste text</h2>
              <Textarea
                label="One message or many, or messages copied from WhatsApp"
                rows={9}
                value={text}
                error={
                  tooLong
                    ? `Paste up to ${limits.text.toLocaleString('en-IN')} characters at a time.`
                    : undefined
                }
                placeholder={
                  'Hiring: Field Sales Executive\nCompany: ABC Foods\nLocation: Noida\n\n-----\n\nHiring: Accountant…'
                }
                helperText="Put a line of dashes between posts to be sure where each one starts."
                onChange={(e) => setText(e.target.value)}
              />
              <Button
                variant="outline"
                disabled={!text.trim() || tooLong}
                isLoading={addingText}
                leftIcon={<ClipboardPaste className="h-4 w-4" />}
                onClick={() => void addText()}
              >
                Add this text
              </Button>
            </div>
          </Card>
        </div>

        <Card>
          <div className="space-y-4">
            <h2 className="text-base font-semibold text-[var(--text)]">Add pictures</h2>
            <FileUpload
              accept={COMMUNITY_PHOTO_ACCEPT}
              maxSize={10 * MB}
              multiple
              disabled={room === 0}
              onDrop={addPictures}
              hint={`A post for each picture, or pictures for the rows of a sheet. JPG, PNG, WebP, AVIF or GIF. Up to ${limits.pictures} in a batch`}
            />
            {pictures.pending.length > 0 && (
              <ul className="space-y-2" aria-label="Pictures being added">
                {pictures.pending.map((upload) => (
                  <UploadRow key={upload.key} upload={upload} uploads={pictures} />
                ))}
              </ul>
            )}
          </div>
        </Card>

        {sources.length > 0 && (
          <section aria-labelledby={inBatch} className="space-y-3">
            <h2 id={inBatch} className="text-lg font-semibold text-[var(--text)]">
              In this batch
            </h2>
            <ul className="space-y-3">
              {sources.map((source) => (
                <SourceCard
                  key={source.id}
                  batchId={id}
                  source={source}
                  setup={setup}
                  inBatch={sources.length}
                  open={open.has(source.id)}
                  disabled={busy || making}
                  onToggle={() => toggle(source.id)}
                  onRemove={() => void remove(source)}
                  onRemovePicture={(picture) =>
                    void act(() => communityBulk.changePictures(id, { remove: [picture] }))
                  }
                />
              ))}
            </ul>
          </section>
        )}
        <BottomBarSpace />
      </div>

      <BottomBar alongside={alongside} label="Make the posts">
        <p
          className={
            tooMany
              ? 'mr-auto min-w-0 flex-1 basis-56 text-sm font-medium text-amber-900'
              : 'mr-auto min-w-0 flex-1 basis-56 text-sm text-[var(--text)]'
          }
          aria-live="polite"
        >
          {sources.length === 0
            ? 'Add a file, some text or pictures to start.'
            : tooMany
              ? `That’s ${many(posts, 'post')}. A batch can have up to ${limits.posts}, so take some out.`
              : posts === 0
                ? 'There are no posts in these yet. Check how each one is set up.'
                : `About ${many(posts, 'post')}. Nothing is posted until you’ve checked them.`}
        </p>
        <Button
          disabled={posts === 0 || tooMany || waiting}
          isLoading={making}
          rightIcon={<ArrowRight className="h-4 w-4" />}
          className="max-sm:w-full"
          onClick={() => void make()}
        >
          Next: check them
        </Button>
      </BottomBar>
    </SetupSavesProvider>
  );
}
