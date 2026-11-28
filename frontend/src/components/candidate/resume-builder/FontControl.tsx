'use client';

import { Check, Crown, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { FontPairingId, ResumeBuilderFont } from '@/types/resume-builder';

/** The bundled families (frontend/public/resume-fonts), for the cards' samples */
const FAMILY_FILES: Record<string, string> = {
  Inter: 'inter',
  'Source Sans 3': 'source-sans-3',
  'Source Serif 4': 'source-serif-4',
  'IBM Plex Sans': 'ibm-plex-sans',
  Manrope: 'manrope',
  'Playfair Display': 'playfair-display',
  Poppins: 'poppins',
  'EB Garamond': 'eb-garamond',
};

/**
 * The resume typefaces, loaded into this page under their own names (only
 * the Latin files, weights 400 and 600) so each pairing's card shows itself.
 * The resume preview loads the same files inside its own frame.
 */
export function ResumeFontFaces() {
  const css = Object.entries(FAMILY_FILES)
    .flatMap(([family, file]) =>
      ['400', '600'].map(
        (weight) =>
          `@font-face{font-family:'Resume ${family}';font-weight:${weight};font-style:normal;font-display:swap;src:url('/resume-fonts/${file}-latin-${weight}-normal.woff2') format('woff2');}`,
      ),
    )
    .join('\n');
  return <style>{css}</style>;
}

const sample = (family: string, fallback: string) => `'Resume ${family}', ${fallback}`;

interface Props {
  fonts: ResumeBuilderFont[];
  value: FontPairingId | null;
  templateFont: FontPairingId;
  isPremium: boolean;
  onChange: (id: FontPairingId | null) => void;
}

/** The font pairing (25 Nov 2026): the template's own, three free, the rest with Premium. */
export default function FontControl({ fonts, value, templateFont, isPremium, onChange }: Props) {
  const effective = value ?? templateFont;
  const templatePairing = fonts.find((f) => f.id === templateFont);
  return (
    <div className="grid grid-cols-2 gap-2">
      <button
        type="button"
        onClick={() => onChange(null)}
        aria-pressed={value === null}
        className={cn(
          'col-span-full flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors',
          value === null
            ? 'border-primary bg-primary/5 text-[var(--text)]'
            : 'border-[var(--border)] text-[var(--text-secondary)] hover:border-[var(--text-muted)]',
        )}
      >
        <span className="inline-flex items-center gap-1.5">
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Template’s own{templatePairing ? `: ${templatePairing.label}` : ''}
        </span>
        {value === null && <Check className="text-primary h-4 w-4" aria-hidden="true" />}
      </button>
      {fonts.map((font) => {
        const selected = value !== null && effective === font.id;
        const locked = !font.free && !isPremium && font.id !== templateFont;
        return (
          <button
            key={font.id}
            type="button"
            onClick={() => onChange(font.id)}
            aria-pressed={selected}
            aria-label={`${font.label}: ${font.mood}${locked ? ' (Premium)' : ''}`}
            className={cn(
              'relative flex min-w-0 cursor-pointer flex-col items-start rounded-lg border px-3 py-2.5 text-left transition-colors',
              selected
                ? 'border-primary bg-primary/5'
                : 'border-[var(--border)] hover:border-[var(--text-muted)]',
            )}
          >
            <span
              className="text-[22px] leading-none text-[var(--text)]"
              style={{ fontFamily: sample(font.headingFamily, 'serif'), fontWeight: 600 }}
              aria-hidden="true"
            >
              Aa
            </span>
            <span className="mt-1.5 w-full truncate text-xs font-semibold text-[var(--text)]">
              {font.label}
            </span>
            <span
              className="w-full truncate text-[11px] text-[var(--text-muted)]"
              style={{ fontFamily: sample(font.bodyFamily, 'sans-serif') }}
            >
              {font.mood}
            </span>
            {selected && (
              <Check className="text-primary absolute top-2 right-2 h-4 w-4" aria-hidden="true" />
            )}
            {locked && !selected && (
              <Crown
                className="absolute top-2 right-2 h-3.5 w-3.5 text-amber-600 dark:text-amber-400"
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
