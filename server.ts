import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response } from 'express';
import {
  createSession,
  extractBearerToken,
  getAuthStatus,
  getEnvAdminPassword,
  hashPassword,
  requireAdmin,
  revokeSession,
  verifyPasswordHash,
  verifyPlainSecretTimingSafe,
} from './server/auth.ts';
import {
  extractReadingFromFirebasePayload,
  sanitizeFirebasePath,
  stepThresholdEvaluator,
  validateFirebaseRtdbUrl,
} from './server/evaluator.ts';
import { firebaseGetJson } from './server/firebaseHttp.ts';
import {
  dispatchFloodNotifications,
  getNotificationReadiness,
  getPublicFirebaseWebConfig,
  renderAlertMessage,
} from './server/notifications.ts';
import { isServerlessRuntime, loadStore, saveStore } from './server/store.ts';
import type {
  AlertSeverity,
  DemoScenarioState,
  DeviceDiagnostics,
  FirebaseConfig,
  FloodAlertEvent,
  MessageTemplates,
  NotificationSubscription,
  NotificationSubscriptionPublic,
  OperatingMode,
  SensorReading,
  SeverityPreference,
  SubscriberRole,
  SystemStateSnapshot,
  ThresholdConfig,
  ThresholdEvaluatorState,
} from './src/shared/types.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '512kb' }));

// Reject overly noisy or malformed JSON bodies cleanly
app.use((err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
  if (err && typeof err === 'object' && 'type' in err && err.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON request body.' });
    return;
  }
  next(err);
});

const store = loadStore();

// Separate live and demo runtime states (never mixed)
let liveLatest: SensorReading | null =
  store.liveReadings.length > 0 ? store.liveReadings[store.liveReadings.length - 1] : null;
let lastLiveFingerprint: string | null = null;

let liveEvaluator: ThresholdEvaluatorState = {
  currentState: liveLatest ? 'DATA UNAVAILABLE' : 'DATA UNAVAILABLE',
  candidateState: null,
  consecutiveCount: 0,
  requiredCount: store.thresholds.consecutiveReadingsRequired,
  lastTransitionAt: null,
  lastAlertAt: {},
};

let liveDiagnostics: DeviceDiagnostics = {
  firebaseStatus: 'disconnected',
  firebaseLastPollAt: null,
  firebaseLastError: null,
  firebaseAuthTokenConfigured: Boolean(process.env.FIREBASE_AUTH_TOKEN?.trim()),
  firebaseDatabaseUrl: store.firebaseConfig.databaseUrl,
  firebaseDataPath: store.firebaseConfig.dataPath,
  rawKeysDetected: [],
  rawSnapshotPreview: null,
  sensorOnline: false,
  lastReadingAgeSeconds: null,
  transmitterLastComm: null,
  receiverLastComm: null,
  gpsAvailable: false,
  gpsSatellites: null,
  ultrasonicAvailable: false,
  flowSensorAvailable: false,
  totalVolumeAvailable: false,
  velocityAvailable: false,
  rtcAvailable: false,
  loraAvailable: false,
  loraStatus: null,
  loraRssiDbm: null,
  loraSnrDb: null,
  sirenAvailable: false,
  sirenStatus: null,
  ledStatus: null,
  stationIdReported: null,
  lastPacketId: null,
};

// Demo mode completely isolated in memory (never written to liveReadings or liveAlerts)
let demoReadings: SensorReading[] = [];
let demoAlerts: FloodAlertEvent[] = [];
let demoLatest: SensorReading | null = null;
let demoScenario: DemoScenarioState = {
  activeScenario: 'normal',
  isPlaying: false,
  tickCount: 0,
};

let demoEvaluator: ThresholdEvaluatorState = {
  currentState: 'DATA UNAVAILABLE',
  candidateState: null,
  consecutiveCount: 0,
  requiredCount: store.thresholds.consecutiveReadingsRequired,
  lastTransitionAt: null,
  lastAlertAt: {},
};

let demoDiagnostics: DeviceDiagnostics = buildDiagnosticsFromReading(null, 'connected', null, null, [], null);

function buildDiagnosticsFromReading(
  reading: SensorReading | null,
  firebaseStatus: DeviceDiagnostics['firebaseStatus'],
  lastPollAt: string | null,
  lastError: string | null,
  rawKeysDetected: string[],
  rawSnapshotPreview: Record<string, unknown> | null,
): DeviceDiagnostics {
  const nowMs = Date.now();
  const ageSeconds = reading ? Math.max(0, Math.round((nowMs - reading.readingTimestampMs) / 1000)) : null;
  const sensorOnline = ageSeconds !== null && ageSeconds <= store.firebaseConfig.offlineTimeoutSeconds;

  return {
    firebaseStatus,
    firebaseLastPollAt: lastPollAt,
    firebaseLastError: lastError,
    firebaseAuthTokenConfigured: Boolean(process.env.FIREBASE_AUTH_TOKEN?.trim()),
    firebaseDatabaseUrl: store.firebaseConfig.databaseUrl,
    firebaseDataPath: store.firebaseConfig.dataPath,
    rawKeysDetected,
    rawSnapshotPreview,
    sensorOnline,
    lastReadingAgeSeconds: ageSeconds,
    transmitterLastComm: reading?.transmitterLastSeen ?? (reading ? reading.receivedAt : null),
    receiverLastComm: reading?.receiverLastSeen ?? (reading ? reading.receivedAt : null),
    gpsAvailable: Boolean(reading?.gpsValid),
    gpsSatellites: reading?.gpsSatellites ?? null,
    ultrasonicAvailable: reading?.ultrasonicDistanceCm !== null && reading?.ultrasonicDistanceCm !== undefined,
    flowSensorAvailable: reading?.flowRateLpm !== null && reading?.flowRateLpm !== undefined,
    totalVolumeAvailable: reading?.totalWaterL !== null && reading?.totalWaterL !== undefined,
    velocityAvailable: reading?.waterVelocityMs !== null && reading?.waterVelocityMs !== undefined,
    rtcAvailable: Boolean(reading?.rtcDateTime),
    loraAvailable:
      reading !== null &&
      (reading.loraRssiDbm !== null || reading.loraSnrDb !== null || reading.loraStatus !== null),
    loraStatus: reading?.loraStatus ?? null,
    loraRssiDbm: reading?.loraRssiDbm ?? null,
    loraSnrDb: reading?.loraSnrDb ?? null,
    sirenAvailable: reading !== null && reading.sirenStatus !== null,
    sirenStatus: reading?.sirenStatus ?? null,
    ledStatus: reading?.ledStatus ?? null,
    stationIdReported: reading?.stationId ?? null,
    lastPacketId: reading?.packetId ?? null,
  };
}

// Server-Sent Events clients
const sseClients = new Set<Response>();

