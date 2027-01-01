import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  Lock,
  RefreshCw,
} from 'lucide-react';
import type {
  AlertSeverity,
  FloodAlertEvent,
  SystemStateSnapshot,
} from '../shared/types';
import { api } from '../lib/api';
import {
  formatDateTime,
  getDeliveryStatusClass,
  getDeliveryStatusLabel,
  getNotificationChannelLabel,
  getSubscriberRoleLabel,
} from '../lib/format';

interface AlertsViewProps {
  snapshot: SystemStateSnapshot;
  adminToken: string | null;
  onRequestAuth: () => void;
}

export function AlertsView({
  snapshot,
  adminToken,
  onRequestAuth,
}: AlertsViewProps) {
  const isDemo = snapshot.mode === 'demo';
  const [alerts, setAlerts] = useState<FloodAlertEvent[]>([]);
  const [severityFilter, setSeverityFilter] = useState<'all' | AlertSeverity>('all');
  const [ackFilter, setAckFilter] = useState<'all' | 'unacknowledged' | 'acknowledged'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState<{
    severity: AlertSeverity;
    message: string;
    note: string;
  } | null>(null);

  const loadAlerts = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getAlerts(snapshot.mode);
      setAlerts(res.alerts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load alerts.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAlerts();
  }, [snapshot.mode, snapshot.liveAlertCount, snapshot.demoAlertCount]);

  const filtered = useMemo(() => {
    return alerts.filter((a) => {
      if (severityFilter !== 'all' && a.severity !== severityFilter) return false;
      if (ackFilter === 'acknowledged' && !a.acknowledged) return false;
      if (ackFilter === 'unacknowledged' && a.acknowledged) return false;
      return true;
    });
  }, [alerts, severityFilter, ackFilter]);

  const handleAcknowledge = async (id: string) => {
    if (!adminToken) {
      onRequestAuth();
      return;
    }
    try {
      await api.acknowledgeAlert(id, snapshot.mode, adminToken);
      await loadAlerts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to acknowledge alert.');
    }
  };

  const handlePreview = async (severity: AlertSeverity) => {
    if (!adminToken) {
      onRequestAuth();
      return;
    }
    try {
      const res = await api.previewAlert(severity, snapshot.mode, adminToken);
      setPreviewText({
        severity: res.severity,
        message: res.renderedMessage,
        note: res.note,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to render alert preview.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <section className="flex flex-col gap-3 rounded-lg border border-[#1d2d47] bg-[#0d1626] p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-md border border-[#1d2d47] bg-[#080f1c] p-0.5">
            {(['all', 'DANGER', 'WARNING'] as const).map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setSeverityFilter(val)}
                className={`rounded px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                  severityFilter === val
                    ? 'bg-[#172641] text-[#f1f5f9]'
                    : 'text-[#8ea0b8] hover:text-[#cbd5e1]'
                }`}
              >
                {val === 'all' ? 'All Severities' : val}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by acknowledgement status"
            value={ackFilter}
            onChange={(e) => setAckFilter(e.target.value as typeof ackFilter)}
            className="rounded-md border border-[#293d5f] bg-[#080f1c] px-2.5 py-1.5 text-xs text-[#f1f5f9]"
          >
            <option value="all">All Statuses</option>
            <option value="unacknowledged">Unacknowledged</option>
            <option value="acknowledged">Acknowledged</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handlePreview('WARNING')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#293d5f] bg-[#121e33] px-3 py-1.5 text-xs font-medium text-[#cbd5e1] hover:bg-[#172641] whitespace-nowrap"
          >
            <Eye size={13} />
            <span>Preview Warning</span>
          </button>
          <button
            type="button"
            onClick={() => void handlePreview('DANGER')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#293d5f] bg-[#121e33] px-3 py-1.5 text-xs font-medium text-[#cbd5e1] hover:bg-[#172641] whitespace-nowrap"
          >
            <Eye size={13} />
            <span>Preview Danger</span>
          </button>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#ef4444]/40 bg-[#ef4444]/10 px-4 py-3 text-xs text-[#fca5a5]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void loadAlerts()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded border border-[#ef4444]/40 bg-[#0d1626] px-2.5 py-1 text-xs font-medium text-[#f1f5f9] hover:bg-[#172641] disabled:opacity-50"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Dry-run Preview Box */}
      {previewText && (
        <section className="rounded-lg border border-[#293d5f] bg-[#0d1626] p-5">
          <div className="flex items-start justify-between gap-4 border-b border-[#1d2d47] pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[#f1f5f9]">
                Notification Preview ({previewText.severity})
              </h2>
              <p className="mt-0.5 text-xs text-[#eab308]">{previewText.note}</p>
            </div>
            <button
              type="button"
              onClick={() => setPreviewText(null)}
              className="text-xs text-[#8ea0b8] hover:text-[#f1f5f9]"
            >
              Close
            </button>
          </div>
          <pre className="mt-3 whitespace-pre-wrap rounded-md border border-[#1d2d47] bg-[#080f1c] p-4 font-mono text-xs leading-relaxed text-[#cbd5e1]">
            {previewText.message}
          </pre>
        </section>
      )}

      {/* Alert History Table */}
      <section className="overflow-hidden rounded-lg border border-[#1d2d47] bg-[#0d1626]">
        <div className="flex items-center justify-between border-b border-[#1d2d47] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[#f1f5f9]">
            {isDemo
              ? 'Demo Alert History (No Live FCM Push Sent)'
              : 'Flood Alert & Notification History'}
          </h2>
          <span className="text-xs font-mono text-[#8ea0b8] tabular-nums">
            {filtered.length} events
          </span>
        </div>

        {loading && alerts.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#8ea0b8]">Loading alerts...</div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-[#cbd5e1]">
              {error ? 'Alerts unavailable right now' : 'No active alerts'}
            </p>
            <p className="mt-1 text-xs text-[#8ea0b8]">
              {error
                ? 'Use the Retry button above to reconnect to the FLOODEX alerts API.'
                : isDemo
                ? 'Switch the demo scenario to Rising (Warning) or Flash Flood (Danger) and step through consecutive readings to trigger an in-app test alert.'
                : 'Alerts are generated automatically when consecutive valid sensor readings exceed configured Warning or Danger thresholds.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#1d2d47] bg-[#080f1c] text-[#8ea0b8]">
                <tr>
                  <th className="w-8 px-3 py-2.5" aria-label="Expand details" />
                  <th className="px-4 py-2.5 font-medium">Date & Time</th>
                  <th className="px-4 py-2.5 font-medium">Severity</th>
                  <th className="px-4 py-2.5 font-medium">Sensor Location</th>
                  <th className="px-4 py-2.5 font-medium">Threshold Exceeded</th>
                  <th className="px-4 py-2.5 font-medium">Delivery Status</th>
                  <th className="px-4 py-2.5 font-medium">Acknowledgement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1d2d47]">
                {filtered.map((alert) => {
                  const isExpanded = expandedId === alert.id;
                  const fcmDeliveries = alert.deliveries.filter((d) => d.channel === 'fcm_push');
                  const fcmAccepted = fcmDeliveries.filter(
                    (d) => d.status === 'sent' || d.status === 'delivered',
                  ).length;
                  const failedCount = alert.deliveries.filter((d) => d.status === 'failed').length;

                  const summaryLabel =
                    fcmDeliveries.length === 0
                      ? 'In-app delivered'
                      : fcmAccepted > 0
                      ? `In-app · ${fcmAccepted}/${fcmDeliveries.length} FCM sent`
                      : failedCount > 0
                      ? `In-app · ${failedCount} failed`
                      : alert.dryRun
                      ? `In-app · FCM blocked (demo)`
                      : `In-app · ${fcmDeliveries.length} pending/blocked`;

                  return (
                    <React.Fragment key={alert.id}>
                      <tr className="hover:bg-[#121e33]">
                        <td className="px-3 py-3">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : alert.id)}
                            className="rounded p-1 text-[#8ea0b8] hover:text-[#f1f5f9]"
                            aria-label={isExpanded ? 'Collapse alert details' : 'Expand alert details'}
                          >
                            {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </button>
                        </td>
                        <td className="px-4 py-3 font-mono text-[#cbd5e1] whitespace-nowrap tabular-nums">
                          {formatDateTime(alert.createdAt)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 font-semibold ${
                              alert.severity === 'DANGER' ? 'text-[#ef4444]' : 'text-[#eab308]'
                            }`}
                          >
                            {alert.severity === 'DANGER' ? (
                              <AlertOctagon size={14} />
                            ) : (
                              <AlertTriangle size={14} />
                            )}
                            {alert.severity}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[#cbd5e1]">
                          <div className="font-medium text-[#f1f5f9]">{alert.stationName}</div>
                          {alert.mapsUrl ? (
                            <a
                              href={alert.mapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-[11px] text-[#38bdf8] hover:underline tabular-nums"
                            >
                              <span>
                                {alert.locationLat!.toFixed(5)}, {alert.locationLng!.toFixed(5)}
                              </span>
                              <ExternalLink size={10} />
                            </a>
                          ) : (
                            <div className="font-mono text-[11px] text-[#8ea0b8]">
                              Waiting for GPS fix
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-[#cbd5e1] max-w-xs">
                          {alert.thresholdExceeded}
                        </td>
                        <td className="px-4 py-3 text-[#cbd5e1] whitespace-nowrap">
                          {summaryLabel}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {alert.acknowledged ? (
                            <span className="inline-flex items-center gap-1 text-[#22c55e]">
                              <Check size={13} />
                              <span>Acknowledged</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleAcknowledge(alert.id)}
                              className="inline-flex items-center gap-1 rounded border border-[#293d5f] bg-[#121e33] px-2.5 py-1 text-xs font-medium text-[#f1f5f9] hover:bg-[#172641]"
                            >
                              {!adminToken && <Lock size={11} className="text-[#8ea0b8]" />}
                              <span>Acknowledge</span>
                            </button>
                          )}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-[#080f1c]">
                          <td colSpan={7} className="px-6 py-4 space-y-4">
                            <div>
                              <div className="text-xs font-medium text-[#8ea0b8] mb-1.5">
                                Notification Message
                              </div>
                              <pre className="whitespace-pre-wrap rounded border border-[#1d2d47] bg-[#0d1626] p-3 font-mono text-xs text-[#cbd5e1]">
                                {alert.renderedMessage}
                              </pre>
                            </div>

                            {alert.acknowledged && (
                              <div className="text-xs text-[#8ea0b8]">
                                Acknowledged by{' '}
                                <span className="text-[#f1f5f9]">{alert.acknowledgedBy}</span> at{' '}
                                <span className="font-mono">{formatDateTime(alert.acknowledgedAt)}</span>
                              </div>
                            )}

                            <div>
                              <div className="text-xs font-medium text-[#8ea0b8] mb-2">
                                Direct Firebase & FCM Delivery Log
                              </div>
                              {alert.deliveries.length === 0 ? (
                                <p className="text-xs text-[#64748b]">No delivery logs recorded.</p>
                              ) : (
                                <div className="overflow-x-auto rounded border border-[#1d2d47]">
                                  <table className="w-full text-left text-xs">
                                    <thead className="border-b border-[#1d2d47] bg-[#0d1626] text-[#8ea0b8]">
                                      <tr>
                                        <th className="px-3 py-2 font-medium">Subscriber / Target</th>
                                        <th className="px-3 py-2 font-medium">Role</th>
                                        <th className="px-3 py-2 font-medium">Channel</th>
                                        <th className="px-3 py-2 font-medium">Device</th>
                                        <th className="px-3 py-2 font-medium">Status</th>
                                        <th className="px-3 py-2 font-medium">Detail</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[#1d2d47] bg-[#080f1c]">
                                      {alert.deliveries.map((d, idx) => (
                                        <tr key={`${d.subscriptionId}-${d.channel}-${idx}`}>
                                          <td className="px-3 py-2 text-[#f1f5f9]">
                                            {d.subscriberName}
                                          </td>
                                          <td className="px-3 py-2 text-[#8ea0b8]">
                                            {getSubscriberRoleLabel(d.role)}
                                          </td>
                                          <td className="px-3 py-2 font-mono text-[#cbd5e1] whitespace-nowrap">
                                            {getNotificationChannelLabel(d.channel)}
                                          </td>
                                          <td className="px-3 py-2 font-mono text-[#cbd5e1]">
                                            {d.targetLabel}
                                          </td>
                                          <td
                                            className={`px-3 py-2 font-medium whitespace-nowrap ${getDeliveryStatusClass(d.status)}`}
                                          >
                                            {getDeliveryStatusLabel(d.status)}
                                          </td>
                                          <td className="px-3 py-2 text-[#8ea0b8]">
                                            {d.errorDetail ?? d.providerMessageId ?? '—'}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
