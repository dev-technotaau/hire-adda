'use client';

import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Check, Crown, Pipette, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import Tooltip from '@/components/ui/Tooltip';
import type { ResumeBuilderColour } from '@/types/resume-builder';
import { PremiumBadge } from './controls';

const HEX = /^#?([0-9a-f]{6})$/i;

function hexToRgb(hex: string): [number, number, number] {
  const m = HEX.exec(hex);
  const v = m ? m[1] : '1e5caf';
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)) as [number, number, number];
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b]
    .map((x) =>
      Math.round(Math.min(255, Math.max(0, x)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255];
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === rr) h = ((gg - bb) / d) % 6;
    else if (max === gg) h = (bb - rr) / d + 2;
    else h = (rr - gg) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max ? d / max : 0, max];
}

function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  const [r, g, b] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];
  return rgbToHex((r + m) * 255, (g + m) * 255, (b + m) * 255);
}

/** WCAG contrast of a colour against white */
function contrastOnWhite(hex: string): number {
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = hexToRgb(hex).map(ch);
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (l + 0.05);
}

interface Props {
  palette: ResumeBuilderColour[];
  /** The design's colour (null: the template's own) */
  value: string | null;
  templateColour: string;
  isPremium: boolean;
  onChange: (hex: string | null) => void;
}

/**
 * The resume's one colour (25 Nov 2026): the template's own, a colour from
 * the palette (the first eight free, the rest Premium), or any colour with
 * Premium. Every template derives its tints and a text-safe shade from it.
 */