function toPublicSubscription(sub: NotificationSubscription): NotificationSubscriptionPublic {
  const { fcmToken, ...rest } = sub;
  const trimmed = fcmToken.trim();
  return {
    ...rest,
    hasFcmToken: trimmed.length > 0,
    tokenPreview: trimmed.length > 12 ? `${trimmed.slice(0, 6)}...${trimmed.slice(-6)}` : trimmed ? 'Configured' : null,
  };
}

function buildSnapshot(): SystemStateSnapshot {
  const nowMs = Date.now();
  const liveAge = liveLatest ? Math.max(0, Math.round((nowMs - liveLatest.readingTimestampMs) / 1000)) : null;
  const demoAge = demoLatest ? Math.max(0, Math.round((nowMs - demoLatest.readingTimestampMs) / 1000)) : null;
  const activeAlertsSource = store.mode === 'demo' ? demoAlerts : store.liveAlerts;

  return {
    mode: store.mode,
    liveLatest,
    demoLatest,
    liveDiagnostics: {
      ...liveDiagnostics,
      lastReadingAgeSeconds: liveAge,
      sensorOnline: liveAge !== null && liveAge <= store.firebaseConfig.offlineTimeoutSeconds,
      firebaseAuthTokenConfigured: Boolean(process.env.FIREBASE_AUTH_TOKEN?.trim()),
      firebaseDatabaseUrl: store.firebaseConfig.databaseUrl,
      firebaseDataPath: store.firebaseConfig.dataPath,
    },
    demoDiagnostics: {
      ...demoDiagnostics,
      lastReadingAgeSeconds: demoAge,
      sensorOnline: demoAge !== null && demoAge <= store.firebaseConfig.offlineTimeoutSeconds,
      firebaseDatabaseUrl: 'isolated://demo-memory-buffer',
      firebaseDataPath: `/demo/${demoScenario.activeScenario}`,
    },
    liveEvaluator,
    demoEvaluator,
    liveAlertCount: store.liveAlerts.length,
    demoAlertCount: demoAlerts.length,
    liveHistoryCount: store.liveReadings.length,
    demoHistoryCount: demoReadings.length,
    recentAlerts: [...activeAlertsSource].reverse().slice(0, 20),
    firebaseConfig: store.firebaseConfig,
    thresholds: store.thresholds,
    subscriptions: store.subscriptions.map(toPublicSubscription),
    templates: store.templates,
    notificationReadiness: getNotificationReadiness(store.firebaseConfig),
    demoScenario,
    serverTime: new Date(nowMs).toISOString(),
  };
}

