'use client';

import { useQuery } from '@tanstack/react-query';
import { showToast } from '@/components/ui/Toast';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import Tooltip from '@/components/ui/Tooltip';

/**
 * The contact fields as template tokens, each copied with a tap: what to type
 * in a variable mapping to personalise with a field.
 */
export default function ContactFieldTokens() {
  const { data } = useQuery({
    queryKey: ['wa-contact-fields'],
    queryFn: () => svc.listContactFields(),
  });
  const fields = data?.data ?? [];
  if (fields.length === 0) return null;
  const copy = (token: string) => {
    void navigator.clipboard
      ?.writeText(token)
      .then(() => showToast.success(`Copied ${token}`))
      .catch(() => showToast.info(token));
  };
  return (
    <p className="flex flex-wrap items-center gap-1 text-[11px] text-[var(--text-muted)]">
      Contact fields:
      {fields.map((f) => {
        const token = `{{attr.${f.key}}}`;
        return (
          <Tooltip key={f.key} content={`${f.label}: copy ${token}`} inline>
            <button
              type="button"
              onClick={() => copy(token)}
              className="rounded border border-[var(--border)] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]"
            >
              {token}
            </button>
          </Tooltip>
        );
      })}
    </p>
  );
}
