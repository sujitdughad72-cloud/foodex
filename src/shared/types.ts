export type OperatingMode = 'live' | 'demo';

export type FloodRiskState =
  | 'NORMAL'
  | 'WARNING'
  | 'DANGER'
  | 'SENSOR OFFLINE'
  | 'DATA UNAVAILABLE';

export type FirebaseConnectionStatus =
  | 'connected'
  | 'disconnected'
  | 'error'
  | 'auth_required'
  | 'empty';

export type AlertSeverity = 'WARNING' | 'DANGER';

export type NotificationChannel = 'in_app' | 'fcm_push' | 'rtdb_sync';

export type SubscriberRole = 'registered_user' | 'government_official';

export type SeverityPreference = 'warning_and_danger' | 'danger_only';

export type NotificationDeliveryStatus =
  | 'delivered'
  | 'sent'
  | 'pending'
  | 'failed'
  | 'blocked_demo'
  | 'blocked_unverified'
  | 'blocked_disabled'
  | 'blocked_fcm_unconfigured'
  | 'dry_run';

export interface FirebaseFieldMapping {
  distanceCm: string;
  waterLevelCm: string;
  velocityMs: string;
  flowRateLpm: string;
  totalWaterL: string;
  rtcDate: string;
  rtcTime: string;
  rtcDateTime: string;
  timestamp: string;
  latitude: string;
  longitude: string;
  satellites: string;
  loraRssi: string;
  loraSnr: string;
  loraStatus: string;
  sirenStatus: string;
  ledStatus: string;
  stationName: string;
  stationId: string;
  packetId: string;
  transmitterLastSeen: string;
  receiverLastSeen: string;
}

export interface FirebaseConfig {
  databaseUrl: string;
  dataPath: string;
  historyPath: string;
  alertsPath: string;
  publishAlertsToRtdb: boolean;
  pollIntervalSeconds: number;
  offlineTimeoutSeconds: number;
  useServerAuthToken: boolean;
  stationName: string;
  stationId: string;
  ultrasonicInstallHeightCm: number | null;
  distanceUnit: 'cm' | 'm';
  waterLevelDisplayUnit: 'cm' | 'm';
  channelCrossSectionAreaM2: number | null;
  allowCalculatedVelocityFromFlow: boolean;
  fieldMapping: FirebaseFieldMapping;
}

export interface ThresholdConfig {
  warningWaterLevelCm: number;
  dangerWaterLevelCm: number;
  warningVelocityMs: number;
  dangerVelocityMs: number;
  hysteresisCm: number;
  hysteresisMs: number;
  consecutiveReadingsRequired: number;
  alertCooldownMinutes: number;
  enableFcmNotifications: boolean;
}

export interface NotificationSubscription {
  id: string;
  name: string;
  organization: string;
  role: SubscriberRole;
  deviceLabel: string;
  platform: string;
  fcmToken: string;
  severityPreference: SeverityPreference;
  authorized: boolean;
  verified: boolean;
  verifiedAt: string | null;
  enabled: boolean;
  subscribedAt: string;
  lastSeenAt: string;
}

/** Public-safe view of a subscription (masks full FCM device token) */
export interface NotificationSubscriptionPublic
  extends Omit<NotificationSubscription, 'fcmToken'> {
  hasFcmToken: boolean;
  tokenPreview: string | null;
}

export interface MessageTemplates {
  warningTemplate: string;
  dangerTemplate: string;
  warningInstructions: string;
  dangerInstructions: string;
}

export interface SensorReading {
  id: string;
  source: OperatingMode;
  receivedAt: string;
  readingTimestamp: string | null;
  readingTimestampMs: number;
  stationName: string;
  stationId: string | null;
  packetId: number | null;
  ultrasonicDistanceCm: number | null;
  waterLevelCm: number | null;
  waterLevelSource: 'direct' | 'calculated' | 'unavailable';
  waterLevelNote: string | null;
  waterVelocityMs: number | null;
  velocitySource: 'direct' | 'calculated_from_area' | 'unavailable';
  flowRateLpm: number | null;
  totalWaterL: number | null;
  rtcDateTime: string | null;
  latitude: number | null;
  longitude: number | null;
  gpsSatellites: number | null;
  gpsValid: boolean;
  loraRssiDbm: number | null;
  loraSnrDb: number | null;
  loraStatus: string | null;
  sirenStatus: string | null;
  ledStatus: string | null;
  transmitterLastSeen: string | null;
  receiverLastSeen: string | null;
  rawPayloadAvailable: boolean;
  riskState: FloodRiskState;
  triggeredMetric: string | null;
}

