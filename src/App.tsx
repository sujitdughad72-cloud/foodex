import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Lock,
  LogOut,
  MapPin,
  Menu,
  Radio,
  RefreshCw,
  Settings,
  ShieldCheck,
  Waves,
  X,
} from 'lucide-react';
import type { AuthStatus, OperatingMode, SystemStateSnapshot } from './shared/types';
import { api } from './lib/api';
import {
  showLocalBrowserNotification,
  subscribeForegroundFcmMessages,
} from './lib/fcmClient';
import { playFloodAlertTone, triggerFloodVibration } from './lib/sound';
import { AdminAuthModal } from './components/AdminAuthModal';
import { DemoControlBar } from './components/DemoControlBar';
import { DashboardView } from './components/DashboardView';
import { GpsMapView } from './components/GpsMapView';
import { HistoryView } from './components/HistoryView';
import { AlertsView } from './components/AlertsView';
import { DevicesView } from './components/DevicesView';
import { SettingsView, type SettingsTab } from './components/SettingsView';
import { NotificationBell } from './components/NotificationBell';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

type NavTab = 'dashboard' | 'map' | 'history' | 'alerts' | 'devices' | 'settings';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: Activity },
  { id: 'map', label: 'GPS Map', icon: MapPin },
  { id: 'history', label: 'Sensor History', icon: BarChart3 },
  { id: 'alerts', label: 'Flood Alerts', icon: AlertTriangle },
  { id: 'devices', label: 'Devices', icon: Radio },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const PAGE_TITLES: Record<NavTab, string> = {
  dashboard: 'Dashboard',
  map: 'Live GPS Map',
  history: 'Sensor History',
  alerts: 'Flood Alerts',
  devices: 'Devices',
  settings: 'Settings',
};