function broadcastSnapshot(): void {
  if (sseClients.size === 0) return;
  const payload = `data: ${JSON.stringify(buildSnapshot())}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

async function maybeCreateAlertEvent(options: {
  source: OperatingMode;
  severity: AlertSeverity;
  reading: SensorReading;
  triggeredMetric: string;
  evaluator: ThresholdEvaluatorState;
  dryRun?: boolean;
}): Promise<FloodAlertEvent | null> {
  const { source, severity, reading, triggeredMetric, evaluator, dryRun = false } = options;
  const nowMs = Date.now();
  const cooldownMs = Math.max(1, store.thresholds.alertCooldownMinutes) * 60 * 1000;
  const lastAlertIso = evaluator.lastAlertAt[severity];

  if (!dryRun && lastAlertIso) {
    const elapsed = nowMs - Date.parse(lastAlertIso);
    if (elapsed < cooldownMs) {
      return null;
    }
  }

  const { renderedMessage, instructions, mapsUrl } = renderAlertMessage(
    severity,
    reading,
    store.templates,
  );
  const event: FloodAlertEvent = {
    id: crypto.randomUUID(),
    source,
    eventKey: `${source}-${severity}-${Math.floor(nowMs / cooldownMs)}`,
    createdAt: new Date(nowMs).toISOString(),
    severity,
    stationName: reading.stationName,
    locationLat: reading.gpsValid ? reading.latitude : null,
    locationLng: reading.gpsValid ? reading.longitude : null,
    mapsUrl,
    thresholdExceeded: triggeredMetric,
    waterLevelCm: reading.waterLevelCm,
    waterVelocityMs: reading.waterVelocityMs,
    flowRateLpm: reading.flowRateLpm,
    renderedMessage,
    instructions,
    acknowledged: false,
    acknowledgedBy: null,
    acknowledgedAt: null,
    deliveries: [],
    dryRun: dryRun || source === 'demo',
  };

  event.deliveries = await dispatchFloodNotifications({
    event,
    subscriptions: store.subscriptions,
    firebaseConfig: store.firebaseConfig,
    mode: source,
    enableFcmNotifications: store.thresholds.enableFcmNotifications,
    dryRun,
  });

  if (!dryRun) {
    evaluator.lastAlertAt = { ...evaluator.lastAlertAt, [severity]: event.createdAt };
  }

  if (source === 'live') {
    store.liveAlerts.push(event);
    if (store.liveAlerts.length > 1000) {
      store.liveAlerts = store.liveAlerts.slice(-1000);
    }
    saveStore(store);
  } else {
    demoAlerts.push(event);
    if (demoAlerts.length > 500) {
      demoAlerts = demoAlerts.slice(-500);
    }
  }

  return event;
}

// Live Firebase RTDB Poller
let isPolling = false;
let pollTimer: NodeJS.Timeout | null = null;

async function pollFirebaseOnce(): Promise<void> {
  if (isPolling) return;
  isPolling = true;
  const pollIso = new Date().toISOString();
  const nowMs = Date.now();

  try {
    const validated = validateFirebaseRtdbUrl(store.firebaseConfig.databaseUrl);
    if (!validated.ok || !validated.normalized) {
      liveDiagnostics = buildDiagnosticsFromReading(
        liveLatest,
        'error',
        pollIso,
        validated.error ?? 'Invalid Firebase URL.',
        liveDiagnostics.rawKeysDetected,
        liveDiagnostics.rawSnapshotPreview,
      );
      broadcastSnapshot();
      return;
    }

    const cleanPath = sanitizeFirebasePath(store.firebaseConfig.dataPath);
    const jsonUrl = new URL(`${validated.normalized}${cleanPath === '/' ? '' : cleanPath}.json`);
    const serverToken = process.env.FIREBASE_AUTH_TOKEN?.trim();
    if (store.firebaseConfig.useServerAuthToken && serverToken) {
      jsonUrl.searchParams.set('auth', serverToken);
    }

    const resp = await firebaseGetJson(jsonUrl.toString(), 8000);

    if (resp.status === 401 || resp.status === 403) {
      let detail = 'Permission denied.';
      try {
        const parsedErr = JSON.parse(resp.body) as { error?: string };
        if (parsedErr.error) detail = parsedErr.error;
      } catch {
        // ignore JSON parse error
      }
      liveDiagnostics = buildDiagnosticsFromReading(
        liveLatest,
        'auth_required',
        pollIso,
        `Firebase HTTP ${resp.status}: ${detail} Set FIREBASE_AUTH_TOKEN in server Secrets and enable "Use server auth token" in Settings.`,
        [],
        null,
      );
      const step = stepThresholdEvaluator(
        liveEvaluator,
        liveLatest,
        store.thresholds,
        store.firebaseConfig.offlineTimeoutSeconds,
        nowMs,
      );
      liveEvaluator = step.nextEvaluator;
      broadcastSnapshot();
      return;
    }

    if (resp.status < 200 || resp.status >= 300) {
      liveDiagnostics = buildDiagnosticsFromReading(
        liveLatest,
        'error',
        pollIso,
        `Firebase HTTP ${resp.status}: ${resp.statusText || resp.body.slice(0, 120)}`,
        liveDiagnostics.rawKeysDetected,
        liveDiagnostics.rawSnapshotPreview,
      );
      const step = stepThresholdEvaluator(
        liveEvaluator,
        liveLatest,
        store.thresholds,
        store.firebaseConfig.offlineTimeoutSeconds,
        nowMs,
      );
      liveEvaluator = step.nextEvaluator;
      broadcastSnapshot();
      return;
    }

    const rawData: unknown = JSON.parse(resp.body);
    if (rawData === null) {
      liveDiagnostics = buildDiagnosticsFromReading(
        liveLatest,
        'empty',
        pollIso,
        `Path "${cleanPath}" returned null (no sensor data written yet).`,
        [],
        null,
      );
      const step = stepThresholdEvaluator(
        liveEvaluator,
        liveLatest,
        store.thresholds,
        store.firebaseConfig.offlineTimeoutSeconds,
        nowMs,
      );
      liveEvaluator = step.nextEvaluator;
      broadcastSnapshot();
      return;
    }

    const extracted = extractReadingFromFirebasePayload(
      rawData,
      store.firebaseConfig,
      'live',
      pollIso,
    );

    if (!extracted.reading) {
      liveDiagnostics = buildDiagnosticsFromReading(
        liveLatest,
        'connected',
        pollIso,
        'Database reachable, but no mapped sensor fields matched. Update Field Mapping in Settings using detected keys.',
        extracted.keysDetected,
        extracted.previewObject,
      );
      const step = stepThresholdEvaluator(
        liveEvaluator,
        liveLatest,
        store.thresholds,
        store.firebaseConfig.offlineTimeoutSeconds,
        nowMs,
      );
      liveEvaluator = step.nextEvaluator;
      broadcastSnapshot();
      return;
    }

    const reading = extracted.reading;
    const step = stepThresholdEvaluator(
      liveEvaluator,
      reading,
      store.thresholds,
      store.firebaseConfig.offlineTimeoutSeconds,
      nowMs,
    );
    liveEvaluator = step.nextEvaluator;
    reading.riskState = liveEvaluator.currentState;
    reading.triggeredMetric = step.triggeredMetric;

    liveLatest = reading;
    liveDiagnostics = buildDiagnosticsFromReading(
      reading,
      'connected',
      pollIso,
      null,
      extracted.keysDetected,
      extracted.previewObject,
    );

    // Record to history when reading fingerprint or packet_id changes, or at least every 60s
    const fingerprint = JSON.stringify([
      reading.packetId,
      reading.readingTimestamp,
      reading.rtcDateTime,
      reading.ultrasonicDistanceCm,
      reading.waterLevelCm,
      reading.waterVelocityMs,
      reading.flowRateLpm,
      reading.totalWaterL,
      reading.latitude,
      reading.longitude,
      reading.gpsSatellites,
      reading.loraRssiDbm,
      reading.loraSnrDb,
      reading.sirenStatus,
    ]);
    const lastSaved = store.liveReadings[store.liveReadings.length - 1];
    const shouldAppend =
      fingerprint !== lastLiveFingerprint ||
      !lastSaved ||
      nowMs - Date.parse(lastSaved.receivedAt) >= 60_000;

    if (shouldAppend) {
      lastLiveFingerprint = fingerprint;
      store.liveReadings.push(reading);
      if (store.liveReadings.length > 5000) {
        store.liveReadings = store.liveReadings.slice(-5000);
      }
      saveStore(store);
    }

    if (step.transitionedTo === 'DANGER' || step.transitionedTo === 'WARNING') {
      await maybeCreateAlertEvent({
        source: 'live',
        severity: step.transitionedTo,
        reading,
        triggeredMetric: step.triggeredMetric ?? `${step.transitionedTo} threshold exceeded`,
        evaluator: liveEvaluator,
      });
    }

    broadcastSnapshot();
  } catch (err) {
    const message =
      err instanceof Error
        ? err.name === 'AbortError'
          ? 'Request to Firebase timed out.'
          : err.message
        : 'Unable to reach Firebase Realtime Database.';
    liveDiagnostics = buildDiagnosticsFromReading(
      liveLatest,
      'error',
      pollIso,
      message,
      liveDiagnostics.rawKeysDetected,
      liveDiagnostics.rawSnapshotPreview,
    );
    const step = stepThresholdEvaluator(
      liveEvaluator,
      liveLatest,
      store.thresholds,
      store.firebaseConfig.offlineTimeoutSeconds,
      nowMs,
    );
    liveEvaluator = step.nextEvaluator;
    broadcastSnapshot();
  } finally {
    isPolling = false;
  }
}

let lastLivePollMs = 0;

async function ensureFreshLiveReading(maxAgeMs = 4000): Promise<void> {
  if (isServerlessRuntime) {
    if (!liveLatest || Date.now() - lastLivePollMs >= maxAgeMs) {
      await pollFirebaseOnce();
      lastLivePollMs = Date.now();
    }
    return;
  }
  if (!liveLatest && !liveDiagnostics.firebaseLastPollAt) {
    await pollFirebaseOnce();
    lastLivePollMs = Date.now();
  }
}

function restartPollScheduler(): void {
  if (isServerlessRuntime) return;
  if (pollTimer) clearInterval(pollTimer);
  const seconds = Math.max(2, Math.min(60, Math.round(store.firebaseConfig.pollIntervalSeconds || 5)));
  pollTimer = setInterval(() => {
    void pollFirebaseOnce();
  }, seconds * 1000);
}

// Isolated Demo Scenario Engine (explicitly labeled and segregated from live data)
let demoTimer: NodeJS.Timeout | null = null;

function formatRtc(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function generateDemoReading(scenario: string, tick: number): SensorReading {
  const now = new Date();
  const nowMs = now.getTime();
  const installHeight = store.firebaseConfig.ultrasonicInstallHeightCm ?? 300;
  const wave = Math.sin(tick / 3) * 3.2;

  let waterLevelCm: number | null = 72 + wave;
  let velocityMs: number | null = 0.72 + Math.sin(tick / 4) * 0.08;
  let flowRateLpm: number | null = 410 + Math.sin(tick / 3) * 18;
  let gpsValid = true;
  let lat: number | null = 18.52043 + Math.sin(tick / 12) * 0.00018;
  let lng: number | null = 73.856743 + Math.cos(tick / 12) * 0.00018;
  let readingTsMs = nowMs;
  let loraRssiDbm: number | null = -76 + Math.round(Math.sin(tick / 2) * 3);
  let loraSnrDb: number | null = 8.4;
  let loraStatus: string | null = 'OK';
  let sirenStatus: string | null = 'OFF';
  let ledStatus: string | null = 'GREEN';

  if (scenario === 'rising_warning') {
    waterLevelCm = Math.min(store.thresholds.dangerWaterLevelCm - 12, store.thresholds.warningWaterLevelCm + 14 + wave);
    velocityMs = store.thresholds.warningVelocityMs + 0.25 + Math.sin(tick / 3) * 0.1;
    flowRateLpm = 1280 + Math.sin(tick / 2) * 45;
    sirenStatus = 'OFF';
    ledStatus = 'YELLOW';
  } else if (scenario === 'flash_flood_danger') {
    waterLevelCm = store.thresholds.dangerWaterLevelCm + 28 + Math.abs(wave) * 1.4;
    velocityMs = store.thresholds.dangerVelocityMs + 0.65 + Math.abs(Math.sin(tick / 2)) * 0.2;
    flowRateLpm = 2940 + Math.sin(tick / 2) * 90;
    sirenStatus = 'ON';
    ledStatus = 'RED';
    loraRssiDbm = -89;
  } else if (scenario === 'gps_lost') {
    waterLevelCm = 94 + wave;
    velocityMs = 0.95;
    flowRateLpm = 560;
    gpsValid = false;
    lat = null;
    lng = null;
    ledStatus = 'GREEN';
  } else if (scenario === 'sensor_offline') {
    readingTsMs = nowMs - (store.firebaseConfig.offlineTimeoutSeconds + 180) * 1000;
    loraStatus = 'NO PACKET';
    loraRssiDbm = null;
    loraSnrDb = null;
  } else if (scenario === 'ultrasonic_only') {
    waterLevelCm = 108 + wave;
    velocityMs = null;
    flowRateLpm = 690;
    ledStatus = 'GREEN';
  }

  const distCm = waterLevelCm !== null ? Number(Math.max(0, installHeight - waterLevelCm).toFixed(2)) : null;
  const readingDate = new Date(readingTsMs);

  return {
    id: crypto.randomUUID(),
    source: 'demo',
    receivedAt: now.toISOString(),
    readingTimestamp: readingDate.toISOString(),
    readingTimestampMs: readingTsMs,
    stationName: 'DEMO River Gauge Station',
    stationId: 'DEMO-01',
    packetId: tick,
    ultrasonicDistanceCm: distCm,
    waterLevelCm: waterLevelCm !== null ? Number(waterLevelCm.toFixed(2)) : null,
    waterLevelSource: 'calculated',
    waterLevelNote: null,
    waterVelocityMs: velocityMs !== null ? Number(velocityMs.toFixed(3)) : null,
    velocitySource: velocityMs !== null ? 'direct' : 'unavailable',
    flowRateLpm: flowRateLpm !== null ? Number(flowRateLpm.toFixed(2)) : null,
    totalWaterL: Number((tick * 1.45).toFixed(3)),
    rtcDateTime: formatRtc(readingDate),
    latitude: lat !== null ? Number(lat.toFixed(6)) : null,
    longitude: lng !== null ? Number(lng.toFixed(6)) : null,
    gpsSatellites: gpsValid ? 7 : 0,
    gpsValid,
    loraRssiDbm,
    loraSnrDb,
    loraStatus,
    sirenStatus,
    ledStatus,
    transmitterLastSeen: readingDate.toISOString(),
    receiverLastSeen: readingDate.toISOString(),
    rawPayloadAvailable: true,
    riskState: 'NORMAL',
    triggeredMetric: null,
  };
}

async function emitDemoTick(): Promise<void> {
  demoScenario = { ...demoScenario, tickCount: demoScenario.tickCount + 1 };
  const reading = generateDemoReading(demoScenario.activeScenario, demoScenario.tickCount);
  const nowMs = Date.now();
  const step = stepThresholdEvaluator(
    demoEvaluator,
    reading,
    store.thresholds,
    store.firebaseConfig.offlineTimeoutSeconds,
    nowMs,
  );
  demoEvaluator = step.nextEvaluator;
  reading.riskState = demoEvaluator.currentState;
  reading.triggeredMetric = step.triggeredMetric;

  demoLatest = reading;
  demoReadings.push(reading);
  if (demoReadings.length > 600) {
    demoReadings = demoReadings.slice(-600);
  }
  demoDiagnostics = buildDiagnosticsFromReading(
    reading,
    'connected',
    new Date(nowMs).toISOString(),
    null,
    [
      'distance_cm',
      'flow_rate_lpm',
      'velocity_ms',
      'rtc_datetime',
      'latitude',
      'longitude',
      'lora_rssi',
      'siren_status',
    ],
    {
      distance_cm: reading.ultrasonicDistanceCm,
      flow_rate_lpm: reading.flowRateLpm,
      velocity_ms: reading.waterVelocityMs,
      rtc_datetime: reading.rtcDateTime,
      latitude: reading.latitude,
      longitude: reading.longitude,
      lora_rssi: reading.loraRssiDbm,
      siren_status: reading.sirenStatus,
    },
  );

  if (step.transitionedTo === 'DANGER' || step.transitionedTo === 'WARNING') {
    await maybeCreateAlertEvent({
      source: 'demo',
      severity: step.transitionedTo,
      reading,
      triggeredMetric: step.triggeredMetric ?? `${step.transitionedTo} threshold exceeded`,
      evaluator: demoEvaluator,
      dryRun: true,
    });
  }

  broadcastSnapshot();
}

function seedDemoBaseline(): void {
  if (demoReadings.length > 0) return;
  const nowMs = Date.now();
  const points = 24;
  for (let i = points; i >= 1; i--) {
    const r = generateDemoReading('normal', points - i);
    const tsMs = nowMs - i * 2.5 * 60 * 1000;
    r.readingTimestampMs = tsMs;
    r.readingTimestamp = new Date(tsMs).toISOString();
    r.receivedAt = new Date(tsMs).toISOString();
    r.rtcDateTime = formatRtc(new Date(tsMs));
    r.riskState = 'NORMAL';
    demoReadings.push(r);
  }
  demoLatest = demoReadings[demoReadings.length - 1] ?? null;
  demoEvaluator = {
    ...demoEvaluator,
    currentState: demoLatest ? 'NORMAL' : 'DATA UNAVAILABLE',
    candidateState: null,
    consecutiveCount: 0,
    requiredCount: store.thresholds.consecutiveReadingsRequired,
  };
  demoDiagnostics = buildDiagnosticsFromReading(
    demoLatest,
    'connected',
    new Date(nowMs).toISOString(),
    null,
    ['distance_cm', 'flow_rate_lpm', 'velocity_ms', 'rtc_datetime', 'latitude', 'longitude', 'lora_rssi', 'siren_status'],
    null,
  );
}

function setDemoPlayback(playing: boolean): void {
  if (demoTimer) {
    clearInterval(demoTimer);
    demoTimer = null;
  }
  demoScenario = { ...demoScenario, isPlaying: playing };
  if (playing && !isServerlessRuntime) {
    demoTimer = setInterval(() => {
      void emitDemoTick();
    }, 3000);
  }
}

// =====================================
// API Routes
// =====================================

app.get('/api/health', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ok: true,
    runtime: isServerlessRuntime ? 'vercel-serverless' : 'node-server',
    firebaseDatabaseUrl: store.firebaseConfig.databaseUrl,
    dataPath: store.firebaseConfig.dataPath,
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/state', async (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  await ensureFreshLiveReading();
  res.json(buildSnapshot());
});

app.get('/api/config/public', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(getPublicFirebaseWebConfig(store.firebaseConfig.databaseUrl));
});

app.get('/api/stream', async (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  await ensureFreshLiveReading();
  res.write(`retry: 5000\n`);
  res.write(`data: ${JSON.stringify(buildSnapshot())}\n\n`);

  // Serverless functions cannot hold open long-lived SSE sockets; close cleanly after sending
  // the fresh snapshot so clients seamlessly continue via 5-second HTTP polling.
  if (isServerlessRuntime) {
    res.end();
    return;
  }

  sseClients.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': keep-alive\n\n');
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
});

// Authentication Routes
app.get('/api/auth/status', (req: Request, res: Response) => {
  res.json(getAuthStatus(req, store.adminPasswordHash));
});

app.post('/api/auth/setup', (req: Request, res: Response) => {
  const envPass = getEnvAdminPassword();
  if (envPass) {
    res.status(409).json({ error: 'Admin password is managed by server environment configuration.' });
    return;
  }
  if (store.adminPasswordHash) {
    res.status(409).json({ error: 'Admin password has already been claimed. Please sign in.' });
    return;
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }
  store.adminPasswordHash = hashPassword(password);
  saveStore(store);
  const token = createSession('admin');
  res.status(201).json({ token, username: 'admin' });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password) {
    res.status(400).json({ error: 'Password is required.' });
    return;
  }
  const envPass = getEnvAdminPassword();
  let valid = false;
  if (envPass) {
    valid = verifyPlainSecretTimingSafe(password, envPass);
  } else if (store.adminPasswordHash) {
    valid = verifyPasswordHash(password, store.adminPasswordHash);
  } else {
    res.status(409).json({ error: 'First-run setup required before login.' });
    return;
  }
  if (!valid) {
    res.status(401).json({ error: 'Invalid administrator password.' });
    return;
  }
  const token = createSession('admin');
  res.json({ token, username: 'admin' });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  if (token) revokeSession(token);
  res.json({ ok: true });
});

// Operating Mode Switch (Live vs Demo)
app.post('/api/mode', (req: Request, res: Response) => {
  const mode = req.body?.mode;
  if (mode !== 'live' && mode !== 'demo') {
    res.status(400).json({ error: 'Mode must be "live" or "demo".' });
    return;
  }
  store.mode = mode;
  saveStore(store);
  if (mode === 'demo') {
    seedDemoBaseline();
  } else {
    setDemoPlayback(false);
    void pollFirebaseOnce();
  }
  broadcastSnapshot();
  res.json({ mode: store.mode });
});

// Demo Controls (strictly isolated from live data)
app.post('/api/demo/scenario', async (req: Request, res: Response) => {
  const allowed = [
    'normal',
    'rising_warning',
    'flash_flood_danger',
    'gps_lost',
    'sensor_offline',
    'ultrasonic_only',
  ];
  const scenario = typeof req.body?.scenario === 'string' ? req.body.scenario : '';
  if (!allowed.includes(scenario)) {
    res.status(400).json({ error: 'Unsupported demo scenario.' });
    return;
  }
  seedDemoBaseline();
  demoScenario = { ...demoScenario, activeScenario: scenario };
  if (typeof req.body?.isPlaying === 'boolean') {
    setDemoPlayback(req.body.isPlaying);
  }
  // Emit one immediate sample so user sees scenario response immediately
  await emitDemoTick();
  res.json(buildSnapshot());
});

app.post('/api/demo/step', async (_req: Request, res: Response) => {
  seedDemoBaseline();
  await emitDemoTick();
  res.json(buildSnapshot());
});

app.post('/api/demo/reset', (_req: Request, res: Response) => {
  setDemoPlayback(false);
  demoReadings = [];
  demoAlerts = [];
  demoLatest = null;
  demoScenario = { activeScenario: 'normal', isPlaying: false, tickCount: 0 };
  demoEvaluator = {
    currentState: 'DATA UNAVAILABLE',
    candidateState: null,
    consecutiveCount: 0,
    requiredCount: store.thresholds.consecutiveReadingsRequired,
    lastTransitionAt: null,
    lastAlertAt: {},
  };
  seedDemoBaseline();
  broadcastSnapshot();
  res.json(buildSnapshot());
});

// Manual Firebase Poll Refresh
app.post('/api/live/poll', async (_req: Request, res: Response) => {
  await pollFirebaseOnce();
  res.json(buildSnapshot());
});

// History & CSV Export
function filterReadingsByRange(readings: SensorReading[], query: Request['query']): SensorReading[] {
  const range = typeof query.range === 'string' ? query.range : '24h';
  const nowMs = Date.now();
  let fromMs = 0;
  let toMs = nowMs + 60_000;

  if (range === '1h') {
    fromMs = nowMs - 60 * 60 * 1000;
  } else if (range === '24h') {
    fromMs = nowMs - 24 * 60 * 60 * 1000;
  } else if (range === '7d') {
    fromMs = nowMs - 7 * 24 * 60 * 60 * 1000;
  } else if (range === 'custom') {
    const f = typeof query.from === 'string' ? Date.parse(query.from) : NaN;
    const t = typeof query.to === 'string' ? Date.parse(query.to) : NaN;
    if (Number.isFinite(f)) fromMs = f;
    if (Number.isFinite(t)) toMs = t;
  }
  return readings.filter((r) => r.readingTimestampMs >= fromMs && r.readingTimestampMs <= toMs);
}

app.get('/api/history', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const mode: OperatingMode = req.query.mode === 'demo' ? 'demo' : 'live';
  if (mode === 'live') {
    await ensureFreshLiveReading();
  }
  const source = mode === 'demo' ? demoReadings : store.liveReadings;
  const filtered = filterReadingsByRange(source, req.query);
  res.json({ mode, readings: filtered });
});

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  // Neutralize formula injection in spreadsheet tools
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

app.get('/api/history/export', (req: Request, res: Response) => {
  const mode: OperatingMode = req.query.mode === 'demo' ? 'demo' : 'live';
  const source = mode === 'demo' ? demoReadings : store.liveReadings;
  const filtered = filterReadingsByRange(source, req.query);

  const headers = [
    'received_at',
    'reading_timestamp',
    'rtc_time',
    'station_id',
    'packet_id',
    'station_name',
    'source',
    'water_level_cm',
    'water_level_m',
    'water_level_source',
    'ultrasonic_distance_cm',
    'water_velocity_ms',
    'velocity_source',
    'flow_rate_lpm',
    'total_water_l',
    'latitude',
    'longitude',
    'satellites',
    'rssi',
    'snr',
    'siren_status',
    'risk_state',
  ];

  const rows = filtered.map((r) =>
    [
      r.receivedAt,
      r.readingTimestamp ?? '',
      r.rtcDateTime ?? '',
      r.stationId ?? '',
      r.packetId ?? '',
      r.stationName,
      r.source,
      r.waterLevelCm ?? '',
      r.waterLevelCm !== null ? (r.waterLevelCm / 100).toFixed(3) : '',
      r.waterLevelSource,
      r.ultrasonicDistanceCm ?? '',
      r.waterVelocityMs ?? '',
      r.velocitySource,
      r.flowRateLpm ?? '',
      r.totalWaterL ?? '',
      r.latitude ?? '',
      r.longitude ?? '',
      r.gpsSatellites ?? '',
      r.loraRssiDbm ?? '',
      r.loraSnrDb ?? '',
      r.sirenStatus ?? '',
      r.riskState,
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  const csv = [headers.join(','), ...rows].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="floodex-${mode}-history-${new Date().toISOString().slice(0, 10)}.csv"`,
  );
  res.send(csv);
});

