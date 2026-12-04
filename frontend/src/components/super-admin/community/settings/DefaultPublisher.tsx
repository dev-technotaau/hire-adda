'use client';

import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import PublisherAvatar from '@/components/community/PublisherAvatar';
import Button from '@/components/ui/Button';
import FileUpload from '@/components/ui/FileUpload';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import type { Publisher } from '@/lib/community/types';
import { uploadPhoto } from '@/services/community-admin.service';
import { Pair, TextSetting, useSettingsForm } from './fields';

/**
 * The default publisher: whose name is on a post unless staff choose another
 * (docs/community-feed/PLAN.md 6.8). Without its own logo, it's ours.
 */

/** Ours, when it has none of its own (backend settings.ts, DEFAULT_LOGO) */
const OUR_LOGO = '/icons/community-logo.webp';

const MB = 1024 * 1024;
const LOGO = {
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
};

export default function DefaultPublisher({
  saved,
  savedLogoId,
}: {
  /** As posts show it now */
  saved: Publisher;
  savedLogoId: string | null;
}) {
  const { form, set, readOnly, problems } = useSettingsForm();
  const { name, line, logoId } = form.publisher;
  const [added, setAdded] = useState<{ id: string; url: string | null } | null>(null);
  const [busy, setBusy] = useState(false);

  const logos = new Map<string | null, string | null>([
    [savedLogoId, saved.logo],
    ...(added ? [[added.id, added.url] as const] : []),
    [null, OUR_LOGO],
  ]);

  const add = async ([file]: File[]) => {
    if (!file) return;
    setBusy(true);
    try {
      const media = await uploadPhoto(file, file.name, { as: 'PICTURE' });
      setAdded({ id: media.id, url: media.sizes[0]?.url ?? media.url });
      set('publisher', { logoId: media.id });
    } catch (err) {
      showToast.error(errorMessage(err, 'The logo couldn’t be added. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <h3 className="text-base font-semibold text-[var(--text)]">Default publisher</h3>
      <Pair>
        <TextSetting
          path="publisher.name"
          label="Name"
          help="Nobody else can use this name, or one that looks like it."
        />
        <TextSetting path="publisher.line" label="Short line under it (optional)" />
      </Pair>
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex min-w-0 flex-1 basis-56 items-center gap-3 rounded-xl border border-[var(--border)] p-3">
          <PublisherAvatar size="lg" publisher={{ ...saved, logo: logos.get(logoId) ?? null }} />
          <div className="min-w-0">
            <p dir="auto" className="font-semibold [overflow-wrap:anywhere] text-[var(--text)]">
              {name.trim() || 'No name yet'}
            </p>
            {line.trim() && (
              <p
                dir="auto"
                className="text-sm [overflow-wrap:anywhere] text-[var(--text-secondary)]"
              >
                {line}
              </p>
            )}
            <p className="text-xs text-[var(--text-secondary)]">
              {logoId === null ? 'With Hire Adda’s logo' : 'With its own logo'}
            </p>
          </div>
        </div>
        {!readOnly && logoId !== null && (
          <Button
            variant="outline"
            leftIcon={<RotateCcw className="h-4 w-4" />}
            onClick={() => set('publisher', { logoId: null })}
          >
            Use Hire Adda’s logo
          </Button>
        )}
      </div>
      {!readOnly && (
        <FileUpload
          label={logoId === null ? 'Use another logo' : 'Change the logo'}
          accept={LOGO}
          maxSize={5 * MB}
          disabled={busy}
          error={problems['publisher.logoId']}
          hint={busy ? 'Adding it…' : 'A square PNG, JPG or WebP looks best'}
          onDrop={(files) => void add(files)}
        />
      )}
    </div>
  );
}
