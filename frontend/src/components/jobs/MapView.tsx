'use client';

import { useMemo, useState, useEffect, useRef } from 'react';
import {
  Circle,
  CircleMarker,
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Tooltip as MapTooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import L from 'leaflet';
import Link from 'next/link';
import { Bookmark, BookmarkCheck } from 'lucide-react';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import { MapCredits } from '@/components/common/MapControls';
import { ROUTES } from '@/constants/routes';
import { formatSalaryRange } from '@/lib/utils';
import { formatSalaryAsLPA } from '@/utils/format';
import type { Job } from '@/types/job';
import JobShareButton from '@/components/jobs/JobShareButton';

/* ─── Types ─── */

interface MapViewProps {
  jobs: Job[];
  selectedJobId?: string;
  savedJobIds: Set<string>;
  onSaveJob: (jobId: string) => void;
  onSelectJob?: (jobId: string) => void;
  onSearchArea: (lat: number, lng: number, radiusKm: number) => void;
  /** "Near me": where the person searched from, drawn as a dot */
  userLat?: number;
  userLng?: number;
  /** And how far: drawn as a circle around the dot */
  radiusKm?: number;
}

/**
 * The jobs at one point. A job posted without an address sits at its city's
 * centre (the search's jobGeoFields), so one centre can hold many jobs: they
 * share a marker with their count, and its popup lists them.
 */
interface Spot {
  key: string;
  lat: number;
  lng: number;
  jobs: Job[];
  /** Every job here is placed at its city's centre */
  approximate: boolean;
}

const INDIA_CENTRE: [number, number] = [20.5937, 78.9629];

function spotsOf(jobs: Job[]): Spot[] {
  const byKey = new Map<string, Spot>();
  for (const job of jobs) {
    if (typeof job.latitude !== 'number' || typeof job.longitude !== 'number') continue;
    const key = `${job.latitude.toFixed(4)},${job.longitude.toFixed(4)}`;
    const spot = byKey.get(key) ?? {
      key,
      lat: job.latitude,
      lng: job.longitude,
      jobs: [],
      approximate: true,
    };
    spot.jobs.push(job);
    if (!job.locationApproximate) spot.approximate = false;
    byKey.set(key, spot);
  }
  return [...byKey.values()];
}

/* ─── Marker icons ─── */

function createMarkerIcon(urgency: string | null | undefined, isSelected: boolean) {
  const color = isSelected
    ? '#7C3AED' // purple for selected
    : urgency === 'URGENT'
      ? '#EF4444'
      : urgency === 'IMMEDIATE'
        ? '#F97316'
        : '#1E5CAF';
  const size = isSelected ? 28 : 22;
  return L.divIcon({
    className: '',
    html: `<div style="background:${color};width:${size}px;height:${size}px;border-radius:50%;border:3px solid white;box-shadow:0 2px 6px rgba(0,0,0,0.3);transition:all 0.15s"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2)],
  });
}

/** Several jobs at one point: a bigger marker with their count. */
function createGroupIcon(count: number, isSelected: boolean) {
  const color = isSelected ? '#7C3AED' : '#1E5CAF';
  const size = count > 99 ? 40 : count > 9 ? 34 : 30;
  const text = count > 999 ? '999+' : String(count);
  return L.divIcon({
    className: '',
    html: `<div style="background:${color};width:${size}px;height:${size}px;border-radius:50%;border:3px solid white;box-shadow:0 2px 6px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;color:#fff;font:600 12px/1 system-ui,-apple-system,sans-serif">${text}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -(size / 2)],
  });
}

/* ─── FitBounds helper ─── */

/**
 * Fits the map to the jobs (and the person's search circle) when they
 * change, never on a pan or a re-render.
 */