// Alerts Routes
app.get('/api/alerts', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const mode: OperatingMode = req.query.mode === 'demo' ? 'demo' : 'live';
  if (mode === 'live') {
    await ensureFreshLiveReading();
  }
  const source = mode === 'demo' ? demoAlerts : store.liveAlerts;
  const alerts = [...source].reverse();
  res.json({ mode, alerts });
});

app.post('/api/alerts/:id/acknowledge', requireAdmin, (req: Request, res: Response) => {
  const id = req.params.id;
  const mode: OperatingMode = req.body?.mode === 'demo' ? 'demo' : 'live';
  const list = mode === 'demo' ? demoAlerts : store.liveAlerts;
  const found = list.find((a) => a.id === id);
  if (!found) {
    res.status(404).json({ error: 'Alert event not found.' });
    return;
  }
  found.acknowledged = true;
  found.acknowledgedAt = new Date().toISOString();
  found.acknowledgedBy = (req as Request & { adminUser?: string }).adminUser ?? 'admin';
  if (mode === 'live') saveStore(store);
  broadcastSnapshot();
  res.json({ alert: found });
});

// Privileged Admin Preview Alert (NEVER dispatches real external emergency notifications)
app.post('/api/alerts/test-preview', requireAdmin, async (req: Request, res: Response) => {
  const severity: AlertSeverity = req.body?.severity === 'WARNING' ? 'WARNING' : 'DANGER';
  const mode: OperatingMode = req.body?.mode === 'demo' ? 'demo' : 'live';
  const latest = mode === 'demo' ? demoLatest : liveLatest;
  const sampleReading: SensorReading = latest ?? {
    id: crypto.randomUUID(),
    source: mode,
    receivedAt: new Date().toISOString(),
    readingTimestamp: null,
    readingTimestampMs: Date.now(),
    stationName: store.firebaseConfig.stationName,
    stationId: store.firebaseConfig.stationId,
    packetId: null,
    ultrasonicDistanceCm: null,
    waterLevelCm: null,
    waterLevelSource: 'unavailable',
    waterLevelNote: null,
    waterVelocityMs: null,
    velocitySource: 'unavailable',
    flowRateLpm: null,
    totalWaterL: null,
    rtcDateTime: null,
    latitude: null,
    longitude: null,
    gpsSatellites: null,
    gpsValid: false,
    loraRssiDbm: null,
    loraSnrDb: null,
    loraStatus: null,
    sirenStatus: null,
    ledStatus: null,
    transmitterLastSeen: null,
    receiverLastSeen: null,
    rawPayloadAvailable: false,
    riskState: 'DATA UNAVAILABLE',
    triggeredMetric: null,
  };
  const { renderedMessage, instructions, mapsUrl } = renderAlertMessage(
    severity,
    sampleReading,
    store.templates,
  );
  res.json({
    severity,
    renderedMessage,
    instructions,
    mapsUrl,
    dryRun: true,
    note: 'Preview only. No external emergency notifications were dispatched.',
  });
});