export interface NotificationDeliveryLog {
  subscriptionId: string;
  subscriberName: string;
  role: SubscriberRole;
  channel: NotificationChannel;
  targetLabel: string;
  status: NotificationDeliveryStatus;
  providerMessageId: string | null;
  errorDetail: string | null;
  updatedAt: string;
}

export interface FloodAlertEvent {
  id: string;
  source: OperatingMode;
  eventKey: string;
  createdAt: string;
  severity: AlertSeverity;
  stationName: string;
  locationLat: number | null;
  locationLng: number | null;
  mapsUrl: string | null;
  thresholdExceeded: string;
  waterLevelCm: number | null;
  waterVelocityMs: number | null;
  flowRateLpm: number | null;
  renderedMessage: string;
  instructions: string;
  acknowledged: boolean;
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
  deliveries: NotificationDeliveryLog[];
  dryRun: boolean;
}

export interface DeviceDiagnostics {
  firebaseStatus: FirebaseConnectionStatus;
  firebaseLastPollAt: string | null;
  firebaseLastError: string | null;
  firebaseAuthTokenConfigured: boolean;
  firebaseDatabaseUrl: string;
  firebaseDataPath: string;
  rawKeysDetected: string[];
  rawSnapshotPreview: Record<string, unknown> | null;
  sensorOnline: boolean;
  lastReadingAgeSeconds: number | null;
  transmitterLastComm: string | null;
  receiverLastComm: string | null;
  gpsAvailable: boolean;
  gpsSatellites: number | null;
  ultrasonicAvailable: boolean;
  flowSensorAvailable: boolean;
  totalVolumeAvailable: boolean;
  velocityAvailable: boolean;
  rtcAvailable: boolean;
  loraAvailable: boolean;
  loraStatus: string | null;
  loraRssiDbm: number | null;
  loraSnrDb: number | null;
  sirenAvailable: boolean;
  sirenStatus: string | null;
  ledStatus: string | null;
  stationIdReported: string | null;
  lastPacketId: number | null;
}

export interface ThresholdEvaluatorState {
  currentState: FloodRiskState;
  candidateState: FloodRiskState | null;
  consecutiveCount: number;
  requiredCount: number;
  lastTransitionAt: string | null;
  lastAlertAt: Record<string, string>;
}

export interface NotificationReadiness {
  inAppRealTime: boolean;
  fcmServerConfigured: boolean;
  fcmProjectId: string | null;
  fcmWebConfigReady: boolean;
  rtdbWriteEnabled: boolean;
  rtdbAuthTokenConfigured: boolean;
}

export interface PublicFirebaseWebConfig {
  configured: boolean;
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  vapidKey: string;
  databaseURL: string;
}

export interface DemoScenarioState {
  activeScenario: string;
  isPlaying: boolean;
  tickCount: number;
}

export interface SystemStateSnapshot {
  mode: OperatingMode;
  liveLatest: SensorReading | null;
  demoLatest: SensorReading | null;
  liveDiagnostics: DeviceDiagnostics;
  demoDiagnostics: DeviceDiagnostics;
  liveEvaluator: ThresholdEvaluatorState;
  demoEvaluator: ThresholdEvaluatorState;
  liveAlertCount: number;
  demoAlertCount: number;
  liveHistoryCount: number;
  demoHistoryCount: number;
  recentAlerts: FloodAlertEvent[];
  firebaseConfig: FirebaseConfig;
  thresholds: ThresholdConfig;
  subscriptions: NotificationSubscriptionPublic[];
  templates: MessageTemplates;
  notificationReadiness: NotificationReadiness;
  demoScenario: DemoScenarioState;
  serverTime: string;
}

export interface AuthStatus {
  authenticated: boolean;
  setupRequired: boolean;
  envOverrideActive: boolean;
  username: string | null;
}
