import CopyIconButton from '@/components/ui/CopyIconButton';

/** The account's ID with a copy button, under the email in both staff panels' user headers. */
export default function UserIdLine({ id }: { id: string }) {
  return (
    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
      <span className="shrink-0 whitespace-nowrap">User ID</span>
      {/* On one line except on a phone, where it breaks at its hyphens */}
      <span className="font-mono wrap-anywhere text-[var(--text-secondary)] sm:whitespace-nowrap">
        {id}
      </span>
      <CopyIconButton value={id} label="Copy user ID" />
    </div>
  );
}
