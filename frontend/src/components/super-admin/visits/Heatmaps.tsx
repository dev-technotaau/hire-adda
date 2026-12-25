'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import Select from '@/components/ui/Select';
import type { HeatDevice, HeatKind, HeatmapReport } from '@/types/visits';
import { thingLabel } from './labels';
import {
  Empty,
  Kpi,
  Panel,
  ReachBars,
  TableFrame,
  fmtCount,
  fmtNum,
  fmtPct,
  td,
  tdNum,
  th,
  thNum,
} from './viz';
import Tooltip from '@/components/ui/Tooltip';

/** The window the page is shown at, when the clicks don't say */
const DEVICE_SIZE: Record<HeatDevice, { width: number; height: number }> = {
  desktop: { width: 1366, height: 860 },
  tablet: { width: 820, height: 1000 },
  mobile: { width: 390, height: 760 },
};
/** A canvas larger than this is drawn at a lower resolution */
const MAX_CANVAS_PIXELS = 4_000_000;
const MAX_PAGE_PX = 20_000;

type Mode = 'clicks' | 'scroll';

/** The heat colours: one hue (orange), light to dark, as intensity grows */
const HEAT_STOPS: Array<[number, [number, number, number]]> = [
  [0, [253, 226, 206]],
  [0.35, [246, 168, 120]],
  [0.65, [235, 104, 52]],
  [1, [150, 52, 14]],
];
function heatColour(t: number): [number, number, number] {
  for (let i = 1; i < HEAT_STOPS.length; i++) {
    const [p1, c1] = HEAT_STOPS[i];
    const [p0, c0] = HEAT_STOPS[i - 1];
    if (t <= p1) {
      const f = (t - p0) / (p1 - p0 || 1);
      return [0, 1, 2].map((k) => Math.round(c0[k] + (c1[k] - c0[k]) * f)) as [
        number,
        number,
        number,
      ];
    }
  }
  return HEAT_STOPS[HEAT_STOPS.length - 1][1];
}

