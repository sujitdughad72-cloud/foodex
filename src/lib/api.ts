import type {
  AlertSeverity,
  AuthStatus,
  FirebaseConfig,
  FloodAlertEvent,
  MessageTemplates,
  NotificationSubscription,
  NotificationSubscriptionPublic,
  OperatingMode,
  PublicFirebaseWebConfig,
  SensorReading,
  SeverityPreference,
  SubscriberRole,
  SystemStateSnapshot,
  ThresholdConfig,
} from '../shared/types';

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const resp = await fetch(url, {
    ...options,
    cache: 'no-store',
    headers,
  });
  const contentType = resp.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? ((await resp.json().catch(() => ({}))) as T & { error?: string })
    : ({} as T & { error?: string });
  if (!resp.ok) {
    if (resp.status === 404 && !data.error) {
      throw new Error(
        `API endpoint not found (404) at ${url}. Verify backend routing on your deployment.`,
      );
    }
    throw new Error(data.error || `Request failed (${resp.status})`);
  }
  return data;
}

export const api = {
  getHealth: () =>
    requestJson<{
      ok: boolean;
      runtime: string;
      firebaseDatabaseUrl: string;
      dataPath: string;
      timestamp: string;
    }>('/api/health'),
  getState: () => requestJson<SystemStateSnapshot>('/api/state'),
  getPublicConfig: () => requestJson<PublicFirebaseWebConfig>('/api/config/public'),
  getAuthStatus: (token: string | null) =>
    requestJson<AuthStatus>('/api/auth/status', {}, token),
  setupAdmin: (password: string) =>
    requestJson<{ token: string; username: string }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  loginAdmin: (password: string) =>
    requestJson<{ token: string; username: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logoutAdmin: (token: string | null) =>
    requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token),
  setMode: (mode: OperatingMode) =>
    requestJson<{ mode: OperatingMode }>('/api/mode', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    }),
  triggerPoll: () =>
    requestJson<SystemStateSnapshot>('/api/live/poll', { method: 'POST' }),
  setDemoScenario: (scenario: string, isPlaying?: boolean) =>
    requestJson<SystemStateSnapshot>('/api/demo/scenario', {
      method: 'POST',
      body: JSON.stringify({ scenario, isPlaying }),
    }),
  stepDemo: () =>
    requestJson<SystemStateSnapshot>('/api/demo/step', { method: 'POST' }),
  resetDemo: () =>
    requestJson<SystemStateSnapshot>('/api/demo/reset', { method: 'POST' }),
  getHistory: (mode: OperatingMode, range: string, from?: string, to?: string) => {
    const params = new URLSearchParams({ mode, range });
    if (range === 'custom' && from) params.set('from', from);
    if (range === 'custom' && to) params.set('to', to);
    return requestJson<{ mode: OperatingMode; readings: SensorReading[] }>(
      `/api/history?${params.toString()}`,
    );
  },
  getAlerts: (mode: OperatingMode) =>
    requestJson<{ mode: OperatingMode; alerts: FloodAlertEvent[] }>(
      `/api/alerts?mode=${mode}`,
    ),
  acknowledgeAlert: (id: string, mode: OperatingMode, token: string | null) =>
    requestJson<{ alert: FloodAlertEvent }>(
      `/api/alerts/${encodeURIComponent(id)}/acknowledge`,
      { method: 'POST', body: JSON.stringify({ mode }) },
      token,
    ),
  previewAlert: (severity: AlertSeverity, mode: OperatingMode, token: string | null) =>
    requestJson<{
      severity: AlertSeverity;
      renderedMessage: string;
      instructions: string;
      mapsUrl: string | null;
      dryRun: boolean;
      note: string;
    }>(
      '/api/alerts/test-preview',
      { method: 'POST', body: JSON.stringify({ severity, mode }) },
      token,
    ),
  updateFirebaseConfig: (config: Partial<FirebaseConfig>, token: string | null) =>
    requestJson<{ firebaseConfig: FirebaseConfig }>(
      '/api/settings/firebase',
      { method: 'PUT', body: JSON.stringify(config) },
      token,
    ),
  updateThresholds: (thresholds: ThresholdConfig, token: string | null) =>
    requestJson<{ thresholds: ThresholdConfig }>(
      '/api/settings/thresholds',
      { method: 'PUT', body: JSON.stringify(thresholds) },
      token,
    ),
  updateTemplates: (templates: MessageTemplates, token: string | null) =>
    requestJson<{ templates: MessageTemplates }>(
      '/api/settings/templates',
      { method: 'PUT', body: JSON.stringify(templates) },
      token,
    ),
  registerSubscription: (payload: {
    name: string;
    organization?: string;
    role: SubscriberRole;
    deviceLabel: string;
    platform: string;
    fcmToken: string;
    severityPreference: SeverityPreference;
  }) =>
    requestJson<{ subscription: NotificationSubscriptionPublic }>(
      '/api/subscriptions/register',
      { method: 'POST', body: JSON.stringify(payload) },
    ),
  addSubscription: (
    payload: Omit<NotificationSubscription, 'id' | 'verifiedAt' | 'subscribedAt' | 'lastSeenAt'>,
    token: string | null,
  ) =>
    requestJson<{ subscription: NotificationSubscriptionPublic }>(
      '/api/subscriptions',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),
  updateSubscription: (
    id: string,
    patch: Partial<NotificationSubscription>,
    token: string | null,
  ) =>
    requestJson<{ subscription: NotificationSubscriptionPublic }>(
      `/api/subscriptions/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(patch) },
      token,
    ),
  deleteSubscription: (id: string, token: string | null) =>
    requestJson<{ ok: boolean }>(
      `/api/subscriptions/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
      token,
    ),
};
