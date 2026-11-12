import { ExternalLink, ShieldAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MASKED_AADHAAR_GUIDANCE } from '@/lib/verification';

/**
 * Under an identity form's document picker when Aadhaar is chosen: send the
 * masked Aadhaar (last 4 digits only), and how to get one.
 */
export default function MaskedAadhaarNote({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'flex items-start gap-2 rounded-md border border-[var(--info)]/30 bg-[var(--info-light)] p-3 text-sm text-[var(--text-secondary)]',
        className,
      )}
    >
      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--info)]" />
      <div className="min-w-0">
        <p className="font-medium text-[var(--text)]">{MASKED_AADHAAR_GUIDANCE.title}</p>
        <p className="mt-0.5">{MASKED_AADHAAR_GUIDANCE.body}</p>
        <a
          href={MASKED_AADHAAR_GUIDANCE.link}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-1 inline-flex items-center gap-1 font-medium text-[var(--primary)] underline underline-offset-2"
        >
          {MASKED_AADHAAR_GUIDANCE.linkLabel}
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </div>
    </div>
  );
}
