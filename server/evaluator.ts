import crypto from 'node:crypto';
import type {
  FirebaseConfig,
  FloodRiskState,
  OperatingMode,
  SensorReading,
  ThresholdConfig,
  ThresholdEvaluatorState,
} from '../src/shared/types.ts';

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function collectFlatKeys(obj: unknown, prefix = '', maxDepth = 4, out: string[] = []): string[] {
  if (!isPlainObject(obj) || maxDepth < 0) return out;
  for (const key of Object.keys(obj)) {
    if (out.length >= 60) break;
    const path = prefix ? `${prefix}.${key}` : key;
    const val = obj[key];
    if (isPlainObject(val)) {
      collectFlatKeys(val, path, maxDepth - 1, out);
    } else {
      out.push(path);
    }
  }
  return out;
}

export function getValueByPath(obj: unknown, path: string): unknown {
  if (!path || !obj || typeof obj !== 'object') return undefined;
  const segments = path.split('.').map((s) => s.trim()).filter(Boolean);
  if (segments.length === 0) return undefined;

  let current: unknown = obj;
  for (const seg of segments) {
    if (!isPlainObject(current)) return undefined;
    if (Object.prototype.hasOwnProperty.call(current, seg)) {
      current = current[seg];
    } else {
      const foundKey = Object.keys(current).find((k) => k.toLowerCase() === seg.toLowerCase());
      if (!foundKey) return undefined;
      current = current[foundKey];
    }
  }
  return current;
}

function findValueByCandidateKeys(obj: unknown, configuredPath: string, fallbacks: string[]): unknown {
  if (configuredPath.trim()) {
    const direct = getValueByPath(obj, configuredPath.trim());
    if (direct !== undefined && direct !== null && direct !== '') {
      return direct;
    }
  }
  for (const candidate of fallbacks) {
    const val = getValueByPath(obj, candidate);
    if (val !== undefined && val !== null && val !== '') {
      return val;
    }
  }
  return undefined;
}

function parseFiniteNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed || trimmed.toLowerCase() === 'nan' || trimmed.toLowerCase() === 'null' || trimmed === 'N/A') {
      return null;
    }
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseStringValue(val: unknown): string | null {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof val === 'boolean') return val ? 'ON' : 'OFF';
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  return null;
}