function FitBoundsHelper({
  spots,
  user,
  radiusKm,
}: {
  spots: Spot[];
  user: [number, number] | null;
  radiusKm?: number;
}) {
  const map = useMap();
  const fitted = useRef('');
  const signature = `${spots.map((s) => s.key).join('|')}#${user ? user.join(',') : ''}#${radiusKm ?? ''}`;

  useEffect(() => {
    if (signature === fitted.current) return;
    fitted.current = signature;
    let bounds: L.LatLngBounds | null = null;
    if (user && radiusKm) bounds = L.latLng(user).toBounds(radiusKm * 2000);
    for (const spot of spots) {
      if (bounds) bounds.extend([spot.lat, spot.lng]);
      else bounds = L.latLngBounds([[spot.lat, spot.lng]]);
    }
    if (user && bounds) bounds.extend(user);
    if (bounds && bounds.isValid() && !bounds.getNorthEast().equals(bounds.getSouthWest())) {
      map.fitBounds(bounds, { padding: [50, 50], maxZoom: 13 });
    } else if (bounds) {
      map.setView(bounds.getCenter(), 12);
    } else {
      // Default: India center
      map.setView(INDIA_CENTRE, 5);
    }
  }, [signature, spots, user, radiusKm, map]);

  return null;
}

/* ─── Search this area button ─── */

function SearchAreaButton({
  onSearchArea,
}: {
  onSearchArea: (lat: number, lng: number, radiusKm: number) => void;
}) {
  const [moved, setMoved] = useState(false);
  const map = useMapEvents({
    moveend: () => setMoved(true),
  });

  if (!moved) return null;

  return (
    <div className="absolute top-4 left-1/2 z-[1000] -translate-x-1/2">
      <Button
        size="sm"
        onClick={() => {
          const center = map.getCenter();
          const bounds = map.getBounds();
          const radiusKm = Math.round(center.distanceTo(bounds.getNorthEast()) / 1000);
          onSearchArea(center.lat, center.lng, Math.min(radiusKm, 200));
          setMoved(false);
        }}
        className="shadow-lg"
        tooltip="Search for jobs in the visible map area"
      >
        Search this area
      </Button>
    </div>
  );
}

/* ─── Selected job panner ─── */

function PanToSelected({ selectedJobId, jobs }: { selectedJobId?: string; jobs: Job[] }) {
  const map = useMap();

  useEffect(() => {
    if (!selectedJobId) return;
    const job = jobs.find((j) => j.id === selectedJobId);
    if (typeof job?.latitude === 'number' && typeof job?.longitude === 'number') {
      map.panTo([job.latitude, job.longitude], { animate: true });
    }
  }, [selectedJobId, jobs, map]);

  return null;
}

/* ─── One job in a popup ─── */

