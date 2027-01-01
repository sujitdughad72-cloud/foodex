import { CheckCircle2, Radio, RefreshCw, Server, MinusCircle } from 'lucide-react';
import type { SystemStateSnapshot } from '../shared/types';
import {
  formatAgeSeconds,
  formatDateTime,
  getFirebaseStatusColor,
  getFirebaseStatusLabel,
} from '../lib/format';

interface DevicesViewProps {
  snapshot: SystemStateSnapshot;
  onRefresh: () => Promise<void>;
}

export function DevicesView({ snapshot, onRefresh }: DevicesViewProps) {
  const isDemo = snapshot.mode === 'demo';
  const diag = isDemo ? snapshot.demoDiagnostics : snapshot.liveDiagnostics;
  const reading = isDemo ? snapshot.demoLatest : snapshot.liveLatest;
  const config = snapshot.firebaseConfig;

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-[#1d2d47] bg-[#0d1626] p-5">
        <div>
          <h2 className="text-base font-semibold text-[#f1f5f9]">
            Hardware Nodes & Telemetry Bridge
          </h2>
          <p className="mt-1 text-xs text-[#8ea0b8]">
            Displays only hardware status and values actually reported by your field transmitter and
            receiver. Unreported metrics (such as battery voltage) are intentionally omitted.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#293d5f] bg-[#121e33] px-3 py-2 text-xs font-medium text-[#f1f5f9] hover:bg-[#172641] whitespace-nowrap"
        >
          <RefreshCw size={13} />
          <span>{isDemo ? 'Step Demo Reading' : 'Check Firebase Now'}</span>
        </button>
      </section>

      {/* Transmitter & Receiver Cards */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Field Transmitter Node */}
        <section className="rounded-lg border border-[#1d2d47] bg-[#0d1626] p-5">
          <div className="flex items-start justify-between gap-3 border-b border-[#1d2d47] pb-4">
            <div className="flex items-center gap-3">
              <Radio size={20} className="text-[#38bdf8] shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-[#f1f5f9]">
                  Field Monitoring Station (Transmitter)
                </h3>
                <p className="text-xs text-[#8ea0b8]">
                  XIAO ESP32-S3 · SX1262 LoRa TX · Solar Powered
                </p>
              </div>
            </div>
            <span
              className={`text-xs font-semibold ${
                diag.sensorOnline ? 'text-[#22c55e]' : 'text-[#94a3b8]'
              }`}
            >
              {diag.sensorOnline ? 'Online' : 'Offline / No Data'}
            </span>
          </div>

          <dl className="mt-4 divide-y divide-[#1d2d47] text-xs">
            <DiagRow
              label="Station Identifier"
              value={diag.stationIdReported ?? config.stationId}
              mono
            />
            <DiagRow
              label="Last Packet ID"
              value={diag.lastPacketId !== null ? `#${diag.lastPacketId}` : 'N/A'}
              mono
            />
            <DiagRow
              label="Last Communication"
              value={
                diag.transmitterLastComm
                  ? `${formatDateTime(diag.transmitterLastComm)} (${formatAgeSeconds(diag.lastReadingAgeSeconds)})`
                  : 'N/A'
              }
              mono
            />
            <AvailabilityRow label="Waterproof Ultrasonic Sensor" available={diag.ultrasonicAvailable} />
            <AvailabilityRow label="Water Flow Sensor (L/min)" available={diag.flowSensorAvailable} />
            <AvailabilityRow label="Total Water Volume (L)" available={diag.totalVolumeAvailable} />
            <AvailabilityRow label="Water Velocity (m/s)" available={diag.velocityAvailable} />
            <AvailabilityRow label="DS3231 RTC Module" available={diag.rtcAvailable} />
            <AvailabilityRow label="GPS Module Fix" available={diag.gpsAvailable} />
            <DiagRow
              label="GPS Satellites"
              value={diag.gpsSatellites !== null ? String(diag.gpsSatellites) : 'N/A'}
              mono
            />
            <DiagRow
              label="LoRa Status (when provided)"
              value={diag.loraStatus ?? 'Not provided'}
              mono
            />
            {diag.loraRssiDbm !== null && (
              <DiagRow label="LoRa RSSI" value={`${diag.loraRssiDbm} dBm`} mono />
            )}
            {diag.loraSnrDb !== null && (
              <DiagRow label="LoRa SNR" value={`${diag.loraSnrDb} dB`} mono />
            )}
          </dl>
        </section>

        {/* Receiver & Firebase Bridge */}
        <section className="rounded-lg border border-[#1d2d47] bg-[#0d1626] p-5">
          <div className="flex items-start justify-between gap-3 border-b border-[#1d2d47] pb-4">
            <div className="flex items-center gap-3">
              <Server size={20} className="text-[#38bdf8] shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-[#f1f5f9]">
                  Base Receiver & Firebase Bridge
                </h3>
                <p className="text-xs text-[#8ea0b8]">
                  SX1262 LoRa RX · ESP32 · 12V Siren & Status LEDs
                </p>
              </div>
            </div>
            <span className={`text-xs font-semibold ${getFirebaseStatusColor(diag.firebaseStatus)}`}>
              {isDemo ? 'Isolated (Demo)' : getFirebaseStatusLabel(diag.firebaseStatus)}
            </span>
          </div>

          <dl className="mt-4 divide-y divide-[#1d2d47] text-xs">
            <DiagRow
              label="Receiver Last Communication"
              value={diag.receiverLastComm ? formatDateTime(diag.receiverLastComm) : 'N/A'}
              mono
            />
            <DiagRow
              label="Firebase Connection"
              value={isDemo ? 'Demo Memory Buffer (Isolated)' : getFirebaseStatusLabel(diag.firebaseStatus)}
            />
            <DiagRow
              label="Last Backend Poll"
              value={diag.firebaseLastPollAt ? formatDateTime(diag.firebaseLastPollAt) : 'N/A'}
              mono
            />
            <DiagRow
              label="Database Path"
              value={diag.firebaseDataPath}
              mono
            />
            <DiagRow
              label="Server Auth Token"
              value={
                diag.firebaseAuthTokenConfigured
                  ? 'Configured via server env'
                  : 'Not set (unauthenticated read)'
              }
            />
            <DiagRow
              label="12V Siren Status (when provided)"
              value={diag.sirenAvailable ? (diag.sirenStatus ?? 'N/A') : 'Not provided'}
              mono
            />
            <DiagRow
              label="Status LEDs (Red/Yellow/Green)"
              value={diag.ledStatus ?? 'Not provided'}
              mono
            />
            {reading?.stationName && (
              <DiagRow label="Reported Station Name" value={reading.stationName} />
            )}
          </dl>
        </section>
      </div>

      {/* Detected Database Fields Inspector */}
      <section className="rounded-lg border border-[#1d2d47] bg-[#0d1626] p-5">
        <h3 className="text-sm font-semibold text-[#f1f5f9]">
          Detected Database Keys & Last Snapshot
        </h3>
        <p className="mt-1 text-xs text-[#8ea0b8]">
          Use these detected field names to configure your mapping in Settings without modifying
          your existing ESP32 firmware or database structure.
        </p>

        {diag.firebaseLastError && !isDemo && (
          <div className="mt-3 rounded border border-[#eab308]/40 bg-[#eab308]/10 px-3 py-2 text-xs text-[#fde68a]">
            {diag.firebaseLastError}
          </div>
        )}

        <div className="mt-4">
          <div className="text-xs text-[#8ea0b8] mb-2">Detected Keys:</div>
          {diag.rawKeysDetected.length > 0 ? (
            <div className="flex flex-wrap gap-x-3 gap-y-1.5 font-mono text-xs text-[#cbd5e1]">
              {diag.rawKeysDetected.map((k) => (
                <span key={k} className="text-[#7dd3fc]">
                  {k}
                </span>
              ))}
            </div>
          ) : (
            <div className="text-xs text-[#64748b]">No keys detected yet.</div>
          )}
        </div>

        {diag.rawSnapshotPreview && (
          <div className="mt-4">
            <div className="text-xs text-[#8ea0b8] mb-1.5">Latest Parsed Payload Preview:</div>
            <pre className="max-h-56 overflow-auto rounded border border-[#1d2d47] bg-[#080f1c] p-3 font-mono text-xs text-[#cbd5e1]">
              {JSON.stringify(diag.rawSnapshotPreview, null, 2)}
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}

function DiagRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between">
      <dt className="text-[#8ea0b8]">{label}</dt>
      <dd className={`text-[#f1f5f9] break-all sm:text-right ${mono ? 'font-mono tabular-nums' : ''}`}>
        {value}
      </dd>
    </div>
  );
}

function AvailabilityRow({
  label,
  available,
}: {
  label: string;
  available: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <dt className="text-[#8ea0b8]">{label}</dt>
      <dd
        className={`inline-flex items-center gap-1.5 font-medium ${
          available ? 'text-[#22c55e]' : 'text-[#94a3b8]'
        }`}
      >
        {available ? (
          <>
            <CheckCircle2 size={14} />
            <span>Receiving Data</span>
          </>
        ) : (
          <>
            <MinusCircle size={14} />
            <span>Unavailable</span>
          </>
        )}
      </dd>
    </div>
  );
}
