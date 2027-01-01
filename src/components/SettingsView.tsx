import { useEffect, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Lock,
  Plus,
  Save,
  ShieldAlert,
  Smartphone,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  FirebaseConfig,
  MessageTemplates,
  NotificationSubscriptionPublic,
  SeverityPreference,
  SubscriberRole,
  SystemStateSnapshot,
  ThresholdConfig,
} from '../shared/types';
import { api } from '../lib/api';
import { getSubscriberRoleLabel } from '../lib/format';
import { detectDevicePlatform, obtainFcmToken } from '../lib/fcmClient';

interface SettingsViewProps {
  snapshot: SystemStateSnapshot;
  adminToken: string | null;
  initialTab?: SettingsTab;
  onRequestAuth: () => void;
  onStateChanged: () => void;
}

export type SettingsTab = 'thresholds' | 'firebase' | 'subscriptions' | 'templates';

const ROLES: SubscriberRole[] = ['registered_user', 'government_official'];

export function SettingsView({
  snapshot,
  adminToken,
  initialTab = 'thresholds',
  onRequestAuth,
  onStateChanged,
}: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [thresholds, setThresholds] = useState<ThresholdConfig>(snapshot.thresholds);
  const [fbConfig, setFbConfig] = useState<FirebaseConfig>(snapshot.firebaseConfig);
  const [templates, setTemplates] = useState<MessageTemplates>(snapshot.templates);
  const [saving, setSaving] = useState(false);

  // Device self-subscription state (available to any user or official device)
  const [selfSub, setSelfSub] = useState({
    name: '',
    organization: '',
    role: 'registered_user' as SubscriberRole,
    deviceLabel: '',
    severityPreference: 'warning_and_danger' as SeverityPreference,
  });
  const [subscribingDevice, setSubscribingDevice] = useState(false);

  // Admin add-subscription state
  const [newSub, setNewSub] = useState({
    name: '',
    organization: '',
    role: 'government_official' as SubscriberRole,
    deviceLabel: '',
    platform: 'Android / iOS PWA',
    fcmToken: '',
    severityPreference: 'warning_and_danger' as SeverityPreference,
    authorized: false,
    verified: false,
    enabled: true,
  });

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setThresholds(snapshot.thresholds);
  }, [snapshot.thresholds]);

  useEffect(() => {
    setFbConfig(snapshot.firebaseConfig);
  }, [snapshot.firebaseConfig]);

  useEffect(() => {
    setTemplates(snapshot.templates);
  }, [snapshot.templates]);

  const isLocked = !adminToken;

  const ensureAuth = (): boolean => {
    if (!adminToken) {
      onRequestAuth();
      return false;
    }
    return true;
  };

  const saveThresholds = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ensureAuth()) return;
    setSaving(true);
    setNotice(null);
    try {
      await api.updateThresholds(thresholds, adminToken);
      setNotice({ type: 'ok', text: 'Flood thresholds and alert rules saved.' });
      onStateChanged();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save thresholds.',
      });
    } finally {
      setSaving(false);
    }
  };

  const saveFirebase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ensureAuth()) return;
    setSaving(true);
    setNotice(null);
    try {
      await api.updateFirebaseConfig(fbConfig, adminToken);
      setNotice({ type: 'ok', text: 'Firebase settings saved and live poll triggered.' });
      onStateChanged();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save Firebase config.',
      });
    } finally {
      setSaving(false);
    }
  };

  const saveTemplates = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ensureAuth()) return;
    setSaving(true);
    setNotice(null);
    try {
      await api.updateTemplates(templates, adminToken);
      setNotice({ type: 'ok', text: 'Notification templates and safety instructions saved.' });
      onStateChanged();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save templates.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSubscribeThisDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selfSub.name.trim()) return;
    setSubscribingDevice(true);
    setNotice(null);
    try {
      const fcmResult = await obtainFcmToken();
      await api.registerSubscription({
        name: selfSub.name.trim(),
        organization: selfSub.organization.trim(),
        role: selfSub.role,
        deviceLabel: selfSub.deviceLabel.trim() || `${selfSub.name.trim()} Device`,
        platform: detectDevicePlatform(),
        fcmToken: fcmResult.token ?? '',
        severityPreference: selfSub.severityPreference,
      });
      setSelfSub({
        name: '',
        organization: '',
        role: 'registered_user',
        deviceLabel: '',
        severityPreference: 'warning_and_danger',
      });
      const roleNote =
        selfSub.role === 'government_official'
          ? ' Official status awaits administrator approval before live FCM push delivery.'
          : '';
      setNotice({
        type: 'ok',
        text: `${fcmResult.message}${roleNote}`,
      });
      onStateChanged();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to register device subscription.',
      });
    } finally {
      setSubscribingDevice(false);
    }
  };

  const handleAddSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ensureAuth()) return;
    setSaving(true);
    setNotice(null);
    try {
      await api.addSubscription(newSub, adminToken);
      setNewSub({
        name: '',
        organization: '',
        role: 'government_official',
        deviceLabel: '',
        platform: 'Android / iOS PWA',
        fcmToken: '',
        severityPreference: 'warning_and_danger',
        authorized: false,
        verified: false,
        enabled: true,
      });
      setNotice({ type: 'ok', text: 'Subscription added.' });
      onStateChanged();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to add subscription.',
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleSubField = async (
    s: NotificationSubscriptionPublic,
    field: 'authorized' | 'verified' | 'enabled',
  ) => {
    if (!ensureAuth()) return;
    setNotice(null);
    try {
      await api.updateSubscription(s.id, { [field]: !s[field] }, adminToken);
      onStateChanged();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update subscription.',
      });
    }
  };

  const handleDeleteSub = async (id: string) => {
    if (!ensureAuth()) return;
    setNotice(null);
    try {
      await api.deleteSubscription(id, adminToken);
      onStateChanged();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to remove subscription.',
      });
    }
  };

  const detectedKeys = snapshot.liveDiagnostics.rawKeysDetected;
  const readiness = snapshot.notificationReadiness;

  return (
    <div className="space-y-6">
      {/* Admin Gate Notice (shown on admin-managed tabs when locked) */}
      {isLocked && tab !== 'subscriptions' && (
        <section className="flex flex-col gap-3 rounded-lg border border-[#38bdf8]/40 bg-[#0284c7]/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 text-xs text-[#e0f2fe]">
            <Lock size={15} className="mt-0.5 shrink-0 text-[#38bdf8]" />
            <div>
              <span className="font-semibold">Administrator access locked.</span> Viewing current
              settings in read-only mode. Sign in as administrator to modify thresholds, Firebase
              mapping, official approvals, or notification templates.
            </div>
          </div>
          <button
            type="button"
            onClick={onRequestAuth}
            className="rounded-md bg-[#0284c7] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0369a1] whitespace-nowrap shrink-0"
          >
            Unlock Settings
          </button>
        </section>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-[#1d2d47]">
        {(
          [
            ['thresholds', 'Flood Thresholds'],
            ['firebase', 'Firebase & Field Mapping'],
            ['subscriptions', 'Subscriptions & FCM'],
            ['templates', 'Templates & Status'],
          ] as Array<[SettingsTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              setNotice(null);
            }}
            className={`border-b-2 px-4 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
              tab === id
                ? 'border-[#38bdf8] text-[#f1f5f9]'
                : 'border-transparent text-[#8ea0b8] hover:text-[#cbd5e1]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-md border px-4 py-2.5 text-xs ${
            notice.type === 'ok'
              ? 'border-[#22c55e]/40 bg-[#22c55e]/10 text-[#bbf7d0]'
              : 'border-[#ef4444]/40 bg-[#ef4444]/10 text-[#fca5a5]'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Tab 1: Flood Thresholds */}
      {tab === 'thresholds' && (
        <form
          onSubmit={saveThresholds}
          className="rounded-lg border border-[#1d2d47] bg-[#0d1626] p-6 space-y-6"
        >
          <div>
            <h2 className="text-sm font-semibold text-[#f1f5f9]">
              Threshold Levels & False-Alert Protection
            </h2>
            <p className="mt-1 text-xs text-[#8ea0b8]">
              States transition strictly using valid live readings (NORMAL → Green, WARNING →
              Yellow, DANGER → Red). Hysteresis and consecutive-reading validation prevent rapid
              alert oscillation and duplicate notifications.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <NumField
              label="Warning Water Level (cm)"
              value={thresholds.warningWaterLevelCm}
              disabled={isLocked}
              step="1"
              onChange={(v) => setThresholds({ ...thresholds, warningWaterLevelCm: v })}
            />
            <NumField
              label="Danger Water Level (cm)"
              value={thresholds.dangerWaterLevelCm}
              disabled={isLocked}
              step="1"
              onChange={(v) => setThresholds({ ...thresholds, dangerWaterLevelCm: v })}
            />
            <NumField
              label="Water Level Hysteresis (cm)"
              value={thresholds.hysteresisCm}
              disabled={isLocked}
              step="0.5"
              onChange={(v) => setThresholds({ ...thresholds, hysteresisCm: v })}
            />
            <NumField
              label="Warning Water Velocity (m/s)"
              value={thresholds.warningVelocityMs}
              disabled={isLocked}
              step="0.1"
              onChange={(v) => setThresholds({ ...thresholds, warningVelocityMs: v })}
            />
            <NumField
              label="Danger Water Velocity (m/s)"
              value={thresholds.dangerVelocityMs}
              disabled={isLocked}
              step="0.1"
              onChange={(v) => setThresholds({ ...thresholds, dangerVelocityMs: v })}
            />
            <NumField
              label="Velocity Hysteresis (m/s)"
              value={thresholds.hysteresisMs}
              disabled={isLocked}
              step="0.05"
              onChange={(v) => setThresholds({ ...thresholds, hysteresisMs: v })}
            />
            <NumField
              label="Consecutive Readings Required"
              value={thresholds.consecutiveReadingsRequired}
              disabled={isLocked}
              step="1"
              onChange={(v) =>
                setThresholds({ ...thresholds, consecutiveReadingsRequired: v })
              }
            />
            <NumField
              label="Alert Cooldown (minutes)"
              value={thresholds.alertCooldownMinutes}
              disabled={isLocked}
              step="1"
              onChange={(v) => setThresholds({ ...thresholds, alertCooldownMinutes: v })}
            />
          </div>

          <div className="border-t border-[#1d2d47] pt-4">
            <label className="flex items-start gap-3 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={thresholds.enableFcmNotifications}
                disabled={isLocked}
                onChange={(e) =>
                  setThresholds({
                    ...thresholds,
                    enableFcmNotifications: e.target.checked,
                  })
                }
                className="mt-0.5 rounded border-[#293d5f] bg-[#080f1c] text-[#0284c7]"
              />
              <div>
                <div className="font-medium text-[#f1f5f9]">
                  Enable Firebase Cloud Messaging (FCM) push delivery (Live mode only)
                </div>
                <p className="mt-0.5 text-[#8ea0b8]">
                  In-app real-time alerts remain active in both modes. Background FCM push messages
                  are sent strictly in Live mode to eligible registered users and approved,
                  verified government officials. Always blocked in Demo mode.
                </p>
              </div>
            </label>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving || isLocked}
              className="inline-flex items-center gap-2 rounded-md bg-[#0284c7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369a1] disabled:opacity-50"
            >
              <Save size={14} />
              <span>{saving ? 'Saving...' : 'Save Thresholds'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Tab 2: Firebase & Field Mapping */}
      {tab === 'firebase' && (
        <form
          onSubmit={saveFirebase}
          className="rounded-lg border border-[#1d2d47] bg-[#0d1626] p-6 space-y-6"
        >
          <div>
            <h2 className="text-sm font-semibold text-[#f1f5f9]">
              Firebase Realtime Database & Hardware Calibration
            </h2>
            <p className="mt-1 text-xs text-[#8ea0b8]">
              Connect directly to your existing ESP32 database path and field names without
              changing firmware. Authentication tokens are stored strictly in the server
              environment variable <span className="font-mono text-[#cbd5e1]">FIREBASE_AUTH_TOKEN</span>.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <div className="sm:col-span-2">
              <TextField
                label="Firebase RTDB URL"
                value={fbConfig.databaseUrl}
                disabled={isLocked}
                mono
                placeholder="https://floodex-70633-default-rtdb.firebaseio.com"
                onChange={(v) => setFbConfig({ ...fbConfig, databaseUrl: v })}
              />
            </div>
            <TextField
              label="Sensor Data Node Path"
              value={fbConfig.dataPath}
              disabled={isLocked}
              mono
              placeholder="/floodex/latest"
              onChange={(v) => setFbConfig({ ...fbConfig, dataPath: v })}
            />
            <TextField
              label="Alert Sync Path (Live RTDB write)"
              value={fbConfig.alertsPath}
              disabled={isLocked}
              mono
              placeholder="/floodex_alerts"
              onChange={(v) => setFbConfig({ ...fbConfig, alertsPath: v })}
            />
            <TextField
              label="Station Display Name"
              value={fbConfig.stationName}
              disabled={isLocked}
              onChange={(v) => setFbConfig({ ...fbConfig, stationName: v })}
            />
            <TextField
              label="Station ID"
              value={fbConfig.stationId}
              disabled={isLocked}
              mono
              onChange={(v) => setFbConfig({ ...fbConfig, stationId: v })}
            />
            <NumField
              label="Poll Interval (seconds)"
              value={fbConfig.pollIntervalSeconds}
              disabled={isLocked}
              step="1"
              onChange={(v) => setFbConfig({ ...fbConfig, pollIntervalSeconds: v })}
            />
            <NumField
              label="Offline Timeout (seconds)"
              value={fbConfig.offlineTimeoutSeconds}
              disabled={isLocked}
              step="5"
              onChange={(v) => setFbConfig({ ...fbConfig, offlineTimeoutSeconds: v })}
            />
            <NullableNumField
              label="Ultrasonic Reference Height (cm)"
              value={fbConfig.ultrasonicInstallHeightCm}
              disabled={isLocked}
              step="0.1"
              placeholder="Not configured"
              hint="Required to calculate water level from distance_cm."
              onChange={(v) =>
                setFbConfig({
                  ...fbConfig,
                  ultrasonicInstallHeightCm: v !== null && v > 0 ? v : null,
                })
              }
            />
            <div>
              <label className="block text-xs font-medium text-[#cbd5e1] mb-1.5">
                Incoming Distance Unit
              </label>
              <select
                value={fbConfig.distanceUnit}
                disabled={isLocked}
                onChange={(e) =>
                  setFbConfig({
                    ...fbConfig,
                    distanceUnit: e.target.value === 'm' ? 'm' : 'cm',
                  })
                }
                className="w-full rounded-md border border-[#293d5f] bg-[#080f1c] px-3 py-2 text-xs text-[#f1f5f9] disabled:opacity-60"
              >
                <option value="cm">Centimeters (cm)</option>
                <option value="m">Meters (m)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#cbd5e1] mb-1.5">
                Dashboard Water Level Unit
              </label>
              <select
                value={fbConfig.waterLevelDisplayUnit}
                disabled={isLocked}
                onChange={(e) =>
                  setFbConfig({
                    ...fbConfig,
                    waterLevelDisplayUnit: e.target.value === 'm' ? 'm' : 'cm',
                  })
                }
                className="w-full rounded-md border border-[#293d5f] bg-[#080f1c] px-3 py-2 text-xs text-[#f1f5f9] disabled:opacity-60"
              >
                <option value="cm">Centimeters (cm)</option>
                <option value="m">Meters (m)</option>
              </select>
            </div>
            <NullableNumField
              label="Channel Cross-Section Area (m²)"
              value={fbConfig.channelCrossSectionAreaM2}
              disabled={isLocked}
              step="0.01"
              placeholder="Not calibrated"
              onChange={(v) =>
                setFbConfig({
                  ...fbConfig,
                  channelCrossSectionAreaM2: v !== null && v > 0 ? v : null,
                })
              }
            />
          </div>

          <div className="space-y-3 border-t border-[#1d2d47] pt-4 text-xs">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={fbConfig.publishAlertsToRtdb}
                disabled={isLocked}
                onChange={(e) =>
                  setFbConfig({
                    ...fbConfig,
                    publishAlertsToRtdb: e.target.checked,
                  })
                }
                className="mt-0.5 rounded border-[#293d5f] bg-[#080f1c]"
              />
              <span className="text-[#cbd5e1]">
                Publish live Warning and Danger alert records to Firebase Realtime Database at{' '}
                <span className="font-mono text-[#7dd3fc]">{fbConfig.alertsPath || '/floodex_alerts'}</span>{' '}
                (Live mode only — never writes demo alerts or touches ESP32 sensor paths).
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={fbConfig.allowCalculatedVelocityFromFlow}
                disabled={isLocked}
                onChange={(e) =>
                  setFbConfig({
                    ...fbConfig,
                    allowCalculatedVelocityFromFlow: e.target.checked,
                  })
                }
                className="mt-0.5 rounded border-[#293d5f] bg-[#080f1c]"
              />
              <span className="text-[#cbd5e1]">
                Allow computing velocity (m/s) from flow rate (L/min) using the calibrated
                cross-sectional area above. Leave unchecked unless the channel cross-section is
                actually measured and calibrated.
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={fbConfig.useServerAuthToken}
                disabled={isLocked}
                onChange={(e) =>
                  setFbConfig({ ...fbConfig, useServerAuthToken: e.target.checked })
                }
                className="mt-0.5 rounded border-[#293d5f] bg-[#080f1c]"
              />
              <span className="text-[#cbd5e1]">
                Attach server-side <span className="font-mono">FIREBASE_AUTH_TOKEN</span> to RTDB
                requests (currently{' '}
                <span className="font-medium text-[#f1f5f9]">
                  {snapshot.liveDiagnostics.firebaseAuthTokenConfigured ? 'configured' : 'not set'}
                </span>
                ).
              </span>
            </label>
          </div>

          {/* Field Mapping */}
          <div className="border-t border-[#1d2d47] pt-5 space-y-4">
            <div>
              <h3 className="text-xs font-semibold text-[#f1f5f9]">
                Database Field Name Mapping (dot notation supported, e.g. gps.lat)
              </h3>
              {detectedKeys.length > 0 && (
                <p className="mt-1 text-xs text-[#8ea0b8]">
                  Detected keys in live database:{' '}
                  <span className="font-mono text-[#7dd3fc]">{detectedKeys.join(', ')}</span>
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {(
                [
                  ['stationId', 'Station ID'],
                  ['packetId', 'Packet ID'],
                  ['distanceCm', 'Ultrasonic Distance'],
                  ['waterLevelCm', 'Direct Water Level (optional)'],
                  ['velocityMs', 'Water Velocity (m/s)'],
                  ['flowRateLpm', 'Flow Rate (L/min)'],
                  ['totalWaterL', 'Total Water Volume (L)'],
                  ['rtcDateTime', 'RTC Date & Time (combined)'],
                  ['rtcDate', 'RTC Date'],
                  ['rtcTime', 'RTC Time'],
                  ['timestamp', 'Last Received Timestamp'],
                  ['latitude', 'GPS Latitude'],
                  ['longitude', 'GPS Longitude'],
                  ['satellites', 'GPS Satellites'],
                  ['loraRssi', 'LoRa RSSI (dBm)'],
                  ['loraSnr', 'LoRa SNR (dB)'],
                  ['loraStatus', 'LoRa Status'],
                  ['sirenStatus', 'Siren Status'],
                  ['ledStatus', 'LED Status'],
                  ['stationName', 'Station Name'],
                  ['transmitterLastSeen', 'Transmitter Last Seen'],
                  ['receiverLastSeen', 'Receiver Last Seen'],
                ] as Array<[keyof FirebaseConfig['fieldMapping'], string]>
              ).map(([key, label]) => (
                <TextField
                  key={key}
                  label={label}
                  value={fbConfig.fieldMapping[key] ?? ''}
                  disabled={isLocked}
                  mono
                  onChange={(v) =>
                    setFbConfig({
                      ...fbConfig,
                      fieldMapping: { ...fbConfig.fieldMapping, [key]: v },
                    })
                  }
                />
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving || isLocked}
              className="inline-flex items-center gap-2 rounded-md bg-[#0284c7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369a1] disabled:opacity-50"
            >
              <Save size={14} />
              <span>{saving ? 'Saving & Polling...' : 'Save Firebase Settings'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Tab 3: Subscriptions & FCM */}
      {tab === 'subscriptions' && (
        <div className="space-y-6">
          {/* Self-Subscription Card for Current Device */}
          <form
            onSubmit={handleSubscribeThisDevice}
            className="rounded-lg border border-[#293d5f] bg-[#0d1626] p-6 space-y-5"
          >
            <div className="flex items-start gap-3">
              <Smartphone size={18} className="mt-0.5 text-[#38bdf8] shrink-0" />
              <div>
                <h2 className="text-sm font-semibold text-[#f1f5f9]">
                  Subscribe This Device to Flood Alerts
                </h2>
                <p className="mt-1 text-xs text-[#8ea0b8]">
                  Requests notification permission and registers this phone or browser with Firebase
                  Cloud Messaging (when configured) for real-time Warning and Danger flood alerts.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <TextField
                label="Your Name *"
                value={selfSub.name}
                disabled={false}
                required
                placeholder="e.g. Rajesh Kulkarni"
                onChange={(v) => setSelfSub({ ...selfSub, name: v })}
              />
              <TextField
                label="Organization / Area"
                value={selfSub.organization}
                disabled={false}
                placeholder="e.g. District Control Room"
                onChange={(v) => setSelfSub({ ...selfSub, organization: v })}
              />
              <div>
                <label className="block text-xs font-medium text-[#cbd5e1] mb-1.5">
                  Subscription Role
                </label>
                <select
                  value={selfSub.role}
                  onChange={(e) =>
                    setSelfSub({ ...selfSub, role: e.target.value as SubscriberRole })
                  }
                  className="w-full rounded-md border border-[#293d5f] bg-[#080f1c] px-3 py-2 text-xs text-[#f1f5f9]"
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {getSubscriberRoleLabel(r)}
                    </option>
                  ))}
                </select>
              </div>
              <TextField
                label="Device Label"
                value={selfSub.deviceLabel}
                disabled={false}
                placeholder="e.g. Duty Phone"
                onChange={(v) => setSelfSub({ ...selfSub, deviceLabel: v })}
              />
              <div>
                <label className="block text-xs font-medium text-[#cbd5e1] mb-1.5">
                  Alert Severity Filter
                </label>
                <select
                  value={selfSub.severityPreference}
                  onChange={(e) =>
                    setSelfSub({
                      ...selfSub,
                      severityPreference: e.target.value as SeverityPreference,
                    })
                  }
                  className="w-full rounded-md border border-[#293d5f] bg-[#080f1c] px-3 py-2 text-xs text-[#f1f5f9]"
                >
                  <option value="warning_and_danger">Warning & Danger Alerts</option>
                  <option value="danger_only">Danger Alerts Only</option>
                </select>
              </div>
            </div>

            {selfSub.role === 'government_official' && (
              <p className="text-xs text-[#fde68a]">
                Authorized government official subscriptions remain pending until approved and
                verified by an administrator below.
              </p>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={subscribingDevice || !selfSub.name.trim()}
                className="inline-flex items-center gap-2 rounded-md bg-[#0284c7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369a1] disabled:opacity-50"
              >
                <Bell size={14} />
                <span>
                  {subscribingDevice ? 'Requesting Permission...' : 'Enable Alerts & Subscribe'}
                </span>
              </button>
            </div>
          </form>

          {/* Subscriptions Registry */}
          <section className="rounded-lg border border-[#1d2d47] bg-[#0d1626] p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#f1f5f9]">
                  Subscribed Devices & Officials
                </h2>
                <p className="mt-1 text-xs text-[#8ea0b8]">
                  Registered users receive live alerts immediately when enabled. Authorized
                  government official subscriptions require admin approval before live FCM push.
                </p>
              </div>
              {isLocked && (
                <button
                  type="button"
                  onClick={onRequestAuth}
                  className="inline-flex items-center gap-1.5 rounded border border-[#293d5f] bg-[#121e33] px-3 py-1.5 text-xs text-[#cbd5e1] hover:bg-[#172641]"
                >
                  <Lock size={12} />
                  <span>Unlock to Manage</span>
                </button>
              )}
            </div>

            {snapshot.subscriptions.length === 0 ? (
              <p className="mt-5 text-xs text-[#64748b]">No devices subscribed yet.</p>
            ) : (
              <div className="mt-4 overflow-x-auto rounded border border-[#1d2d47]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#1d2d47] bg-[#080f1c] text-[#8ea0b8]">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">Subscriber / Device</th>
                      <th className="px-3 py-2.5 font-medium">Role</th>
                      <th className="px-3 py-2.5 font-medium">FCM Token</th>
                      <th className="px-3 py-2.5 font-medium">Severity</th>
                      <th className="px-3 py-2.5 font-medium">Authorized</th>
                      <th className="px-3 py-2.5 font-medium">Verified</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 font-medium text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1d2d47]">
                    {snapshot.subscriptions.map((s) => (
                      <tr key={s.id} className="hover:bg-[#121e33]">
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-[#f1f5f9]">{s.name}</div>
                          <div className="text-[#8ea0b8]">
                            {s.deviceLabel} · {s.platform}
                            {s.organization ? ` · ${s.organization}` : ''}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-[#cbd5e1] whitespace-nowrap">
                          {getSubscriberRoleLabel(s.role)}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-[#cbd5e1]">
                          {s.hasFcmToken ? s.tokenPreview : 'In-app only'}
                        </td>
                        <td className="px-3 py-2.5 text-[#cbd5e1] whitespace-nowrap">
                          {s.severityPreference === 'danger_only'
                            ? 'Danger only'
                            : 'Warning & Danger'}
                        </td>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => void toggleSubField(s, 'authorized')}
                            className={`inline-flex items-center gap-1 font-medium disabled:opacity-60 ${
                              s.authorized ? 'text-[#22c55e]' : 'text-[#94a3b8]'
                            }`}
                          >
                            {s.authorized ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                            <span>{s.authorized ? 'Yes' : 'No'}</span>
                          </button>
                        </td>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => void toggleSubField(s, 'verified')}
                            className={`inline-flex items-center gap-1 font-medium disabled:opacity-60 ${
                              s.verified ? 'text-[#22c55e]' : 'text-[#eab308]'
                            }`}
                          >
                            {s.verified ? <CheckCircle2 size={14} /> : <ShieldAlert size={14} />}
                            <span>{s.verified ? 'Verified' : 'Pending'}</span>
                          </button>
                        </td>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => void toggleSubField(s, 'enabled')}
                            className={`text-xs font-medium disabled:opacity-60 ${
                              s.enabled ? 'text-[#38bdf8]' : 'text-[#64748b]'
                            }`}
                          >
                            {s.enabled ? 'Active' : 'Paused'}
                          </button>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            disabled={isLocked}
                            onClick={() => void handleDeleteSub(s.id)}
                            className="rounded p-1 text-[#8ea0b8] hover:bg-[#ef4444]/10 hover:text-[#ef4444] disabled:opacity-40"
                            aria-label={`Remove ${s.name}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Admin Add Official / FCM Device */}
          {!isLocked && (
            <form
              onSubmit={handleAddSubscription}
              className="rounded-lg border border-[#1d2d47] bg-[#0d1626] p-6 space-y-5"
            >
              <h3 className="text-sm font-semibold text-[#f1f5f9]">
                Add Authorized Official or FCM Token (Admin)
              </h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <TextField
                  label="Full Name *"
                  value={newSub.name}
                  disabled={false}
                  required
                  onChange={(v) => setNewSub({ ...newSub, name: v })}
                />
                <TextField
                  label="Department / Organization"
                  value={newSub.organization}
                  disabled={false}
                  onChange={(v) => setNewSub({ ...newSub, organization: v })}
                />
                <div>
                  <label className="block text-xs font-medium text-[#cbd5e1] mb-1.5">Role</label>
                  <select
                    value={newSub.role}
                    onChange={(e) =>
                      setNewSub({ ...newSub, role: e.target.value as SubscriberRole })
                    }
                    className="w-full rounded-md border border-[#293d5f] bg-[#080f1c] px-3 py-2 text-xs text-[#f1f5f9]"
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {getSubscriberRoleLabel(r)}
                      </option>
                    ))}
                  </select>
                </div>
                <TextField
                  label="Device Label"
                  value={newSub.deviceLabel}
                  disabled={false}
                  placeholder="e.g. Emergency Tablet"
                  onChange={(v) => setNewSub({ ...newSub, deviceLabel: v })}
                />
                <div>
                  <label className="block text-xs font-medium text-[#cbd5e1] mb-1.5">
                    Severity Preference
                  </label>
                  <select
                    value={newSub.severityPreference}
                    onChange={(e) =>
                      setNewSub({
                        ...newSub,
                        severityPreference: e.target.value as SeverityPreference,
                      })
                    }
                    className="w-full rounded-md border border-[#293d5f] bg-[#080f1c] px-3 py-2 text-xs text-[#f1f5f9]"
                  >
                    <option value="warning_and_danger">Warning & Danger</option>
                    <option value="danger_only">Danger Only</option>
                  </select>
                </div>
                <TextField
                  label="FCM Device Token (optional)"
                  value={newSub.fcmToken}
                  disabled={false}
                  mono
                  placeholder="Paste registration token"
                  onChange={(v) => setNewSub({ ...newSub, fcmToken: v })}
                />
              </div>

              <div className="flex flex-wrap items-center gap-5 text-xs">
                <label className="inline-flex items-center gap-1.5 text-[#cbd5e1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newSub.authorized}
                    onChange={(e) => setNewSub({ ...newSub, authorized: e.target.checked })}
                  />
                  <span>Authorized Official</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-[#cbd5e1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newSub.verified}
                    onChange={(e) => setNewSub({ ...newSub, verified: e.target.checked })}
                  />
                  <span>Verified Device</span>
                </label>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving || !newSub.name.trim()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#0284c7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369a1] disabled:opacity-50"
                >
                  <Plus size={14} />
                  <span>Add Subscription</span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Tab 4: Message Templates & Firebase Notification Readiness */}
      {tab === 'templates' && (
        <div className="space-y-6">
          <section className="rounded-lg border border-[#1d2d47] bg-[#0d1626] p-6">
            <h2 className="text-sm font-semibold text-[#f1f5f9]">
              Direct Firebase Notification Readiness
            </h2>
            <p className="mt-1 text-xs text-[#8ea0b8]">
              FLOODEX delivers alerts directly through your live stream, Firebase Realtime Database,
              and Firebase Cloud Messaging (FCM HTTP v1 API). No third-party SMS/chat services are
              used.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
              <ReadinessCard
                label="In-App Real-Time Alerts"
                ready={readiness.inAppRealTime}
                detail="Server-Sent Events stream active"
              />
              <ReadinessCard
                label="FCM HTTP v1 Server"
                ready={readiness.fcmServerConfigured}
                detail={
                  readiness.fcmServerConfigured
                    ? `Project: ${readiness.fcmProjectId ?? 'configured'}`
                    : 'Set FIREBASE_SERVICE_ACCOUNT_JSON'
                }
              />
              <ReadinessCard
                label="FCM Web Push Client"
                ready={readiness.fcmWebConfigReady}
                detail={
                  readiness.fcmWebConfigReady
                    ? 'VAPID & web config ready'
                    : 'Set VITE_FIREBASE_* & VAPID key'
                }
              />
              <ReadinessCard
                label="Firebase RTDB Alert Sync"
                ready={readiness.rtdbWriteEnabled}
                detail={
                  readiness.rtdbWriteEnabled
                    ? `Path: ${fbConfig.alertsPath}`
                    : 'Optional (enable in Firebase tab)'
                }
              />
            </div>
          </section>

          <form
            onSubmit={saveTemplates}
            className="rounded-lg border border-[#1d2d47] bg-[#0d1626] p-6 space-y-5"
          >
            <div>
              <h2 className="text-sm font-semibold text-[#f1f5f9]">Notification Templates</h2>
              <p className="mt-1 font-mono text-[11px] text-[#8ea0b8]">
                Placeholders:{' '}
                {'{{severity}} {{stationName}} {{waterLevelCm}} {{waterLevelM}} {{velocityMs}} {{flowRateLpm}} {{timestamp}} {{lat}} {{lng}} {{mapsUrl}} {{instructions}}'}
              </p>
            </div>

            <div className="space-y-4">
              <TextAreaField
                label="Warning Template"
                value={templates.warningTemplate}
                disabled={isLocked}
                rows={5}
                onChange={(v) => setTemplates({ ...templates, warningTemplate: v })}
              />
              <TextAreaField
                label="Warning Safety Instructions"
                value={templates.warningInstructions}
                disabled={isLocked}
                rows={2}
                onChange={(v) => setTemplates({ ...templates, warningInstructions: v })}
              />
              <TextAreaField
                label="Danger Template"
                value={templates.dangerTemplate}
                disabled={isLocked}
                rows={5}
                onChange={(v) => setTemplates({ ...templates, dangerTemplate: v })}
              />
              <TextAreaField
                label="Danger Safety Instructions"
                value={templates.dangerInstructions}
                disabled={isLocked}
                rows={2}
                onChange={(v) => setTemplates({ ...templates, dangerInstructions: v })}
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving || isLocked}
                className="inline-flex items-center gap-2 rounded-md bg-[#0284c7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369a1] disabled:opacity-50"
              >
                <Save size={14} />
                <span>{saving ? 'Saving...' : 'Save Templates'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function ReadinessCard({
  label,
  ready,
  detail,
}: {
  label: string;
  ready: boolean;
  detail: string;
}) {
  return (
    <div className="rounded-md border border-[#1d2d47] bg-[#080f1c] p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-[#f1f5f9]">{label}</span>
        <span className={ready ? 'text-[#22c55e]' : 'text-[#94a3b8]'}>
          {ready ? 'Ready' : 'Not set'}
        </span>
      </div>
      <div className="mt-1.5 font-mono text-[10px] text-[#64748b] break-all">{detail}</div>
    </div>
  );
}

function NumField({
  label,
  value,
  disabled,
  step,
  onChange,
}: {
  label: string;
  value: number;
  disabled: boolean;
  step: string;
  onChange: (val: number) => void;
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-[#cbd5e1] mb-1.5">{label}</label>
      <input
        type="number"
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full rounded-md border border-[#293d5f] bg-[#080f1c] px-3 py-2 text-xs font-mono text-[#f1f5f9] tabular-nums focus:border-[#38bdf8] focus:outline-none disabled:opacity-60"
      />
    </div>
  );
}

function NullableNumField({
  label,
  value,
  disabled,
  step,
  placeholder,
  hint,
  onChange,
}: {
  label: string;
  value: number | null;
  disabled: boolean;
  step: string;
  placeholder?: string;
  hint?: string;
  onChange: (val: number | null) => void;
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-[#cbd5e1] mb-1.5">{label}</label>
      <input
        type="number"
        step={step}
        value={value === null || value === undefined ? '' : value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => {
          const raw = e.target.value.trim();
          if (raw === '') {
            onChange(null);
            return;
          }
          const num = Number(raw);
          onChange(Number.isFinite(num) ? num : null);
        }}
        className="w-full rounded-md border border-[#293d5f] bg-[#080f1c] px-3 py-2 text-xs font-mono text-[#f1f5f9] placeholder:text-[#64748b] tabular-nums focus:border-[#38bdf8] focus:outline-none disabled:opacity-60"
      />
      {hint && <p className="mt-1 text-[11px] text-[#8ea0b8]">{hint}</p>}
    </div>
  );
}

function TextField({
  label,
  value,
  disabled,
  mono = false,
  placeholder,
  required = false,
  onChange,
}: {
  label: string;
  value: string;
  disabled: boolean;
  mono?: boolean;
  placeholder?: string;
  required?: boolean;
  onChange: (val: string) => void;
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-[#cbd5e1] mb-1.5">{label}</label>
      <input
        type="text"
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        required={required}
        onChange={(e) => onChange(e.target.value)}
        className={`w-full rounded-md border border-[#293d5f] bg-[#080f1c] px-3 py-2 text-xs text-[#f1f5f9] placeholder:text-[#64748b] focus:border-[#38bdf8] focus:outline-none disabled:opacity-60 ${
          mono ? 'font-mono' : ''
        }`}
      />
    </div>
  );
}

function TextAreaField({
  label,
  value,
  disabled,
  rows,
  onChange,
}: {
  label: string;
  value: string;
  disabled: boolean;
  rows: number;
  onChange: (val: string) => void;
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-[#cbd5e1] mb-1.5">{label}</label>
      <textarea
        rows={rows}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-md border border-[#293d5f] bg-[#080f1c] px-3 py-2 text-xs font-mono text-[#f1f5f9] focus:border-[#38bdf8] focus:outline-none disabled:opacity-60"
      />
    </div>
  );
}
