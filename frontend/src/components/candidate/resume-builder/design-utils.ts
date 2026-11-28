import type {
  DateFormat,
  DetailLevel,
  PremiumFeature,
  ResumeBuilderData,
  ResumeDesignSettings,
  ResumeLinkKind,
  ResumeSectionId,
} from '@/types/resume-builder';

/**
 * The builder's view of a design (25 Nov 2026), mirroring the backend's
 * services/resume-design.ts where the panel needs the same answer before the
 * server gives it (which choices are Premium, what "switch to free" does).
 * The server always decides: its preview reports the Premium choices, and
 * it refuses a Premium PDF without the plan.
 */

export const LINK_NAMES: Record<ResumeLinkKind, string> = {
  linkedin: 'LinkedIn',
  github: 'GitHub',
  portfolio: 'Portfolio',
  stackoverflow: 'Stack Overflow',
  twitter: 'X (Twitter)',
  blog: 'Blog',
  dribbble: 'Dribbble',
  behance: 'Behance',
  medium: 'Medium',
  youtube: 'YouTube',
  video: 'Video resume',
};

/** What each detail level prints (backend resume-design.ts DETAIL_LEVELS) */
export const DETAIL_HINTS: Record<DetailLevel, string> = {
  full: 'Everything on your profile, as you wrote it.',
  focused:
    'Your 3 most recent roles in full; earlier roles, Class 10 and 12, and projects after the first 4 on a line each.',
  brief:
    'Your 2 most recent roles with their top 3 points; the rest on a line each. Class 10 and 12 left off once you have a degree.',
  onepage:
    'Always one page: tighter spacing first, then older roles on a line, then the sections recruiters read least. You’ll see what changed.',
};

/** "Classic, Slate and Modern" */
export function namesList(names: string[]): string {
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export const DATE_FORMAT_LABELS: Record<DateFormat, string> = {
  MMM_YYYY: 'Apr 2024',
  MMMM_YYYY: 'April 2024',
  MM_YYYY: '04/2024',
  YYYY: '2024',
};

/** Sections whose "show" is one of the optional parts (design.include) */
export const INCLUDED_SECTIONS: Partial<
  Record<ResumeSectionId, keyof ResumeDesignSettings['include']>
> = {
  availability: 'availability',
  personal: 'personal',
  declaration: 'declaration',
};

/** The Premium choices a design makes (the server's answer is the one that counts). */
export function premiumFeaturesOf(
  design: ResumeDesignSettings,
  catalogue: Pick<ResumeBuilderData, 'templates' | 'palette' | 'fonts' | 'premiumSkillStyles'>,
): PremiumFeature[] {
  const template = catalogue.templates.find((t) => t.id === design.templateId);
  const used: PremiumFeature[] = [];
  if (!template) return used;
  if (template.requiresPremium) used.push('template');
  if (design.accent && !catalogue.palette.some((c) => c.free && c.hex === design.accent)) {
    used.push('colour');
  }
  if (
    design.font &&
    design.font !== template.font &&
    !catalogue.fonts.some((f) => f.free && f.id === design.font)
  ) {
    used.push('font');
  }
  const ft = design.fineTune;
  if (ft.margin !== null || ft.lineHeight !== null || ft.sectionGap !== null) used.push('fineTune');
  if (template.layout === 'sidebar') {
    if (design.sidebar !== 'auto' && design.sidebar !== template.sidebar) used.push('sidebar');
    if (Object.keys(design.sections.placement).length) used.push('placement');
  }
  if (
    catalogue.premiumSkillStyles.includes(design.skillStyle) &&
    design.skillStyle !== template.skillStyle
  ) {
    used.push('skillStyle');
  }
  if (design.hiddenItems.length) used.push('hiddenItems');
  if (design.headline) used.push('headline');
  if (design.summary) used.push('summary');
  return used;
}

/**
 * The design with its Premium choices switched to free ones (the backend's
 * withoutPremiumFeatures): a free template, a free colour and font, the
 * preset spacing, the template's sidebar and skills, every entry shown and
 * the profile's own title line and summary.
 */
export function withoutPremium(
  design: ResumeDesignSettings,
  catalogue: Pick<ResumeBuilderData, 'templates' | 'palette' | 'fonts' | 'premiumSkillStyles'>,
): ResumeDesignSettings {
  const template = catalogue.templates.find((t) => t.id === design.templateId);
  const freeTemplate =
    template && !template.requiresPremium
      ? template
      : (catalogue.templates.find(
          (t) =>
            !t.requiresPremium && (t.layout === template?.layout || t.photo === template?.photo),
        ) ?? catalogue.templates.find((t) => !t.requiresPremium));
  const freeColour =
    design.accent && catalogue.palette.some((c) => c.free && c.hex === design.accent);
  const freeFont =
    design.font &&
    (catalogue.fonts.some((f) => f.free && f.id === design.font) ||
      design.font === freeTemplate?.font);
  return {
    ...design,
    templateId: freeTemplate?.id ?? design.templateId,
    accent: freeColour ? design.accent : null,
    font: freeFont ? design.font : null,
    fineTune: { margin: null, lineHeight: null, sectionGap: null },
    sidebar: 'auto',
    skillStyle: catalogue.premiumSkillStyles.includes(design.skillStyle)
      ? 'auto'
      : design.skillStyle,
    sections: { ...design.sections, placement: {} },
    hiddenItems: [],
    headline: null,
    summary: null,
  };
}

/** Two designs equal (the settings are plain JSON) */
export const sameDesign = (a: ResumeDesignSettings, b: ResumeDesignSettings) =>
  JSON.stringify(a) === JSON.stringify(b);

/** How many pages the preview's content runs to (approximate: the PDF keeps entries together) */
export function estimatePages(
  contentHeightPx: number,
  page: { heightMm: number; marginTopMm: number; marginBottomMm: number },
): number {
  const mm = 96 / 25.4;
  const pageH = page.heightMm * mm;
  const usable = (page.heightMm - page.marginTopMm - page.marginBottomMm) * mm;
  const content = contentHeightPx - (page.marginTopMm + page.marginBottomMm) * mm;
  if (contentHeightPx <= pageH + 2) return 1;
  return Math.max(1, Math.ceil((content - 2) / usable));
}
