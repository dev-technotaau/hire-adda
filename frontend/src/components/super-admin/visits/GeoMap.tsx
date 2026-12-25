'use client';

/**
 * The visitor analytics' map (Leaflet with OpenStreetMap's tiles, as the job
 * map uses): a bubble per place, as big as its visits. Cities when
 * Cloudflare's location headers give a position, else each country at its
 * rough centre. Loaded only in the browser (next/dynamic, ssr off).
 */

import { useEffect, useMemo } from 'react';
import {
  CircleMarker,
  MapContainer,
  TileLayer,
  Tooltip as MapTooltip,
  useMap,
} from 'react-leaflet';
import L from 'leaflet';
import { MapCredits, MapZoomButtons } from '@/components/common/MapControls';
import { COUNTRY_CENTRES } from './country-centres';
import { VIZ, countryName, fmtCount } from './viz';

export interface MapPlace {
  key: string;
  lat: number;
  lon: number;
  sessions: number;
  label: string;
}

function FitTo({ places }: { places: MapPlace[] }) {
  const map = useMap();
  useEffect(() => {
    if (!places.length) return;
    const bounds = L.latLngBounds(places.map((p) => [p.lat, p.lon] as [number, number]));
    map.fitBounds(bounds.pad(0.2), { maxZoom: 6 });
  }, [map, places]);
  return null;
}

export default function GeoMap({
  points,
  countries,
}: {
  points: Array<{
    lat: number;
    lon: number;
    sessions: number;
    city: string | null;
    country: string | null;
  }>;
  countries: Array<{ key: string; sessions: number }>;
}) {
  const places = useMemo<MapPlace[]>(
    () =>
      points.length
        ? points.map((p) => ({
            key: `${p.lat},${p.lon}`,
            lat: p.lat,
            lon: p.lon,
            sessions: p.sessions,
            label: [p.city, countryName(p.country)].filter(Boolean).join(', '),
          }))
        : countries
            .filter((c) => COUNTRY_CENTRES[c.key])
            .map((c) => ({
              key: c.key,
              lat: COUNTRY_CENTRES[c.key][0],
              lon: COUNTRY_CENTRES[c.key][1],
              sessions: c.sessions,
              label: countryName(c.key),
            })),
    [points, countries],
  );
  const max = Math.max(...places.map((p) => p.sessions), 1);

  return (
    <MapContainer
      center={[22, 79]}
      zoom={4}
      className="h-[420px] w-full rounded-lg"
      scrollWheelZoom={false}
      worldCopyJump
      zoomControl={false}
      attributionControl={false}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {/* Leaflet's zoom buttons and credit line, with the site's tooltips
          (Leaflet's own have native titles) */}
      <MapZoomButtons />
      <MapCredits />
      <FitTo places={places} />
      {places.map((p) => (
        <CircleMarker
          key={p.key}
          center={[p.lat, p.lon]}
          radius={4 + Math.sqrt(p.sessions / max) * 26}
          pathOptions={{
            color: '#ffffff',
            weight: 2,
            fillColor: VIZ.series[0],
            fillOpacity: 0.55,
          }}
        >
          <MapTooltip direction="top">
            {p.label}: {fmtCount(p.sessions, 'visit')}
          </MapTooltip>
        </CircleMarker>
      ))}
    </MapContainer>
  );
}
