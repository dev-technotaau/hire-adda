'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { API } from '@/constants/api';
import type { WaFlowAnswerField } from '@/types/whatsapp';

/** Answers shown before "Show all": enough to recognise a submission at a glance. */
const SHOWN = 4;

/**
 * A Flow submission's answers, each under the label its form gave it (the
 * backend reads those from the flow's design). Long submissions start folded,
 * and the exact values as sent stay one click away for anyone matching ids.
 */
export default function FlowAnswerList({
  fields,
  answers,
}: {
  fields: WaFlowAnswerField[];
  /** The raw answers; omitted, the "Exact values" disclosure is not offered */
  answers?: Record<string, unknown>;
}) {
  const [open, setOpen] = useState(false);
  if (fields.length === 0) {
    return <p className="text-xs text-[var(--text-muted)]">No answers</p>;
  }
  const shown = open ? fields : fields.slice(0, SHOWN);
  return (
    <div className="min-w-0 space-y-1.5">
      <dl className="grid grid-cols-1 gap-x-3 gap-y-1 text-xs sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
        {shown.map((f) => (
          <div key={f.key} className="contents">
            <dt className="text-[var(--text-muted)]">{f.label}</dt>
            <dd className="mb-1 break-words whitespace-pre-line text-[var(--text)] sm:mb-0">
              {f.files?.length ? (
                <span className="flex flex-wrap gap-x-2 gap-y-0.5">
                  {f.files.map((file) => (
                    <a
                      key={file.id}
                      href={`/api/proxy${API.SUPER_ADMIN.WA_MEDIA(file.id)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary hover:underline"
                    >
                      {file.name}
                    </a>
                  ))}
                </span>
              ) : (
                f.value
              )}
            </dd>
          </div>
        ))}
      </dl>
      {fields.length > SHOWN && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline"
        >
          {open ? (
            <>
              <ChevronUp className="h-3 w-3" aria-hidden="true" /> Show fewer
            </>
          ) : (
            <>
              <ChevronDown className="h-3 w-3" aria-hidden="true" /> Show all {fields.length}{' '}
              answers
            </>
          )}
        </button>
      )}
      {answers && Object.keys(answers).length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-[var(--text-muted)] select-none hover:text-[var(--text-secondary)]">
            Exact values
          </summary>
          <pre className="mt-1 max-h-60 overflow-auto rounded bg-[var(--bg-secondary)] p-2 font-mono text-[11px] text-[var(--text-secondary)]">
            {JSON.stringify(answers, null, 2)}
          </pre>
        </details>
      )}
    </div>
  );
}