// Admin-Protected Configuration Routes
app.put('/api/settings/firebase', requireAdmin, async (req: Request, res: Response) => {
  const body = req.body as Partial<FirebaseConfig>;
  const rawUrl = typeof body.databaseUrl === 'string' ? body.databaseUrl : store.firebaseConfig.databaseUrl;
  const validated = validateFirebaseRtdbUrl(rawUrl);
  if (!validated.ok || !validated.normalized) {
    res.status(400).json({ error: validated.error ?? 'Invalid Firebase URL.' });
    return;
  }

  const rawHeight = body.ultrasonicInstallHeightCm;
  let nextHeight: number | null;
  if (rawHeight === null || (rawHeight as unknown) === '' || rawHeight === 0) {
    nextHeight = null;
  } else if (rawHeight === undefined) {
    nextHeight = store.firebaseConfig.ultrasonicInstallHeightCm;
  } else {
    nextHeight = Number(rawHeight);
  }
  if (nextHeight !== null && (!Number.isFinite(nextHeight) || nextHeight <= 0 || nextHeight > 5000)) {
    res.status(400).json({ error: 'Ultrasonic reference height must be between 1 and 5000 cm.' });
    return;
  }

  const nextArea =
    body.channelCrossSectionAreaM2 === null || body.channelCrossSectionAreaM2 === undefined || String(body.channelCrossSectionAreaM2) === ''
      ? null
      : Number(body.channelCrossSectionAreaM2);
  if (nextArea !== null && (!Number.isFinite(nextArea) || nextArea <= 0 || nextArea > 10000)) {
    res.status(400).json({ error: 'Channel cross-sectional area must be a positive number in m².' });
    return;
  }

  const pollInterval = Math.max(2, Math.min(60, Math.round(Number(body.pollIntervalSeconds ?? store.firebaseConfig.pollIntervalSeconds))));
  const offlineTimeout = Math.max(15, Math.min(3600, Math.round(Number(body.offlineTimeoutSeconds ?? store.firebaseConfig.offlineTimeoutSeconds))));

  store.firebaseConfig = {
    ...store.firebaseConfig,
    databaseUrl: validated.normalized,
    dataPath: sanitizeFirebasePath(typeof body.dataPath === 'string' ? body.dataPath : store.firebaseConfig.dataPath),
    historyPath: typeof body.historyPath === 'string' ? sanitizeFirebasePath(body.historyPath) : store.firebaseConfig.historyPath,
    alertsPath: sanitizeFirebasePath(
      typeof body.alertsPath === 'string' && body.alertsPath.trim()
        ? body.alertsPath
        : store.firebaseConfig.alertsPath,
    ),
    publishAlertsToRtdb:
      typeof body.publishAlertsToRtdb === 'boolean'
        ? body.publishAlertsToRtdb
        : store.firebaseConfig.publishAlertsToRtdb,
    pollIntervalSeconds: pollInterval,
    offlineTimeoutSeconds: offlineTimeout,
    useServerAuthToken: Boolean(body.useServerAuthToken ?? store.firebaseConfig.useServerAuthToken),
    stationName:
      typeof body.stationName === 'string' && body.stationName.trim()
        ? body.stationName.trim().slice(0, 100)
        : store.firebaseConfig.stationName,
    stationId:
      typeof body.stationId === 'string' && body.stationId.trim()
        ? body.stationId.trim().slice(0, 60)
        : store.firebaseConfig.stationId,
    ultrasonicInstallHeightCm: nextHeight,
    distanceUnit: body.distanceUnit === 'm' ? 'm' : 'cm',
    waterLevelDisplayUnit: body.waterLevelDisplayUnit === 'm' ? 'm' : 'cm',
    channelCrossSectionAreaM2: nextArea,
    allowCalculatedVelocityFromFlow: Boolean(body.allowCalculatedVelocityFromFlow),
    fieldMapping: {
      ...store.firebaseConfig.fieldMapping,
      ...(body.fieldMapping ?? {}),
    },
  };

  saveStore(store);
  restartPollScheduler();
  await pollFirebaseOnce();
  res.json({ firebaseConfig: store.firebaseConfig });
});

