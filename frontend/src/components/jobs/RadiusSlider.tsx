'use client';

import { useState, useCallback, useRef } from 'react';
import { LocateFixed, MapPin, Navigation, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import {
  NEAR_ME_MESSAGES,
  NearMeError,
  locateMe,
  nearText,
  rememberNearLabel,
  useNearLabel,
} from '@/lib/near-me';

interface RadiusSliderProps {
  latitude?: string;
  longitude?: string;
  radiusKm?: string;
  /**
   * The person's point (rounded to about 1 km) and the place it's in
   * ("Koramangala, Bengaluru"; none when no name was found): a label, not a
   * place filter. "Near me" filters by distance alone.
   */
  onLocationChange: (lat: string, lng: string, placeName?: string) => void;
  onRadiusChange: (radiusKm: string) => void;
  onClear: () => void;
}

/**
 * "Use my location" and the radius around it (lib/near-me.ts): a precise fix
 * first (GPS on a phone), then a coarse one; once set, where it measures from
 * ("Near Koramangala, Bengaluru"), how far, and Clear. When the browser
 * won't share the location it says why and how to allow it.
 */
export default function RadiusSlider({
  latitude,
  longitude,
  radiusKm,
  onLocationChange,
  onRadiusChange,
  onClear,
}: RadiusSliderProps) {
  const [isLocating, setIsLocating] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hasGeo = Boolean(latitude && longitude);
  const near = useNearLabel(latitude, longitude);

  const handleUseMyLocation = useCallback(async () => {
    setIsLocating(true);
    try {
      const place = await locateMe();
      rememberNearLabel(place);
      onLocationChange(place.latitude, place.longitude, place.label ?? undefined);
      if (place.approximate) {
        showToast.info('Your device gave an approximate location', {
          description: `Showing jobs near ${place.label ?? 'it'}. Turn on precise location (GPS) for a closer match.`,
          duration: 8000,
        });
      }
    } catch (error) {
      const reason = error instanceof NearMeError ? error.reason : 'unavailable';
      const message = NEAR_ME_MESSAGES[reason];
      showToast.error(message.title, { description: message.description, duration: 12_000 });
    } finally {
      setIsLocating(false);
    }
  }, [onLocationChange]);

  const handleRadiusInput = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => onRadiusChange(value), 300);
    },
    [onRadiusChange],
  );

  if (!hasGeo) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={handleUseMyLocation}
          isLoading={isLocating}
          className="text-xs"
          tooltip="Find jobs near where you are"
        >
          {!isLocating && <Navigation className="mr-1.5 h-3.5 w-3.5" />}
          {isLocating ? 'Finding you…' : 'Use my location'}
        </Button>
      </div>
    );
  }

  const label = nearText(near);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
      <Tooltip
        content={
          near?.approximate
            ? 'Approximate: your device gave a rough position (Wi-Fi or network)'
            : undefined
        }
        inline
        className="min-w-0"
      >
        <span className="flex min-w-0 items-center gap-1 text-xs font-medium text-[var(--text)]">
          <MapPin className="text-primary h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="truncate">{label}</span>
          {near?.approximate && (
            <span className="shrink-0 font-normal text-[var(--text-muted)]">(approx.)</span>
          )}
        </span>
      </Tooltip>
      <div className="flex items-center gap-2">
        <label
          htmlFor="radius-slider"
          className="text-xs whitespace-nowrap text-[var(--text-muted)]"
        >
          within
        </label>
        <input
          id="radius-slider"
          type="range"
          min={5}
          max={100}
          step={5}
          defaultValue={radiusKm || '25'}
          onChange={handleRadiusInput}
          aria-label={`Distance from ${label.replace(/^Near /, '')}`}
          className="accent-primary h-1.5 w-24 cursor-pointer"
        />
        <span className="min-w-[3.5rem] text-xs font-medium text-[var(--text)] tabular-nums">
          {radiusKm || '25'} km
        </span>
      </div>
      <div className="flex items-center gap-1">
        <Tooltip content="Find my location again">
          <button
            type="button"
            onClick={handleUseMyLocation}
            disabled={isLocating}
            className="flex cursor-pointer items-center rounded-full p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)] disabled:opacity-50"
            aria-label="Find my location again"
          >
            <LocateFixed className={`h-3.5 w-3.5 ${isLocating ? 'animate-pulse' : ''}`} />
          </button>
        </Tooltip>
        <Tooltip content="Search by place instead">
          <button
            type="button"
            onClick={onClear}
            className="flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[10px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)]"
            aria-label="Clear location"
          >
            <X className="h-3 w-3" />
            Clear
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
