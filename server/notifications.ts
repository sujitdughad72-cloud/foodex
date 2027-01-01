import crypto from 'node:crypto';
import type {
  AlertSeverity,
  FirebaseConfig,
  FloodAlertEvent,
  MessageTemplates,
  NotificationDeliveryLog,
  NotificationReadiness,
  NotificationSubscription,
  OperatingMode,
  PublicFirebaseWebConfig,
  SensorReading,
} from '../src/shared/types.ts';
import { sanitizeFirebasePath, validateFirebaseRtdbUrl } from './evaluator.ts';

interface ServiceAccountCreds {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

let cachedAccessToken: { token: string; expiresAtMs: number; projectId: string } | null = null;

function parseServiceAccount(): ServiceAccountCreds | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccountCreds>;
    if (
      typeof parsed.project_id === 'string' &&
      parsed.project_id.trim() &&
      typeof parsed.client_email === 'string' &&
      parsed.client_email.trim() &&
      typeof parsed.private_key === 'string' &&
      parsed.private_key.includes('BEGIN')
    ) {
      return {
        project_id: parsed.project_id.trim(),
        client_email: parsed.client_email.trim(),
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
        token_uri:
          typeof parsed.token_uri === 'string' && parsed.token_uri.startsWith('https://')
            ? parsed.token_uri
            : 'https://oauth2.googleapis.com/token',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function getPublicFirebaseWebConfig(firebaseDatabaseUrl: string): PublicFirebaseWebConfig {
  const apiKey = process.env.VITE_FIREBASE_API_KEY?.trim() ?? '';
  const authDomain = process.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() ?? '';
  const projectId = process.env.VITE_FIREBASE_PROJECT_ID?.trim() ?? '';
  const storageBucket = process.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() ?? '';
  const messagingSenderId = process.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() ?? '';
  const appId = process.env.VITE_FIREBASE_APP_ID?.trim() ?? '';
  const vapidKey = process.env.VITE_FIREBASE_VAPID_KEY?.trim() ?? '';
  const configured = Boolean(apiKey && projectId && messagingSenderId && appId && vapidKey);
  return {
    configured,
    apiKey,
    authDomain,
    projectId,
    storageBucket,
    messagingSenderId,
    appId,
    vapidKey,
    databaseURL: firebaseDatabaseUrl,
  };
}

export function getNotificationReadiness(
  firebaseConfig: FirebaseConfig,
): NotificationReadiness {
  const sa = parseServiceAccount();
  const webCfg = getPublicFirebaseWebConfig(firebaseConfig.databaseUrl);
  return {
    inAppRealTime: true,
    fcmServerConfigured: Boolean(sa),
    fcmProjectId: sa?.project_id ?? (webCfg.projectId || null),
    fcmWebConfigReady: webCfg.configured,
    rtdbWriteEnabled: Boolean(firebaseConfig.publishAlertsToRtdb),
    rtdbAuthTokenConfigured: Boolean(process.env.FIREBASE_AUTH_TOKEN?.trim()),
  };
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function getFcmAccessToken(sa: ServiceAccountCreds): Promise<string> {
  const nowMs = Date.now();
  if (
    cachedAccessToken &&
    cachedAccessToken.projectId === sa.project_id &&
    cachedAccessToken.expiresAtMs > nowMs + 5 * 60 * 1000
  ) {
    return cachedAccessToken.token;
  }

  const nowSec = Math.floor(nowMs / 1000);
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: tokenUri,
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const unsignedJwt = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedJwt);
  signer.end();
  const signature = base64UrlEncode(signer.sign(sa.private_key));
  const assertion = `${unsignedJwt}.${signature}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const resp = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const data = (await resp.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
    error?: string;
  };
  if (!resp.ok || !data.access_token) {
    throw new Error(
      data.error_description || data.error || `OAuth2 token request failed (HTTP ${resp.status})`,
    );
  }

  cachedAccessToken = {
    token: data.access_token,
    projectId: sa.project_id,
    expiresAtMs: nowMs + (data.expires_in ?? 3600) * 1000,
  };
  return data.access_token;
}

export function renderAlertMessage(
  severity: AlertSeverity,
  reading: SensorReading,
  templates: MessageTemplates,
): { renderedMessage: string; instructions: string; mapsUrl: string | null } {
  const template = severity === 'DANGER' ? templates.dangerTemplate : templates.warningTemplate;
  const instructions =
    severity === 'DANGER' ? templates.dangerInstructions : templates.warningInstructions;
  const mapsUrl =
    reading.gpsValid && reading.latitude !== null && reading.longitude !== null
      ? `https://www.google.com/maps?q=${reading.latitude.toFixed(6)},${reading.longitude.toFixed(6)}`
      : null;
  const waterLevelCm =
    reading.waterLevelCm !== null ? `${reading.waterLevelCm.toFixed(1)} cm` : 'N/A';
  const waterLevelM =
    reading.waterLevelCm !== null ? `${(reading.waterLevelCm / 100).toFixed(2)} m` : 'N/A';
  const velocityMs =
    reading.waterVelocityMs !== null ? `${reading.waterVelocityMs.toFixed(2)} m/s` : 'N/A';
  const flowRateLpm =
    reading.flowRateLpm !== null ? `${reading.flowRateLpm.toFixed(1)} L/min` : 'N/A';
  const timestamp = reading.rtcDateTime ?? reading.readingTimestamp ?? reading.receivedAt;
  const lat = reading.gpsValid && reading.latitude !== null ? reading.latitude.toFixed(6) : 'N/A';
  const lng = reading.gpsValid && reading.longitude !== null ? reading.longitude.toFixed(6) : 'N/A';

  const renderedMessage = template
    .replaceAll('{{severity}}', severity)
    .replaceAll('{{stationName}}', reading.stationName)
    .replaceAll('{{waterLevelCm}}', waterLevelCm)
    .replaceAll('{{waterLevelM}}', waterLevelM)
    .replaceAll('{{velocityMs}}', velocityMs)
    .replaceAll('{{flowRateLpm}}', flowRateLpm)
    .replaceAll('{{timestamp}}', timestamp)
    .replaceAll('{{lat}}', lat)
    .replaceAll('{{lng}}', lng)
    .replaceAll('{{mapsUrl}}', mapsUrl ?? 'Unavailable (Waiting for GPS fix)')
    .replaceAll('{{instructions}}', instructions);

  return { renderedMessage, instructions, mapsUrl };
}

async function sendFcmV1Message(
  sa: ServiceAccountCreds,
  accessToken: string,
  fcmToken: string,
  event: FloodAlertEvent,
): Promise<{
  status: NotificationDeliveryLog['status'];
  messageId: string | null;
  error: string | null;
}> {
  const isDanger = event.severity === 'DANGER';
  const title = isDanger
    ? `FLOODEX DANGER ALERT — ${event.stationName}`
    : `FLOODEX Warning — ${event.stationName}`;
  const waterSummary =
    event.waterLevelCm !== null
      ? `Level: ${event.waterLevelCm.toFixed(1)} cm (${(event.waterLevelCm / 100).toFixed(2)} m)`
      : 'Level: N/A';
  const velSummary =
    event.waterVelocityMs !== null
      ? ` | Vel: ${event.waterVelocityMs.toFixed(2)} m/s`
      : event.flowRateLpm !== null
      ? ` | Flow: ${event.flowRateLpm.toFixed(1)} L/min`
      : '';
  const body = `${waterSummary}${velSummary}. ${event.instructions}`;
  const mapsUrl = event.mapsUrl ?? '';

  const payload = {
    message: {
      token: fcmToken,
      notification: { title, body },
      data: {
        alertId: event.id,
        eventKey: event.eventKey,
        severity: event.severity,
        stationName: event.stationName,
        waterLevelCm: event.waterLevelCm !== null ? String(event.waterLevelCm) : '',
        waterVelocityMs: event.waterVelocityMs !== null ? String(event.waterVelocityMs) : '',
        flowRateLpm: event.flowRateLpm !== null ? String(event.flowRateLpm) : '',
        mapsUrl,
        title,
        body,
        createdAt: event.createdAt,
      },
      android: {
        priority: 'high',
        notification: {
          channel_id: isDanger ? 'floodex_danger' : 'floodex_warning',
          sound: 'default',
          default_vibrate_timings: true,
        },
      },
      apns: {
        payload: {
          aps: {
            sound: 'default',
            badge: 1,
          },
        },
      },
      webpush: {
        headers: {
          Urgency: isDanger ? 'high' : 'normal',
        },
        notification: {
          title,
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          requireInteraction: isDanger,
          vibrate: isDanger ? [400, 150, 400, 150, 600] : [200, 100, 200],
          tag: event.eventKey,
        },
        fcm_options: {
          link: mapsUrl || '/?view=alerts',
        },
      },
    },
  };

  const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    name?: string;
    error?: { message?: string; status?: string };
  };
  if (!resp.ok) {
    return {
      status: 'failed',
      messageId: null,
      error: data.error?.message ?? `FCM HTTP ${resp.status}`,
    };
  }

  return {
    status: 'sent',
    messageId: data.name ?? null,
    error: null,
  };
}

async function publishAlertToFirebaseRtdb(
  event: FloodAlertEvent,
  firebaseConfig: FirebaseConfig,
): Promise<NotificationDeliveryLog> {
  const now = new Date().toISOString();
  const baseTarget = `${firebaseConfig.alertsPath}/${event.id}`;

  const validated = validateFirebaseRtdbUrl(firebaseConfig.databaseUrl);
  if (!validated.ok || !validated.normalized) {
    return {
      subscriptionId: 'rtdb-alerts',
      subscriberName: 'Firebase Realtime Database',
      role: 'government_official',
      channel: 'rtdb_sync',
      targetLabel: baseTarget,
      status: 'failed',
      providerMessageId: null,
      errorDetail: validated.error ?? 'Invalid Firebase RTDB URL.',
      updatedAt: now,
    };
  }

  const cleanAlertsPath = sanitizeFirebasePath(firebaseConfig.alertsPath || '/floodex_alerts');
  const writeUrl = new URL(`${validated.normalized}${cleanAlertsPath}/${encodeURIComponent(event.id)}.json`);
  const serverToken = process.env.FIREBASE_AUTH_TOKEN?.trim();
  if (firebaseConfig.useServerAuthToken && serverToken) {
    writeUrl.searchParams.set('auth', serverToken);
  }

  try {
    const resp = await fetch(writeUrl.toString(), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: event.id,
        eventKey: event.eventKey,
        severity: event.severity,
        stationName: event.stationName,
        waterLevelCm: event.waterLevelCm,
        waterVelocityMs: event.waterVelocityMs,
        flowRateLpm: event.flowRateLpm,
        latitude: event.locationLat,
        longitude: event.locationLng,
        mapsUrl: event.mapsUrl,
        thresholdExceeded: event.thresholdExceeded,
        message: event.renderedMessage,
        instructions: event.instructions,
        createdAt: event.createdAt,
        acknowledged: event.acknowledged,
      }),
    });