app.put('/api/settings/thresholds', requireAdmin, (req: Request, res: Response) => {
  const b = req.body as Partial<ThresholdConfig>;
  const warnLevel = Number(b.warningWaterLevelCm);
  const dangerLevel = Number(b.dangerWaterLevelCm);
  const warnVel = Number(b.warningVelocityMs);
  const dangerVel = Number(b.dangerVelocityMs);
  const hystCm = Number(b.hysteresisCm);
  const hystMs = Number(b.hysteresisMs);
  const consec = Math.round(Number(b.consecutiveReadingsRequired));
  const cooldown = Math.round(Number(b.alertCooldownMinutes));

  if (!Number.isFinite(warnLevel) || !Number.isFinite(dangerLevel) || warnLevel < 0 || dangerLevel <= warnLevel) {
    res.status(400).json({ error: 'Danger water level must be greater than warning water level (cm).' });
    return;
  }
  if (!Number.isFinite(warnVel) || !Number.isFinite(dangerVel) || warnVel < 0 || dangerVel <= warnVel) {
    res.status(400).json({ error: 'Danger water velocity must be greater than warning water velocity (m/s).' });
    return;
  }
  if (!Number.isFinite(hystCm) || hystCm < 0 || hystCm > warnLevel) {
    res.status(400).json({ error: 'Water level hysteresis must be between 0 and the warning threshold.' });
    return;
  }
  if (!Number.isFinite(hystMs) || hystMs < 0 || hystMs > warnVel) {
    res.status(400).json({ error: 'Velocity hysteresis must be between 0 and the warning threshold.' });
    return;
  }
  if (!Number.isFinite(consec) || consec < 1 || consec > 10) {
    res.status(400).json({ error: 'Consecutive readings required must be between 1 and 10.' });
    return;
  }
  if (!Number.isFinite(cooldown) || cooldown < 1 || cooldown > 1440) {
    res.status(400).json({ error: 'Alert cooldown must be between 1 and 1440 minutes.' });
    return;
  }

  store.thresholds = {
    warningWaterLevelCm: warnLevel,
    dangerWaterLevelCm: dangerLevel,
    warningVelocityMs: warnVel,
    dangerVelocityMs: dangerVel,
    hysteresisCm: hystCm,
    hysteresisMs: hystMs,
    consecutiveReadingsRequired: consec,
    alertCooldownMinutes: cooldown,
    enableFcmNotifications: Boolean(b.enableFcmNotifications),
  };
  liveEvaluator = { ...liveEvaluator, requiredCount: consec };
  demoEvaluator = { ...demoEvaluator, requiredCount: consec };
  saveStore(store);
  broadcastSnapshot();
  res.json({ thresholds: store.thresholds });
});

