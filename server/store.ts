import fs from 'node:fs';
import path from 'node:path';
import type {
  FirebaseConfig,
  FloodAlertEvent,
  MessageTemplates,
  NotificationSubscription,
  OperatingMode,
  SensorReading,
  ThresholdConfig,
} from '../src/shared/types.ts';

export interface PersistedStore {
  mode: OperatingMode;
  adminPasswordHash: string | null;
  firebaseConfig: FirebaseConfig;
  thresholds: ThresholdConfig;
  subscriptions: NotificationSubscription[];
  templates: MessageTemplates;
  liveReadings: SensorReading[];
  liveAlerts: FloodAlertEvent[];
}

export const isServerlessRuntime = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.FLOODEX_NO_LISTEN,
);
const DATA_DIR = isServerlessRuntime
  ? path.resolve('/tmp', 'floodex-data')
  : path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'floodex-store.json');
const MAX_HISTORY_RECORDS = 5000;
const MAX_ALERT_RECORDS = 1000;

export function getDefaultFirebaseConfig(): FirebaseConfig {
  return {
    databaseUrl:
      process.env.FIREBASE_RTDB_URL?.trim() ||
      'https://floodex-70633-default-rtdb.firebaseio.com',
    dataPath: '/floodex/latest',
    historyPath: '',
    alertsPath: '/floodex_alerts',
    publishAlertsToRtdb: false,
    pollIntervalSeconds: 5,
    offlineTimeoutSeconds: 120,
    useServerAuthToken: Boolean(process.env.FIREBASE_AUTH_TOKEN?.trim()),
    stationName: 'FLOODEX Field Station 01',
    stationId: 'FLOODEX-01',
    ultrasonicInstallHeightCm: null,
    distanceUnit: 'cm',
    waterLevelDisplayUnit: 'cm',
    channelCrossSectionAreaM2: null,
    allowCalculatedVelocityFromFlow: false,
    fieldMapping: {
      distanceCm: 'distance_cm',
      waterLevelCm: 'water_level_cm',
      velocityMs: 'velocity_ms',
      flowRateLpm: 'flow_rate_lpm',
      totalWaterL: 'total_water_l',
      rtcDate: 'rtc_date',
      rtcTime: 'rtc_time',
      rtcDateTime: 'rtc_time',
      timestamp: 'received_at',
      latitude: 'latitude',
      longitude: 'longitude',
      satellites: 'satellites',
      loraRssi: 'rssi',
      loraSnr: 'snr',
      loraStatus: 'lora_status',
      sirenStatus: 'siren_status',
      ledStatus: 'led_status',
      stationName: 'station_name',
      stationId: 'station_id',
      packetId: 'packet_id',
      transmitterLastSeen: 'tx_last_seen',
      receiverLastSeen: 'received_at',
    },
  };
}

export function getDefaultThresholds(): ThresholdConfig {
  return {
    warningWaterLevelCm: 120,
    dangerWaterLevelCm: 180,
    warningVelocityMs: 1.5,
    dangerVelocityMs: 2.5,
    hysteresisCm: 5,
    hysteresisMs: 0.15,
    consecutiveReadingsRequired: 3,
    alertCooldownMinutes: 15,
    enableFcmNotifications: true,
  };
}

export function getDefaultTemplates(): MessageTemplates {
  return {
    warningInstructions:
      'Monitor riverbanks closely, avoid low-lying crossings, and prepare emergency supplies.',
    dangerInstructions:
      'Move immediately to higher ground. Follow local disaster management evacuation directives.',
    warningTemplate:
      '[FLOODEX {{severity}}] Station: {{stationName}}\nWater Level: {{waterLevelCm}} ({{waterLevelM}})\nVelocity: {{velocityMs}} | Flow: {{flowRateLpm}}\nTime: {{timestamp}}\nGPS: {{lat}}, {{lng}}\nMap: {{mapsUrl}}\nAction: {{instructions}}',
    dangerTemplate:
      '[FLOODEX {{severity}} ALERT] Station: {{stationName}}\nWater Level: {{waterLevelCm}} ({{waterLevelM}})\nVelocity: {{velocityMs}} | Flow: {{flowRateLpm}}\nTime: {{timestamp}}\nGPS: {{lat}}, {{lng}}\nMap: {{mapsUrl}}\nURGENT: {{instructions}}',
  };
}