function JobRow({
  job,
  isSaved,
  onSaveJob,
}: {
  job: Job;
  isSaved: boolean;
  onSaveJob: (jobId: string) => void;
}) {
  const showLPA = (job.currency || 'INR').toUpperCase() === 'INR' && job.salaryType === 'ANNUAL';
  return (
    <div className="space-y-1.5">
      <Tooltip content="View job details">
        <Link
          href={ROUTES.CANDIDATE.JOB_DETAIL(job.id)}
          className="hover:text-primary block cursor-pointer text-sm leading-tight font-semibold text-[var(--text)] transition-colors"
        >
          {job.title}
        </Link>
      </Tooltip>
      <p className="text-xs text-[var(--text-muted)]">
        {job.isConfidential ? 'Confidential' : job.company?.companyName}
      </p>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[var(--text)]">
          {showLPA
            ? formatSalaryAsLPA(job.salaryMin, job.salaryMax)
            : formatSalaryRange(job.salaryMin, job.salaryMax, job.currency)}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <JobShareButton job={job} surface="MAP" iconClassName="h-4 w-4" className="p-0.5" />
          <Tooltip content={isSaved ? 'Remove from saved jobs' : 'Save this job'}>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onSaveJob(job.id);
              }}
              className={`cursor-pointer ${
                isSaved
                  ? 'text-primary'
                  : 'hover:text-primary text-[var(--text-muted)] transition-colors'
              }`}
              aria-label={isSaved ? 'Unsave job' : 'Save job'}
            >
              {isSaved ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
            </button>
          </Tooltip>
        </div>
      </div>
      {job.skillsRequired?.length > 0 && (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {job.skillsRequired.slice(0, 3).map((s) => (
            <span
              key={s}
              className="rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)]"
            >
              {s}
            </span>
          ))}
          {job.skillsRequired.length > 3 && (
            <span className="text-[10px] text-[var(--text-muted)]">
              +{job.skillsRequired.length - 3}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/* ─── Main component ─── */

export default function MapView({
  jobs,
  selectedJobId,
  savedJobIds,
  onSaveJob,
  onSelectJob,
  onSearchArea,
  userLat,
  userLng,
  radiusKm,
}: MapViewProps) {
  const geoJobs = useMemo(
    () => jobs.filter((j) => typeof j.latitude === 'number' && typeof j.longitude === 'number'),
    [jobs],
  );
  const spots = useMemo(() => spotsOf(geoJobs), [geoJobs]);
  const user = useMemo<[number, number] | null>(
    () =>
      typeof userLat === 'number' &&
      typeof userLng === 'number' &&
      Number.isFinite(userLat) &&
      Number.isFinite(userLng)
        ? [userLat, userLng]
        : null,
    [userLat, userLng],
  );

  return (
    <MapContainer
      center={INDIA_CENTRE}
      zoom={5}
      className="h-full w-full rounded-xl"
      scrollWheelZoom
      zoomControl={false}
      attributionControl={false}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        // OSM's one tile host (its a/b/c subdomains are being retired); the
        // site's CSP allows it in img-src (src/proxy.ts)
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {/* Leaflet's credit line, with the site's tooltip (Leaflet's link has a native title) */}
      <MapCredits />

      <FitBoundsHelper spots={spots} user={user} radiusKm={radiusKm} />
      <SearchAreaButton onSearchArea={onSearchArea} />
      <PanToSelected selectedJobId={selectedJobId} jobs={geoJobs} />

      {/* Where "near me" measures from, and how far */}
      {user && radiusKm ? (
        <Circle
          center={user}
          radius={radiusKm * 1000}
          pathOptions={{ color: '#1E5CAF', weight: 1, fillColor: '#1E5CAF', fillOpacity: 0.06 }}
        />
      ) : null}
      {user && (
        <CircleMarker
          center={user}
          radius={7}
          pathOptions={{ color: '#ffffff', weight: 3, fillColor: '#2563EB', fillOpacity: 1 }}
        >
          <MapTooltip direction="top" offset={[0, -6]}>
            Searching from here
          </MapTooltip>
        </CircleMarker>
      )}

      {spots.map((spot) => {
        const single = spot.jobs.length === 1 ? spot.jobs[0] : null;
        const isSelected = spot.jobs.some((j) => j.id === selectedJobId);
        return (
          <Marker
            key={spot.key}
            position={[spot.lat, spot.lng]}
            icon={
              single
                ? createMarkerIcon(single.urgencyLevel, isSelected)
                : createGroupIcon(spot.jobs.length, isSelected)
            }
            eventHandlers={{ click: () => single && onSelectJob?.(single.id) }}
          >
            <Popup maxWidth={280} minWidth={220} maxHeight={single ? undefined : 320}>
              {single ? (
                <div className="space-y-1.5">
                  <JobRow job={single} isSaved={savedJobIds.has(single.id)} onSaveJob={onSaveJob} />
                  {single.locationApproximate && (
                    <p className="text-[10px] text-[var(--text-muted)]">
                      Shown at its city’s centre: no exact address given.
                    </p>
                  )}
                </div>
              ) : (
                <div>
                  <p className="text-xs font-semibold text-[var(--text)]">
                    {spot.jobs.length} jobs here
                  </p>
                  {spot.approximate && (
                    <p className="text-[10px] text-[var(--text-muted)]">
                      At the city’s centre: these jobs give no exact address.
                    </p>
                  )}
                  <ul className="mt-2 divide-y divide-[var(--border)]">
                    {spot.jobs.map((job) => (
                      <li key={job.id} className="py-2 first:pt-0 last:pb-0">
                        <JobRow job={job} isSaved={savedJobIds.has(job.id)} onSaveJob={onSaveJob} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Popup>
          </Marker>
        );
      })}
    </MapContainer>
  );
}
