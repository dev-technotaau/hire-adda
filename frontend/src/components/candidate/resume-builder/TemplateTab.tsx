'use client';

import { useState } from 'react';
import { Check, Crown, Eye, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import ResumeSheet from '@/components/candidate/ResumeSheet';
import Tooltip from '@/components/ui/Tooltip';
import TemplateSampleModal from './TemplateSampleModal';
import type { ResumeBuilderTemplate, ResumeSheetSource } from '@/types/resume-builder';
import { Segmented } from './controls';

type Filter = 'all' | 'free' | 'premium' | 'single' | 'sidebar' | 'photo';

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'free', label: 'Free' },
  { value: 'premium', label: 'Premium' },
  { value: 'single', label: 'One column' },
  { value: 'sidebar', label: 'Two columns' },
  { value: 'photo', label: 'With photo' },
];

interface Props {
  templates: ResumeBuilderTemplate[];
  selected: string;
  isPremium: boolean;
  /** Your resume or the sample */
  mode: 'mine' | 'sample';
  onModeChange: (mode: 'mine' | 'sample') => void;
  /**
   * Each template (your resume or the sample), when loaded: HTML, or for a
   * candidate without Premium a picture of each Premium one
   */
  previews: Record<string, ResumeSheetSource> | undefined;
  loading: boolean;
  onSelect: (templateId: string) => void;
  /** A fresher's resume (the checkup's career stage): templates made for freshers say so */
  fresher?: boolean;
}

/** A template whose uses include freshers or campus placements */
const suitsFreshers = (t: ResumeBuilderTemplate) =>
  t.bestFor.some((b) => /fresher|campus|intern/i.test(b));

/**
 * The templates (25 Nov 2026), shown with the candidate's own resume and
 * this design's choices (or the sample resume). A Premium template can be
 * chosen to try it: the preview marks it, and the PDF needs Premium.
 */