export function createDefaultStore(): PersistedStore {
  return {
    mode: 'live',
    adminPasswordHash: null,
    firebaseConfig: getDefaultFirebaseConfig(),
    thresholds: getDefaultThresholds(),
    subscriptions: [],
    templates: getDefaultTemplates(),
    liveReadings: [],
    liveAlerts: [],
  };
}

export function loadStore(): PersistedStore {
  const defaults = createDefaultStore();
  try {
    if (!fs.existsSync(STORE_PATH)) {
      return defaults;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedStore> & {
      thresholds?: Partial<ThresholdConfig> & { enableExternalNotifications?: boolean };
    };
    return {
      mode: parsed.mode === 'demo' ? 'demo' : 'live',
      adminPasswordHash:
        typeof parsed.adminPasswordHash === 'string' ? parsed.adminPasswordHash : null,
      firebaseConfig: {
        ...defaults.firebaseConfig,
        ...(parsed.firebaseConfig ?? {}),
        alertsPath: parsed.firebaseConfig?.alertsPath ?? defaults.firebaseConfig.alertsPath,
        publishAlertsToRtdb: Boolean(parsed.firebaseConfig?.publishAlertsToRtdb),
        fieldMapping: {
          ...defaults.firebaseConfig.fieldMapping,
          ...(parsed.firebaseConfig?.fieldMapping ?? {}),
        },
      },
      thresholds: {
        warningWaterLevelCm:
          parsed.thresholds?.warningWaterLevelCm ?? defaults.thresholds.warningWaterLevelCm,
        dangerWaterLevelCm:
          parsed.thresholds?.dangerWaterLevelCm ?? defaults.thresholds.dangerWaterLevelCm,
        warningVelocityMs:
          parsed.thresholds?.warningVelocityMs ?? defaults.thresholds.warningVelocityMs,
        dangerVelocityMs:
          parsed.thresholds?.dangerVelocityMs ?? defaults.thresholds.dangerVelocityMs,
        hysteresisCm: parsed.thresholds?.hysteresisCm ?? defaults.thresholds.hysteresisCm,
        hysteresisMs: parsed.thresholds?.hysteresisMs ?? defaults.thresholds.hysteresisMs,
        consecutiveReadingsRequired:
          parsed.thresholds?.consecutiveReadingsRequired ??
          defaults.thresholds.consecutiveReadingsRequired,
        alertCooldownMinutes:
          parsed.thresholds?.alertCooldownMinutes ?? defaults.thresholds.alertCooldownMinutes,
        enableFcmNotifications:
          typeof parsed.thresholds?.enableFcmNotifications === 'boolean'
            ? parsed.thresholds.enableFcmNotifications
            : defaults.thresholds.enableFcmNotifications,
      },
      subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
      templates: {
        ...defaults.templates,
        ...(parsed.templates ?? {}),
      },
      liveReadings: Array.isArray(parsed.liveReadings)
        ? parsed.liveReadings.slice(-MAX_HISTORY_RECORDS)
        : [],
      liveAlerts: Array.isArray(parsed.liveAlerts)
        ? parsed.liveAlerts.slice(-MAX_ALERT_RECORDS)
        : [],
    };
  } catch {
    return defaults;
  }
}

export function saveStore(store: PersistedStore): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    store.liveReadings = store.liveReadings.slice(-MAX_HISTORY_RECORDS);
    store.liveAlerts = store.liveAlerts.slice(-MAX_ALERT_RECORDS);
    const tmpPath = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    console.error('Failed to persist store:', err instanceof Error ? err.message : err);
  }
}
