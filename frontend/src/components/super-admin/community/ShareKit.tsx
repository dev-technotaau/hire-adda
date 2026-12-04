'use client';

import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy, Download, ExternalLink, RotateCcw } from 'lucide-react';
import BrandIcon from '@/components/common/BrandIcon';
import Button, { buttonVariants } from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Skeleton from '@/components/ui/Skeleton';
import Textarea from '@/components/ui/Textarea';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { postNumber } from '@/lib/community/format';
import { copyText } from '@/lib/job-share';
import { cn } from '@/lib/utils';
import { communityAdmin, sharePictureUrl } from '@/services/community-admin.service';
import { COMMUNITY_KEYS } from './keys';

/**
 * What staff need to share a live post (docs/community-feed/PLAN.md 6.2):
 * its link, a message for WhatsApp, a wide and a square picture, and a QR
 * code. None of them has contact details: the link shows them in one tap.
 */

function CopyButton({
  text,
  label,
  className,
}: {
  text: string;
  label: string;
  className?: string;
}) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    if (!(await copyText(text))) {
      showToast.error('It couldn’t be copied. Select the text, then copy it yourself.');
      return;
    }
    setDone(true);
    setTimeout(() => setDone(false), 2_000);
  };
  return (
    <Button
      variant="outline"
      className={className}
      leftIcon={done ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
      onClick={() => void copy()}
    >
      <span aria-live="polite">{done ? 'Copied' : label}</span>
    </Button>
  );
}

function Part({ title, about, children }: { title: string; about?: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold text-[var(--text)]">{title}</h3>
      {about && <p className="text-sm text-[var(--text-secondary)]">{about}</p>}
      {children}
    </section>
  );
}

/** A picture to look at and download */
function Picture({
  src,
  alt,
  href,
  name,
  label,
  ratio,
}: {
  src: string;
  alt: string;
  href: string;
  name: string;
  label: string;
  ratio: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div
        className={cn(
          'flex items-center justify-center overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)]',
          ratio,
        )}
      >
        {/* Made for this, at this size */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} className="h-full w-full object-contain" />
      </div>
      <a
        href={href}
        download={name}
        className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-auto min-h-9')}
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" /> {label}
      </a>
    </div>
  );
}

export function ShareKit({ id, number }: { id: string; number: number }) {
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: COMMUNITY_KEYS.shareKit(id),
    queryFn: () => communityAdmin.shareKit(id),
    // Its pictures change whenever the post does
    staleTime: 0,
    retry: 1,
  });

  if (isLoading) {
    return (
      <div className="space-y-4" role="status" aria-label="Making the share kit">
        <p className="text-sm text-[var(--text-secondary)]">
          Making the pictures. This can take a few seconds…
        </p>
        <Skeleton variant="rect" height={120} />
        <Skeleton variant="rect" height={180} />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="space-y-3 text-sm text-[var(--text-secondary)]" role="alert">
        <p>{errorMessage(error, 'The share kit couldn’t be made.')}</p>
        <Button
          variant="outline"
          leftIcon={<RotateCcw className="h-4 w-4" />}
          onClick={() => void refetch()}
        >
          Try again
        </Button>
      </div>
    );
  }

  const name = postNumber(number).toLowerCase();
  return (
    <div className="space-y-6">
      <Part title="Link">
        <p className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-sm [overflow-wrap:anywhere] text-[var(--text)]">
          {data.url}
        </p>
        <div className="flex flex-wrap gap-2">
          <CopyButton text={data.url} label="Copy link" />
          <a
            href={data.url}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: 'outline' })}
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" /> View post
          </a>
        </div>
      </Part>

      <Part
        title="Message for WhatsApp"
        about="Formatted for groups and channels. Contact details aren’t included: the link shows them in one tap."
      >
        <Textarea aria-label="Message for WhatsApp" readOnly rows={9} value={data.text} />
        <div className="flex flex-wrap gap-2">
          <CopyButton text={data.text} label="Copy message" />
          <a
            href={`https://wa.me/?text=${encodeURIComponent(data.text)}`}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonVariants({ variant: 'outline' })}
          >
            <BrandIcon name="whatsapp" brandColor className="h-4 w-4" /> Open WhatsApp
          </a>
        </div>
      </Part>

      <Part
        title="Pictures and QR code"
        about="The square picture suits WhatsApp Status and Instagram."
      >
        {data.pictures ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Picture
              src={data.pictures.wide}
              alt="The wide share picture"
              href={sharePictureUrl(id, 'wide')}
              name={`${name}-wide.jpg`}
              label="Download the wide picture"
              ratio="aspect-[1200/630]"
            />
            <Picture
              src={data.pictures.square}
              alt="The square share picture"
              href={sharePictureUrl(id, 'square')}
              name={`${name}-square.jpg`}
              label="Download the square picture"
              ratio="aspect-square sm:aspect-[1200/630]"
            />
          </div>
        ) : (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"
          >
            The pictures couldn’t be made this time.
            <Button
              size="sm"
              variant="outline"
              className="bg-white"
              isLoading={isFetching}
              leftIcon={<RotateCcw className="h-4 w-4" />}
              onClick={() => void refetch()}
            >
              Try again
            </Button>
          </div>
        )}
        <div className="max-w-56 pt-2">
          <Picture
            src={data.qr}
            alt={`QR code that opens ${data.url}`}
            href={data.qr}
            name={`${name}-qr.png`}
            label="Download the QR code"
            ratio="aspect-square bg-white"
          />
        </div>
      </Part>
    </div>
  );
}

export default function ShareKitDialog({
  id,
  number,
  onClose,
}: {
  id: string;
  number: number;
  onClose: () => void;
}) {
  return (
    <Modal isOpen onClose={onClose} title={`Share ${postNumber(number)}`} size="lg">
      <ShareKit id={id} number={number} />
    </Modal>
  );
}