export default function TemplateTab({
  templates,
  selected,
  isPremium,
  mode,
  onModeChange,
  previews,
  loading,
  onSelect,
  fresher = false,
}: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  // A fresher's suggestion (27 Nov 2026): the templates that lead with education
  const suited = fresher ? templates.filter(suitsFreshers) : [];
  const [sample, setSample] = useState<ResumeBuilderTemplate | null>(null);
  const shown = templates.filter((t) =>
    filter === 'free'
      ? !t.requiresPremium
      : filter === 'premium'
        ? t.requiresPremium
        : filter === 'single'
          ? t.layout === 'single'
          : filter === 'sidebar'
            ? t.layout === 'sidebar'
            : filter === 'photo'
              ? t.photo
              : true,
  );

  return (
    <div className="px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-[var(--text)]">
          {templates.length} templates
          <span className="ml-1.5 font-normal text-[var(--text-muted)]">
            {templates.filter((t) => !t.requiresPremium).length} free
          </span>
        </p>
        <Segmented
          className="w-auto"
          ariaLabel="What the thumbnails show"
          value={mode}
          onChange={onModeChange}
          options={[
            { value: 'mine', label: 'My resume' },
            { value: 'sample', label: 'Sample' },
          ]}
        />
      </div>
      {suited.length > 0 && (
        <p className="mt-2 text-xs text-[var(--text-secondary)]">
          For a fresher: {suited.map((t) => t.name).join(' and ')}{' '}
          {suited.length === 1 ? 'puts' : 'put'} your education and projects first.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filter templates">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            onClick={() => setFilter(f.value)}
            aria-pressed={filter === f.value}
            className={cn(
              'cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors',
              filter === f.value
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]',
            )}
          >
            {f.label}
          </button>
        ))}
      </div>

      {mode === 'mine' && !isPremium && (
        <p className="mt-3 text-xs leading-snug text-[var(--text-muted)]">
          Premium templates show the sample resume here. Pick one to see your own resume in it.
        </p>
      )}
      <div className="mt-4 grid grid-cols-2 gap-3">
        {shown.map((t) => {
          const isSelected = t.id === selected;
          const locked = t.requiresPremium && !isPremium;
          const source = previews?.[t.id];
          const ready = Boolean(source?.html || source?.image);
          return (
            <div
              key={t.id}
              className={cn(
                'group relative flex min-w-0 flex-col overflow-hidden rounded-lg border-2 bg-[var(--bg)] text-left transition-all',
                isSelected
                  ? 'border-primary ring-primary/20 shadow-md ring-2'
                  : 'border-[var(--border)] hover:-translate-y-0.5 hover:border-[var(--text-muted)] hover:shadow-md',
              )}
            >
              <button
                type="button"
                onClick={() => onSelect(t.id)}
                aria-pressed={isSelected}
                aria-label={`Use ${t.name}${locked ? ' (Premium template: try it on your resume)' : ''}`}
                className="relative block w-full cursor-pointer bg-white text-left"
              >
                {ready ? (
                  <ResumeSheet
                    html={source?.html}
                    image={source?.image}
                    title={`${t.name} template`}
                    cropHeight={1000}
                  />
                ) : (
                  <div className="flex aspect-[794/1000] items-center justify-center">
                    {loading ? (
                      <Loader2 className="h-5 w-5 animate-spin text-gray-400" aria-hidden="true" />
                    ) : (
                      <span
                        className="h-1.5 w-1/2 rounded"
                        style={{ backgroundColor: t.accentColor }}
                      />
                    )}
                  </div>
                )}
                {mode === 'mine' && source?.sample && (
                  <span className="absolute bottom-1.5 left-1.5 rounded bg-gray-900/70 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-white uppercase">
                    Sample
                  </span>
                )}
                {isSelected && (
                  <span className="bg-primary absolute top-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full text-white shadow">
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                )}
                <span className="absolute top-1.5 left-1.5 flex gap-1">
                  {t.requiresPremium ? (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-amber-950 uppercase shadow-sm">
                      <Crown className="h-2.5 w-2.5" aria-hidden="true" /> Premium
                    </span>
                  ) : (
                    <span className="rounded-full bg-emerald-700 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-white uppercase shadow-sm">
                      Free
                    </span>
                  )}
                  {t.isNew && (
                    <span className="rounded-full bg-sky-700 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-white uppercase shadow-sm">
                      New
                    </span>
                  )}
                  {/* For a fresher: the templates made for their stage (27 Nov 2026) */}
                  {fresher && suitsFreshers(t) && (
                    <span className="rounded-full bg-violet-700 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-white uppercase shadow-sm">
                      Suits freshers
                    </span>
                  )}
                </span>
              </button>
              <div className="flex items-start gap-1 border-t border-[var(--border)] p-2">
                <button
                  type="button"
                  onClick={() => onSelect(t.id)}
                  className="min-w-0 flex-1 cursor-pointer text-left"
                  tabIndex={-1}
                  aria-hidden="true"
                >
                  <p className="truncate text-sm font-semibold text-[var(--text)]">{t.name}</p>
                  <p className="truncate text-[11px] text-[var(--text-muted)]">
                    {t.bestFor.join(' · ')}
                  </p>
                  <p className="mt-0.5 truncate text-[10px] font-medium text-[var(--text-secondary)]">
                    {t.tags.join(' · ')}
                  </p>
                </button>
                <Tooltip content="See the sample resume in full">
                  <button
                    type="button"
                    onClick={() => setSample(t)}
                    className="flex h-7 w-7 flex-none cursor-pointer items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
                    aria-label={`See the ${t.name} sample resume in full`}
                  >
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  </button>
                </Tooltip>
              </div>
            </div>
          );
        })}
      </div>
      <p className="mt-4 text-xs leading-relaxed text-[var(--text-muted)]">
        Every template reads cleanly in applicant tracking systems: real text in the PDF, in reading
        order. The one-column templates are the safest choice for large companies’ portals.
      </p>
      {sample && (
        <TemplateSampleModal
          template={sample}
          selected={sample.id === selected}
          isPremium={isPremium}
          onClose={() => setSample(null)}
          onUse={() => {
            onSelect(sample.id);
            setSample(null);
          }}
        />
      )}
    </div>
  );
}