function parseTimestampMs(rawTimestamp: unknown, rtcDateTimeStr: string | null): number | null {
  if (typeof rawTimestamp === 'number' && Number.isFinite(rawTimestamp) && rawTimestamp > 0) {
    return rawTimestamp < 1e12 ? rawTimestamp * 1000 : rawTimestamp;
  }
  if (typeof rawTimestamp === 'string' && rawTimestamp.trim()) {
    const num = Number(rawTimestamp.trim());
    if (Number.isFinite(num) && num > 0) {
      return num < 1e12 ? num * 1000 : num;
    }
    const parsed = Date.parse(rawTimestamp.trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  if (rtcDateTimeStr) {
    const normalized = rtcDateTimeStr.replace(/\//g, '-');
    const parsed = Date.parse(normalized);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function resolveLatestRecordObject(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null;
  const keys = Object.keys(raw);
  if (keys.length === 0) return null;

  const hasScalarValues = keys.some((k) => !isPlainObject(raw[k]) && !Array.isArray(raw[k]));
  if (hasScalarValues) return raw;

  for (const preferred of ['latest', 'current', 'sensor', 'sensors', 'data', 'reading', 'readings', 'floodex']) {
    const found = keys.find((k) => k.toLowerCase() === preferred);
    if (found && isPlainObject(raw[found])) {
      const inner = resolveLatestRecordObject(raw[found]);
      if (inner) return inner;
    }
  }

  const objectKeys = keys.filter((k) => isPlainObject(raw[k]));
  if (objectKeys.length > 0) {
    const lastKey = objectKeys.sort()[objectKeys.length - 1];
    return resolveLatestRecordObject(raw[lastKey]);
  }
  return raw;
}

export function extractReadingFromFirebasePayload(
  rawPayload: unknown,
  config: FirebaseConfig,
  source: OperatingMode,
  receivedAtIso: string,
): {
  reading: SensorReading | null;
  keysDetected: string[];
  previewObject: Record<string, unknown> | null;
} {
  if (rawPayload === null || rawPayload === undefined) {
    return { reading: null, keysDetected: [], previewObject: null };
  }

  const keysDetected = collectFlatKeys(rawPayload);
  const record = resolveLatestRecordObject(rawPayload);
  if (!record) {
    return { reading: null, keysDetected, previewObject: null };
  }

  const m = config.fieldMapping;

  // 1. Ultrasonic distance (cm)
  const rawDist = findValueByCandidateKeys(record, m.distanceCm, [
    'distance_cm',
    'distanceCm',
    'distance',
    'ultrasonic_cm',
    'ultrasonic',
    'sensor_distance',
  ]);
  let ultrasonicDistanceCm = parseFiniteNumber(rawDist);
  if (ultrasonicDistanceCm !== null) {
    if (config.distanceUnit === 'm') {
      ultrasonicDistanceCm = ultrasonicDistanceCm * 100;
    }
    if (ultrasonicDistanceCm < 0 || ultrasonicDistanceCm > 5000) {
      ultrasonicDistanceCm = null;
    }
  }

  // 2. Water level: direct field, or calculated ONLY when ultrasonicInstallHeightCm is configured (> 0)
  const rawWaterLevel = findValueByCandidateKeys(record, m.waterLevelCm, [
    'water_level_cm',
    'waterLevelCm',
    'water_level',
    'waterLevel',
    'level_cm',
    'level',
  ]);
  let waterLevelCm: number | null = null;
  let waterLevelSource: SensorReading['waterLevelSource'] = 'unavailable';
  let waterLevelNote: string | null = null;

  const parsedDirectLevel = parseFiniteNumber(rawWaterLevel);
  if (parsedDirectLevel !== null && parsedDirectLevel >= 0 && parsedDirectLevel <= 5000) {
    waterLevelCm = Number(parsedDirectLevel.toFixed(2));
    waterLevelSource = 'direct';
  } else if (
    config.ultrasonicInstallHeightCm !== null &&
    config.ultrasonicInstallHeightCm > 0
  ) {
    if (ultrasonicDistanceCm !== null) {
      const computed = config.ultrasonicInstallHeightCm - ultrasonicDistanceCm;
      if (computed < 0) {
        waterLevelCm = null;
        waterLevelSource = 'unavailable';
        waterLevelNote = `Measured distance (${ultrasonicDistanceCm.toFixed(2)} cm) exceeds reference height (${config.ultrasonicInstallHeightCm} cm)`;
      } else {
        waterLevelCm = Number(computed.toFixed(2));
        waterLevelSource = 'calculated';
      }
    } else {
      waterLevelNote = 'Awaiting valid ultrasonic distance reading';
    }
  } else {
    waterLevelNote = 'Configure measured ultrasonic reference height in Settings';
  }

  // 3. Flow rate (L/min) & Total Water Volume (L)
  const rawFlow = findValueByCandidateKeys(record, m.flowRateLpm, [
    'flow_rate_lpm',
    'flowRateLpm',
    'flow_rate',
    'flowRate',
    'flow_lpm',
    'flow',
  ]);
  let flowRateLpm = parseFiniteNumber(rawFlow);
  if (flowRateLpm !== null && flowRateLpm < 0) {
    flowRateLpm = null;
  }

  const rawTotalVolume = findValueByCandidateKeys(record, m.totalWaterL, [
    'total_water_l',
    'totalWaterL',
    'total_volume_l',
    'total_l',
    'volume_l',
  ]);
  let totalWaterL = parseFiniteNumber(rawTotalVolume);
  if (totalWaterL !== null && totalWaterL < 0) {
    totalWaterL = null;
  }

  // 4. Water velocity (m/s) — NEVER treat volumetric flow rate as velocity without calibrated cross-sectional area
  const rawVelocity = findValueByCandidateKeys(record, m.velocityMs, [
    'velocity_ms',
    'velocityMs',
    'water_velocity',
    'waterVelocity',
    'velocity',
    'speed_ms',
  ]);
  let waterVelocityMs: number | null = null;
  let velocitySource: SensorReading['velocitySource'] = 'unavailable';
  const parsedVelocity = parseFiniteNumber(rawVelocity);
  if (parsedVelocity !== null && parsedVelocity >= 0 && parsedVelocity <= 50) {
    waterVelocityMs = Number(parsedVelocity.toFixed(3));
    velocitySource = 'direct';
  } else if (
    config.allowCalculatedVelocityFromFlow &&
    config.channelCrossSectionAreaM2 !== null &&
    config.channelCrossSectionAreaM2 > 0 &&
    flowRateLpm !== null
  ) {
    const flowM3s = flowRateLpm / 60000;
    waterVelocityMs = Number((flowM3s / config.channelCrossSectionAreaM2).toFixed(3));
    velocitySource = 'calculated_from_area';
  }

  // 5. RTC date & time (supports exact rtc_time ISO string from DS3231)
  const rawRtcDateTime = findValueByCandidateKeys(record, m.rtcDateTime, [
    'rtc_time',
    'rtc_datetime',
    'rtcDateTime',
    'datetime',
    'date_time',
    'rtc',
  ]);
  const rawRtcDate = findValueByCandidateKeys(record, m.rtcDate, ['rtc_date', 'rtcDate', 'date']);
  const rawRtcTime = findValueByCandidateKeys(record, m.rtcTime, ['rtc_time', 'rtcTime', 'time']);
  let rtcDateTime: string | null = null;
  const fullRtc = parseStringValue(rawRtcDateTime);
  if (fullRtc) {
    rtcDateTime = fullRtc;
  } else {
    const d = parseStringValue(rawRtcDate);
    const t = parseStringValue(rawRtcTime);
    if (d && t && d !== t) rtcDateTime = `${d} ${t}`;
    else if (d) rtcDateTime = d;
    else if (t) rtcDateTime = t;
  }

  // 6. Last Received Timestamp (prioritize received_at for freshness / staleness checks)
  const rawTs = findValueByCandidateKeys(record, m.timestamp, [
    'received_at',
    'receivedAt',
    'timestamp',
    'ts',
    'epoch',
    'updated_at',
    'updatedAt',
  ]);
  const parsedTsMs = parseTimestampMs(rawTs, rtcDateTime);
  const receivedMs = Date.parse(receivedAtIso);
  const readingTimestampMs = parsedTsMs ?? receivedMs;
  const readingTimestamp = parsedTsMs !== null ? new Date(parsedTsMs).toISOString() : null;

  // 7. GPS coordinates & satellites
  const rawLat = findValueByCandidateKeys(record, m.latitude, [
    'latitude',
    'lat',
    'gps_lat',
    'gps.lat',
    'gps.latitude',
  ]);
  const rawLng = findValueByCandidateKeys(record, m.longitude, [
    'longitude',
    'lng',
    'lon',
    'gps_lng',
    'gps_lon',
    'gps.lng',
    'gps.lon',
    'gps.longitude',
  ]);
  const rawSatellites = findValueByCandidateKeys(record, m.satellites, [
    'satellites',
    'sats',
    'gps_satellites',
    'gps.satellites',
  ]);
  const parsedLat = parseFiniteNumber(rawLat);
  const parsedLng = parseFiniteNumber(rawLng);
  const parsedSats = parseFiniteNumber(rawSatellites);
  const gpsSatellites =
    parsedSats !== null && parsedSats >= 0 && parsedSats <= 100
      ? Math.round(parsedSats)
      : null;
  const gpsValid =
    parsedLat !== null &&
    parsedLng !== null &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180 &&
    !(parsedLat === 0 && parsedLng === 0);

  // 8. LoRa RSSI/SNR, Station ID, Packet ID, Siren, LED & comm timestamps
  const loraRssiDbm = parseFiniteNumber(
    findValueByCandidateKeys(record, m.loraRssi, ['rssi', 'lora_rssi', 'loraRssi', 'lora.rssi']),
  );
  const loraSnrDb = parseFiniteNumber(
    findValueByCandidateKeys(record, m.loraSnr, ['snr', 'lora_snr', 'loraSnr', 'lora.snr']),
  );
  const loraStatus = parseStringValue(
    findValueByCandidateKeys(record, m.loraStatus, ['lora_status', 'loraStatus', 'lora.status']),
  );
  const sirenStatus = parseStringValue(
    findValueByCandidateKeys(record, m.sirenStatus, ['siren_status', 'sirenStatus', 'siren', 'alarm_status']),
  );
  const ledStatus = parseStringValue(
    findValueByCandidateKeys(record, m.ledStatus, ['led_status', 'ledStatus', 'led']),
  );
  const stationId = parseStringValue(
    findValueByCandidateKeys(record, m.stationId, ['station_id', 'stationId', 'node_id']),
  );
  const parsedPacket = parseFiniteNumber(
    findValueByCandidateKeys(record, m.packetId, ['packet_id', 'packetId', 'seq']),
  );
  const packetId = parsedPacket !== null ? Math.round(parsedPacket) : null;
  const stationName =
    parseStringValue(
      findValueByCandidateKeys(record, m.stationName, ['station_name', 'stationName', 'station']),
    ) ??
    stationId ??
    config.stationName;

  const rawTxSeen = findValueByCandidateKeys(record, m.transmitterLastSeen, [
    'tx_last_seen',
    'transmitter_last_seen',
    'txLastSeen',
  ]);
  const rawRxSeen = findValueByCandidateKeys(record, m.receiverLastSeen, [
    'received_at',
    'rx_last_seen',
    'receiver_last_seen',
    'rxLastSeen',
  ]);
  const txSeenMs = parseTimestampMs(rawTxSeen, null);
  const rxSeenMs = parseTimestampMs(rawRxSeen, null);
  const transmitterLastSeen = txSeenMs !== null ? new Date(txSeenMs).toISOString() : parseStringValue(rawTxSeen);
  const receiverLastSeen = rxSeenMs !== null ? new Date(rxSeenMs).toISOString() : parseStringValue(rawRxSeen);

  const previewObject: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record).slice(0, 30)) {
    if (typeof v === 'object' && v !== null) {
      previewObject[k] = '[object]';
    } else {
      previewObject[k] = v;
    }
  }

  const hasAnySensorValue =
    ultrasonicDistanceCm !== null ||
    waterLevelCm !== null ||
    waterVelocityMs !== null ||
    flowRateLpm !== null ||
    totalWaterL !== null ||
    gpsValid ||
    gpsSatellites !== null ||
    rtcDateTime !== null ||
    loraRssiDbm !== null ||
    loraSnrDb !== null ||
    packetId !== null ||
    sirenStatus !== null;

  if (!hasAnySensorValue) {
    return { reading: null, keysDetected, previewObject };
  }

  const reading: SensorReading = {
    id: crypto.randomUUID(),
    source,
    receivedAt: receivedAtIso,
    readingTimestamp,
    readingTimestampMs,
    stationName,
    stationId,
    packetId,
    ultrasonicDistanceCm:
      ultrasonicDistanceCm !== null ? Number(ultrasonicDistanceCm.toFixed(2)) : null,
    waterLevelCm,
    waterLevelSource,
    waterLevelNote,
    waterVelocityMs,
    velocitySource,
    flowRateLpm: flowRateLpm !== null ? Number(flowRateLpm.toFixed(3)) : null,
    totalWaterL: totalWaterL !== null ? Number(totalWaterL.toFixed(3)) : null,
    rtcDateTime,
    latitude: gpsValid ? Number((parsedLat as number).toFixed(6)) : null,
    longitude: gpsValid ? Number((parsedLng as number).toFixed(6)) : null,
    gpsSatellites,
    gpsValid,
    loraRssiDbm,
    loraSnrDb,
    loraStatus,
    sirenStatus,
    ledStatus,
    transmitterLastSeen,
    receiverLastSeen,
    rawPayloadAvailable: true,
    riskState: 'DATA UNAVAILABLE',
    triggeredMetric: null,
  };

  return { reading, keysDetected, previewObject };
}

export function classifyRawStateWithHysteresis(
  reading: SensorReading | null,
  thresholds: ThresholdConfig,
  previousState: FloodRiskState,
  offlineTimeoutSeconds: number,
  nowMs: number,
): { rawState: FloodRiskState; triggeredMetric: string | null } {
  if (!reading) {
    return { rawState: 'DATA UNAVAILABLE', triggeredMetric: null };
  }

  const ageSeconds = (nowMs - reading.readingTimestampMs) / 1000;
  if (ageSeconds > offlineTimeoutSeconds) {
    return { rawState: 'SENSOR OFFLINE', triggeredMetric: null };
  }

  const level = reading.waterLevelCm;
  const velocity = reading.waterVelocityMs;

  if (level === null && velocity === null) {
    return { rawState: 'DATA UNAVAILABLE', triggeredMetric: null };
  }

  const levelDangerThreshold =
    previousState === 'DANGER'
      ? Math.max(0, thresholds.dangerWaterLevelCm - thresholds.hysteresisCm)
      : thresholds.dangerWaterLevelCm;
  const velDangerThreshold =
    previousState === 'DANGER'
      ? Math.max(0, thresholds.dangerVelocityMs - thresholds.hysteresisMs)
      : thresholds.dangerVelocityMs;

  const levelDanger = level !== null && level >= levelDangerThreshold;
  const velDanger = velocity !== null && velocity >= velDangerThreshold;

  if (levelDanger || velDanger) {
    const reasons: string[] = [];
    if (levelDanger) reasons.push(`Water level ${level!.toFixed(1)} cm >= ${thresholds.dangerWaterLevelCm.toFixed(1)} cm`);
    if (velDanger) reasons.push(`Water velocity ${velocity!.toFixed(2)} m/s >= ${thresholds.dangerVelocityMs.toFixed(2)} m/s`);
    return { rawState: 'DANGER', triggeredMetric: reasons.join('; ') };
  }

  const applyWarnHyst = previousState === 'WARNING' || previousState === 'DANGER';
  const levelWarnThreshold = applyWarnHyst
    ? Math.max(0, thresholds.warningWaterLevelCm - thresholds.hysteresisCm)
    : thresholds.warningWaterLevelCm;
  const velWarnThreshold = applyWarnHyst
    ? Math.max(0, thresholds.warningVelocityMs - thresholds.hysteresisMs)
    : thresholds.warningVelocityMs;

  const levelWarn = level !== null && level >= levelWarnThreshold;
  const velWarn = velocity !== null && velocity >= velWarnThreshold;

  if (levelWarn || velWarn) {
    const reasons: string[] = [];
    if (levelWarn) reasons.push(`Water level ${level!.toFixed(1)} cm >= ${thresholds.warningWaterLevelCm.toFixed(1)} cm`);
    if (velWarn) reasons.push(`Water velocity ${velocity!.toFixed(2)} m/s >= ${thresholds.warningVelocityMs.toFixed(2)} m/s`);
    return { rawState: 'WARNING', triggeredMetric: reasons.join('; ') };
  }

  return { rawState: 'NORMAL', triggeredMetric: null };
}

export function stepThresholdEvaluator(
  evaluator: ThresholdEvaluatorState,
  reading: SensorReading | null,
  thresholds: ThresholdConfig,
  offlineTimeoutSeconds: number,
  nowMs: number,
): {
  nextEvaluator: ThresholdEvaluatorState;
  transitionedTo: FloodRiskState | null;
  triggeredMetric: string | null;
} {
  const required = Math.max(1, Math.min(10, Math.round(thresholds.consecutiveReadingsRequired)));
  const { rawState, triggeredMetric } = classifyRawStateWithHysteresis(
    reading,
    thresholds,
    evaluator.currentState,
    offlineTimeoutSeconds,
    nowMs,
  );

  if (rawState === 'SENSOR OFFLINE' || rawState === 'DATA UNAVAILABLE') {
    const changed = evaluator.currentState !== rawState;
    return {
      nextEvaluator: {
        ...evaluator,
        currentState: rawState,
        candidateState: null,
        consecutiveCount: 0,
        requiredCount: required,
        lastTransitionAt: changed ? new Date(nowMs).toISOString() : evaluator.lastTransitionAt,
      },
      transitionedTo: changed ? rawState : null,
      triggeredMetric: null,
    };
  }

  if (rawState === evaluator.currentState) {
    return {
      nextEvaluator: {
        ...evaluator,
        candidateState: null,
        consecutiveCount: 0,
        requiredCount: required,
      },
      transitionedTo: null,
      triggeredMetric,
    };
  }

  const nextCount = evaluator.candidateState === rawState ? evaluator.consecutiveCount + 1 : 1;
  if (nextCount >= required) {
    return {
      nextEvaluator: {
        ...evaluator,
        currentState: rawState,
        candidateState: null,
        consecutiveCount: 0,
        requiredCount: required,
        lastTransitionAt: new Date(nowMs).toISOString(),
      },
      transitionedTo: rawState,
      triggeredMetric,
    };
  }

  return {
    nextEvaluator: {
      ...evaluator,
      candidateState: rawState,
      consecutiveCount: nextCount,
      requiredCount: required,
    },
    transitionedTo: null,
    triggeredMetric,
  };
}

export function validateFirebaseRtdbUrl(rawUrl: string): { ok: boolean; normalized?: string; error?: string } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'Firebase Database URL must use HTTPS.' };
    }
    const host = parsed.hostname.toLowerCase();
    const isValidFirebaseHost =
      host.endsWith('.firebaseio.com') || host.endsWith('.firebasedatabase.app');
    if (!isValidFirebaseHost) {
      return {
        ok: false,
        error: 'URL host must be a valid Firebase Realtime Database domain (*.firebaseio.com or *.firebasedatabase.app).',
      };
    }
    return { ok: true, normalized: parsed.origin };
  } catch {
    return { ok: false, error: 'Invalid Firebase Database URL.' };
  }
}

export function sanitizeFirebasePath(rawPath: string): string {
  const cleaned = rawPath.trim().replace(/\.json$/i, '').replace(/\/+/g, '/');
  if (!cleaned || cleaned === '/') return '/';
  const withLead = cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  const withoutTrail = withLead.length > 1 && withLead.endsWith('/') ? withLead.slice(0, -1) : withLead;
  if (/[?#\\]/.test(withoutTrail) || withoutTrail.includes('..')) {
    return '/';
  }
  return withoutTrail;
}
