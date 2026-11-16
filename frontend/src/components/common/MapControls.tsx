'use client';

/**
 * Leaflet's own map controls, drawn in React with the site's tooltips.
 * Leaflet gives its zoom buttons and its credit link native `title` tooltips
 * ("Zoom in", "A JavaScript library for interactive maps"); the site shows
 * only its own tooltips. Both pieces render inside a MapContainer (they read
 * the map from react-leaflet), which then turns Leaflet's versions off:
 * `zoomControl={false}` for MapZoomButtons, `attributionControl={false}` for
 * MapCredits. They keep Leaflet's classes, so they look as Leaflet's do, and,
 * as Leaflet does for its controls, a press or a scroll on them never reaches
 * the map (no drag, no double-click zoom).
 */

import { useEffect, useRef, useState } from 'react';
import { useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import Tooltip from '@/components/ui/Tooltip';
import { cn } from '@/lib/utils';

function useControlRef() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);
  }, []);
  return ref;
}

/**
 * The credit line Leaflet draws at the bottom right: its (Ukrainian flag)
 * Leaflet link, then the tiles' attribution, which every map here gets from
 * OpenStreetMap.
 */
export function MapCredits() {
  const ref = useControlRef();
  return (
    <div className="leaflet-bottom leaflet-right">
      <div ref={ref} className="leaflet-control-attribution leaflet-control">
        <Tooltip content="A JavaScript library for interactive maps" inline>
          <a href="https://leafletjs.com">
            <svg
              aria-hidden="true"
              xmlns="http://www.w3.org/2000/svg"
              width="12"
              height="8"
              viewBox="0 0 12 8"
              className="leaflet-attribution-flag"
            >
              <path fill="#4C7BE1" d="M0 0h12v4H0z" />
              <path fill="#FFD500" d="M0 4h12v3H0z" />
              <path fill="#E0BC00" d="M0 7h12v1H0z" />
            </svg>{' '}
            Leaflet
          </a>
        </Tooltip>{' '}
        <span aria-hidden="true">|</span> &copy;{' '}
        <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>
      </div>
    </div>
  );
}

const ZOOM_BUTTON =
  'flex h-[30px] w-[30px] items-center justify-center bg-white font-mono text-[22px] leading-none font-bold text-black hover:bg-[#f4f4f4] focus-visible:bg-[#f4f4f4] disabled:cursor-default disabled:bg-[#f4f4f4] disabled:text-[#bbb]';

/** Leaflet's + and − buttons at the top left, greyed at the map's zoom limits. */
export function MapZoomButtons() {
  const map = useMap();
  const ref = useControlRef();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvents({
    zoomend: () => setZoom(map.getZoom()),
    zoomlevelschange: () => setZoom(map.getZoom()),
  });
  return (
    <div className="leaflet-top leaflet-left">
      <div ref={ref} className="leaflet-bar leaflet-control overflow-hidden">
        <Tooltip content="Zoom in" position="right">
          <button
            type="button"
            aria-label="Zoom in"
            disabled={zoom >= map.getMaxZoom()}
            onClick={() => map.zoomIn()}
            className={cn(ZOOM_BUTTON, 'border-b border-[#ccc]')}
          >
            +
          </button>
        </Tooltip>
        <Tooltip content="Zoom out" position="right">
          <button
            type="button"
            aria-label="Zoom out"
            disabled={zoom <= map.getMinZoom()}
            onClick={() => map.zoomOut()}
            className={ZOOM_BUTTON}
          >
            &#x2212;
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
