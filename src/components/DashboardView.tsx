import { useEffect, useState } from 'react';
import {
  MapPin,
  RefreshCw,
  ArrowRight,
  AlertTriangle,
  Database,
  Radio,
} from 'lucide-react';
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
import type {
  DeviceDiagnostics,
  FirebaseConfig,
  SensorReading,
  SystemStateSnapshot,
  ThresholdConfig,
  ThresholdEvaluatorState,
} from '../shared/types';
import {
  formatAgeSeconds,
  formatDateTime,
  formatNumber,
  formatTimeShort,
  formatWaterLevel,
  getFirebaseStatusColor,
  getFirebaseStatusLabel,
  getRiskColorHex,
} from '../lib/format';
import { api } from '../lib/api';
import { StatusIndicator } from './StatusIndicator';

interface DashboardViewProps {
  snapshot: SystemStateSnapshot;
  onNavigate: (tab: 'map' | 'history' | 'alerts' | 'devices' | 'settings') => void;
  onRefresh: () => Promise<void>;
}

export function DashboardView({
  snapshot,
  onNavigate,
  onRefresh,
}: DashboardViewProps) {
  const isDemo = snapshot.mode === 'demo';
  const reading: SensorReading | null = isDemo ? snapshot.demoLatest : snapshot.liveLatest;
  const diagnostics: DeviceDiagnostics = isDemo
    ? snapshot.demoDiagnostics
    : snapshot.liveDiagnostics;
  const evaluator: ThresholdEvaluatorState = isDemo
    ? snapshot.demoEvaluator
    : snapshot.liveEvaluator;
  const config: FirebaseConfig = snapshot.firebaseConfig;
  const thresholds: ThresholdConfig = snapshot.thresholds;

  const [refreshing, setRefreshing] = useState(false);
  const [pollError, setPollError] = useState<string | null>(null);
  const [recentReadings, setRecentReadings] = useState<SensorReading[]>([]);

  useEffect(() => {
    let active = true;
    api
      .getHistory(snapshot.mode, '24h')
      .then((res) => {
        if (active) setRecentReadings(res.readings.slice(-40));
      })
      .catch(() => {
        if (active) setRecentReadings([]);
      });
    return () => {
      active = false;
    };
  }, [snapshot.mode, reading?.id, snapshot.liveHistoryCount, snapshot.demoHistoryCount]);

  const handleManualPoll = async () => {
    setRefreshing(true);
    setPollError(null);
    try {
      await onRefresh();
    } catch (err) {
      setPollError(err instanceof Error ? err.message : 'Unable to poll Firebase right now.');
    } finally {
      setRefreshing(false);
    }
  };

  const levelInfo = formatWaterLevel(reading?.waterLevelCm, config.waterLevelDisplayUnit);
  const maxGaugeCm = Math.max(
    config.ultrasonicInstallHeightCm ?? 300,
    thresholds.dangerWaterLevelCm * 1.25,
    (reading?.waterLevelCm ?? 0) * 1.1,
    100,
  );
  const currentPct =
    reading?.waterLevelCm !== null && reading?.waterLevelCm !== undefined
      ? Math.min(100, Math.max(0, (reading.waterLevelCm / maxGaugeCm) * 100))
      : 0;
  const warnPct = Math.min(100, (thresholds.warningWaterLevelCm / maxGaugeCm) * 100);
  const dangerPct = Math.min(100, (thresholds.dangerWaterLevelCm / maxGaugeCm) * 100);
  const riskColor = getRiskColorHex(evaluator.currentState);

  const chartData = recentReadings.map((r) => ({
    time: formatTimeShort(r.readingTimestampMs),
    levelCm: r.waterLevelCm,
    distanceCm: r.ultrasonicDistanceCm,
  }));

  const hasChartData = chartData.some((d) => d.levelCm !== null);

  const alertCount = isDemo ? snapshot.demoAlertCount : snapshot.liveAlertCount;

  const mapsLink =
    reading?.gpsValid && reading.latitude !== null && reading.longitude !== null
      ? `https://www.google.com/maps?q=${reading.latitude.toFixed(6)},${reading.longitude.toFixed(6)}`
      : null;

  return (
    <div className="space-y-6">
      {/* Top Status Strip */}
      <section
        aria-label="Monitoring station status summary"
        className="flex flex-col gap-4 rounded-lg border border-[#1d2d47] bg-[#0d1626] p-5 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#8ea0b8]">
            <span>{reading?.stationName ?? config.stationName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{reading?.stationId ?? config.stationId}</span>
            {reading?.packetId !== null && reading?.packetId !== undefined && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">Packet #{reading.packetId}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{isDemo ? 'Isolated Demo Stream' : 'Live Firebase RTDB'}</span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <StatusIndicator state={evaluator.currentState} size="lg" />
            {evaluator.candidateState && (
              <span className="text-xs font-mono text-[#cbd5e1] tabular-nums">
                Validating {evaluator.candidateState}: {evaluator.consecutiveCount}/
                {evaluator.requiredCount} consecutive readings
              </span>
            )}
          </div>
          {evaluator.currentState === 'SENSOR OFFLINE' && (
            <p className="text-xs text-[#cbd5e1]">
              Last sensor reading exceeds the {config.offlineTimeoutSeconds}s timeout. Area safety
              cannot be confirmed until fresh hardware telemetry arrives.
            </p>
          )}
          {!isDemo &&
            (evaluator.currentState === 'DATA UNAVAILABLE' ||
              diagnostics.firebaseStatus === 'error' ||
              diagnostics.firebaseStatus === 'auth_required') && (
              <p className="text-xs text-[#fde68a]">
                {diagnostics.firebaseLastError ??
                  'No valid sensor readings received from Firebase yet. Verify database path and field mapping in Settings.'}
              </p>
            )}
          {pollError && (
            <p className="text-xs text-[#fca5a5]" role="alert">
              Poll failed: {pollError}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-5 border-t border-[#1d2d47] pt-3 lg:border-t-0 lg:pt-0">
          <div className="text-xs">
            <div className="text-[#8ea0b8]">Firebase</div>
            <div className={`mt-0.5 font-medium ${getFirebaseStatusColor(diagnostics.firebaseStatus)}`}>
              {isDemo ? 'Isolated (Demo)' : getFirebaseStatusLabel(diagnostics.firebaseStatus)}
            </div>
          </div>

          <div className="text-xs">
            <div className="text-[#8ea0b8]">Sensor Link</div>
            <div
              className={`mt-0.5 font-medium ${
                diagnostics.sensorOnline ? 'text-[#22c55e]' : 'text-[#94a3b8]'
              }`}
            >
              {diagnostics.sensorOnline ? 'Online' : 'Offline'}
            </div>
          </div>

          <div className="text-xs">
            <div className="text-[#8ea0b8]">Last Received</div>
            <div className="mt-0.5 font-mono text-[#f1f5f9] tabular-nums">
              {formatAgeSeconds(diagnostics.lastReadingAgeSeconds)}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleManualPoll()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#293d5f] bg-[#121e33] px-3 py-2 text-xs font-medium text-[#f1f5f9] hover:bg-[#172641] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            <span>{isDemo ? 'Step Demo' : 'Poll Now'}</span>
          </button>
        </div>
      </section>

      {/* Primary Water Level Focal Section + Key Metrics */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Dominant Focal Anchor: Water Level & Threshold Scale */}
        <section
          aria-label="Water level measurement"
          className="flex flex-col justify-between rounded-lg border border-[#1d2d47] bg-[#0d1626] p-6 xl:col-span-5"
        >
          <div>
            <div className="flex items-center justify-between gap-2 text-xs text-[#8ea0b8]">
              <span>Water Level</span>
              <span className="font-mono">
                {reading?.waterLevelSource === 'calculated'
                  ? `Calculated (H=${config.ultrasonicInstallHeightCm ?? 'N/A'} cm - dist)`
                  : reading?.waterLevelSource === 'direct'
                  ? 'Direct sensor field'
                  : config.ultrasonicInstallHeightCm === null
                  ? 'Reference height not set'
                  : 'Awaiting valid distance'}
              </span>
            </div>

            <div className="mt-4 flex items-baseline gap-2.5">
              <span
                className="font-mono text-5xl font-semibold tracking-tight tabular-nums"
                style={{ color: reading?.waterLevelCm !== null && reading?.waterLevelCm !== undefined ? '#f1f5f9' : '#64748b' }}
              >
                {levelInfo.primary}
              </span>
              {reading?.waterLevelCm !== null && reading?.waterLevelCm !== undefined && (
                <span className="font-mono text-lg text-[#8ea0b8]">{levelInfo.unitLabel}</span>
              )}
            </div>
            <div className="mt-1.5 text-xs font-mono text-[#8ea0b8] tabular-nums">
              {reading?.waterLevelCm !== null && reading?.waterLevelCm !== undefined
                ? `Equivalent: ${levelInfo.secondary}`
                : reading?.waterLevelNote ?? 'No valid ultrasonic or water level reading available'}
            </div>
          </div>

          {/* Threshold Progress Bar */}
          <div className="mt-8 space-y-2.5">
            <div className="relative h-3 w-full overflow-hidden rounded-sm bg-[#080f1c] border border-[#1d2d47]">
              {reading?.waterLevelCm !== null && reading?.waterLevelCm !== undefined && (
                <div
                  className="h-full transition-all duration-300"
                  style={{ width: `${currentPct}%`, backgroundColor: riskColor }}
                />
              )}
              <div
                className="absolute inset-y-0 w-0.5 bg-[#eab308]"
                style={{ left: `${warnPct}%` }}
                title={`Warning threshold: ${thresholds.warningWaterLevelCm} cm`}
              />
              <div
                className="absolute inset-y-0 w-0.5 bg-[#ef4444]"
                style={{ left: `${dangerPct}%` }}
                title={`Danger threshold: ${thresholds.dangerWaterLevelCm} cm`}
              />
            </div>

            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#8ea0b8]">
              <span>0 cm</span>
              <span className="text-[#eab308]">Warn {thresholds.warningWaterLevelCm} cm</span>
              <span className="text-[#ef4444]">Danger {thresholds.dangerWaterLevelCm} cm</span>
              <span>{Math.round(maxGaugeCm)} cm</span>
            </div>

            <div className="flex items-center justify-between border-t border-[#1d2d47] pt-3 text-xs text-[#8ea0b8]">
              <span>
                Hysteresis: <span className="font-mono text-[#cbd5e1]">{thresholds.hysteresisCm} cm</span>
                <span className="mx-2">·</span>
                Validation: <span className="font-mono text-[#cbd5e1]">{thresholds.consecutiveReadingsRequired} readings</span>
              </span>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="font-medium text-[#38bdf8] hover:text-[#7dd3fc] whitespace-nowrap"
              >
                Adjust
              </button>
            </div>
          </div>
        </section>

        {/* Secondary Real-Time Sensor Matrix */}
        <section
          aria-label="Sensor readings matrix"
          className="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-[#1d2d47] bg-[#1d2d47] sm:grid-cols-2 lg:grid-cols-3 xl:col-span-7"
        >
          <MetricCell
            label="Ultrasonic Distance"
            value={formatNumber(reading?.ultrasonicDistanceCm, 1)}
            unit={reading?.ultrasonicDistanceCm !== null && reading?.ultrasonicDistanceCm !== undefined ? 'cm' : ''}
            detail={
              config.ultrasonicInstallHeightCm
                ? `Ref height: ${config.ultrasonicInstallHeightCm} cm`
                : 'Ref height not configured'
            }
          />
          <MetricCell
            label="Water Flow Rate"
            value={formatNumber(reading?.flowRateLpm, 2)}
            unit={reading?.flowRateLpm !== null && reading?.flowRateLpm !== undefined ? 'L/min' : ''}
            detail={
              reading?.flowRateLpm !== null && reading?.flowRateLpm !== undefined
                ? 'Volumetric flow sensor'
                : 'Not reported'
            }
          />
          <MetricCell
            label="Total Water Volume"
            value={formatNumber(reading?.totalWaterL, 3)}
            unit={reading?.totalWaterL !== null && reading?.totalWaterL !== undefined ? 'L' : ''}
            detail={
              reading?.totalWaterL !== null && reading?.totalWaterL !== undefined
                ? 'Cumulative flow counter'
                : 'Not reported'
            }
          />
          <MetricCell
            label="Water Velocity"
            value={formatNumber(reading?.waterVelocityMs, 2)}
            unit={reading?.waterVelocityMs !== null && reading?.waterVelocityMs !== undefined ? 'm/s' : ''}
            detail={
              reading?.velocitySource === 'direct'
                ? 'Directly measured'
                : reading?.velocitySource === 'calculated_from_area'
                ? `Calibrated (${config.channelCrossSectionAreaM2} m²)`
                : 'Not measured (flow ≠ velocity)'
            }
          />
          <MetricCell
            label="RTC Date & Time"
            value={reading?.rtcDateTime ?? 'N/A'}
            monoSmall
            detail="DS3231 field clock"
          />
          <MetricCell
            label="GPS Coordinates"
            value={
              reading?.gpsValid && reading.latitude !== null && reading.longitude !== null
                ? `${reading.latitude.toFixed(5)}, ${reading.longitude.toFixed(5)}`
                : 'Waiting for GPS fix'
            }
            monoSmall
            detail={
              mapsLink ? (
                <span className="inline-flex flex-wrap items-center gap-x-2">
                  <a
                    href={mapsLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#38bdf8] hover:underline"
                  >
                    Google Maps
                  </a>
                  <span className="font-mono">
                    · Sat: {reading?.gpsSatellites ?? 'N/A'}
                  </span>
                </span>
              ) : (
                <span className="font-mono">
                  Satellites: {reading?.gpsSatellites ?? 'N/A'}
                </span>
              )
            }
          />
          <MetricCell
            label="LoRa Signal (SX1262)"
            value={
              reading?.loraRssiDbm !== null && reading?.loraRssiDbm !== undefined
                ? `${reading.loraRssiDbm}`
                : 'N/A'
            }
            unit={reading?.loraRssiDbm !== null && reading?.loraRssiDbm !== undefined ? 'dBm' : ''}
            detail={
              reading?.loraSnrDb !== null && reading?.loraSnrDb !== undefined
                ? `SNR ${reading.loraSnrDb} dB${reading.loraStatus ? ` · ${reading.loraStatus}` : ''}`
                : reading?.loraStatus ?? 'Signal strength not reported'
            }
          />
          <MetricCell
            label="12V Siren Status"
            value={reading?.sirenStatus ?? 'N/A'}
            valueTone={
              reading?.sirenStatus?.toUpperCase() === 'ON' ||
              reading?.sirenStatus?.toUpperCase() === 'ACTIVE'
                ? 'text-[#ef4444]'
                : undefined
            }
            detail={reading?.sirenStatus ? 'Reported by field node' : 'Status not provided'}
          />
          <MetricCell
            label="Status LEDs"
            value={reading?.ledStatus ?? 'N/A'}
            detail="Red / Yellow / Green indicator"
          />
          <div className="flex flex-col gap-2 bg-[#0d1626] px-4 py-3 sm:col-span-2 lg:col-span-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="text-xs text-[#8ea0b8]">Last Received Timestamp</div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-[#f1f5f9] tabular-nums">
                {formatDateTime(reading?.receivedAt ?? reading?.readingTimestamp)}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs font-mono text-[#8ea0b8] tabular-nums">
              <span>
                Station:{' '}
                <span className="text-[#cbd5e1]">{reading?.stationId ?? config.stationId}</span>
              </span>
              <span>
                Packet:{' '}
                <span className="text-[#cbd5e1]">
                  {reading?.packetId !== null && reading?.packetId !== undefined
                    ? `#${reading.packetId}`
                    : 'N/A'}
                </span>
              </span>
              <span>
                Freshness:{' '}
                <span className="text-[#cbd5e1]">
                  {formatAgeSeconds(diagnostics.lastReadingAgeSeconds)}
                </span>
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Live Trend Chart & Quick Operational Links */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section className="rounded-lg border border-[#1d2d47] bg-[#0d1626] p-5 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#1d2d47]">
            <div>
              <h2 className="text-sm font-semibold text-[#f1f5f9]">Water Level Trend (Last 24 Hours)</h2>
              <p className="mt-0.5 text-xs text-[#8ea0b8]">
                {isDemo
                  ? 'Displaying isolated demo session readings only.'
                  : 'Displaying actual recorded Firebase readings only.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#38bdf8] hover:text-[#7dd3fc] whitespace-nowrap"
            >
              <span>Full History & CSV</span>
              <ArrowRight size={13} />
            </button>
          </div>

          <div className="mt-4 h-64 w-full">
            {hasChartData ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid stroke="#1d2d47" strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="time"
                    stroke="#64748b"
                    tick={{ fill: '#8ea0b8', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                    minTickGap={28}
                  />
                  <YAxis
                    stroke="#64748b"
                    tick={{ fill: '#8ea0b8', fontSize: 11, fontFamily: 'IBM Plex Mono' }}
                    unit=" cm"
                    width={58}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#080f1c',
                      border: '1px solid #293d5f',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontFamily: 'IBM Plex Mono',
                      color: '#f1f5f9',
                    }}
                  />
                  <ReferenceLine
                    y={thresholds.warningWaterLevelCm}
                    stroke="#eab308"
                    strokeDasharray="4 4"
                    label={{ value: 'Warn', fill: '#eab308', fontSize: 11, position: 'insideTopRight' }}
                  />
                  <ReferenceLine
                    y={thresholds.dangerWaterLevelCm}
                    stroke="#ef4444"
                    strokeDasharray="4 4"
                    label={{ value: 'Danger', fill: '#ef4444', fontSize: 11, position: 'insideTopRight' }}
                  />
                  <Line
                    type="monotone"
                    dataKey="levelCm"
                    name="Water Level (cm)"
                    stroke="#38bdf8"
                    strokeWidth={2}
                    dot={false}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full flex-col items-center justify-center rounded-md border border-dashed border-[#293d5f] bg-[#080f1c] px-4 text-center">
                <Database size={22} className="text-[#64748b]" />
                <p className="mt-2.5 text-sm font-medium text-[#cbd5e1]">
                  No recorded water level readings yet
                </p>
                <p className="mt-1 max-w-md text-xs text-[#8ea0b8]">
                  In Live mode, charts populate exclusively from actual timestamped readings
                  received from your Firebase Realtime Database.
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Station Summary & Shortcuts */}
        <section className="flex flex-col justify-between gap-4 rounded-lg border border-[#1d2d47] bg-[#0d1626] p-5 xl:col-span-4">
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-[#f1f5f9] border-b border-[#1d2d47] pb-3">
              System Overview
            </h2>

            <div className="space-y-3 text-xs">
              <div className="flex items-start justify-between gap-3">
                <span className="text-[#8ea0b8]">Database Endpoint</span>
                <span className="font-mono text-right text-[#cbd5e1] break-all">
                  {diagnostics.firebaseDatabaseUrl}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-[#8ea0b8]">Data Path</span>
                <span className="font-mono text-[#cbd5e1]">{diagnostics.firebaseDataPath}</span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-[#8ea0b8]">Poll Interval</span>
                <span className="font-mono text-[#cbd5e1] tabular-nums">
                  Every {config.pollIntervalSeconds}s
                </span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-[#8ea0b8]">Recorded Alerts ({isDemo ? 'Demo' : 'Live'})</span>
                <span className="font-mono text-[#f1f5f9] tabular-nums">{alertCount}</span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <span className="text-[#8ea0b8]">FCM Push Alerts</span>
                <span
                  className={`font-medium ${
                    isDemo
                      ? 'text-[#eab308]'
                      : thresholds.enableFcmNotifications && snapshot.notificationReadiness.fcmServerConfigured
                      ? 'text-[#22c55e]'
                      : thresholds.enableFcmNotifications
                      ? 'text-[#38bdf8]'
                      : 'text-[#94a3b8]'
                  }`}
                >
                  {isDemo
                    ? 'Blocked (Demo)'
                    : thresholds.enableFcmNotifications
                    ? snapshot.notificationReadiness.fcmServerConfigured
                      ? 'Ready (FCM v1)'
                      : 'In-App Ready'
                    : 'Disabled'}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 border-t border-[#1d2d47] pt-4 sm:grid-cols-3 xl:grid-cols-1">
            <button
              type="button"
              onClick={() => onNavigate('map')}
              className="flex items-center justify-between rounded-md border border-[#293d5f] bg-[#121e33] px-3 py-2 text-xs font-medium text-[#f1f5f9] hover:bg-[#172641]"
            >
              <span className="inline-flex items-center gap-2">
                <MapPin size={14} className="text-[#38bdf8]" />
                View Live GPS Map
              </span>
              <ArrowRight size={13} className="text-[#8ea0b8]" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('alerts')}
              className="flex items-center justify-between rounded-md border border-[#293d5f] bg-[#121e33] px-3 py-2 text-xs font-medium text-[#f1f5f9] hover:bg-[#172641]"
            >
              <span className="inline-flex items-center gap-2">
                <AlertTriangle size={14} className="text-[#eab308]" />
                Flood Alert History
              </span>
              <ArrowRight size={13} className="text-[#8ea0b8]" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('devices')}
              className="flex items-center justify-between rounded-md border border-[#293d5f] bg-[#121e33] px-3 py-2 text-xs font-medium text-[#f1f5f9] hover:bg-[#172641]"
            >
              <span className="inline-flex items-center gap-2">
                <Radio size={14} className="text-[#22c55e]" />
                Field Node Diagnostics
              </span>
              <ArrowRight size={13} className="text-[#8ea0b8]" />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

interface MetricCellProps {
  label: string;
  value: string;
  unit?: string;
  detail: React.ReactNode;
  monoSmall?: boolean;
  valueTone?: string;
}

function MetricCell({
  label,
  value,
  unit,
  detail,
  monoSmall = false,
  valueTone,
}: MetricCellProps) {
  const isUnavailable = value === 'N/A' || value === 'Waiting for GPS fix';
  return (
    <div className="flex flex-col justify-between bg-[#0d1626] p-4">
      <div className="text-xs text-[#8ea0b8]">{label}</div>
      <div className="mt-2.5 flex items-baseline gap-1.5 min-w-0">
        <span
          className={`font-mono font-semibold tabular-nums break-words ${
            monoSmall ? 'text-sm leading-snug' : 'text-2xl leading-none'
          } ${valueTone ?? (isUnavailable ? 'text-[#64748b]' : 'text-[#f1f5f9]')}`}
        >
          {value}
        </span>
        {unit && <span className="font-mono text-xs text-[#8ea0b8] shrink-0">{unit}</span>}
      </div>
      <div className="mt-2 text-xs text-[#8ea0b8] truncate">{detail}</div>
    </div>
  );
}
