'use client';

import { fmtNum, fmtPct } from '@/components/super-admin/resume-insights/Overview';
import { Panel } from '@/components/super-admin/search-insights/Overview';
import { fieldLabel } from '@/lib/form-fields';
import type { FormReport } from '@/types/conversions';
import { fmtDuration } from './Funnels';
import { td, th } from './Overview';

const REASON_LABEL: Record<string, string> = {
  VALIDATION: 'Something missing or not valid',
  PAYMENT_DISMISSED: 'Payment window closed',
  PAYMENT_FAILED: 'Payment failed',
  IDENTITY_CONFLICT: 'Company already on Hire Adda',
  CODE_REFUSED: 'Wrong or expired code',
  NO_MATCHES: 'No vendors matched',
  BAD_REQUEST: 'Refused by the server',
  FAILED: 'Reason not known',
  UNKNOWN: 'Reason not known',
  error: 'Reason not known',
};

/** A code or a field's name in words: "degree-specializations" → "Degree specializations", "llpin" → "LLPIN" */
const inWords = (name: string) =>
  fieldLabel(name.replace(/[-_]+/g, ' ')).replace(/\b(pan|gstin?|cin|llpin|otp|url)\b/gi, (w) =>
    w.toUpperCase(),
  );
const reasonLabel = (code: string) => REASON_LABEL[code] ?? inWords(code.toLowerCase());
const lastFieldLabel = (field: string) =>
  !field ? 'Not known' : field === 'text' ? 'A text box' : inWords(field);

/**
 * Every form, a visit counted once: started, then it went through or was left.
 * What stopped them, and the field people were in when they left.
 */
export default function Forms({ data }: { data: FormReport[] }) {
  if (!data.length) {
    return (
      <div className="rounded-xl border border-[var(--border)] bg-white p-10 text-center text-sm text-[var(--text-muted)]">
        No form was used in this period.
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <Panel
        title="Forms"
        note="Each visit counts once. Started: someone typed, picked or sent something. Every start then went through or was left."
      >
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[760px]">
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Form</th>
                <th className={`${th} text-right`}>Started</th>
                <th className={`${th} text-right`}>Went through</th>
                <th className={`${th} text-right`}>Left</th>
                <th className={`${th} text-right`}>Finished</th>
                <th className={`${th} text-right`}>Errors shown</th>
                <th className={`${th} text-right`}>Time to send</th>
              </tr>
            </thead>
            <tbody>
              {data.map((f) => (
                <tr key={f.form} className="border-t border-[var(--border)] align-top">
                  <td className={`${td} font-medium`}>{f.label}</td>
                  <td className={`${td} text-right tabular-nums`}>{fmtNum(f.starts)}</td>
                  <td className={`${td} text-right tabular-nums`}>{fmtNum(f.successes)}</td>
                  <td className={`${td} text-right tabular-nums`}>
                    {fmtNum(f.abandons)}
                    {f.leftAfterError > 0 && (
                      <span className="block text-xs text-[var(--text-muted)]">
                        {fmtNum(f.leftAfterError)} after an error
                      </span>
                    )}
                    {f.skipped > 0 && (
                      <span className="block text-xs text-[var(--text-muted)]">
                        {fmtNum(f.skipped)} chose “Skip for now”
                      </span>
                    )}
                  </td>
                  <td className={`${td} text-right font-medium tabular-nums`}>
                    {fmtPct(f.completionRate)}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{fmtNum(f.errors)}</td>
                  <td className={`${td} text-right tabular-nums`}>
                    {fmtDuration(f.medianSecondsToSubmit)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel
          title="What stopped people"
          note="How often each error came up. Never what was typed."
        >
          <CountList
            what="Reason"
            unit="Times"
            rows={data.flatMap((f) =>
              f.topErrors.map((e) => ({
                form: f.label,
                name: reasonLabel(e.code),
                count: e.count,
              })),
            )}
          />
        </Panel>
        <Panel
          title="Where people left"
          note="The last field they were in when they left. Never what was typed."
        >
          <CountList
            what="Last field"
            unit="Visits"
            rows={data.flatMap((f) =>
              f.topAbandonFields.map((e) => ({
                form: f.label,
                name: lastFieldLabel(e.field),
                count: e.count,
              })),
            )}
          />
        </Panel>
      </div>
    </div>
  );
}

function CountList({
  rows,
  what,
  unit,
}: {
  rows: { form: string; name: string; count: number }[];
  what: string;
  unit: string;
}) {
  const sorted = [...rows].sort((a, b) => b.count - a.count).slice(0, 15);
  if (!sorted.length) {
    return <p className="py-4 text-center text-sm text-[var(--text-muted)]">Nothing yet.</p>;
  }
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[360px]">
        <thead className="bg-[var(--bg-secondary)]">
          <tr>
            <th className={th}>Form</th>
            <th className={th}>{what}</th>
            <th className={`${th} text-right`}>{unit}</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={`${r.form}-${r.name}-${i}`} className="border-t border-[var(--border)]">
              <td className={td}>{r.form}</td>
              <td className={td}>{r.name}</td>
              <td className={`${td} text-right tabular-nums`}>{fmtNum(r.count)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