export default function ColorControl({
  palette,
  value,
  templateColour,
  isPremium,
  onChange,
}: Props) {
  const current = value ?? templateColour;
  const custom = value !== null && !palette.some((c) => c.hex === value);
  const [open, setOpen] = useState(custom);
  const [hsv, setHsv] = useState<[number, number, number]>(() => rgbToHsv(...hexToRgb(current)));
  const [hexText, setHexText] = useState(current);
  // The colour changed elsewhere (a swatch, undo): the picker follows it
  const [seen, setSeen] = useState(current);
  if (current !== seen) {
    setSeen(current);
    setHsv(rgbToHsv(...hexToRgb(current)));
    setHexText(current);
  }
  const draftHex = hsvToHex(hsv[0], hsv[1], hsv[2]);
  const lowContrast = contrastOnWhite(current) < 4.5;

  const pickArea = (e: ReactPointerEvent<HTMLDivElement>, commit: boolean) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const s = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const v = Math.min(1, Math.max(0, 1 - (e.clientY - rect.top) / rect.height));
    const next: [number, number, number] = [hsv[0], s, v];
    setHsv(next);
    const hex = hsvToHex(...next);
    setHexText(hex);
    if (commit) onChange(hex);
  };

  const applyHexText = () => {
    const m = HEX.exec(hexText.trim());
    if (!m) {
      setHexText(current);
      return;
    }
    const hex = `#${m[1].toLowerCase()}`;
    setHsv(rgbToHsv(...hexToRgb(hex)));
    setHexText(hex);
    onChange(hex);
  };

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Tooltip content="The template’s own colour">
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-pressed={value === null}
            aria-label="Template colour"
            className={cn(
              'relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-full ring-offset-2 ring-offset-[var(--bg)] transition',
              value === null
                ? 'ring-primary ring-2'
                : 'ring-1 ring-[var(--border)] hover:ring-[var(--text-muted)]',
            )}
            style={{ background: `conic-gradient(${templateColour} 0 50%, #fff 0 100%)` }}
          >
            {value === null ? (
              <Check className="h-4 w-4 text-white mix-blend-difference" aria-hidden="true" />
            ) : (
              <RotateCcw className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
            )}
          </button>
        </Tooltip>
        {palette.map((c) => {
          const selected = value === c.hex;
          const locked = !c.free && !isPremium;
          return (
            <Tooltip key={c.id} content={locked ? `${c.name} (Premium)` : c.name}>
              <button
                type="button"
                onClick={() => onChange(c.hex)}
                aria-pressed={selected}
                aria-label={`${c.name}${locked ? ', Premium' : ''}`}
                className={cn(
                  'relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-full ring-offset-2 ring-offset-[var(--bg)] transition',
                  selected
                    ? 'ring-2 ring-[var(--text)]'
                    : 'hover:ring-2 hover:ring-[var(--border-hover)]',
                )}
                style={{ backgroundColor: c.hex }}
              >
                {selected && <Check className="h-4 w-4 text-white" aria-hidden="true" />}
                {locked && !selected && (
                  <span className="absolute -right-1 -bottom-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-amber-950 ring-2 ring-[var(--bg)]">
                    <Crown className="h-2.5 w-2.5" aria-hidden="true" />
                  </span>
                )}
              </button>
            </Tooltip>
          );
        })}
        <Tooltip
          content={isPremium ? 'Any colour of your own' : 'Any colour of your own (Premium)'}
        >
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label="Custom colour"
            className={cn(
              'relative flex h-8 w-8 cursor-pointer items-center justify-center rounded-full ring-offset-2 ring-offset-[var(--bg)] transition',
              custom
                ? 'ring-2 ring-[var(--text)]'
                : 'ring-1 ring-[var(--border)] hover:ring-[var(--text-muted)]',
            )}
            style={{
              background: custom
                ? current
                : 'conic-gradient(#ef4444, #f59e0b, #22c55e, #06b6d4, #6366f1, #d946ef, #ef4444)',
            }}
          >
            <Pipette className="h-3.5 w-3.5 text-white drop-shadow" aria-hidden="true" />
          </button>
        </Tooltip>
      </div>

      {open && (
        <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text)]">Your own colour</span>
            {!isPremium && <PremiumBadge />}
          </div>
          <div
            role="slider"
            aria-label="Saturation and brightness"
            aria-valuetext={draftHex}
            aria-valuenow={Math.round(hsv[1] * 100)}
            tabIndex={0}
            className="relative h-28 w-full cursor-crosshair touch-none rounded-md"
            style={{
              backgroundColor: `hsl(${hsv[0]}, 100%, 50%)`,
              backgroundImage:
                'linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)',
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              pickArea(e, false);
            }}
            onPointerMove={(e) => {
              if (e.buttons === 1) pickArea(e, false);
            }}
            onPointerUp={(e) => pickArea(e, true)}
            onKeyDown={(e) => {
              const step = 0.04;
              const [h, s, v] = hsv;
              const next: [number, number, number] | null =
                e.key === 'ArrowLeft'
                  ? [h, Math.max(0, s - step), v]
                  : e.key === 'ArrowRight'
                    ? [h, Math.min(1, s + step), v]
                    : e.key === 'ArrowUp'
                      ? [h, s, Math.min(1, v + step)]
                      : e.key === 'ArrowDown'
                        ? [h, s, Math.max(0, v - step)]
                        : null;
              if (!next) return;
              e.preventDefault();
              setHsv(next);
              const hex = hsvToHex(...next);
              setHexText(hex);
              onChange(hex);
            }}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow"
              style={{
                left: `${hsv[1] * 100}%`,
                top: `${(1 - hsv[2]) * 100}%`,
                backgroundColor: draftHex,
              }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={359}
            value={Math.round(hsv[0])}
            aria-label="Hue"
            onChange={(e) => {
              const next: [number, number, number] = [Number(e.target.value), hsv[1], hsv[2]];
              setHsv(next);
              setHexText(hsvToHex(...next));
            }}
            onPointerUp={() => onChange(draftHex)}
            onKeyUp={() => onChange(draftHex)}
            className="mt-2 h-6 w-full cursor-pointer appearance-none rounded-full bg-clip-content py-[7px]"
            style={{
              background:
                'linear-gradient(to right, #f00, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00)',
            }}
          />
          <div className="mt-3 flex items-center gap-2">
            <span
              className="h-8 w-8 flex-none rounded-md ring-1 ring-[var(--border)]"
              style={{ backgroundColor: draftHex }}
              aria-hidden="true"
            />
            <input
              value={hexText}
              onChange={(e) => setHexText(e.target.value)}
              onBlur={applyHexText}
              onKeyDown={(e) => {
                if (e.key === 'Enter') applyHexText();
              }}
              aria-label="Hex colour"
              maxLength={7}
              spellCheck={false}
              className="h-8 w-28 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-sm text-[var(--text)] uppercase"
            />
          </div>
        </div>
      )}
      {lowContrast && (
        <p className="mt-2 text-xs text-[var(--text-muted)]">
          A light colour: headings and links use a deeper shade of it so they stay easy to read.
        </p>
      )}
    </div>
  );
}
