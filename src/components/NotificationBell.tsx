import { useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Bell,
  CheckCheck,
  ExternalLink,
  Volume2,
  VolumeX,
  Vibrate,
} from 'lucide-react';
import type { FloodAlertEvent } from '../shared/types';
import { formatDateTime } from '../lib/format';
import {
  getBrowserNotificationPermission,
  requestBrowserNotificationPermission,
} from '../lib/fcmClient';

interface NotificationBellProps {
  alerts: FloodAlertEvent[];
  unreadCount: number;
  isDemo: boolean;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  onToggleSound: () => void;
  onToggleVibration: () => void;
  onMarkAllRead: () => void;
  onOpenAlertsPage: () => void;
  onOpenSubscriptions: () => void;
}

export function NotificationBell({
  alerts,
  unreadCount,
  isDemo,
  soundEnabled,
  vibrationEnabled,
  onToggleSound,
  onToggleVibration,
  onMarkAllRead,
  onOpenAlertsPage,
  onOpenSubscriptions,
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getBrowserNotificationPermission(),
  );
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const handleEnablePermission = async () => {
    const next = await requestBrowserNotificationPermission();
    setPermission(next);
  };

  const recent = alerts.slice(0, 6);

  return (
    <div ref={wrapperRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setPermission(getBrowserNotificationPermission());
        }}
        className="relative flex h-9 w-9 items-center justify-center rounded-md border border-[#1d2d47] bg-[#080f1c] text-[#cbd5e1] hover:bg-[#121e33] hover:text-[#f1f5f9] focus-visible:outline-2 focus-visible:outline-[#38bdf8]"
        aria-label={`Flood notifications (${unreadCount} unread)`}
        aria-expanded={open}
      >
        <Bell size={16} />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-[#ef4444] px-1 font-mono text-[10px] font-semibold text-white tabular-nums">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-x-3 top-16 z-50 rounded-lg border border-[#293d5f] bg-[#0d1626] shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-96">
          <div className="flex items-center justify-between gap-2 border-b border-[#1d2d47] px-4 py-3">
            <div>
              <div className="text-sm font-semibold text-[#f1f5f9]">
                Flood Notifications {isDemo ? '(Demo)' : ''}
              </div>
              <div className="text-[11px] text-[#8ea0b8]">
                In-app real-time stream · Firebase Cloud Messaging
              </div>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#38bdf8] hover:text-[#7dd3fc] whitespace-nowrap"
              >
                <CheckCheck size={13} />
                <span>Mark read</span>
              </button>
            )}
          </div>

          {/* Permission & Preferences */}
          <div className="space-y-2.5 border-b border-[#1d2d47] bg-[#080f1c] px-4 py-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#8ea0b8]">Browser / Mobile Push</span>
              {permission === 'granted' ? (
                <span className="font-medium text-[#22c55e]">Allowed</span>
              ) : permission === 'denied' ? (
                <span className="font-medium text-[#ef4444]">Blocked in browser</span>
              ) : permission === 'unsupported' ? (
                <span className="text-[#94a3b8]">Not supported</span>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleEnablePermission()}
                  className="rounded bg-[#0284c7] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#0369a1]"
                >
                  Enable Alerts
                </button>
              )}
            </div>

            <div className="flex items-center gap-3 pt-0.5">
              <button
                type="button"
                onClick={onToggleSound}
                className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium ${
                  soundEnabled
                    ? 'border-[#38bdf8]/40 bg-[#0284c7]/15 text-[#7dd3fc]'
                    : 'border-[#1d2d47] bg-[#0d1626] text-[#8ea0b8]'
                }`}
              >
                {soundEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
                <span>Sound {soundEnabled ? 'On' : 'Off'}</span>
              </button>
              <button
                type="button"
                onClick={onToggleVibration}
                className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium ${
                  vibrationEnabled
                    ? 'border-[#38bdf8]/40 bg-[#0284c7]/15 text-[#7dd3fc]'
                    : 'border-[#1d2d47] bg-[#0d1626] text-[#8ea0b8]'
                }`}
              >
                <Vibrate size={12} />
                <span>Vibrate {vibrationEnabled ? 'On' : 'Off'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenSubscriptions();
                }}
                className="ml-auto text-[11px] font-medium text-[#38bdf8] hover:text-[#7dd3fc] whitespace-nowrap"
              >
                Subscribe
              </button>
            </div>
          </div>

          {/* Recent Alert List */}
          <div className="max-h-72 overflow-y-auto divide-y divide-[#1d2d47]">
            {recent.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[#8ea0b8]">
                No flood alerts recorded in {isDemo ? 'demo mode' : 'live mode'} yet.
              </div>
            ) : (
              recent.map((alert) => {
                const isDanger = alert.severity === 'DANGER';
                return (
                  <div key={alert.id} className="px-4 py-3 text-xs hover:bg-[#121e33]">
                    <div className="flex items-start justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 font-semibold ${
                          isDanger ? 'text-[#ef4444]' : 'text-[#eab308]'
                        }`}
                      >
                        {isDanger ? <AlertOctagon size={13} /> : <AlertTriangle size={13} />}
                        <span>{alert.severity}</span>
                      </span>
                      <span className="font-mono text-[10px] text-[#8ea0b8] tabular-nums">
                        {formatDateTime(alert.createdAt)}
                      </span>
                    </div>
                    <div className="mt-1 font-medium text-[#f1f5f9]">{alert.stationName}</div>
                    <div className="mt-0.5 text-[#cbd5e1]">{alert.thresholdExceeded}</div>
                    {alert.mapsUrl && (
                      <a
                        href={alert.mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-[#38bdf8] hover:underline"
                      >
                        <ExternalLink size={11} />
                        <span>Open GPS Location</span>
                      </a>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="border-t border-[#1d2d47] px-4 py-2.5 text-center">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenAlertsPage();
              }}
              className="text-xs font-medium text-[#38bdf8] hover:text-[#7dd3fc]"
            >
              View Full Alert History
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