app.put('/api/settings/templates', requireAdmin, (req: Request, res: Response) => {
  const b = req.body as Partial<MessageTemplates>;
  store.templates = {
    warningTemplate:
      typeof b.warningTemplate === 'string' && b.warningTemplate.trim()
        ? b.warningTemplate.slice(0, 1200)
        : store.templates.warningTemplate,
    dangerTemplate:
      typeof b.dangerTemplate === 'string' && b.dangerTemplate.trim()
        ? b.dangerTemplate.slice(0, 1200)
        : store.templates.dangerTemplate,
    warningInstructions:
      typeof b.warningInstructions === 'string' && b.warningInstructions.trim()
        ? b.warningInstructions.slice(0, 500)
        : store.templates.warningInstructions,
    dangerInstructions:
      typeof b.dangerInstructions === 'string' && b.dangerInstructions.trim()
        ? b.dangerInstructions.slice(0, 500)
        : store.templates.dangerInstructions,
  };
  saveStore(store);
  broadcastSnapshot();
  res.json({ templates: store.templates });
});

const ALLOWED_ROLES: SubscriberRole[] = ['registered_user', 'government_official'];
const ALLOWED_PREFS: SeverityPreference[] = ['warning_and_danger', 'danger_only'];

// Self-subscription route for mobile/browser users and officials registering their device.
// Government official status always requires Admin approval before live FCM dispatch.
app.post('/api/subscriptions/register', (req: Request, res: Response) => {
  const b = req.body as Partial<NotificationSubscription>;
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Name or device label is required.' });
    return;
  }
  const role: SubscriberRole = ALLOWED_ROLES.includes(b.role as SubscriberRole)
    ? (b.role as SubscriberRole)
    : 'registered_user';
  const severityPreference: SeverityPreference = ALLOWED_PREFS.includes(
    b.severityPreference as SeverityPreference,
  )
    ? (b.severityPreference as SeverityPreference)
    : 'warning_and_danger';
  const fcmToken = typeof b.fcmToken === 'string' ? b.fcmToken.trim().slice(0, 4096) : '';
  const deviceLabel =
    typeof b.deviceLabel === 'string' && b.deviceLabel.trim()
      ? b.deviceLabel.trim().slice(0, 80)
      : 'Web / PWA Device';
  const platform =
    typeof b.platform === 'string' && b.platform.trim()
      ? b.platform.trim().slice(0, 40)
      : 'Browser';
  const now = new Date().toISOString();

  // Deduplicate by FCM token if present so re-registration updates the existing device record
  if (fcmToken) {
    const existingIdx = store.subscriptions.findIndex((s) => s.fcmToken === fcmToken);
    if (existingIdx !== -1) {
      const existing = store.subscriptions[existingIdx];
      store.subscriptions[existingIdx] = {
        ...existing,
        name: name.slice(0, 100),
        organization:
          typeof b.organization === 'string'
            ? b.organization.trim().slice(0, 120)
            : existing.organization,
        deviceLabel,
        platform,
        severityPreference,
        enabled: true,
        lastSeenAt: now,
      };
      saveStore(store);
      broadcastSnapshot();
      res.json({ subscription: toPublicSubscription(store.subscriptions[existingIdx]) });
      return;
    }
  }

  const subscription: NotificationSubscription = {
    id: crypto.randomUUID(),
    name: name.slice(0, 100),
    organization: typeof b.organization === 'string' ? b.organization.trim().slice(0, 120) : '',
    role,
    deviceLabel,
    platform,
    fcmToken,
    severityPreference,
    // Security rule: self-registration never grants official authorization automatically
    authorized: role === 'registered_user',
    verified: role === 'registered_user',
    verifiedAt: role === 'registered_user' ? now : null,
    enabled: true,
    subscribedAt: now,
    lastSeenAt: now,
  };
  store.subscriptions.push(subscription);
  saveStore(store);
  broadcastSnapshot();
  res.status(201).json({ subscription: toPublicSubscription(subscription) });
});

