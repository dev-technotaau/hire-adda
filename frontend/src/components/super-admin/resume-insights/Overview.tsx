'use client';

import type { ReactNode } from 'react';
import { BarChart } from '@/components/charts';
import type { ResumeInsightsSummary } from '@/types/resume-insights';

/* Chart colours: categorical slots 1 and 2 for the builder (validated, light
   theme), the reserved status pair for parse outcomes (always with labels). */
const SERIES_PREVIEWS = '#2a78d6';
const SERIES_GENERATED = '#eb6834';
const STATUS_GOOD = '#0ca30c';
const STATUS_CRITICAL = '#d03b3b';

export const fmtNum = (n: number | null | undefined) =>
  n === null || n === undefined ? '—' : Math.round(n).toLocaleString('en-IN');
export const fmtPct = (share: number | null | undefined) =>
  share === null || share === undefined ? '—' : `${Math.round(share * 100)}%`;
export const fmtSeconds = (ms: number | null | undefined) =>
  ms === null || ms === undefined
    ? '—'
    : ms < 1000
      ? `${Math.round(ms)} ms`
      : `${(ms / 1000).toFixed(1)} s`;
export const fmtSize = (bytes: number | null | undefined) =>
  bytes === null || bytes === undefined
    ? '—'
    : bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} KB`
      : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

const SECTION_LABEL: Record<string, string> = {
  summary: 'Summary',
  experience: 'Experience',
  projects: 'Projects',
  education: 'Education',
  skills: 'Skills',
  itSkills: 'Tools and technologies',
  certifications: 'Certifications',
  publications: 'Publications',
  patents: 'Patents',
  awards: 'Awards',
  volunteering: 'Volunteering',
  memberships: 'Memberships',
  courses: 'Courses',
  testScores: 'Test scores',
  languages: 'Languages',
  interests: 'Interests and hobbies',
  links: 'Profile links',
  availability: 'Availability',
  personal: 'Personal details',
};

const PROBLEM_LABEL: Record<string, string> = {
  PAYMENT_REQUIRED: 'Premium template or options without Candidate Premium',
  RESUME_NOT_READY: 'Profile missing what a resume needs',
  RESUME_BUSY: 'Server busy: asked to try again in a minute',
  GENERATION_FAILED: 'The PDF could not be made',
};

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white p-4">
      <p className="text-xs font-medium text-[var(--text-muted)]">{label}</p>
      <p className="mt-1 text-2xl font-bold text-[var(--text)]">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{sub}</p>}
    </div>
  );
}

function Panel({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-[var(--border)] bg-white p-4">
      <h3 className="text-sm font-semibold text-[var(--text)]">{title}</h3>
      {note && <p className="mt-0.5 text-xs text-[var(--text-muted)]">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** A bar inside a table cell: how big a value is next to the biggest one. */
function InlineBar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.max(value > 0 ? 3 : 0, Math.round((value / max) * 100)) : 0;
  return (
    <div className="h-2 w-full min-w-16 overflow-hidden rounded bg-[var(--bg-secondary)]">
      <div
        className="h-full rounded"
        style={{ width: `${pct}%`, backgroundColor: SERIES_PREVIEWS }}
      />
    </div>
  );
}

const th = 'px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-[var(--text-secondary)]';
const td = 'px-3 py-2 text-sm text-[var(--text)]';

function DaysTable({ rows }: { rows: Array<{ label: string; values: Array<[string, number]> }> }) {
  const heads = rows[0]?.values.map(([name]) => name) ?? [];
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-xs text-[var(--text-muted)] hover:text-[var(--text)]">
        Days as a table
      </summary>
      <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-[var(--border)]">
        <table className="w-full">
          <thead className="sticky top-0 bg-[var(--bg-secondary)]">
            <tr>
              <th className={th}>Day</th>
              {heads.map((h) => (
                <th key={h} className={`${th} text-right`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-[var(--border)]">
                <td className={td}>{r.label}</td>
                {r.values.map(([name, v]) => (
                  <td key={name} className={`${td} text-right tabular-nums`}>
                    {fmtNum(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

const FONT_LABEL: Record<string, string> = {
  inter: 'Inter',
  sans: 'Source Sans',
  source: 'Source (serif + sans)',
  serif: 'Source Serif',
  garamond: 'Garamond',
  manrope: 'Manrope',
  poppins: 'Poppins',
  playfair: 'Playfair',
  plex: 'IBM Plex',
};

const DENSITY_LABEL: Record<string, string> = {
  compact: 'Compact',
  balanced: 'Balanced',
  airy: 'Roomy',
};

const LENGTH_LABEL: Record<string, string> = {
  full: 'Full',
  focused: 'Focused',
  brief: 'Brief',
  onepage: 'One page',
};

const PREMIUM_FEATURE_LABEL: Record<string, string> = {
  template: 'Premium template',
  colour: 'Premium colour',
  font: 'Premium font pairing',
  fineTune: 'Fine-tuned spacing',
  sidebar: 'Sidebar side',
  placement: 'Sections moved between columns',
  skillStyle: 'Skill bars or dots',
  hiddenItems: 'Hidden entries',
  headline: 'Title line for one resume',
  summary: 'Summary for one resume',
};

/** A ranked list of choices with their share of the resumes made */
function ChoiceList({
  rows,
  total,
  label,
  swatch,
}: {
  rows: Array<{ value: string; count: number }>;
  total: number;
  label?: (value: string) => string;
  swatch?: boolean;
}) {
  if (!rows.length) return <p className="text-sm text-[var(--text-muted)]">Nothing yet.</p>;
  return (
    <table className="w-full table-fixed">
      <tbody>
        {rows.map((r) => (
          <tr key={r.value} className="border-t border-[var(--border)] first:border-0">
            <td className={td}>
              <span className="inline-flex items-center gap-2">
                {swatch && (
                  <span
                    className="h-3 w-3 flex-none rounded-full ring-1 ring-black/10"
                    style={{ backgroundColor: r.value }}
                    aria-hidden="true"
                  />
                )}
                {label ? label(r.value) : r.value}
              </span>
            </td>
            <td className={`${td} w-20 sm:w-28`}>
              <InlineBar value={r.count} max={total} />
            </td>
            <td className={`${td} w-24 text-right whitespace-nowrap tabular-nums sm:w-28`}>
              {fmtPct(total ? r.count / total : 0)}{' '}
              <span className="text-xs text-[var(--text-muted)]">({fmtNum(r.count)})</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function Overview({ data }: { data: ResumeInsightsSummary }) {
  const b = data.builder;
  const p = data.parsing;
  const builderDays = b.byDay.map((d) => ({
    label: dayLabel(d.day),
    previews: d.previews,
    generated: d.generated,
  }));
  const parseDays = p.byDay.map((d) => ({
    label: dayLabel(d.day),
    succeeded: d.succeeded,
    failed: d.failed,
  }));
  const maxGenerated = Math.max(0, ...b.byTemplate.map((t) => t.generated));
  const maxPreviews = Math.max(0, ...b.byTemplate.map((t) => t.previews));
  const premiumShare = b.generated ? b.premiumGenerated / b.generated : null;

  return (
    <div className="space-y-6">
      {/* ── The resume builder ── */}
      <div>
        <h2 className="mb-3 text-base font-semibold text-[var(--text)]">Resume builder</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Resumes generated"
            value={fmtNum(b.generated)}
            sub={`by ${fmtNum(b.generators)} candidate${b.generators === 1 ? '' : 's'}`}
          />
          <Stat
            label="Templates tried"
            value={fmtNum(b.previews)}
            sub={`by ${fmtNum(b.previewers)} candidate${b.previewers === 1 ? '' : 's'}`}
          />
          <Stat
            label="Made their profile resume"
            value={fmtNum(b.usedAsProfileResume)}
            sub={
              b.generated
                ? `${fmtPct(b.usedAsProfileResume / b.generated)} of resumes generated`
                : undefined
            }
          />
          <Stat
            label="Refused or failed"
            value={fmtNum(b.blocked + b.failed)}
            sub={`${fmtNum(b.blocked)} refused · ${fmtNum(b.failed)} failed`}
          />
          <Stat
            label="Premium templates"
            value={fmtPct(premiumShare)}
            sub={`${fmtNum(b.premiumGenerated)} premium · ${fmtNum(b.freeGenerated)} free`}
          />
          <Stat
            label="Time to make one"
            value={fmtSeconds(b.avgDurationMs)}
            sub={b.maxDurationMs ? `slowest ${fmtSeconds(b.maxDurationMs)}` : 'on average'}
          />
          <Stat label="Average PDF size" value={fmtSize(b.avgBytes)} />
          <Stat
            label="With optional parts"
            value={fmtPct(b.generated ? b.withPreferences / b.generated : null)}
            sub={`availability · personal details ${fmtPct(b.generated ? b.withPersonal / b.generated : null)}`}
          />
        </div>
      </div>

      <Panel
        title="Builder activity by day"
        note="Templates tried in the builder (or opened as a sample) and resumes generated, each day (India time)."
      >
        {builderDays.some((d) => d.previews || d.generated) ? (
          <BarChart
            data={builderDays}
            xKey="label"
            height={260}
            bars={[
              { key: 'previews', color: SERIES_PREVIEWS, name: 'Templates tried' },
              { key: 'generated', color: SERIES_GENERATED, name: 'Resumes generated' },
            ]}
          />
        ) : (
          <p className="py-10 text-center text-sm text-[var(--text-muted)]">
            No previews or resumes in this period.
          </p>
        )}
        <DaysTable
          rows={b.byDay.map((d) => ({
            label: dayLabel(d.day),
            values: [
              ['Previews', d.previews],
              ['Generated', d.generated],
              ['Refused', d.blocked],
              ['Failed', d.failed],
            ],
          }))}
        />
      </Panel>

      <Panel
        title="Templates"
        note="Which templates candidates tried (in the builder, or as a sample) and which they used. Conversion: of the candidates who tried a template, how many generated a resume in it."
      >
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full min-w-[760px]">
            <thead className="bg-[var(--bg-secondary)]">
              <tr>
                <th className={th}>Template</th>
                <th className={th}>Tried (people)</th>
                <th className={th} />
                <th className={th}>Generated (people)</th>
                <th className={th} />
                <th className={th}>Conversion</th>
                <th className={th}>Refused</th>
                <th className={th}>Failed</th>
                <th className={th}>Made profile resume</th>
              </tr>
            </thead>
            <tbody>
              {b.byTemplate.map((t) => (
                <tr key={t.templateId} className="border-t border-[var(--border)]">
                  <td className={td}>
                    <span className="font-medium">{t.name}</span>
                    <span className="ml-1.5 text-xs text-[var(--text-muted)]">
                      {t.premium ? 'Premium' : 'Free'}
                    </span>
                  </td>
                  <td className={`${td} tabular-nums`}>
                    {fmtNum(t.previews)}{' '}
                    <span className="text-[var(--text-muted)]">({fmtNum(t.previewers)})</span>
                  </td>
                  <td className={`${td} w-28`}>
                    <InlineBar value={t.previews} max={maxPreviews} />
                  </td>
                  <td className={`${td} tabular-nums`}>
                    {fmtNum(t.generated)}{' '}
                    <span className="text-[var(--text-muted)]">({fmtNum(t.generators)})</span>
                  </td>
                  <td className={`${td} w-28`}>
                    <InlineBar value={t.generated} max={maxGenerated} />
                  </td>
                  <td className={`${td} tabular-nums`}>
                    {t.previewers ? fmtPct(Math.min(1, t.generators / t.previewers)) : '—'}
                  </td>
                  <td className={`${td} tabular-nums`}>{fmtNum(t.blocked)}</td>
                  <td className={`${td} tabular-nums`}>{fmtNum(t.failed)}</td>
                  <td className={`${td} tabular-nums`}>{fmtNum(t.used)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="What resumes hold"
          note="The sections in the resumes generated (share of all resumes generated)."
        >
          {b.sections.length ? (
            <div className="overflow-x-auto">
              {/* Scrolls sideways on a phone instead of running off the page */}
              <table className="w-full">
                <tbody>
                  {b.sections.map((s) => (
                    <tr key={s.section} className="border-t border-[var(--border)] first:border-0">
                      <td className={td}>{SECTION_LABEL[s.section] ?? s.section}</td>
                      <td className={`${td} w-32`}>
                        <InlineBar value={s.share} max={1} />
                      </td>
                      <td className={`${td} w-24 text-right tabular-nums`}>
                        {fmtPct(s.share)}{' '}
                        <span className="text-xs text-[var(--text-muted)]">
                          ({fmtNum(s.resumes)})
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-[var(--text-muted)]">No resumes generated in this period.</p>
          )}
        </Panel>
        <Panel
          title="Why resumes weren’t made"
          note="Refused (before anything was made) and failed attempts."
        >
          {b.problems.length ? (
            <table className="w-full">
              <tbody>
                {b.problems.map((r) => (
                  <tr key={r.code} className="border-t border-[var(--border)] first:border-0">
                    <td className={td}>{PROBLEM_LABEL[r.code] ?? r.code}</td>
                    <td className={`${td} text-right tabular-nums`}>{fmtNum(r.count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-[var(--text-muted)]">
              Every attempt in this period made a resume.
            </p>
          )}
        </Panel>
      </div>

      {/* ── The design choices (the builder, from 25 Nov 2026) ── */}
      {data.design && data.design.total > 0 && (
        <div>
          <h2 className="mb-3 text-base font-semibold text-[var(--text)]">Design choices</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Resumes with a design" value={fmtNum(data.design.total)} />
            <Stat
              label="With a photo"
              value={fmtPct(data.design.withPhoto / data.design.total)}
              sub={`${fmtNum(data.design.withPhoto)} resumes`}
            />
            <Stat
              label="US Letter pages"
              value={fmtPct(
                (data.design.pageSizes.find((r) => r.value === 'LETTER')?.count ?? 0) /
                  data.design.total,
              )}
              sub="the rest A4"
            />
            <Stat
              label="Used Premium options"
              value={fmtPct(
                (data.design.premiumFeatures.find((r) => r.value === 'template')?.count ?? 0) /
                  data.design.total,
              )}
              sub="share in a Premium template"
            />
          </div>
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Panel title="Fonts" note="The font pairing of each resume made.">
              <ChoiceList
                rows={data.design.fonts}
                total={data.design.total}
                label={(v) => FONT_LABEL[v] ?? v}
              />
            </Panel>
            <Panel title="Colours" note="The eight colours used most.">
              <ChoiceList rows={data.design.accents} total={data.design.total} swatch />
            </Panel>
            <Panel title="Spacing">
              <ChoiceList
                rows={data.design.densities}
                total={data.design.total}
                label={(v) => DENSITY_LABEL[v] ?? v}
              />
            </Panel>
            <Panel title="Length" note="How much of the profile each resume printed.">
              <ChoiceList
                rows={data.design.lengths ?? []}
                total={data.design.total}
                label={(v) => LENGTH_LABEL[v] ?? v}
              />
            </Panel>
            <Panel title="Premium options in resumes made" note="Each resume can use several.">
              <ChoiceList
                rows={data.design.premiumFeatures}
                total={data.design.total}
                label={(v) => PREMIUM_FEATURE_LABEL[v] ?? v}
              />
            </Panel>
          </div>
        </div>
      )}

      {/* ── The resume parser ── */}
      <div>
        <h2 className="mb-3 text-base font-semibold text-[var(--text)]">Resume parsing (AI)</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat
            label="Parses"
            value={fmtNum(p.total)}
            sub={`by ${fmtNum(p.candidates)} candidate${p.candidates === 1 ? '' : 's'}`}
          />
          <Stat
            label="Succeeded"
            value={fmtPct(p.successRate)}
            sub={`${fmtNum(p.succeeded)} succeeded · ${fmtNum(p.failed + p.stuck)} failed`}
          />
          <Stat
            label="Confidence"
            value={fmtPct(p.avgConfidence)}
            sub={`${p.avgWarnings !== null ? p.avgWarnings.toFixed(1) : '—'} warnings a parse`}
          />
          <Stat
            label="Wait for a result"
            value={fmtSeconds(p.avgDurationMs)}
            sub={`90% within ${fmtSeconds(p.p90DurationMs)} · parser ${fmtSeconds(p.avgProcessingMs)}`}
          />
          <Stat
            label="Read from a resume"
            value={`${p.avgSkills !== null ? p.avgSkills.toFixed(1) : '—'} skills`}
            sub={`${p.avgExperience !== null ? p.avgExperience.toFixed(1) : '—'} jobs · ${p.avgEducation !== null ? p.avgEducation.toFixed(1) : '—'} schools`}
          />
          <Stat label="Average file" value={fmtSize(p.avgFileSize)} />
          <Stat label="Running now" value={fmtNum(p.running)} />
          <Stat
            label="Never finished"
            value={fmtNum(p.stuck)}
            sub="queued over 15 minutes ago (they don’t use the month’s allowance)"
          />
        </div>
      </div>

      <Panel title="Parsing by day" note="Parses that succeeded and failed, each day (India time).">
        {parseDays.some((d) => d.succeeded || d.failed) ? (
          <BarChart
            data={parseDays}
            xKey="label"
            height={240}
            bars={[
              { key: 'succeeded', color: STATUS_GOOD, name: 'Succeeded' },
              { key: 'failed', color: STATUS_CRITICAL, name: 'Failed' },
            ]}
          />
        ) : (
          <p className="py-10 text-center text-sm text-[var(--text-muted)]">
            No parses in this period.
          </p>
        )}
        <DaysTable
          rows={p.byDay.map((d) => ({
            label: dayLabel(d.day),
            values: [
              ['Succeeded', d.succeeded],
              ['Failed', d.failed],
              ['Still queued', d.queued],
            ],
          }))}
        />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel
          title="Why parses failed"
          note="The most common reasons (recorded since 9 Nov 2026)."
        >
          {p.failureReasons.length ? (
            <table className="w-full">
              <tbody>
                {p.failureReasons.map((r) => (
                  <tr key={r.reason} className="border-t border-[var(--border)] first:border-0">
                    <td className={`${td} break-words`}>{r.reason}</td>
                    <td className={`${td} text-right tabular-nums`}>{fmtNum(r.n)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-[var(--text-muted)]">No parse failed in this period.</p>
          )}
        </Panel>
        <Panel title="File types parsed">
          {p.fileTypes.length ? (
            <table className="w-full">
              <tbody>
                {p.fileTypes.map((r) => (
                  <tr key={r.mimeType} className="border-t border-[var(--border)] first:border-0">
                    <td className={td}>
                      {r.mimeType === 'application/pdf'
                        ? 'PDF'
                        : r.mimeType.includes('wordprocessingml')
                          ? 'Word (.docx)'
                          : r.mimeType === 'application/msword'
                            ? 'Word (.doc)'
                            : r.mimeType}
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{fmtNum(r.count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-[var(--text-muted)]">No parses in this period.</p>
          )}
        </Panel>
      </div>
    </div>
  );
}
