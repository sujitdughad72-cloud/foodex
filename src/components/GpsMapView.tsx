import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { Crosshair, ExternalLink, MapPinOff, Minus, Plus } from 'lucide-react';
import type { SystemStateSnapshot } from '../shared/types';
import {
  formatDateTime,
  formatWaterLevel,
  getRiskColorHex,
} from '../lib/format';
import { StatusIndicator } from './StatusIndicator';

interface GpsMapViewProps {
  snapshot: SystemStateSnapshot;
}

function createStationMarkerIcon(colorHex: string): L.DivIcon {
  return L.divIcon({
    className: 'floodex-station-marker',
    html: `<div style="width:20px;height:20px;border-radius:9999px;background:${colorHex};border:3px solid #080f1c;box-shadow:0 0 0 2px ${colorHex}80;"></div>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10],
    popupAnchor: [0, -12],
  });
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

export function GpsMapView({ snapshot }: GpsMapViewProps) {
  const isDemo = snapshot.mode === 'demo';
  const reading = isDemo ? snapshot.demoLatest : snapshot.liveLatest;
  const evaluator = isDemo ? snapshot.demoEvaluator : snapshot.liveEvaluator;
  const config = snapshot.firebaseConfig;

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const hasCenteredOnceRef = useRef(false);

  const hasValidGps =
    Boolean(reading?.gpsValid) &&
    reading?.latitude !== null &&
    reading?.longitude !== null &&
    reading !== null;

  const lat = hasValidGps ? (reading!.latitude as number) : null;
  const lng = hasValidGps ? (reading!.longitude as number) : null;
  const levelInfo = formatWaterLevel(reading?.waterLevelCm, config.waterLevelDisplayUnit);
  const riskColor = getRiskColorHex(evaluator.currentState);
  const stationName = reading?.stationName ?? config.stationName;
  const lastUpdated = formatDateTime(reading?.readingTimestamp ?? reading?.receivedAt);

  useEffect(() => {
    if (!hasValidGps || lat === null || lng === null || !mapContainerRef.current) {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
        hasCenteredOnceRef.current = false;
      }
      return;
    }

    if (!mapRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [lat, lng],
        zoom: 15,
        zoomControl: false,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      mapRef.current = map;
      hasCenteredOnceRef.current = true;
    }

    const map = mapRef.current;
    const popupHtml = `
      <div style="min-width:210px;font-size:12px;line-height:1.5;">
        <div style="font-weight:600;color:#f1f5f9;margin-bottom:4px;">${escapeHtml(stationName)}</div>
        <div style="color:${riskColor};font-weight:600;margin-bottom:6px;">${escapeHtml(evaluator.currentState)}</div>
        <div style="color:#cbd5e1;font-family:'IBM Plex Mono',monospace;">Water Level: ${escapeHtml(levelInfo.primary)} ${levelInfo.primary !== 'N/A' ? escapeHtml(levelInfo.unitLabel) : ''}</div>
        <div style="color:#94a3b8;font-family:'IBM Plex Mono',monospace;">Lat: ${lat.toFixed(6)}</div>
        <div style="color:#94a3b8;font-family:'IBM Plex Mono',monospace;">Lng: ${lng.toFixed(6)}</div>
        <div style="color:#8ea0b8;margin-top:4px;font-size:11px;">Updated: ${escapeHtml(lastUpdated)}</div>
      </div>
    `;

    if (!markerRef.current) {
      markerRef.current = L.marker([lat, lng], {
        icon: createStationMarkerIcon(riskColor),
      })
        .addTo(map)
        .bindPopup(popupHtml);
    } else {
      markerRef.current.setLatLng([lat, lng]);
      markerRef.current.setIcon(createStationMarkerIcon(riskColor));
      markerRef.current.setPopupContent(popupHtml);
    }

    if (!hasCenteredOnceRef.current) {
      map.setView([lat, lng], 15);
      hasCenteredOnceRef.current = true;
    } else {
      map.panTo([lat, lng], { animate: true, duration: 0.35 });
    }
  }, [hasValidGps, lat, lng, riskColor, stationName, levelInfo.primary, levelInfo.unitLabel, evaluator.currentState, lastUpdated]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        markerRef.current = null;
      }
    };
  }, []);

  const handleZoomIn = () => mapRef.current?.zoomIn();
  const handleZoomOut = () => mapRef.current?.zoomOut();
  const handleCenter = () => {
    if (mapRef.current && lat !== null && lng !== null) {
      mapRef.current.setView([lat, lng], 16, { animate: true });
      markerRef.current?.openPopup();
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Main Leaflet Map */}
      <section className="relative overflow-hidden rounded-lg border border-[#1d2d47] bg-[#0d1626] xl:col-span-9">
        {hasValidGps ? (
          <>
            <div ref={mapContainerRef} className="h-[520px] w-full lg:h-[620px]" />
            {/* Map Controls */}
            <div className="absolute right-3 top-3 z-[400] flex flex-col gap-1.5">
              <button
                type="button"
                onClick={handleZoomIn}
                className="flex h-9 w-9 items-center justify-center rounded border border-[#293d5f] bg-[#0d1626]/95 text-[#f1f5f9] hover:bg-[#172641]"
                aria-label="Zoom in"
                title="Zoom in"
              >
                <Plus size={16} />
              </button>
              <button
                type="button"
                onClick={handleZoomOut}
                className="flex h-9 w-9 items-center justify-center rounded border border-[#293d5f] bg-[#0d1626]/95 text-[#f1f5f9] hover:bg-[#172641]"
                aria-label="Zoom out"
                title="Zoom out"
              >
                <Minus size={16} />
              </button>
              <button
                type="button"
                onClick={handleCenter}
                className="flex h-9 w-9 items-center justify-center rounded border border-[#293d5f] bg-[#0d1626]/95 text-[#38bdf8] hover:bg-[#172641]"
                aria-label="Center on monitoring station"
                title="Center on station"
              >
                <Crosshair size={16} />
              </button>
            </div>
          </>
        ) : (
          <div className="flex h-[460px] flex-col items-center justify-center bg-[#080f1c] px-6 text-center lg:h-[580px]">
            <MapPinOff size={36} className="text-[#64748b]" />
            <h2 className="mt-4 text-lg font-semibold text-[#f1f5f9]">Waiting for GPS fix</h2>
            <p className="mt-2 max-w-md text-sm text-[#8ea0b8]">
              No valid GPS latitude and longitude coordinates have been received from the{' '}
              {isDemo ? 'active demo scenario' : 'Firebase Realtime Database'}. No placeholder
              location or flood-risk zone is displayed.
            </p>
          </div>
        )}
      </section>

      {/* Station Telemetry Panel */}
      <aside className="flex flex-col justify-between gap-5 rounded-lg border border-[#1d2d47] bg-[#0d1626] p-5 xl:col-span-3">
        <div className="space-y-5">
          <div className="border-b border-[#1d2d47] pb-3">
            <h2 className="text-sm font-semibold text-[#f1f5f9]">Station Location</h2>
            <p className="mt-0.5 text-xs text-[#8ea0b8]">
              {isDemo ? 'Demo GPS Feed (Isolated)' : 'OpenStreetMap · Live GPS Fix'}
            </p>
          </div>

          <div className="space-y-4 text-xs">
            <div>
              <div className="text-[#8ea0b8]">Station Name</div>
              <div className="mt-1 font-medium text-[#f1f5f9]">{stationName}</div>
            </div>

            <div>
              <div className="text-[#8ea0b8]">Flood Risk Status</div>
              <div className="mt-1">
                <StatusIndicator state={evaluator.currentState} />
              </div>
            </div>

            <div>
              <div className="text-[#8ea0b8]">Current Water Level</div>
              <div className="mt-1 font-mono text-lg font-semibold text-[#f1f5f9] tabular-nums">
                {levelInfo.primary}
                {levelInfo.primary !== 'N/A' && (
                  <span className="ml-1 text-xs font-normal text-[#8ea0b8]">
                    {levelInfo.unitLabel}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-[#1d2d47] pt-3">
              <div>
                <div className="text-[#8ea0b8]">Latitude</div>
                <div className="mt-1 font-mono text-[#f1f5f9] tabular-nums">
                  {lat !== null ? lat.toFixed(6) : 'N/A'}
                </div>
              </div>
              <div>
                <div className="text-[#8ea0b8]">Longitude</div>
                <div className="mt-1 font-mono text-[#f1f5f9] tabular-nums">
                  {lng !== null ? lng.toFixed(6) : 'N/A'}
                </div>
              </div>
              <div className="col-span-2">
                <div className="text-[#8ea0b8]">GPS Satellites</div>
                <div className="mt-1 font-mono text-[#cbd5e1] tabular-nums">
                  {reading?.gpsSatellites !== null && reading?.gpsSatellites !== undefined
                    ? reading.gpsSatellites
                    : 'N/A'}
                </div>
              </div>
            </div>

            <div className="border-t border-[#1d2d47] pt-3">
              <div className="text-[#8ea0b8]">Last Updated</div>
              <div className="mt-1 font-mono text-[#cbd5e1] tabular-nums">{lastUpdated}</div>
            </div>
          </div>
        </div>

        <div className="space-y-2 border-t border-[#1d2d47] pt-4">
          <button
            type="button"
            onClick={handleCenter}
            disabled={!hasValidGps}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-[#293d5f] bg-[#121e33] px-3 py-2 text-xs font-medium text-[#f1f5f9] hover:bg-[#172641] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Crosshair size={14} />
            <span>Center on Station</span>
          </button>

          {hasValidGps && lat !== null && lng !== null && (
            <a
              href={`https://www.google.com/maps?q=${lat.toFixed(6)},${lng.toFixed(6)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-md bg-[#0284c7] px-3 py-2 text-xs font-medium text-white hover:bg-[#0369a1]"
            >
              <ExternalLink size={14} />
              <span>Open in Google Maps</span>
            </a>
          )}
        </div>
      </aside>
    </div>
  );
}