app.post('/api/subscriptions', requireAdmin, (req: Request, res: Response) => {
  const b = req.body as Partial<NotificationSubscription>;
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Subscriber name is required.' });
    return;
  }
  const role: SubscriberRole = ALLOWED_ROLES.includes(b.role as SubscriberRole)
    ? (b.role as SubscriberRole)
    : 'government_official';
  const severityPreference: SeverityPreference = ALLOWED_PREFS.includes(
    b.severityPreference as SeverityPreference,
  )
    ? (b.severityPreference as SeverityPreference)
    : 'warning_and_danger';
  const now = new Date().toISOString();
  const subscription: NotificationSubscription = {
    id: crypto.randomUUID(),
    name: name.slice(0, 100),
    organization: typeof b.organization === 'string' ? b.organization.trim().slice(0, 120) : '',
    role,
    deviceLabel:
      typeof b.deviceLabel === 'string' && b.deviceLabel.trim()
        ? b.deviceLabel.trim().slice(0, 80)
        : 'Assigned Device',
    platform:
      typeof b.platform === 'string' && b.platform.trim()
        ? b.platform.trim().slice(0, 40)
        : 'PWA / FCM',
    fcmToken: typeof b.fcmToken === 'string' ? b.fcmToken.trim().slice(0, 4096) : '',
    severityPreference,
    authorized: Boolean(b.authorized),
    verified: Boolean(b.verified),
    verifiedAt: b.verified ? now : null,
    enabled: b.enabled !== false,
    subscribedAt: now,
    lastSeenAt: now,
  };
  store.subscriptions.push(subscription);
  saveStore(store);
  broadcastSnapshot();
  res.status(201).json({ subscription: toPublicSubscription(subscription) });
});

app.put('/api/subscriptions/:id', requireAdmin, (req: Request, res: Response) => {
  const idx = store.subscriptions.findIndex((s) => s.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Subscription not found.' });
    return;
  }
  const existing = store.subscriptions[idx];
  const b = req.body as Partial<NotificationSubscription>;
  const verified = typeof b.verified === 'boolean' ? b.verified : existing.verified;
  const updated: NotificationSubscription = {
    ...existing,
    name: typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 100) : existing.name,
    organization:
      typeof b.organization === 'string' ? b.organization.trim().slice(0, 120) : existing.organization,
    role: ALLOWED_ROLES.includes(b.role as SubscriberRole) ? (b.role as SubscriberRole) : existing.role,
    deviceLabel:
      typeof b.deviceLabel === 'string' && b.deviceLabel.trim()
        ? b.deviceLabel.trim().slice(0, 80)
        : existing.deviceLabel,
    severityPreference: ALLOWED_PREFS.includes(b.severityPreference as SeverityPreference)
      ? (b.severityPreference as SeverityPreference)
      : existing.severityPreference,
    fcmToken:
      typeof b.fcmToken === 'string' && b.fcmToken.trim()
        ? b.fcmToken.trim().slice(0, 4096)
        : existing.fcmToken,
    authorized: typeof b.authorized === 'boolean' ? b.authorized : existing.authorized,
    verified,
    verifiedAt: verified ? existing.verifiedAt ?? new Date().toISOString() : null,
    enabled: typeof b.enabled === 'boolean' ? b.enabled : existing.enabled,
  };
  store.subscriptions[idx] = updated;
  saveStore(store);
  broadcastSnapshot();
  res.json({ subscription: toPublicSubscription(updated) });
});

app.delete('/api/subscriptions/:id', requireAdmin, (req: Request, res: Response) => {
  const before = store.subscriptions.length;
  store.subscriptions = store.subscriptions.filter((s) => s.id !== req.params.id);
  if (store.subscriptions.length === before) {
    res.status(404).json({ error: 'Subscription not found.' });
    return;
  }
  saveStore(store);
  broadcastSnapshot();
  res.json({ ok: true });
});

// JSON 404 fallback for unknown API endpoints (never return HTML)
app.use('/api', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Serve frontend via Vite middleware (dev) or static dist (prod)
async function startServer(): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd || !fs.existsSync(distDir)) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });

    // Vite 8 emits an unconditional HMR WebSocket transport in /@vite/client even when
    // hmr/ws are false in middlewareMode. Swap only that dead transport for a no-op so
    // no WebSocket is opened AND plugin calls (e.g. vite-plugin-pwa) to import.meta.hot.send()
    // do not throw SendBeforeConnectError.
    app.get('/@vite/client', async (_req: Request, res: Response, next: express.NextFunction) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const noopTransport =
          'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, async send() {} });';
        const transportPattern =
          /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/;
        const patched = transportPattern.test(result.code)
          ? result.code.replace(transportPattern, noopTransport)
          : result.code;
        res.type('application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(patched);
      } catch {
        next();
      }
    });

    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FLOODEX server listening on http://localhost:${PORT}`);
    restartPollScheduler();
    void pollFirebaseOnce();
  });
}

if (!isServerlessRuntime) {
  void startServer();
}

export { app };
export default app;