    if (!resp.ok) {
      return {
        subscriptionId: 'rtdb-alerts',
        subscriberName: 'Firebase Realtime Database',
        role: 'government_official',
        channel: 'rtdb_sync',
        targetLabel: `${cleanAlertsPath}/${event.id}`,
        status: 'failed',
        providerMessageId: null,
        errorDetail: `RTDB write HTTP ${resp.status}: ${resp.statusText}`,
        updatedAt: new Date().toISOString(),
      };
    }

    return {
      subscriptionId: 'rtdb-alerts',
      subscriberName: 'Firebase Realtime Database',
      role: 'government_official',
      channel: 'rtdb_sync',
      targetLabel: `${cleanAlertsPath}/${event.id}`,
      status: 'delivered',
      providerMessageId: event.id,
      errorDetail: null,
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      subscriptionId: 'rtdb-alerts',
      subscriberName: 'Firebase Realtime Database',
      role: 'government_official',
      channel: 'rtdb_sync',
      targetLabel: `${cleanAlertsPath}/${event.id}`,
      status: 'failed',
      providerMessageId: null,
      errorDetail: err instanceof Error ? err.message : 'RTDB alert sync failed.',
      updatedAt: new Date().toISOString(),
    };
  }
}

export async function dispatchFloodNotifications(options: {
  event: FloodAlertEvent;
  subscriptions: NotificationSubscription[];
  firebaseConfig: FirebaseConfig;
  mode: OperatingMode;
  enableFcmNotifications: boolean;
  dryRun: boolean;
}): Promise<NotificationDeliveryLog[]> {
  const { event, subscriptions, firebaseConfig, mode, enableFcmNotifications, dryRun } = options;
  const logs: NotificationDeliveryLog[] = [];
  const now = new Date().toISOString();

  // 1. Real-time in-app stream delivery (always recorded for connected clients)
  logs.push({
    subscriptionId: 'in-app-sse',
    subscriberName: 'Connected FLOODEX Clients',
    role: 'registered_user',
    channel: 'in_app',
    targetLabel: mode === 'demo' ? 'In-app (Demo stream)' : 'In-app (Live stream)',
    status: 'delivered',
    providerMessageId: event.id,
    errorDetail: null,
    updatedAt: now,
  });

  // 2. Optional Firebase Realtime Database alert mirror (strictly Live mode + opted in)
  if (firebaseConfig.publishAlertsToRtdb) {
    if (mode === 'demo' || dryRun) {
      logs.push({
        subscriptionId: 'rtdb-alerts',
        subscriberName: 'Firebase Realtime Database',
        role: 'government_official',
        channel: 'rtdb_sync',
        targetLabel: firebaseConfig.alertsPath || '/floodex_alerts',
        status: mode === 'demo' ? 'blocked_demo' : 'dry_run',
        providerMessageId: null,
        errorDetail:
          mode === 'demo'
            ? 'Demo alerts are never written to your live Firebase Realtime Database.'
            : 'Dry run — not written to Firebase Realtime Database.',
        updatedAt: now,
      });
    } else {
      logs.push(await publishAlertToFirebaseRtdb(event, firebaseConfig));
    }
  }

  // 3. Firebase Cloud Messaging (FCM HTTP v1 API) push delivery to subscribed devices
  const sa = parseServiceAccount();
  let accessToken: string | null = null;
  let tokenError: string | null = null;

  for (const sub of subscriptions) {
    if (!sub.enabled) continue;
    if (sub.severityPreference === 'danger_only' && event.severity !== 'DANGER') continue;

    const targetLabel =
      sub.deviceLabel || (sub.fcmToken ? `FCM ...${sub.fcmToken.slice(-8)}` : 'In-app only');

    if (mode === 'demo') {
      logs.push({
        subscriptionId: sub.id,
        subscriberName: sub.name,
        role: sub.role,
        channel: 'fcm_push',
        targetLabel,
        status: 'blocked_demo',
        providerMessageId: null,
        errorDetail: 'External FCM push notifications are strictly disabled in demo mode.',
        updatedAt: now,
      });
      continue;
    }

    if (dryRun) {
      logs.push({
        subscriptionId: sub.id,
        subscriberName: sub.name,
        role: sub.role,
        channel: 'fcm_push',
        targetLabel,
        status: 'dry_run',
        providerMessageId: null,
        errorDetail: 'Preview only — no real push notification sent.',
        updatedAt: now,
      });
      continue;
    }

    if (!enableFcmNotifications) {
      logs.push({
        subscriptionId: sub.id,
        subscriberName: sub.name,
        role: sub.role,
        channel: 'fcm_push',
        targetLabel,
        status: 'blocked_disabled',
        providerMessageId: null,
        errorDetail: 'FCM push notifications are disabled in Settings.',
        updatedAt: now,
      });
      continue;
    }

    if (sub.role === 'government_official' && (!sub.authorized || !sub.verified)) {
      logs.push({
        subscriptionId: sub.id,
        subscriberName: sub.name,
        role: sub.role,
        channel: 'fcm_push',
        targetLabel,
        status: 'blocked_unverified',
        providerMessageId: null,
        errorDetail:
          'Authorized government official subscriptions must be approved and verified by Admin before live FCM push delivery.',
        updatedAt: now,
      });
      continue;
    }

    if (!sub.fcmToken) {
      logs.push({
        subscriptionId: sub.id,
        subscriberName: sub.name,
        role: sub.role,
        channel: 'in_app',
        targetLabel: 'Browser/in-app only (no FCM token)',
        status: 'delivered',
        providerMessageId: event.id,
        errorDetail: null,
        updatedAt: now,
      });
      continue;
    }

    if (!sa) {
      logs.push({
        subscriptionId: sub.id,
        subscriberName: sub.name,
        role: sub.role,
        channel: 'fcm_push',
        targetLabel,
        status: 'blocked_fcm_unconfigured',
        providerMessageId: null,
        errorDetail: 'Configure FIREBASE_SERVICE_ACCOUNT_JSON on the server to send FCM push messages.',
        updatedAt: now,
      });
      continue;
    }

    if (!accessToken && !tokenError) {
      try {
        accessToken = await getFcmAccessToken(sa);
      } catch (err) {
        tokenError = err instanceof Error ? err.message : 'Unable to obtain FCM OAuth2 token.';
      }
    }

    if (!accessToken) {
      logs.push({
        subscriptionId: sub.id,
        subscriberName: sub.name,
        role: sub.role,
        channel: 'fcm_push',
        targetLabel,
        status: 'failed',
        providerMessageId: null,
        errorDetail: tokenError ?? 'FCM authentication failed.',
        updatedAt: new Date().toISOString(),
      });
      continue;
    }

    try {
      const result = await sendFcmV1Message(sa, accessToken, sub.fcmToken, event);
      logs.push({
        subscriptionId: sub.id,
        subscriberName: sub.name,
        role: sub.role,
        channel: 'fcm_push',
        targetLabel,
        status: result.status,
        providerMessageId: result.messageId,
        errorDetail: result.error,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      logs.push({
        subscriptionId: sub.id,
        subscriberName: sub.name,
        role: sub.role,
        channel: 'fcm_push',
        targetLabel,
        status: 'failed',
        providerMessageId: null,
        errorDetail: err instanceof Error ? err.message : 'FCM push request failed.',
        updatedAt: new Date().toISOString(),
      });
    }
  }

  return logs;
}
