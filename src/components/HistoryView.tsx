import { useEffect, useMemo, useState } from 'react';
import { Database, Download } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { SensorReading, SystemStateSnapshot } from '../shared/types';
import { api } from '../lib/api';
import { formatDateTime, formatNumber, formatTimeShort } from '../lib/format';
import { StatusIndicator } from './StatusIndicator';

interface HistoryViewProps {
  snapshot: SystemStateSnapshot;
}

type RangeOption = '1h' | '24h' | '7d' | 'custom';

export function HistoryView({ snapshot }: HistoryViewProps) {
  const isDemo = snapshot.mode === 'demo';
  const [range, setRange] = useState<RangeOption>('24h');
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date(Date.now() - 24 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 16);
  });
  const [customTo, setCustomTo] = useState(() => new Date().toISOString().slice(0, 16));
  const [readings, setReadings] = useState<SensorReading[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getHistory(snapshot.mode, range, customFrom, customTo)
      .then((res) => {
        if (active) setReadings(res.readings);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load history.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    snapshot.mode,
    range,
    customFrom,
    customTo,
    snapshot.liveHistoryCount,
    snapshot.demoHistoryCount,
  ]);

  const chartData = useMemo(
    () =>
      readings.map((r) => ({
        time: formatTimeShort(r.readingTimestampMs),
        fullTime: formatDateTime(r.readingTimestamp ?? r.receivedAt),
        waterLevelCm: r.waterLevelCm,
        distanceCm: r.ultrasonicDistanceCm,
        velocityMs: r.waterVelocityMs,
        flowRateLpm: r.flowRateLpm,
      })),
    [readings],
  );

  const hasWaterLevel = chartData.some((d) => d.waterLevelCm !== null);
  const hasDistance = chartData.some((d) => d.distanceCm !== null);
  const hasVelocity = chartData.some((d) => d.velocityMs !== null);
  const hasFlow = chartData.some((d) => d.flowRateLpm !== null);

  const exportUrl = useMemo(() => {
    const params = new URLSearchParams({ mode: snapshot.mode, range });
    if (range === 'custom') {
      if (customFrom) params.set('from', customFrom);
      if (customTo) params.set('to', customTo);
    }
    return `/api/history/export?${params.toString()}`;
  }, [snapshot.mode, range, customFrom, customTo]);

  return (
    <div className="space-y-6">
      {/* Filter Toolbar */}
      <section className="flex flex-col gap-4 rounded-lg border border-[#1d2d47] bg-[#0d1626] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="inline-flex items-center rounded-md border border-[#1d2d47] bg-[#080f1c] p-0.5"
            role="group"
            aria-label="Time range filter"
          >
            {(
              [
                ['1h', 'Last Hour'],
                ['24h', 'Last 24 Hours'],
                ['7d', 'Last 7 Days'],
                ['custom', 'Custom Range'],
              ] as Array<[RangeOption, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setRange(value)}
                className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  range === value
                    ? 'bg-[#172641] text-[#f1f5f9]'
                    : 'text-[#8ea0b8] hover:text-[#cbd5e1]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {range === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                type="datetime-local"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                aria-label="Start date and time"
                className="rounded border border-[#293d5f] bg-[#080f1c] px-2.5 py-1.5 text-xs font-mono text-[#f1f5f9]"
              />
              <span className="text-[#8ea0b8]">to</span>
              <input
                type="datetime-local"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                aria-label="End date and time"
                className="rounded border border-[#293d5f] bg-[#080f1c] px-2.5 py-1.5 text-xs font-mono text-[#f1f5f9]"
              />
            </div>
          )}
        </div>

        <div className="flex items-center gap-4">
          <span className="text-xs font-mono text-[#8ea0b8] tabular-nums">
            {readings.length} recorded {isDemo ? 'demo' : 'live'} readings
          </span>
          <a
            href={exportUrl}
            download
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0284c7] px-3 py-2 text-xs font-medium text-white hover:bg-[#0369a1] whitespace-nowrap shrink-0"
          >
            <Download size={13} />
            <span>Export CSV</span>
          </a>
        </div>
      </section>

      {error && (
        <div className="rounded-md border border-[#ef4444]/40 bg-[#ef4444]/10 px-4 py-3 text-xs text-[#fca5a5]">
          {error}
        </div>
      )}

      {loading && readings.length === 0 ? (
        <div className="rounded-lg border border-[#1d2d47] bg-[#0d1626] p-10 text-center text-sm text-[#8ea0b8]">
          Loading recorded sensor history...
        </div>
      ) : readings.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#293d5f] bg-[#0d1626] px-6 py-16 text-center">
          <Database size={28} className="text-[#64748b]" />
          <h2 className="mt-3 text-base font-semibold text-[#f1f5f9]">
            No recorded sensor readings in this time range
          </h2>
          <p className="mt-1.5 max-w-md text-xs text-[#8ea0b8]">
            {isDemo
              ? 'Use the Demo Mode controls above to step or auto-generate isolated test readings.'
              : 'Live mode stores only actual timestamped readings received from Firebase Realtime Database.'}
          </p>
        </div>
      ) : (
        <>
          {/* Chart 1: Water Level */}
          <ChartPanel
            title="Water Level (cm)"
            subtitle="Calculated from ultrasonic mount height and distance, or direct reading when provided."
            hasData={hasWaterLevel}
          >
            <LineChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
              <CartesianGrid stroke="#1d2d47" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="time"
                stroke="#64748b"
                tick={{ fill: '#8ea0b8', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                minTickGap={30}
              />
              <YAxis
                stroke="#64748b"
                tick={{ fill: '#8ea0b8', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                width={54}
              />
              <Tooltip contentStyle={tooltipStyle} />
              <ReferenceLine
                y={snapshot.thresholds.warningWaterLevelCm}
                stroke="#eab308"
                strokeDasharray="4 4"
                label={{ value: 'Warning', fill: '#eab308', fontSize: 11, position: 'insideTopRight' }}
              />
              <ReferenceLine
                y={snapshot.thresholds.dangerWaterLevelCm}
                stroke="#ef4444"
                strokeDasharray="4 4"
                label={{ value: 'Danger', fill: '#ef4444', fontSize: 11, position: 'insideTopRight' }}
              />
              <Line
                type="monotone"
                dataKey="waterLevelCm"
                name="Water Level (cm)"
                stroke="#38bdf8"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ChartPanel>

          {/* Chart 2 & 3 Side by Side */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <ChartPanel
              title="Ultrasonic Sensor Distance (cm)"
              subtitle="Raw measured distance from sensor face to water surface."
              hasData={hasDistance}
            >
              <LineChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid stroke="#1d2d47" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="time"
                  stroke="#64748b"
                  tick={{ fill: '#8ea0b8', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                  minTickGap={32}
                />
                <YAxis
                  stroke="#64748b"
                  tick={{ fill: '#8ea0b8', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                  width={54}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Line
                  type="monotone"
                  dataKey="distanceCm"
                  name="Distance (cm)"
                  stroke="#94a3b8"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ChartPanel>

            <ChartPanel
              title={hasVelocity ? 'Water Velocity (m/s)' : 'Water Flow Rate (L/min)'}
              subtitle={
                hasVelocity
                  ? 'Directly measured or derived from calibrated cross-sectional area.'
                  : hasFlow
                  ? 'Volumetric flow rate (not converted to velocity without calibrated channel area).'
                  : 'No velocity or flow rate readings available in this range.'
              }
              hasData={hasVelocity || hasFlow}
            >
              <LineChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid stroke="#1d2d47" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="time"
                  stroke="#64748b"
                  tick={{ fill: '#8ea0b8', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                  minTickGap={32}
                />
                <YAxis
                  stroke="#64748b"
                  tick={{ fill: '#8ea0b8', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                  width={54}
                />
                <Tooltip contentStyle={tooltipStyle} />
                {hasVelocity ? (
                  <>
                    <ReferenceLine
                      y={snapshot.thresholds.warningVelocityMs}
                      stroke="#eab308"
                      strokeDasharray="4 4"
                    />
                    <ReferenceLine
                      y={snapshot.thresholds.dangerVelocityMs}
                      stroke="#ef4444"
                      strokeDasharray="4 4"
                    />
                    <Line
                      type="monotone"
                      dataKey="velocityMs"
                      name="Velocity (m/s)"
                      stroke="#22c55e"
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  </>
                ) : (
                  <Line
                    type="monotone"
                    dataKey="flowRateLpm"
                    name="Flow Rate (L/min)"
                    stroke="#22c55e"
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                  />
                )}
              </LineChart>
            </ChartPanel>
          </div>

          {/* Tabular Readings Log */}
          <section className="overflow-hidden rounded-lg border border-[#1d2d47] bg-[#0d1626]">
            <div className="border-b border-[#1d2d47] px-5 py-3.5">
              <h2 className="text-sm font-semibold text-[#f1f5f9]">
                Recorded Readings ({Math.min(readings.length, 100)} most recent)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#1d2d47] bg-[#080f1c] text-[#8ea0b8]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Packet</th>
                    <th className="px-4 py-2.5 font-medium">RTC / Timestamp</th>
                    <th className="px-4 py-2.5 font-medium text-right">Water Level</th>
                    <th className="px-4 py-2.5 font-medium text-right">Distance</th>
                    <th className="px-4 py-2.5 font-medium text-right">Flow Rate</th>
                    <th className="px-4 py-2.5 font-medium text-right">Total Vol</th>
                    <th className="px-4 py-2.5 font-medium text-right">Velocity</th>
                    <th className="px-4 py-2.5 font-medium">GPS Fix</th>
                    <th className="px-4 py-2.5 font-medium text-right">LoRa</th>
                    <th className="px-4 py-2.5 font-medium">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1d2d47]">
                  {[...readings]
                    .reverse()
                    .slice(0, 100)
                    .map((r) => (
                      <tr key={r.id} className="hover:bg-[#121e33]">
                        <td className="px-4 py-2.5 font-mono text-[#8ea0b8] whitespace-nowrap tabular-nums">
                          {r.packetId !== null && r.packetId !== undefined ? `#${r.packetId}` : 'N/A'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[#cbd5e1] whitespace-nowrap tabular-nums">
                          {r.rtcDateTime ?? formatDateTime(r.readingTimestamp ?? r.receivedAt)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-[#f1f5f9] whitespace-nowrap tabular-nums">
                          {r.waterLevelCm !== null ? `${r.waterLevelCm.toFixed(1)} cm` : 'N/A'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-[#cbd5e1] whitespace-nowrap tabular-nums">
                          {r.ultrasonicDistanceCm !== null
                            ? `${r.ultrasonicDistanceCm.toFixed(1)} cm`
                            : 'N/A'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-[#cbd5e1] whitespace-nowrap tabular-nums">
                          {r.flowRateLpm !== null
                            ? `${formatNumber(r.flowRateLpm, 2)} L/min`
                            : 'N/A'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-[#cbd5e1] whitespace-nowrap tabular-nums">
                          {r.totalWaterL !== null && r.totalWaterL !== undefined
                            ? `${formatNumber(r.totalWaterL, 3)} L`
                            : 'N/A'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-[#cbd5e1] whitespace-nowrap tabular-nums">
                          {r.waterVelocityMs !== null
                            ? `${formatNumber(r.waterVelocityMs, 2)} m/s`
                            : 'N/A'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[#8ea0b8] whitespace-nowrap tabular-nums">
                          {r.gpsValid && r.latitude !== null && r.longitude !== null
                            ? `${r.latitude.toFixed(4)}, ${r.longitude.toFixed(4)}`
                            : 'N/A'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-[#8ea0b8] whitespace-nowrap tabular-nums">
                          {r.loraRssiDbm !== null ? `${r.loraRssiDbm} dBm` : 'N/A'}
                          {r.loraSnrDb !== null ? ` / ${r.loraSnrDb} dB` : ''}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <StatusIndicator state={r.riskState} />
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

const tooltipStyle = {
  backgroundColor: '#080f1c',
  border: '1px solid #293d5f',
  borderRadius: '6px',
  fontSize: '12px',
  fontFamily: 'IBM Plex Mono',
  color: '#f1f5f9',
};

function ChartPanel({
  title,
  subtitle,
  hasData,
  children,
}: {
  title: string;
  subtitle: string;
  hasData: boolean;
  children: React.ReactElement;
}) {
  return (
    <section className="rounded-lg border border-[#1d2d47] bg-[#0d1626] p-5">
      <div className="border-b border-[#1d2d47] pb-3">
        <h2 className="text-sm font-semibold text-[#f1f5f9]">{title}</h2>
        <p className="mt-0.5 text-xs text-[#8ea0b8]">{subtitle}</p>
      </div>
      <div className="mt-4 h-64 w-full">
        {hasData ? (
          <ResponsiveContainer width="100%" height="100%">
            {children}
          </ResponsiveContainer>
        ) : (
          <div className="flex h-full items-center justify-center rounded border border-dashed border-[#293d5f] bg-[#080f1c] text-xs text-[#8ea0b8]">
            No valid data points available for this metric.
          </div>
        )}
      </div>
    </section>
  );
}
