import type {
  FirebaseConnectionStatus,
  FloodRiskState,
  NotificationChannel,
  NotificationDeliveryStatus,
  SubscriberRole,
} from '../shared/types';

export function formatNumber(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'N/A';
  return value.toFixed(decimals);
}

export function formatWaterLevel(
  levelCm: number | null | undefined,
  unit: 'cm' | 'm',
): { primary: string; secondary: string; unitLabel: string } {
  if (levelCm === null || levelCm === undefined || !Number.isFinite(levelCm)) {
    return { primary: 'N/A', secondary: 'No valid reading', unitLabel: unit };
  }
  if (unit === 'm') {
    return {
      primary: (levelCm / 100).toFixed(2),
      secondary: `${levelCm.toFixed(1)} cm`,
      unitLabel: 'm',
    };
  }
  return {
    primary: levelCm.toFixed(1),
    secondary: `${(levelCm / 100).toFixed(2)} m`,
    unitLabel: 'cm',
  };
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'N/A';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  return new Date(parsed).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatTimeShort(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatAgeSeconds(ageSeconds: number | null | undefined): string {
  if (ageSeconds === null || ageSeconds === undefined || !Number.isFinite(ageSeconds)) {
    return 'N/A';
  }
  if (ageSeconds < 5) return 'Just now';
  if (ageSeconds < 60) return `${ageSeconds}s ago`;
  if (ageSeconds < 3600) {
    const mins = Math.floor(ageSeconds / 60);
    const secs = ageSeconds % 60;
    return `${mins}m ${secs}s ago`;
  }
  const hrs = Math.floor(ageSeconds / 3600);
  const mins = Math.floor((ageSeconds % 3600) / 60);
  return `${hrs}h ${mins}m ago`;
}

export function getRiskColorHex(state: FloodRiskState): string {
  switch (state) {
    case 'NORMAL':
      return '#22c55e';
    case 'WARNING':
      return '#eab308';
    case 'DANGER':
      return '#ef4444';
    case 'SENSOR OFFLINE':
    case 'DATA UNAVAILABLE':
    default:
      return '#94a3b8';
  }
}

export function getRiskTextClass(state: FloodRiskState): string {
  switch (state) {
    case 'NORMAL':
      return 'text-[#22c55e]';
    case 'WARNING':
      return 'text-[#eab308]';
    case 'DANGER':
      return 'text-[#ef4444]';
    case 'SENSOR OFFLINE':
    case 'DATA UNAVAILABLE':
    default:
      return 'text-[#94a3b8]';
  }
}

export function getFirebaseStatusLabel(status: FirebaseConnectionStatus): string {
  switch (status) {
    case 'connected':
      return 'Connected';
    case 'empty':
      return 'Connected (Empty Path)';
    case 'auth_required':
      return 'Auth Required (401/403)';
    case 'error':
      return 'Connection Error';
    case 'disconnected':
    default:
      return 'Disconnected';
  }
}

export function getFirebaseStatusColor(status: FirebaseConnectionStatus): string {
  switch (status) {
    case 'connected':
      return 'text-[#22c55e]';
    case 'empty':
    case 'auth_required':
      return 'text-[#eab308]';
    case 'error':
      return 'text-[#ef4444]';
    case 'disconnected':
    default:
      return 'text-[#94a3b8]';
  }
}

export function getSubscriberRoleLabel(role: SubscriberRole): string {
  return role === 'government_official'
    ? 'Authorized Government Official'
    : 'Registered User';
}

export function getNotificationChannelLabel(channel: NotificationChannel): string {
  switch (channel) {
    case 'fcm_push':
      return 'FCM Push';
    case 'rtdb_sync':
      return 'Firebase RTDB';
    case 'in_app':
    default:
      return 'In-App Alert';
  }
}

export function getDeliveryStatusLabel(status: NotificationDeliveryStatus): string {
  switch (status) {
    case 'delivered':
      return 'Delivered';
    case 'sent':
      return 'Accepted by FCM';
    case 'pending':
      return 'Pending';
    case 'failed':
      return 'Failed';
    case 'dry_run':
      return 'Preview / Dry Run';
    case 'blocked_demo':
      return 'Blocked (Demo Mode)';
    case 'blocked_unverified':
      return 'Pending Official Approval';
    case 'blocked_disabled':
      return 'Blocked (FCM Disabled)';
    case 'blocked_fcm_unconfigured':
      return 'FCM Server Key Not Set';
  }
}

export function getDeliveryStatusClass(status: NotificationDeliveryStatus): string {
  switch (status) {
    case 'delivered':
      return 'text-[#22c55e]';
    case 'sent':
    case 'dry_run':
      return 'text-[#38bdf8]';
    case 'failed':
      return 'text-[#ef4444]';
    case 'blocked_demo':
    case 'blocked_unverified':
    case 'blocked_disabled':
    case 'blocked_fcm_unconfigured':
    case 'pending':
    default:
      return 'text-[#eab308]';
  }
}
