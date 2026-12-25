'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Loader2 } from 'lucide-react';
import Button, { buttonVariants } from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Skeleton from '@/components/ui/Skeleton';
import { showToast } from '@/components/ui/Toast';
import { QUERY_KEYS } from '@/constants/config';
import { useAuth } from '@/hooks/use-auth';
import { useScrollIntoViewIfTargeted } from '@/hooks/use-scroll-into-view-if-targeted';
import { SETTINGS_CARD_IDS } from '@/lib/account-links';
import { cn, formatDate, formatFileSize } from '@/lib/utils';
import { accountService } from '@/services/account.service';
import type { ApiError } from '@/types/api';

/** While the file is being made, how often the card looks whether it's ready */
const LOOK_AGAIN_MS = 5_000;

/**
 * Settings → Privacy → Download My Data, for candidates and employers (one
 * component since 23 Dec 2026; the two pages had copies that promised an
 * email no one was ever sent). The file is made in the background and
 * downloaded here, signed in, for 7 days; the email about it opens this card
 * (lib/account-links).
 */
export default function DownloadMyDataCard() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: QUERY_KEYS.AUTH.DATA_EXPORT,
    queryFn: () => accountService.getDataExport(),
    refetchInterval: (query) =>
      query.state.data?.data?.status === 'PREPARING' ? LOOK_AGAIN_MS : false,
  });
  useScrollIntoViewIfTargeted(SETTINGS_CARD_IDS.downloadData);

  const ask = useMutation({
    mutationFn: () => accountService.requestDataExport(),
    onSuccess: (res) => {
      queryClient.setQueryData(QUERY_KEYS.AUTH.DATA_EXPORT, res);
      showToast.success(res.message || 'We’re preparing your data.');
    },
    onError: (err) => {
      showToast.error(
        (err as unknown as ApiError).message ||
          'Your data could not be asked for. Please try again.',
      );
    },
  });

  const copy = data?.data;
  const inside =
    user?.role === 'EMPLOYER'
      ? 'your account, company, job posts, messages, orders and activity'
      : 'your profile, applications, messages, orders and activity';

  return (
    <Card id={SETTINGS_CARD_IDS.downloadData} variant="bordered" className="scroll-mt-24">
      <div className="mb-4 flex items-center gap-3">
        <div className="bg-primary-light flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
          <Download className="text-primary h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-[var(--text)]">Download My Data</h2>
          <p className="text-sm text-[var(--text-secondary)]">
            A copy of the personal data Hire Adda keeps about you
          </p>
        </div>
      </div>

      {isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : isError || !copy ? (
        <p className="text-sm text-[var(--text-secondary)]">
          Couldn&apos;t load this.{' '}
          <button
            type="button"
            onClick={() => void refetch()}
            className="text-primary hover:text-primary-hover cursor-pointer underline"
          >
            Try again
          </button>
        </p>
      ) : copy.status === 'PREPARING' ? (
        <p role="status" className="flex items-start gap-2 text-sm text-[var(--text-secondary)]">
          <Loader2
            className="text-primary mt-0.5 h-4 w-4 shrink-0 animate-spin"
            aria-hidden="true"
          />
          <span>
            We&apos;re preparing your data. It usually takes a few minutes. You can leave this page:
            we&apos;ll email you when it&apos;s ready.
          </span>
        </p>
      ) : copy.status === 'READY' && copy.id ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-56">
            <p className="text-sm font-medium text-[var(--text)]">
              Your data is ready
              {copy.fileSize != null && ` (ZIP, ${formatFileSize(copy.fileSize)})`}
            </p>
            {copy.availableUntil && (
              <p className="mt-0.5 text-sm text-[var(--text-muted)]">
                Download it until {formatDate(copy.availableUntil, 'd MMM yyyy, h:mm aaa')}. After
                that you can ask for a new copy.
              </p>
            )}
          </div>
          {/* A plain link: the browser downloads it itself, however large */}
          <a
            href={accountService.dataExportFileUrl(copy.id)}
            download
            className={cn(buttonVariants(), 'gap-2 max-sm:w-full')}
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download
          </a>
        </div>
      ) : (
        <>
          <p className="mb-4 text-sm text-[var(--text-muted)]">
            {copy.status === 'FAILED' &&
              'Something went wrong last time, so please ask for it again. '}
            We make one ZIP file with {inside}: a PDF to read, the same as data (JSON), and your own
            files. It takes a few minutes, and we email you when it&apos;s ready.
          </p>
          <Button variant="outline" isLoading={ask.isPending} onClick={() => ask.mutate()}>
            <Download className="h-4 w-4" aria-hidden="true" />
            Request My Data
          </Button>
        </>
      )}
    </Card>
  );
}
