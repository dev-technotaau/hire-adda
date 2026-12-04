'use client';

import { useEffect, useRef, useState } from 'react';
import ReactCrop, { type PercentCrop } from 'react-image-crop';
import 'react-image-crop/dist/ReactCrop.css';
import { RotateCcw, RotateCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Spinner from '@/components/ui/Spinner';
import { cn } from '@/lib/utils';

/**
 * Crop and turn a photo (docs/community-feed/PLAN.md 6.2). It works on the
 * stored photo, through the API so the browser may draw it, and what's kept
 * goes up as a new photo. The arrow keys move the crop and its corners.
 */

const SHAPES = [
  { key: 'free', label: 'Any shape', ratio: undefined },
  { key: 'square', label: 'Square', ratio: 1 },
  { key: 'tall', label: 'Tall (4:5)', ratio: 4 / 5 },
  { key: 'wide', label: 'Wide (16:9)', ratio: 16 / 9 },
] as const;

const WHOLE: PercentCrop = { unit: '%', x: 0, y: 0, width: 100, height: 100 };

/** The largest crop of a shape, in the middle */
function cropOf(ratio: number | undefined, width: number, height: number): PercentCrop {
  if (!ratio) return WHOLE;
  const wide = width / height > ratio;
  const w = wide ? (height * ratio * 100) / width : 100;
  const h = wide ? 100 : (width * 100) / ratio / height;
  return { unit: '%', x: (100 - w) / 2, y: (100 - h) / 2, width: w, height: h };
}

const toBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The photo couldn’t be drawn'))),
      'image/png',
    ),
  );

export default function PhotoEditor({
  src,
  onClose,
  onSave,
}: {
  src: string;
  onClose: () => void;
  /** Uploads what was kept; the window stays open until it's done */
  onSave: (photo: Blob) => Promise<void>;
}) {
  // The photo as it's been turned so far, as a picture of its own
  const [turned, setTurned] = useState<{ url: string; width: number; height: number } | null>(null);
  const [shape, setShape] = useState<(typeof SHAPES)[number]['key']>('free');
  const [crop, setCrop] = useState<PercentCrop>(WHOLE);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const picture = useRef<HTMLImageElement>(null);
  /** Every picture made here, to let go of when this closes */
  const made = useRef(new Set<string>());
  const ratio = SHAPES.find((s) => s.key === shape)?.ratio;

  useEffect(() => {
    const urls = made.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const show = (blob: Blob, width: number, height: number) => {
    const url = URL.createObjectURL(blob);
    made.current.add(url);
    setTurned({ url, width, height });
  };

  useEffect(() => {
    let stopped = false;
    const urls = made.current;
    fetch(src, { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(String(res.status)))))
      .then(async (blob) => {
        const image = await createImageBitmap(blob);
        const size = { width: image.width, height: image.height };
        image.close();
        if (stopped) return;
        const url = URL.createObjectURL(blob);
        urls.add(url);
        setTurned({ url, ...size });
      })
      .catch(() => {
        if (!stopped) setProblem('The photo couldn’t be opened. Close this and try again.');
      });
    return () => {
      stopped = true;
    };
  }, [src]);

  const turn = async (clockwise: boolean) => {
    const image = picture.current;
    if (!image || !turned) return;
    const canvas = document.createElement('canvas');
    canvas.width = turned.height;
    canvas.height = turned.width;
    const draw = canvas.getContext('2d');
    if (!draw) return;
    draw.translate(canvas.width / 2, canvas.height / 2);
    draw.rotate(clockwise ? Math.PI / 2 : -Math.PI / 2);
    draw.drawImage(image, -turned.width / 2, -turned.height / 2, turned.width, turned.height);
    try {
      show(await toBlob(canvas), canvas.width, canvas.height);
      setCrop(cropOf(ratio, canvas.width, canvas.height));
    } catch {
      setProblem('The photo couldn’t be turned. Try again.');
    }
  };

  const save = async () => {
    const image = picture.current;
    if (!image || !turned) return;
    const px = (percent: number, of: number) => Math.round((percent / 100) * of);
    const width = Math.max(1, px(crop.width, turned.width));
    const height = Math.max(1, px(crop.height, turned.height));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const draw = canvas.getContext('2d');
    if (!draw) return;
    draw.drawImage(
      image,
      px(crop.x, turned.width),
      px(crop.y, turned.height),
      width,
      height,
      0,
      0,
      width,
      height,
    );
    setSaving(true);
    setProblem(null);
    try {
      await onSave(await toBlob(canvas));
      onClose();
    } catch (err) {
      setProblem(
        (err as { message?: string }).message || 'The photo couldn’t be saved. Try again.',
      );
      setSaving(false);
    }
  };

  const tooSmall =
    !turned || (crop.width / 100) * turned.width < 40 || (crop.height / 100) * turned.height < 40;

  return (
    <Modal
      isOpen
      onClose={() => {
        if (!saving) onClose();
      }}
      title="Crop or turn the photo"
      size="xl"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-3">
          {turned && tooSmall && (
            <p className="mr-auto text-sm text-[var(--text-secondary)]">
              Choose a larger part of the photo.
            </p>
          )}
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} isLoading={saving} disabled={tooSmall}>
            Save photo
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Shape"
            className="flex flex-wrap gap-1 rounded-lg bg-[var(--bg-secondary)] p-1"
          >
            {SHAPES.map((s) => (
              <button
                key={s.key}
                type="button"
                aria-pressed={shape === s.key}
                disabled={!turned || saving}
                onClick={() => {
                  setShape(s.key);
                  if (turned) setCrop(cropOf(s.ratio, turned.width, turned.height));
                }}
                className={cn(
                  'min-h-11 rounded-md px-3 text-sm font-medium sm:min-h-8',
                  shape === s.key
                    ? 'text-primary bg-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text)]',
                )}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RotateCcw className="h-4 w-4" />}
              onClick={() => void turn(false)}
              disabled={!turned || saving}
            >
              Turn left
            </Button>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RotateCw className="h-4 w-4" />}
              onClick={() => void turn(true)}
              disabled={!turned || saving}
            >
              Turn right
            </Button>
          </div>
        </div>

        {problem && (
          <p role="alert" className="text-error text-sm">
            {problem}
          </p>
        )}

        <div className="flex min-h-48 items-center justify-center overflow-hidden rounded-lg bg-slate-900 p-2">
          {turned ? (
            <ReactCrop
              crop={crop}
              aspect={ratio}
              onChange={(_pixels, percent) => setCrop(percent)}
              disabled={saving}
              keepSelection
              ruleOfThirds
              className="max-h-[60dvh]"
            >
              {/* The cropper measures this element itself, and its picture is a blob */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                ref={picture}
                src={turned.url}
                alt="The photo being cropped"
                className="max-h-[60dvh] w-auto max-w-full"
              />
            </ReactCrop>
          ) : (
            !problem && <Spinner />
          )}
        </div>
      </div>
    </Modal>
  );
}
