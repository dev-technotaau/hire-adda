'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlarmClock, FlaskConical } from 'lucide-react';
import Select from '@/components/ui/Select';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type { WaCampaignExperiment, WaLiftMetric } from '@/types/whatsapp';

const WINDOWS = [
  { value: '3', label: '3 days after the launch' },
  { value: '7', label: '7 days after the launch' },
  { value: '14', label: '14 days after the launch' },
  { value: '30', label: '30 days after the launch' },
];

const pct = (rate: number) => `${Math.round(rate * 1000) / 10}%`;
const rupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

function verdict(m: WaLiftMetric): { text: string; className: string } {
  if (m.verdict === 'up') return { text: 'Raised by the campaign', className: 'text-emerald-700' };
  if (m.verdict === 'down') return { text: 'Lower than without it', className: 'text-red-700' };
  return { text: 'No clear difference yet', className: 'text-[var(--text-muted)]' };
}

/**
 * A campaign's experiments: the control group held back at launch and what the
 * campaign changed against it (replies, forms, purchases, over a window from
 * the launch), and the people still waiting for their best hour.
 */
export default function CampaignExperimentCard({ campaignId }: { campaignId: string }) {
  const [days, setDays] = useState('7');
  const q = useQuery({
    queryKey: ['wa-campaign-experiment', campaignId, days],
    queryFn: async () =>
      (await svc.getCampaignExperiment(campaignId, Number(days))).data as WaCampaignExperiment,
    refetchInterval: 60_000,
  });
  const x = q.data;

  return (
    <div className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-violet-500" aria-hidden />
          <h2 className="text-sm font-semibold text-[var(--text)]">Control group and timing</h2>
        </div>
        {x?.lift && (
          <div className="w-56">
            <Select
              aria-label="How long after the launch to count"
              options={WINDOWS}
              value={days}
              onChange={setDays}
              clearable={false}
              size="sm"
            />
          </div>
        )}
      </div>

      {q.isLoading ? (
        <p className="text-xs text-[var(--text-muted)]">Loading…</p>
      ) : q.isError || !x ? (
        <p className="text-xs text-red-600">
          {errorMessage(q.error, 'Could not load the results')}
        </p>
      ) : (
        <>
          {x.sendTimeOptimization && (
            <p className="flex items-start gap-1.5 text-xs text-[var(--text)]">
              <AlarmClock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600" aria-hidden />
              {x.waitingForBestHour > 0
                ? `Sending at each person's best hour: ${x.waitingForBestHour.toLocaleString('en-IN')} still waiting${
                    x.nextSendAt ? `, the next at ${when(x.nextSendAt)}` : ''
                  }.`
                : "Sent at each person's best hour: nobody is waiting."}
            </p>
          )}

          {x.holdoutPercent ? (
            x.heldOut === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                {x.holdoutPercent}% of the audience is held back at launch; the audience was too
                small for anyone to be held back, or the campaign has not launched yet.
              </p>
            ) : !x.lift ? (
              <p className="text-xs text-[var(--text-muted)]">
                {x.heldOut.toLocaleString('en-IN')} people are held back. The comparison starts once
                the campaign is launched.
              </p>
            ) : (
              <>
                <p className="text-xs text-[var(--text-muted)]">
                  {x.lift.control.size.toLocaleString('en-IN')} people, chosen at random, were held
                  back and got nothing; {x.lift.treatment.size.toLocaleString('en-IN')} got the
                  message. What each group did in the {x.lift.days} days from the launch
                  {x.lift.open ? ' (still counting)' : ''}:
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-[var(--text-muted)]">
                      <tr>
                        <th className="py-1 pr-3 font-medium">People who</th>
                        <th className="py-1 pr-3 text-right font-medium">Got it</th>
                        <th className="py-1 pr-3 text-right font-medium">Held back</th>
                        <th className="py-1 pr-3 text-right font-medium">Difference</th>
                        <th className="py-1 font-medium">What it means</th>
                      </tr>
                    </thead>
                    <tbody>
                      {x.lift.metrics.map((m) => {
                        const v = verdict(m);
                        return (
                          <tr key={m.key} className="border-t border-[var(--border)]">
                            <td className="py-1.5 pr-3 text-[var(--text)]">{m.label}</td>
                            <td className="py-1.5 pr-3 text-right">
                              {pct(m.treatment.rate)}
                              <span className="ml-1 text-[var(--text-muted)]">
                                ({m.treatment.count.toLocaleString('en-IN')})
                              </span>
                            </td>
                            <td className="py-1.5 pr-3 text-right">
                              {pct(m.control.rate)}
                              <span className="ml-1 text-[var(--text-muted)]">
                                ({m.control.count.toLocaleString('en-IN')})
                              </span>
                            </td>
                            <td className="py-1.5 pr-3 text-right font-semibold text-[var(--text)]">
                              {m.upliftPoints > 0 ? '+' : ''}
                              {m.upliftPoints} pts
                              {m.liftPercent !== null && (
                                <span className="ml-1 font-normal text-[var(--text-muted)]">
                                  ({m.liftPercent > 0 ? '+' : ''}
                                  {m.liftPercent}%)
                                </span>
                              )}
                            </td>
                            <td className={cn('py-1.5', v.className)}>{v.text}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {(x.lift.treatment.valuePaise > 0 || x.lift.control.valuePaise > 0) && (
                  <p className="text-xs text-[var(--text)]">
                    Purchases per person:{' '}
                    <strong>
                      {rupees(x.lift.treatment.valuePaise / Math.max(1, x.lift.treatment.size))}
                    </strong>{' '}
                    for those who got it,{' '}
                    <strong>
                      {rupees(x.lift.control.valuePaise / Math.max(1, x.lift.control.size))}
                    </strong>{' '}
                    for those held back.
                  </p>
                )}
                <p className="text-[11px] text-[var(--text-muted)]">
                  A difference is called only when it is unlikely to be chance (at least 30 people
                  in each group, 95% confidence).
                </p>
              </>
            )
          ) : null}
        </>
      )}
    </div>
  );
}
