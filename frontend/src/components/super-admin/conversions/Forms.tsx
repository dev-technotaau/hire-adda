'use client';

import { fmtNum, fmtPct } from '@/components/super-admin/resume-insights/Overview';
import { Panel } from '@/components/super-admin/search-insights/Overview';
import type { FormReport } from '@/types/conversions';
import { td, th } from './Overview';

const CODE_LABEL: Record<string, string> = {
  VALIDATION: 'The page’s own checks',
  PAYMENT_DISMISSED: 'Payment window closed',
  PAYMENT_FAILED: 'Payment failed',
  IDENTITY_CONFLICT: 'Company already on Hire Adda',
  UNKNOWN: 'Unknown',
};

/**
 * Every form: started, sent, accepted, refused and left unfinished; why
 * they were refused and which field people were on when they left.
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
        note="Started: someone touched a field (once per visit). Sent: the button pressed. Accepted: it went through. Refused: the page's checks or the server said no. Left: started and the page closed or changed before it went through."
      >
        <div className="-mx-4 overflow-x-auto sm:mx-0">
          <table className="w-full min-w-[760px]">
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Form</th>
                <th className={`${th} text-right`}>Started</th>
                <th className={`${th} text-right`}>Sent</th>
                <th className={`${th} text-right`}>Accepted</th>
                <th className={`${th} text-right`}>Refused</th>
                <th className={`${th} text-right`}>Left</th>
                <th className={`${th} text-right`}>Finished</th>
                <th className={`${th} text-right`}>Time to send</th>
              </tr>
            </thead>
            <tbody>
              {data.map((f) => (
                <tr key={f.form} className="border-t border-[var(--border)]">
                  <td className={td}>
                    <span className="font-medium">{f.label}</span>
                    {f.label !== f.form && (
                      <span className="block font-mono text-[11px] text-[var(--text-muted)]">
                        {f.form}
                      </span>
                    )}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{fmtNum(f.starts)}</td>
                  <td className={`${td} text-right tabular-nums`}>{fmtNum(f.submits)}</td>
                  <td className={`${td} text-right tabular-nums`}>{fmtNum(f.successes)}</td>
                  <td className={`${td} text-right tabular-nums`}>{fmtNum(f.errors)}</td>
                  <td className={`${td} text-right tabular-nums`}>{fmtNum(f.abandons)}</td>
                  <td className={`${td} text-right font-medium tabular-nums`}>
                    {fmtPct(f.completionRate)}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>
                    {f.medianSecondsToSubmit === null ? '—' : `${f.medianSecondsToSubmit}s`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Why forms were refused"
          note="The error code (never what was typed). The page's own checks are shown as such."
        >
          <ReasonList
            rows={data.flatMap((f) =>
              f.topErrors.map((e) => ({
                form: f.label,
                reason: CODE_LABEL[e.code] ?? e.code,
                count: e.count,
              })),
            )}
          />
        </Panel>
        <Panel
          title="Where people left"
          note="The field someone was on (its name, never its value) when they left a form unfinished."
        >
          <ReasonList
            rows={data.flatMap((f) =>
              f.topAbandonFields.map((e) => ({ form: f.label, reason: e.field, count: e.count })),
            )}
          />
        </Panel>
      </div>
    </div>
  );
}

function ReasonList({ rows }: { rows: { form: string; reason: string; count: number }[] }) {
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
            <th className={th}>Reason / field</th>
            <th className={`${th} text-right`}>Times</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r, i) => (
            <tr key={`${r.form}-${r.reason}-${i}`} className="border-t border-[var(--border)]">
              <td className={td}>{r.form}</td>
              <td className={`${td} font-mono text-xs`}>{r.reason}</td>
              <td className={`${td} text-right tabular-nums`}>{fmtNum(r.count)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