const SOUND_PREF_KEY = 'floodex_sound_enabled';
const VIBRATE_PREF_KEY = 'floodex_vibration_enabled';

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const val = localStorage.getItem(key);
    if (val === 'true') return true;
    if (val === 'false') return false;
    return fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    const view = new URLSearchParams(window.location.search).get('view');
    if (view === 'alerts' || view === 'map' || view === 'history' || view === 'devices' || view === 'settings') {
      return view;
    }
    return 'dashboard';
  });
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('thresholds');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<SystemStateSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  // Notification preferences (non-sensitive UI preferences)
  const [soundEnabled, setSoundEnabled] = useState(() => readBoolPref(SOUND_PREF_KEY, true));
  const [vibrationEnabled, setVibrationEnabled] = useState(() =>
    readBoolPref(VIBRATE_PREF_KEY, true),
  );
  const [unreadIds, setUnreadIds] = useState<Set<string>>(() => new Set());
  const seenAlertIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);
  const soundRef = useRef(soundEnabled);
  const vibrationRef = useRef(vibrationEnabled);
  soundRef.current = soundEnabled;
  vibrationRef.current = vibrationEnabled;

  // Admin auth token held strictly in memory (never persisted to localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus>({
    authenticated: false,
    setupRequired: false,
    envOverrideActive: false,
    username: null,
  });
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const handleIncomingSnapshot = useCallback((next: SystemStateSnapshot) => {
    setSnapshot(next);
    setLoadError(null);

    const alerts = next.recentAlerts ?? [];
    if (!initializedRef.current) {
      // Seed seen IDs on first snapshot so old alerts don't chime on reload
      for (const a of alerts) seenAlertIdsRef.current.add(a.id);
      initializedRef.current = true;
      return;
    }

    const newlyArrived = alerts.filter((a) => !seenAlertIdsRef.current.has(a.id));
    if (newlyArrived.length === 0) return;

    for (const a of newlyArrived) {
      seenAlertIdsRef.current.add(a.id);
    }

    setUnreadIds((prev) => {
      const updated = new Set(prev);
      for (const a of newlyArrived) updated.add(a.id);
      return updated;
    });

    const mostSevere = newlyArrived.some((a) => a.severity === 'DANGER')
      ? newlyArrived.find((a) => a.severity === 'DANGER')!
      : newlyArrived[0];

    if (soundRef.current) {
      playFloodAlertTone(mostSevere.severity);
    }
    if (vibrationRef.current) {
      triggerFloodVibration(mostSevere.severity);
    }

    // Show browser notification for live alerts (or in-app only for demo safety)
    if (mostSevere.source === 'live') {
      void showLocalBrowserNotification({
        title: `FLOODEX ${mostSevere.severity} — ${mostSevere.stationName}`,
        body: `${mostSevere.thresholdExceeded}. ${mostSevere.instructions}`,
        severity: mostSevere.severity,
        tag: mostSevere.eventKey,
        mapsUrl: mostSevere.mapsUrl,
      });
    }
  }, []);

  const refreshState = useCallback(async () => {
    try {
      const data = await api.getState();
      handleIncomingSnapshot(data);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach FLOODEX backend.');
    }
  }, [handleIncomingSnapshot]);

  const refreshAuth = useCallback(async (token: string | null) => {
    try {
      const status = await api.getAuthStatus(token);
      setAuthStatus(status);
      if (!status.authenticated && token) {
        setAdminToken(null);
      }
    } catch {
      // Ignore transient auth check error
    }
  }, []);

  useEffect(() => {
    void refreshState();
    void refreshAuth(null);

    let es: EventSource | null = null;
    let esFailures = 0;

    try {
      es = new EventSource('/api/stream');
      es.onopen = () => {
        esFailures = 0;
      };
      es.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as SystemStateSnapshot;
          handleIncomingSnapshot(parsed);
        } catch {
          // Ignore malformed SSE frame
        }
      };
      es.onerror = () => {
        esFailures += 1;
        // On serverless hosts (e.g. Vercel) SSE closes after a single frame; stop noisy
        // reconnect loops and rely on the 5-second HTTP polling fallback below.
        if (esFailures >= 2 && es) {
          es.close();
          es = null;
        }
      };
    } catch {
      es = null;
    }

    // Reliable 5-second HTTP poll guarantees live updates on both Node and Vercel serverless
    const pollInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshState();
      }
    }, 5000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshState();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Listen to foreground FCM messages when web config is active
    let unsubscribeFcm: () => void = () => {};
    void subscribeForegroundFcmMessages((payload) => {
      const severity =
        String(payload.data?.severity ?? 'WARNING').toUpperCase() === 'DANGER'
          ? 'DANGER'
          : 'WARNING';
      if (soundRef.current) playFloodAlertTone(severity);
      if (vibrationRef.current) triggerFloodVibration(severity);
      void refreshState();
    }).then((unsub) => {
      unsubscribeFcm = unsub;
    });

    // Listen to clicks/messages forwarded by background service worker
    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'FLOODEX_NOTIFICATION_CLICK') {
        setActiveTab('alerts');
      } else if (event.data?.type === 'FLOODEX_PUSH_RECEIVED') {
        void refreshState();
      }
    };
    navigator.serviceWorker?.addEventListener?.('message', handleSwMessage);

    return () => {
      es?.close();
      window.clearInterval(pollInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      unsubscribeFcm();
      navigator.serviceWorker?.removeEventListener?.('message', handleSwMessage);
    };
  }, [refreshState, refreshAuth, handleIncomingSnapshot]);

  const handleToggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SOUND_PREF_KEY, String(next));
      } catch {
        // ignore storage error
      }
      if (next) playFloodAlertTone('WARNING');
      return next;
    });
  };

  const handleToggleVibration = () => {
    setVibrationEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(VIBRATE_PREF_KEY, String(next));
      } catch {
        // ignore storage error
      }
      if (next) triggerFloodVibration('WARNING');
      return next;
    });
  };

  const handleMarkAllRead = () => {
    setUnreadIds(new Set());
  };

  const handleModeChange = async (mode: OperatingMode) => {
    try {
      await api.setMode(mode);
      setUnreadIds(new Set());
      initializedRef.current = false;
      seenAlertIdsRef.current.clear();
      await refreshState();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to switch mode.');
    }
  };

  const handleManualRefresh = async () => {
    if (!snapshot) return;
    if (snapshot.mode === 'demo') {
      await api.stepDemo();
    } else {
      await api.triggerPoll();
    }
    await refreshState();
  };

  const handleAuthenticated = (token: string, username: string) => {
    setAdminToken(token);
    setAuthStatus({
      authenticated: true,
      setupRequired: false,
      envOverrideActive: authStatus.envOverrideActive,
      username,
    });
  };

  const handleLogout = async () => {
    await api.logoutAdmin(adminToken).catch(() => undefined);
    setAdminToken(null);
    await refreshAuth(null);
  };

  const navigate = (tab: NavTab, targetSettingsTab?: SettingsTab) => {
    setActiveTab(tab);
    if (tab === 'settings' && targetSettingsTab) {
      setSettingsTab(targetSettingsTab);
    }
    if (tab === 'alerts') {
      setUnreadIds(new Set());
    }
    setSidebarOpen(false);
  };

  const activeAlertCount = snapshot
    ? snapshot.mode === 'demo'
      ? snapshot.demoAlertCount
      : snapshot.liveAlertCount
    : 0;

  return (
    <div className="flex h-screen overflow-hidden bg-[#080f1c] text-[#f1f5f9]">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-60 flex-col border-r border-[#1d2d47] bg-[#0a1322] transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-14 items-center justify-between border-b border-[#1d2d47] px-5">
          <button
            type="button"
            onClick={() => navigate('dashboard')}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0"
          >
            <Waves size={20} className="text-[#38bdf8]" aria-hidden="true" />
            <span className="text-base font-bold tracking-wider text-[#f1f5f9]">FLOODEX</span>
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded p-1 text-[#8ea0b8] hover:text-[#f1f5f9] lg:hidden"
            aria-label="Close navigation menu"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`flex w-full items-center justify-between rounded-md px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#121e33] text-[#f1f5f9]'
                    : 'text-[#8ea0b8] hover:bg-[#0f1a2d] hover:text-[#cbd5e1]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    size={16}
                    className={isActive ? 'text-[#38bdf8]' : 'text-[#64748b]'}
                  />
                  <span>{item.label}</span>
                </span>
                {item.id === 'alerts' && activeAlertCount > 0 && (
                  <span className="font-mono text-xs text-[#eab308] tabular-nums">
                    {activeAlertCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#1d2d47] p-4 space-y-2.5">
          <PWAInstallButton />
          <div className="text-[11px] leading-snug text-[#64748b]">
            Real-Time Flood Monitoring & Early Warning System
          </div>
          {authStatus.authenticated ? (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="flex w-full items-center justify-between rounded-md border border-[#1d2d47] bg-[#0d1626] px-3 py-2 text-xs text-[#cbd5e1] hover:bg-[#172641]"
            >
              <span className="inline-flex items-center gap-2 text-[#22c55e]">
                <ShieldCheck size={14} />
                <span>Admin Unlocked</span>
              </span>
              <LogOut size={13} className="text-[#8ea0b8]" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="flex w-full items-center justify-center gap-2 rounded-md border border-[#293d5f] bg-[#0d1626] px-3 py-2 text-xs font-medium text-[#cbd5e1] hover:bg-[#172641]"
            >
              <Lock size={13} />
              <span>Admin Sign In</span>
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Header */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[#1d2d47] bg-[#0a1322] px-4 lg:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded p-1.5 text-[#8ea0b8] hover:bg-[#121e33] hover:text-[#f1f5f9] lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu size={18} />
            </button>
            <h1 className="truncate text-sm font-semibold text-[#f1f5f9] sm:text-base">
              {PAGE_TITLES[activeTab]}
            </h1>
          </div>

          {snapshot && (
            <div className="flex items-center gap-3 shrink-0">
              <NotificationBell
                alerts={snapshot.recentAlerts ?? []}
                unreadCount={unreadIds.size}
                isDemo={snapshot.mode === 'demo'}
                soundEnabled={soundEnabled}
                vibrationEnabled={vibrationEnabled}
                onToggleSound={handleToggleSound}
                onToggleVibration={handleToggleVibration}
                onMarkAllRead={handleMarkAllRead}
                onOpenAlertsPage={() => navigate('alerts')}
                onOpenSubscriptions={() => navigate('settings', 'subscriptions')}
              />

              <div
                className="inline-flex items-center rounded-md border border-[#1d2d47] bg-[#080f1c] p-0.5"
                role="group"
                aria-label="Data source mode"
              >
                <button
                  type="button"
                  onClick={() => void handleModeChange('live')}
                  className={`rounded px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    snapshot.mode === 'live'
                      ? 'bg-[#172641] text-[#f1f5f9]'
                      : 'text-[#8ea0b8] hover:text-[#cbd5e1]'
                  }`}
                >
                  Live
                </button>
                <button
                  type="button"
                  onClick={() => void handleModeChange('demo')}
                  className={`rounded px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                    snapshot.mode === 'demo'
                      ? 'bg-[#eab308]/20 text-[#fde68a]'
                      : 'text-[#8ea0b8] hover:text-[#cbd5e1]'
                  }`}
                >
                  Demo Mode
                </button>
              </div>
            </div>
          )}
        </header>

        {/* Demo Mode Isolation Banner */}
        {snapshot?.mode === 'demo' && (
          <DemoControlBar
            demoScenario={snapshot.demoScenario}
            onUpdated={() => void refreshState()}
            onExitDemo={() => void handleModeChange('live')}
          />
        )}

        {/* Viewport Scroll Area */}
        <main className="flex-1 overflow-y-auto p-4 lg:p-6">
          {loadError && snapshot && (
            <div
              role="alert"
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#ef4444]/40 bg-[#ef4444]/10 px-4 py-3 text-xs text-[#fca5a5]"
            >
              <span>{loadError}</span>
              <button
                type="button"
                disabled={retrying}
                onClick={() => {
                  setRetrying(true);
                  void refreshState().finally(() => setRetrying(false));
                }}
                className="inline-flex items-center gap-1.5 rounded border border-[#ef4444]/40 bg-[#0d1626] px-2.5 py-1 text-xs font-medium text-[#f1f5f9] hover:bg-[#172641] disabled:opacity-50"
              >
                <RefreshCw size={12} className={retrying ? 'animate-spin' : ''} />
                <span>Retry</span>
              </button>
            </div>
          )}

          {!snapshot ? (
            loadError ? (
              <div
                role="alert"
                className="mx-auto mt-10 flex max-w-lg flex-col items-center justify-center rounded-lg border border-[#ef4444]/40 bg-[#0d1626] px-6 py-10 text-center"
              >
                <AlertTriangle size={28} className="text-[#ef4444]" />
                <h2 className="mt-3 text-base font-semibold text-[#f1f5f9]">
                  Unable to reach FLOODEX API
                </h2>
                <p className="mt-1.5 text-xs text-[#fca5a5]">{loadError}</p>
                <p className="mt-2 text-xs text-[#8ea0b8]">
                  Check that the backend API routes are deployed and reachable, then retry.
                </p>
                <button
                  type="button"
                  disabled={retrying}
                  onClick={() => {
                    setRetrying(true);
                    void refreshState().finally(() => setRetrying(false));
                  }}
                  className="mt-5 inline-flex items-center gap-2 rounded-md bg-[#0284c7] px-4 py-2 text-xs font-medium text-white hover:bg-[#0369a1] disabled:opacity-50"
                >
                  <RefreshCw size={14} className={retrying ? 'animate-spin' : ''} />
                  <span>{retrying ? 'Retrying...' : 'Retry Connection'}</span>
                </button>
              </div>
            ) : (
              <div className="flex h-64 items-center justify-center rounded-lg border border-[#1d2d47] bg-[#0d1626] text-sm text-[#8ea0b8]">
                Connecting to FLOODEX server...
              </div>
            )
          ) : (
            <div className="mx-auto max-w-[1440px]">
              {activeTab === 'dashboard' && (
                <DashboardView
                  snapshot={snapshot}
                  onNavigate={(t) => navigate(t)}
                  onRefresh={handleManualRefresh}
                />
              )}
              {activeTab === 'map' && <GpsMapView snapshot={snapshot} />}
              {activeTab === 'history' && <HistoryView snapshot={snapshot} />}
              {activeTab === 'alerts' && (
                <AlertsView
                  snapshot={snapshot}
                  adminToken={adminToken}
                  onRequestAuth={() => setAuthModalOpen(true)}
                />
              )}
              {activeTab === 'devices' && (
                <DevicesView snapshot={snapshot} onRefresh={handleManualRefresh} />
              )}
              {activeTab === 'settings' && (
                <SettingsView
                  snapshot={snapshot}
                  adminToken={adminToken}
                  initialTab={settingsTab}
                  onRequestAuth={() => setAuthModalOpen(true)}
                  onStateChanged={() => void refreshState()}
                />
              )}
            </div>
          )}
        </main>
      </div>

      <AdminAuthModal
        isOpen={authModalOpen}
        authStatus={authStatus}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      <OfflineIndicator />
    </div>
  );
}
