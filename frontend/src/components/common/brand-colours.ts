/**
 * Official brand colours from Simple Icons. Keep the list short and
 * include only the brands we actually surface in brand-colour mode
 * (footer, share menus, social proof). Extend on demand.
 *
 * A plain module (no 'use client'), so server components can read it too;
 * BrandIcon uses it for `brandColor`.
 */
export const BRAND_COLOURS: Partial<Record<string, string>> = {
  whatsapp: '#25D366',
  x: '#000000',
  twitter: '#000000', // alias resolves to X
  facebook: '#1877F2',
  instagram: '#E4405F',
  youtube: '#FF0000',
  linkedin: '#0A66C2',
  github: '#181717',
  medium: '#000000',
  dribbble: '#EA4C89',
  behance: '#1769FF',
  stackoverflow: '#F58025',
  google: '#4285F4',
  telegram: '#26A5E4',
  slack: '#4A154B',
  discord: '#5865F2',
  reddit: '#FF4500',
  pinterest: '#E60023',
  tiktok: '#000000',
  threads: '#000000',
};

/** A brand's official colour; undefined for a brand not listed */
export function brandColour(name: string): string | undefined {
  return BRAND_COLOURS[name];
}
