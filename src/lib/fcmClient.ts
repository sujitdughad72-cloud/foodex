import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';
import type { AlertSeverity, PublicFirebaseWebConfig } from '../shared/types';
import { api } from './api';

let cachedApp: FirebaseApp | null = null;

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.requestPermission();
}

export function detectDevicePlatform(): string {
  if (typeof navigator === 'undefined') return 'Browser';
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'iOS PWA / Safari';
  if (/android/.test(ua)) return 'Android PWA / Chrome';
  if (/windows/.test(ua)) return 'Windows Browser';
  if (/mac/.test(ua)) return 'macOS Browser';
  return 'Web Browser';
}

export async function obtainFcmToken(): Promise<{
  token: string | null;
  status: 'ok' | 'permission_denied' | 'unsupported' | 'config_missing' | 'error';
  message: string;
}> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      token: null,
      status: 'unsupported',
      message: 'This browser does not support push notifications.',
    };
  }

  const permission = await requestBrowserNotificationPermission();
  if (permission !== 'granted') {
    return {
      token: null,
      status: 'permission_denied',
      message: 'Notification permission was not granted by the browser.',
    };
  }

  let webConfig: PublicFirebaseWebConfig;
  try {
    webConfig = await api.getPublicConfig();
  } catch {
    return {
      token: null,
      status: 'error',
      message: 'Unable to load Firebase Web configuration from server.',
    };
  }

  if (!webConfig.configured) {
    return {
      token: null,
      status: 'config_missing',
      message:
        'Browser alerts enabled. Add VITE_FIREBASE_* web config and VAPID key in Secrets for background FCM push tokens.',
    };
  }

  const supported = await isSupported().catch(() => false);
  if (!supported || !('serviceWorker' in navigator)) {
    return {
      token: null,
      status: 'unsupported',
      message: 'Firebase Cloud Messaging is not supported in this browser context.',
    };
  }

  try {
    if (!cachedApp) {
      const existing = getApps()[0];
      cachedApp =
        existing ??
        initializeApp({
          apiKey: webConfig.apiKey,
          authDomain: webConfig.authDomain || undefined,
          projectId: webConfig.projectId,
          storageBucket: webConfig.storageBucket || undefined,
          messagingSenderId: webConfig.messagingSenderId,
          appId: webConfig.appId,
          databaseURL: webConfig.databaseURL || undefined,
        });
    }

    const registration = await navigator.serviceWorker.ready;
    const messaging = getMessaging(cachedApp);
    const token = await getToken(messaging, {
      vapidKey: webConfig.vapidKey,
      serviceWorkerRegistration: registration,
    });

    if (!token) {
      return {
        token: null,
        status: 'error',
        message: 'FCM did not return a device registration token.',
      };
    }

    return {
      token,
      status: 'ok',
      message: 'Registered for Firebase Cloud Messaging background push notifications.',
    };
  } catch (err) {
    return {
      token: null,
      status: 'error',
      message: err instanceof Error ? err.message : 'Failed to register FCM token.',
    };
  }
}

export async function subscribeForegroundFcmMessages(
  onReceive: (payload: MessagePayload) => void,
): Promise<() => void> {
  try {
    if (!cachedApp) {
      const webConfig = await api.getPublicConfig();
      if (!webConfig.configured) return () => {};
      const supported = await isSupported().catch(() => false);
      if (!supported) return () => {};
      const existing = getApps()[0];
      cachedApp =
        existing ??
        initializeApp({
          apiKey: webConfig.apiKey,
          authDomain: webConfig.authDomain || undefined,
          projectId: webConfig.projectId,
          storageBucket: webConfig.storageBucket || undefined,
          messagingSenderId: webConfig.messagingSenderId,
          appId: webConfig.appId,
          databaseURL: webConfig.databaseURL || undefined,
        });
    }
    const messaging = getMessaging(cachedApp);
    return onMessage(messaging, onReceive);
  } catch {
    return () => {};
  }
}

export async function showLocalBrowserNotification(options: {
  title: string;
  body: string;
  severity: AlertSeverity;
  tag: string;
  mapsUrl: string | null;
}): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const isDanger = options.severity === 'DANGER';
  const notifOptions: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
    body: options.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: options.tag,
    renotify: isDanger,
    requireInteraction: isDanger,
    silent: false,
    vibrate: isDanger ? [400, 150, 400, 150, 600] : [200, 100, 200],
    data: {
      url: '/?view=alerts',
      mapsUrl: options.mapsUrl ?? '',
    },
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(options.title, notifOptions);
        return;
      }
    }
    new Notification(options.title, notifOptions);
  } catch {
    // Ignore notification display restriction errors
  }
}