export default function Heatmaps({
  data,
  loading,
  path,
  device,
  kind,
  onPath,
  onDevice,
  onKind,
}: {
  data: HeatmapReport | undefined;
  loading: boolean;
  path: string;
  device: HeatDevice;
  kind: HeatKind;
  onPath: (path: string) => void;
  onDevice: (device: HeatDevice) => void;
  onKind: (kind: HeatKind) => void;
}) {
  const [mode, setMode] = useState<Mode>('clicks');
  const [typed, setTyped] = useState('');
  const [marker, setMarker] = useState<number | null>(null);

  const pageOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: Array<{ value: string; label: string }> = [];
    for (const p of [{ path, clicks: -1 }, ...(data?.pages ?? [])]) {
      if (!p.path || seen.has(p.path)) continue;
      seen.add(p.path);
      options.push({
        value: p.path,
        label: p.clicks >= 0 ? `${p.path} (${fmtCount(p.clicks, 'click')})` : p.path,
      });
    }
    return options;
  }, [data?.pages, path]);

  return (
    <div className="space-y-6">
      <Panel
        title="Choose a page"
        note="Pages with clicks in this period on the chosen kind of device, or type any address of the site."
      >
        <div className="flex flex-wrap items-end gap-3">
          <Select
            options={pageOptions}
            value={path}
            onChange={(v) => v && onPath(v)}
            clearable={false}
            searchable
            className="w-full sm:w-96"
          />
          <form
            className="flex w-full gap-2 sm:w-auto"
            onSubmit={(e) => {
              e.preventDefault();
              const p = typed.trim();
              if (p.startsWith('/')) onPath(p.split(/[?#]/)[0]);
            }}
          >
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="/jobs or /pricing/employer"
              className="h-10 w-full rounded-lg border border-[var(--border)] px-3 text-sm sm:w-64"
              aria-label="A page's address"
            />
            <button
              type="submit"
              className="h-10 rounded-lg border border-[var(--border)] px-3 text-sm hover:bg-[var(--bg-secondary)]"
            >
              Show
            </button>
          </form>
          <Segmented
            label="Device"
            value={device}
            onChange={(v) => onDevice(v as HeatDevice)}
            options={[
              ['desktop', 'Desktop'],
              ['tablet', 'Tablet'],
              ['mobile', 'Mobile'],
            ]}
          />
          <Segmented
            label="Show"
            value={mode}
            onChange={(v) => setMode(v as Mode)}
            options={[
              ['clicks', 'Clicks'],
              ['scroll', 'Scroll map'],
            ]}
          />
          {mode === 'clicks' && (
            <Segmented
              label="Clicks"
              value={kind}
              onChange={(v) => onKind(v as HeatKind)}
              options={[
                ['all', 'All'],
                ['rage', 'Rage'],
                ['dead', 'Dead'],
              ]}
            />
          )}
        </div>
      </Panel>

      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-white py-16 text-sm text-[var(--text-muted)]">
          <Loader2 className="h-5 w-5 animate-spin" /> Counting…
        </div>
      ) : !data ? (
        <Empty>Choose a page.</Empty>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Kpi label="Page views" value={fmtNum(data.totals.views)} />
            <Kpi label="Clicks" value={fmtNum(data.totals.clicks)} />
            <Kpi
              label="Rage clicks"
              value={fmtNum(data.totals.rage)}
              hint="Three or more clicks fast on one spot: something people expect to work, doesn't."
            />
            <Kpi
              label="Dead clicks"
              value={fmtNum(data.totals.dead)}
              hint="On something that looks clickable, with nothing happening for a second."
            />
          </div>

          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <Panel
              title={mode === 'clicks' ? 'Where people click' : 'How far down people get'}
              note={
                mode === 'clicks'
                  ? 'Click density over the live page as it is now (darker: more clicks). The page is shown as you see it, signed in; visitors who were not saw the sign-in buttons.'
                  : 'The page dims where fewer people got to; each line says what share of page views reached it.'
              }
              actions={
                <a
                  href={path}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-[var(--primary)] hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> Open the page
                </a>
              }
            >
              <PageOverlay
                key={`${path}|${device}`}
                data={data}
                path={path}
                device={device}
                mode={mode}
                marker={marker}
              />
            </Panel>
            <div className="space-y-6">
              <Panel title="Scrolled this far">
                <ReachBars points={data.scroll} />
              </Panel>
            </div>
          </div>

          <Panel
            title="What was clicked"
            note="What was clicked most: the words of a link or button on public pages, else what kind of thing it was. Show one on the page to see how far down it sits."
          >
            {data.elements.length ? (
              <TableFrame minWidth={760}>
                <thead className="bg-[var(--bg-secondary)]">
                  <tr>
                    <th className={th}>Element</th>
                    <th className={thNum}>Clicks</th>
                    <th className={thNum}>Rage</th>
                    <th className={thNum}>Dead</th>
                    <th className={thNum}>Share</th>
                    <th className={thNum}>Depth</th>
                    <th className={th} />
                  </tr>
                </thead>
                <tbody>
                  {data.elements.map((e, i) => {
                    const total = e.clicks + e.rage + e.dead;
                    const all = data.totals.clicks || 1;
                    return (
                      <tr key={i} className="border-t border-[var(--border)]">
                        <td className={`${td} max-w-[26rem]`}>
                          <Tooltip content={e.element ?? undefined}>
                            <span className="block truncate font-medium">
                              {e.label ?? thingLabel(e.element)}
                            </span>
                          </Tooltip>
                          {e.label && (
                            <span className="block truncate text-[11px] text-[var(--text-muted)]">
                              {thingLabel(e.element)}
                            </span>
                          )}
                        </td>
                        <td className={tdNum}>{fmtNum(e.clicks)}</td>
                        <td className={tdNum}>{e.rage ? fmtNum(e.rage) : '—'}</td>
                        <td className={tdNum}>{e.dead ? fmtNum(e.dead) : '—'}</td>
                        <td className={tdNum}>{fmtPct(e.clicks / all)}</td>
                        <td className={tdNum}>
                          {e.avgY === null ? '—' : `${fmtNum(e.avgY)} px`}
                          {total > 0 && data.docHeight ? (
                            <span className="block text-[11px] text-[var(--text-muted)]">
                              {fmtPct((e.avgY ?? 0) / data.docHeight)} down
                            </span>
                          ) : null}
                        </td>
                        <td className={td}>
                          {e.avgY !== null && (
                            <button
                              type="button"
                              className="text-xs text-[var(--primary)] hover:underline"
                              onClick={() => setMarker(marker === e.avgY ? null : e.avgY)}
                            >
                              {marker === e.avgY ? 'Hide' : 'Show on page'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableFrame>
            ) : (
              <Empty>No clicks on this page on this device in the period.</Empty>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}

function Segmented({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<[string, string]>;
}) {
  return (
    <div>
      <p className="mb-1 text-xs text-[var(--text-muted)]">{label}</p>
      <div
        className="inline-flex rounded-lg bg-[var(--bg-tertiary)] p-1 text-sm"
        role="group"
        aria-label={label}
      >
        {options.map(([k, text]) => (
          <button
            key={k}
            type="button"
            aria-pressed={value === k}
            onClick={() => onChange(k)}
            className={`rounded-md px-3 py-1 ${value === k ? 'bg-white font-medium shadow-sm' : 'text-[var(--text-secondary)]'}`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The live page in a frame (\`?ha_heatmap=1\`: the site lets only itself frame
 * it, and nothing is counted there), at the visitors' window width, with the
 * clicks drawn over it. The frame takes no clicks; scrolling the box scrolls
 * the page with the drawing.
 */
function PageOverlay({
  data,
  path,
  device,
  mode,
  marker,
}: {
  data: HeatmapReport;
  path: string;
  device: HeatDevice;
  mode: Mode;
  marker: number | null;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [boxWidth, setBoxWidth] = useState(900);
  const [pageHeight, setPageHeight] = useState<number | null>(null);
  const [state, setState] = useState<'loading' | 'shown' | 'elsewhere'>('loading');

  const width = Math.min(1600, Math.max(320, data.viewport ?? DEVICE_SIZE[device].width));
  const viewHeight = DEVICE_SIZE[device].height;
  const scale = Math.min(1, boxWidth / width);
  // The page's height as the frame has it, else as the clicks had it
  const docH = Math.min(MAX_PAGE_PX, pageHeight ?? data.docHeight ?? viewHeight * 3);
  const clickH = data.docHeight ?? docH;
  const src = `${path}${path.includes('?') ? '&' : '?'}ha_heatmap=1${path === '/' ? '&stayhome=1' : ''}`;

  // The box's width, as the panel resizes
  useEffect(() => {
    const box = boxRef.current?.parentElement;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setBoxWidth(Math.floor(w));
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // Draw the clicks (or the scroll map) whenever what is shown changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cssW = width * scale;
    const cssH = docH * scale;
    const res = Math.min(1, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, cssW * cssH)));
    canvas.width = Math.max(1, Math.round(cssW * res));
    canvas.height = Math.max(1, Math.round(cssH * res));
    // The heat is coloured by reading the pixels back (getImageData below), so the
    // browser keeps this canvas in memory rather than on the GPU
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Page px → canvas px
    const k = scale * res;
    const yOf = (pageY: number) => (pageY / (clickH || 1)) * docH * k;

    if (mode === 'scroll') {
      const base = data.scroll[0]?.reached ?? 0;
      if (!base) return;
      ctx.font = `${Math.max(10, Math.round(12 * k * 1.2))}px system-ui, sans-serif`;
      for (const point of data.scroll) {
        if (point.depth >= 100) continue;
        const next = data.scroll.find((p) => p.depth === point.depth + 10)?.reached ?? 0;
        const share = next / base;
        const y0 = (point.depth / 100) * docH * k;
        const y1 = ((point.depth + 10) / 100) * docH * k;
        ctx.fillStyle = `rgba(11, 11, 11, ${(1 - share) * 0.55})`;
        ctx.fillRect(0, y0, canvas.width, y1 - y0);
      }
      for (const point of data.scroll) {
        if (point.depth === 0) continue;
        const y = (point.depth / 100) * docH * k;
        ctx.strokeStyle = 'rgba(42, 120, 214, 0.9)';
        ctx.lineWidth = Math.max(1, 2 * k);
        ctx.setLineDash([6 * k, 4 * k]);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
        ctx.stroke();
        const text = `${Math.round((point.reached / base) * 100)}% got this far`;
        const pad = 4 * k;
        const tw = ctx.measureText(text).width;
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.fillRect(pad, y + pad, tw + pad * 2, 16 * k * 1.4);
        ctx.fillStyle = '#0b0b0b';
        ctx.fillText(text, pad * 2, y + pad + 12 * k * 1.3);
      }
      return;
    }

    if (!data.cells.length) return;
    // Intensity first (alpha only), then coloured
    const max = Math.max(...data.cells.map((c) => c.n), 1);
    const radius = Math.max(10, (width / 100) * 2.2) * k;
    for (const c of data.cells) {
      const x = ((c.x + 0.5) / 100) * width * k;
      const y = yOf(c.y + 5);
      const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
      const a = Math.min(1, 0.15 + (c.n / max) * 0.85);
      g.addColorStop(0, `rgba(0,0,0,${a})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = image.data;
    for (let i = 0; i < px.length; i += 4) {
      const alpha = px[i + 3];
      if (!alpha) continue;
      const t = Math.min(1, alpha / 255);
      const [r, g, b] = heatColour(t);
      px[i] = r;
      px[i + 1] = g;
      px[i + 2] = b;
      px[i + 3] = Math.min(235, 60 + t * 200);
    }
    ctx.putImageData(image, 0, 0);

    if (marker !== null) {
      const y = yOf(marker);
      ctx.strokeStyle = '#2a78d6';
      ctx.lineWidth = Math.max(2, 3 * k);
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvas.width, y);
      ctx.stroke();
    }
  }, [data, width, scale, docH, clickH, mode, marker]);

  const onLoad = () => {
    const frame = frameRef.current;
    try {
      const win = frame?.contentWindow;
      const doc = frame?.contentDocument;
      if (!win || !doc) return;
      if (win.location.pathname !== path.split('?')[0]) {
        setState('elsewhere');
        return;
      }
      setState('shown');
      const measure = () => {
        const h = Math.max(doc.documentElement.scrollHeight, doc.body?.scrollHeight ?? 0);
        if (h) setPageHeight(h);
      };
      measure();
      // Content that loads late (lists, images) makes the page longer
      window.setTimeout(measure, 1500);
      window.setTimeout(measure, 4000);
    } catch {
      setState('elsewhere');
    }
  };

  const onScroll = () => {
    const box = boxRef.current;
    const win = frameRef.current?.contentWindow;
    if (!box || !win) return;
    try {
      win.scrollTo({ top: box.scrollTop / scale, behavior: 'instant' as ScrollBehavior });
    } catch {
      // a page that left the site's origin can't be scrolled from here
    }
  };

  return (
    <div>
      {state === 'elsewhere' && (
        <p className="mb-2 rounded-lg bg-[var(--bg-secondary)] p-2 text-xs text-[var(--text-secondary)]">
          The page sent you elsewhere (it does that for signed-in people, as sign-in and sign-up
          pages do), so the clicks are drawn on a blank page of the same height.
        </p>
      )}
      <div
        ref={boxRef}
        onScroll={onScroll}
        className="relative overflow-x-hidden overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)]"
        style={{
          width: width * scale,
          height: Math.min(viewHeight * scale, 760),
          maxWidth: '100%',
        }}
      >
        <div className="relative" style={{ height: docH * scale }}>
          <div
            className="sticky top-0 overflow-hidden bg-white"
            style={{ width: width * scale, height: Math.min(viewHeight * scale, 760) }}
          >
            {state !== 'elsewhere' && (
              <iframe
                ref={frameRef}
                key={`${src}|${device}`}
                src={src}
                title={`The page ${path} as shown to ${device} visitors`}
                onLoad={onLoad}
                sandbox="allow-same-origin allow-scripts"
                tabIndex={-1}
                aria-hidden="true"
                style={{
                  width,
                  height: Math.min(viewHeight, 760 / scale),
                  transform: `scale(${scale})`,
                  transformOrigin: 'top left',
                  pointerEvents: 'none',
                  border: 0,
                  background: '#fff',
                }}
              />
            )}
          </div>
          <canvas
            ref={canvasRef}
            className="pointer-events-none absolute top-0 left-0"
            style={{ width: width * scale, height: docH * scale }}
            aria-label={
              mode === 'clicks' ? 'Click density over the page' : 'How far down the page people got'
            }
            role="img"
          />
        </div>
        {state === 'loading' && (
          <div className="pointer-events-none absolute inset-x-0 top-2 flex justify-center">
            <span className="rounded-full bg-white/90 px-3 py-1 text-xs text-[var(--text-muted)] shadow-sm">
              Loading the page…
            </span>
          </div>
        )}
      </div>
      <p className="mt-2 text-[11px] text-[var(--text-muted)]">
        Shown at {width}px wide ({Math.round(scale * 100)}%), {fmtNum(docH)}px tall. Scroll inside
        the box to move down the page.
      </p>
    </div>
  );
}
