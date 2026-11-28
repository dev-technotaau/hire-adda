'use client';

import { useState } from 'react';
import {
  CircleCheck,
  ChevronDown,
  Loader2,
  PanelLeft,
  PanelRight,
  RotateCcw,
  Shrink,
  TriangleAlert,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import Button from '@/components/ui/Button';
import type {
  ResumeBuilderData,
  ResumeBuilderTemplate,
  ResumeDesignSettings,
  SkillStyle,
} from '@/types/resume-builder';
import { DATE_FORMAT_LABELS, DETAIL_HINTS } from './design-utils';
import { PanelSection, PremiumBadge, RangeRow, Segmented, ToggleRow } from './controls';
import ColorControl from './ColorControl';
import FontControl from './FontControl';

interface Props {
  data: ResumeBuilderData;
  draft: ResumeDesignSettings;
  template: ResumeBuilderTemplate;
  isPremium: boolean;
  update: (fn: (d: ResumeDesignSettings) => ResumeDesignSettings, key?: string) => void;
  pages: number;
  /** One page: a search running, whether even the last step runs over, what it changed */
  fit: { fitting: boolean; overflow: boolean; notes: string[]; current: boolean };
  /** Switches the length to One page */
  onFitOnePage: () => void;
}

const SKILL_STYLE_LABELS: Record<Exclude<SkillStyle, 'auto'>, string> = {
  tags: 'Tags',
  text: 'List',
  bars: 'Bars',
  dots: 'Dots',
};

/** Colour, fonts, size, spacing, page and the way dates and skills read */
export default function DesignTab({
  data,
  draft,
  template,
  isPremium,
  update,
  pages,
  fit,
  onFitOnePage,
}: Props) {
  const ft = draft.fineTune;
  const tuned = ft.margin !== null || ft.lineHeight !== null || ft.sectionGap !== null;
  const [tuneOpen, setTuneOpen] = useState(tuned);
  const ranges = data.fineTune;
  const preset = {
    compact: { margin: 13, lineHeight: 1.34, sectionGap: 1 },
    balanced: { margin: 17, lineHeight: 1.44, sectionGap: 1 },
    airy: { margin: 21, lineHeight: 1.54, sectionGap: 1 },
  }[draft.density];
  const lockPremium = !isPremium;
  const skillPremium = (s: SkillStyle) =>
    lockPremium && data.premiumSkillStyles.includes(s) && s !== template.skillStyle;

  return (
    <div>
      <PanelSection
        title="Colour"
        description="One colour; every template works out its shades from it."
      >
        <ColorControl
          palette={data.palette}
          value={draft.accent}
          templateColour={template.accentColor}
          isPremium={isPremium}
          onChange={(accent) => update((d) => ({ ...d, accent }))}
        />
      </PanelSection>

      <PanelSection title="Fonts" description="A heading and text pairing. Three are free.">
        <FontControl
          fonts={data.fonts}
          value={draft.font}
          templateFont={template.font}
          isPremium={isPremium}
          onChange={(font) => update((d) => ({ ...d, font }))}
        />
      </PanelSection>

      <PanelSection title="Text size">
        <Segmented
          ariaLabel="Text size"
          value={draft.fontSize}
          onChange={(fontSize) => update((d) => ({ ...d, fontSize }))}
          options={[
            { value: 'sm', label: 'Small' },
            { value: 'md', label: 'Medium' },
            { value: 'lg', label: 'Large' },
          ]}
        />
      </PanelSection>

      <PanelSection
        title="Spacing"
        description="How much room the content has. Compact fits more on a page."
        action={
          pages > 1 && draft.detail !== 'onepage' ? (
            <Button
              size="sm"
              variant="outline"
              onClick={onFitOnePage}
              leftIcon={<Shrink className="h-3.5 w-3.5" />}
              tooltip="Keeps it to one page: tighter spacing first, then less detail. You’ll see what changed."
            >
              Fit to 1 page
            </Button>
          ) : undefined
        }
      >
        <Segmented
          ariaLabel="Spacing"
          value={draft.density}
          onChange={(density) => update((d) => ({ ...d, density }))}
          options={[
            { value: 'compact', label: 'Compact' },
            { value: 'balanced', label: 'Balanced' },
            { value: 'airy', label: 'Roomy' },
          ]}
        />
        <button
          type="button"
          onClick={() => setTuneOpen((o) => !o)}
          aria-expanded={tuneOpen}
          className="mt-2 flex min-h-8 w-full cursor-pointer items-center justify-between gap-2 py-1 text-left text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text)]"
        >
          <span className="inline-flex items-center gap-1.5">
            Fine-tune margins and lines {lockPremium && <PremiumBadge />}
          </span>
          <ChevronDown
            className={cn('h-4 w-4 transition-transform', tuneOpen && 'rotate-180')}
            aria-hidden="true"
          />
        </button>
        {tuneOpen && (
          <div className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2">
            <RangeRow
              id="rb-margin"
              label="Page margins"
              value={ft.margin ?? preset.margin}
              min={ranges.margin.min}
              max={ranges.margin.max}
              step={ranges.margin.step}
              format={(v) => `${v} mm`}
              onChange={(margin) =>
                update((d) => ({ ...d, fineTune: { ...d.fineTune, margin } }), 'margin')
              }
            />
            <RangeRow
              id="rb-line"
              label="Line height"
              value={ft.lineHeight ?? preset.lineHeight}
              min={ranges.lineHeight.min}
              max={ranges.lineHeight.max}
              step={ranges.lineHeight.step}
              format={(v) => v.toFixed(2)}
              onChange={(lineHeight) =>
                update((d) => ({ ...d, fineTune: { ...d.fineTune, lineHeight } }), 'lineHeight')
              }
            />
            <RangeRow
              id="rb-gap"
              label="Space between sections"
              value={ft.sectionGap ?? preset.sectionGap}
              min={ranges.sectionGap.min}
              max={ranges.sectionGap.max}
              step={ranges.sectionGap.step}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(sectionGap) =>
                update((d) => ({ ...d, fineTune: { ...d.fineTune, sectionGap } }), 'sectionGap')
              }
            />
            {tuned && (
              <button
                type="button"
                onClick={() =>
                  update((d) => ({
                    ...d,
                    fineTune: { margin: null, lineHeight: null, sectionGap: null },
                  }))
                }
                className="text-primary mt-1 inline-flex cursor-pointer items-center gap-1 text-xs font-semibold hover:underline"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" /> Back to the preset
              </button>
            )}
          </div>
        )}
      </PanelSection>

      <PanelSection
        title="Length"
        description="How much of a long profile this resume prints. Your profile keeps everything, and so does every other version."
      >
        <Segmented
          ariaLabel="Detail"
          value={draft.detail}
          onChange={(detail) => update((d) => ({ ...d, detail }))}
          options={[
            { value: 'full', label: 'Full', hint: DETAIL_HINTS.full },
            { value: 'focused', label: 'Focused', hint: DETAIL_HINTS.focused },
            { value: 'brief', label: 'Brief', hint: DETAIL_HINTS.brief },
            { value: 'onepage', label: 'One page', hint: DETAIL_HINTS.onepage },
          ]}
        />
        <p className="mt-2 text-xs leading-snug text-[var(--text-muted)]">
          {DETAIL_HINTS[draft.detail]}
        </p>
        {draft.detail === 'onepage' && (
          <div
            className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-xs leading-snug"
            aria-live="polite"
          >
            {fit.fitting ? (
              <p className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                <Loader2 className="h-3.5 w-3.5 flex-none animate-spin" aria-hidden="true" />
                Fitting your resume to one page…
              </p>
            ) : fit.overflow ? (
              <p className="flex items-start gap-1.5 text-amber-800 dark:text-amber-200">
                <TriangleAlert className="mt-px h-3.5 w-3.5 flex-none" aria-hidden="true" />
                <span>
                  Even shortened as far as it goes, your profile runs past one page. Hide a few
                  sections or entries on the Sections tab, or choose Brief for two pages.
                </span>
              </p>
            ) : (
              <>
                <p className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                  <CircleCheck
                    className="h-3.5 w-3.5 flex-none text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                  {fit.current && fit.notes.length === 0
                    ? 'Fits on one page as it is.'
                    : 'Fits on one page.'}
                </p>
                {fit.current && fit.notes.length > 0 && (
                  <>
                    <p className="mt-1.5 text-[var(--text-muted)]">To fit, this resume has:</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[var(--text-secondary)]">
                      {fit.notes.map((note) => (
                        <li key={note}>{note}</li>
                      ))}
                    </ul>
                  </>
                )}
              </>
            )}
          </div>
        )}
        {pages > 2 && (draft.detail === 'full' || draft.detail === 'focused') && (
          <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-snug text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            Your resume runs to about {pages} pages. Most recruiters read two at most:{' '}
            {draft.detail === 'full'
              ? 'Focused keeps your recent roles in full and shortens the rest, and One page fits it on a single page.'
              : 'Brief keeps it to the essentials, and One page fits it on a single page.'}
          </p>
        )}
        {draft.detail !== 'onepage' && (
          <ToggleRow
            id="rb-page-numbers"
            label="Page numbers"
            description="When it runs over a page, the PDF shows your name and “Page 2 of 3” at the foot of each page."
            checked={draft.pageNumbers}
            onChange={(pageNumbers) => update((d) => ({ ...d, pageNumbers }))}
          />
        )}
      </PanelSection>

      <PanelSection
        title="Page size"
        description="A4 in India and most countries; US Letter for the US and Canada."
      >
        <Segmented
          ariaLabel="Page size"
          value={draft.pageSize}
          onChange={(pageSize) => update((d) => ({ ...d, pageSize }))}
          options={[
            { value: 'A4', label: 'A4' },
            { value: 'LETTER', label: 'US Letter' },
          ]}
        />
      </PanelSection>

      <PanelSection title="Dates">
        <Segmented
          ariaLabel="Date style"
          value={draft.dateFormat}
          onChange={(dateFormat) => update((d) => ({ ...d, dateFormat }))}
          options={data.dateFormats.map((f) => ({ value: f, label: DATE_FORMAT_LABELS[f] }))}
        />
      </PanelSection>

      <PanelSection
        title="Skills"
        description="Bars and dots show the level you gave each skill, with the level in words too."
      >
        <Segmented<SkillStyle>
          ariaLabel="How skills show"
          value={draft.skillStyle}
          onChange={(skillStyle) => update((d) => ({ ...d, skillStyle }))}
          options={[
            {
              value: 'auto',
              label: 'Template',
              hint: `The template’s own: ${SKILL_STYLE_LABELS[template.skillStyle]}`,
            },
            ...(['tags', 'text', 'bars', 'dots'] as const).map((s) => ({
              value: s,
              label: SKILL_STYLE_LABELS[s],
              premium: skillPremium(s),
            })),
          ]}
        />
      </PanelSection>

      {template.layout === 'sidebar' && (
        <PanelSection title="Sidebar" premium={lockPremium}>
          <Segmented
            ariaLabel="Sidebar side"
            value={draft.sidebar === 'auto' ? (template.sidebar ?? 'left') : draft.sidebar}
            onChange={(side) =>
              update((d) => ({ ...d, sidebar: side === template.sidebar ? 'auto' : side }))
            }
            options={[
              { value: 'left', label: 'Left', icon: <PanelLeft className="h-3.5 w-3.5" /> },
              { value: 'right', label: 'Right', icon: <PanelRight className="h-3.5 w-3.5" /> },
            ]}
          />
        </PanelSection>
      )}
    </div>
  );
}
